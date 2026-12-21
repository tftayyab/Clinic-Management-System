"""Private FastAPI speech service for CarePilot AI.

Browser audio is held only in request memory / a temporary work directory. FFmpeg
normalizes it before faster-whisper runs. Doctor voice embeddings are stored in a
private runtime directory and are never returned by an HTTP endpoint.
"""

from __future__ import annotations

import logging
import hashlib
import os
import secrets
import subprocess
import tempfile
import ctypes
from pathlib import Path
from typing import Optional
import av
import numpy as np
import soundfile as sf
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from faster_whisper import WhisperModel

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO"),
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger("carepilot.speech")
app = FastAPI(title="CarePilot Speech Service", version="2.0.0")

MODEL_NAME = os.getenv("WHISPER_MODEL", "small")
DEVICE = os.getenv("WHISPER_DEVICE", "cpu")
COMPUTE_TYPE = os.getenv("WHISPER_COMPUTE_TYPE", "int8" if DEVICE == "cpu" else "float16")
MAX_AUDIO_BYTES = int(os.getenv("MAX_AUDIO_BYTES", str(50 * 1024 * 1024)))
MAX_AUDIO_SECONDS = float(os.getenv("MAX_AUDIO_SECONDS", "1800"))
VOICE_MODEL_SOURCE = os.getenv("VOICE_MODEL_SOURCE", "speechbrain/spkrec-ecapa-voxceleb")
VOICE_MODEL_DIR = Path(os.getenv("VOICE_MODEL_DIR", str(Path.home() / ".cache/carepilot/ecapa")))
VOICE_STORE_DIR = Path(os.getenv("VOICE_STORE_DIR", str(Path.home() / ".carepilot-ai-private")))
DOCTOR_MATCH_THRESHOLD = float(os.getenv("DOCTOR_MATCH_THRESHOLD", "0.35"))
OTHER_SPEAKER_THRESHOLD = float(os.getenv("OTHER_SPEAKER_THRESHOLD", "0.20"))
INTERNAL_TOKEN = os.getenv("SPEECH_INTERNAL_TOKEN", "")

whisper_model: Optional[WhisperModel] = None
whisper_model_error: Optional[str] = None
speaker_model = None
speaker_model_error: Optional[str] = None
whisper_runtime_note: Optional[str] = None


def require_internal_access(
    x_carepilot_internal_token: Optional[str] = Header(default=None),
) -> None:
    """Only allow same-origin Vite proxy requests when a private token is configured."""
    if not INTERNAL_TOKEN:
        raise HTTPException(status_code=503, detail="The private speech-service token is not configured. Set SPEECH_INTERNAL_TOKEN in the API and speech-service environments.")
    if not secrets.compare_digest(x_carepilot_internal_token or "", INTERNAL_TOKEN):
        raise HTTPException(status_code=403, detail="Speech service requests must go through the authenticated CarePilot app.")


@app.on_event("startup")
def load_whisper_model() -> None:
    global whisper_model, whisper_model_error, whisper_runtime_note, DEVICE, COMPUTE_TYPE
    # Last line of defence: if this service was started outside the Colab
    # launcher, never let a missing CUDA userspace library break transcription.
    if DEVICE == "cuda":
        missing_cuda = []
        for library in ("libcublas.so.12", "libcudnn.so.9"):
            try:
                ctypes.CDLL(library)
            except OSError:
                missing_cuda.append(library)
        if missing_cuda:
            whisper_runtime_note = (
                "CUDA runtime libraries unavailable (" + ", ".join(missing_cuda)
                + "); Whisper has safely fallen back to CPU INT8."
            )
            logger.warning(whisper_runtime_note)
            DEVICE = "cpu"
            COMPUTE_TYPE = "int8"
        else:
            whisper_runtime_note = "CUDA 12 cuBLAS and cuDNN 9 libraries loaded."
    try:
        whisper_model = WhisperModel(
            MODEL_NAME,
            device=DEVICE,
            compute_type=COMPUTE_TYPE,
            cpu_threads=int(os.getenv("WHISPER_CPU_THREADS", "4")),
            num_workers=1,
            download_root=os.getenv("WHISPER_MODEL_DIR") or None,
        )
        whisper_model_error = None
        logger.info("Loaded faster-whisper model %s (%s / %s)", MODEL_NAME, DEVICE, COMPUTE_TYPE)
    except Exception as exc:  # Keep FastAPI alive so health reports a useful error.
        whisper_model = None
        whisper_model_error = f"{type(exc).__name__}: {exc}"
        logger.exception("Could not load faster-whisper model")


def load_speaker_model():
    global speaker_model, speaker_model_error
    if speaker_model is not None:
        return speaker_model
    if speaker_model_error:
        return None
    try:
        try:
            from speechbrain.inference.speaker import EncoderClassifier
        except ImportError:
            from speechbrain.pretrained import EncoderClassifier  # compatibility with older installs
        import torch

        device = "cuda" if torch.cuda.is_available() and os.getenv("VOICE_DEVICE", "auto") != "cpu" else "cpu"
        VOICE_MODEL_DIR.mkdir(parents=True, exist_ok=True)
        speaker_model = EncoderClassifier.from_hparams(
            source=VOICE_MODEL_SOURCE,
            savedir=str(VOICE_MODEL_DIR),
            run_opts={"device": device},
        )
        speaker_model_error = None
        logger.info("Loaded speaker-recognition model %s on %s", VOICE_MODEL_SOURCE, device)
        return speaker_model
    except Exception as exc:
        speaker_model = None
        speaker_model_error = f"{type(exc).__name__}: {exc}"
        logger.exception("Doctor voice recognition could not be loaded")
        return None


def embedding_file_for(doctor_id: str) -> Path:
    normalized_id = (doctor_id or '').strip().lower()
    if not normalized_id:
        raise HTTPException(status_code=400, detail='The authenticated doctor identity is missing from the speech request.')
    identity_hash = hashlib.sha256(normalized_id.encode('utf-8')).hexdigest()[:24]
    return VOICE_STORE_DIR / f'doctor-{identity_hash}-voice-embedding.npy'


def voice_status(doctor_id: str, attempt_load: bool = False) -> dict:
    if attempt_load:
        load_speaker_model()
    available = speaker_model is not None
    enrolled = embedding_file_for(doctor_id).is_file()
    if not available:
        explanation = "Voice recognition is unavailable. Transcription can continue, but speaker labels will be Uncertain."
        if speaker_model_error:
            explanation += f" Model load detail: {speaker_model_error[:400]}"
    elif not enrolled:
        explanation = "Speaker recognition is ready. Enroll the doctor's voice before consultation for matching."
    else:
        explanation = "Doctor voice enrollment is available for this runtime. Speaker matches are estimates and require review."
    return {
        "available": available,
        "enrolled": enrolled,
        "model": VOICE_MODEL_SOURCE if available else None,
        "explanation": explanation,
        "embeddingPersistence": "Private runtime file; it survives service restarts in this Colab runtime but is lost when the runtime is reset.",
    }


@app.get("/api/health")
def health():
    av_version = getattr(av, "__version__", "unknown")
    try:
        av_major = int(str(av_version).split(".", 1)[0])
    except (TypeError, ValueError):
        av_major = -1
    decoder_compatible = 0 <= av_major < 19
    compatibility_error = None if decoder_compatible else (
        f"PyAV {av_version} is not compatible with this faster-whisper decoder. "
        "Install av>=18.1.1,<19 and restart the speech service."
    )
    return {
        "ok": whisper_model is not None and decoder_compatible,
        "model": MODEL_NAME,
        "device": DEVICE,
        "compute_type": COMPUTE_TYPE,
        "error": whisper_model_error or compatibility_error,
        "av_version": av_version,
        "decoder_compatible": decoder_compatible,
        "runtime_note": whisper_runtime_note,
        "voice_recognition_loaded": speaker_model is not None,
        "internal_auth_configured": bool(INTERNAL_TOKEN),
    }


@app.get("/api/voice/status", dependencies=[Depends(require_internal_access)])
def get_voice_status(x_carepilot_doctor_id: str = Header(default='')):
    return voice_status(x_carepilot_doctor_id, attempt_load=True)


def supported_suffix(filename: str, content_type: Optional[str]) -> str:
    suffix = Path(filename or "").suffix.lower()
    allowed = {".webm", ".wav", ".mp3", ".m4a", ".ogg", ".mp4", ".aac", ".flac", ".3gp", ".mov", ".mkv"}
    if suffix in allowed:
        return suffix
    mime_to_suffix = {
        "audio/webm": ".webm",
        "audio/wav": ".wav",
        "audio/x-wav": ".wav",
        "audio/mpeg": ".mp3",
        "audio/mp4": ".m4a",
        "audio/ogg": ".ogg",
        "audio/aac": ".aac",
        "audio/flac": ".flac",
        "video/mp4": ".mp4",
    }
    mapped = mime_to_suffix.get((content_type or "").split(";")[0].strip().lower())
    if mapped:
        return mapped
    raise HTTPException(status_code=415, detail="Unsupported audio format. Upload WebM/Opus, WAV, MP3, M4A, OGG, AAC, or FLAC audio.")


def normalize_audio(data: bytes, filename: str, content_type: Optional[str], minimum_seconds: float = 0.25):
    if not data:
        raise HTTPException(status_code=400, detail="Audio upload was empty. Record some audio and try again.")
    if len(data) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail=f"Audio upload exceeds the {MAX_AUDIO_BYTES // (1024 * 1024)} MB limit.")

    suffix = supported_suffix(filename, content_type)
    temp_dir = tempfile.TemporaryDirectory(prefix="carepilot-audio-")
    source = Path(temp_dir.name) / f"recording{suffix}"
    normalized = Path(temp_dir.name) / "normalized-16khz-mono.wav"
    source.write_bytes(data)

    try:
        command = [
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
            "-i", str(source), "-vn", "-ac", "1", "-ar", "16000",
            "-c:a", "pcm_s16le", str(normalized),
        ]
        converted = subprocess.run(command, capture_output=True, text=True, timeout=120, check=False)
    except FileNotFoundError:
        temp_dir.cleanup()
        raise HTTPException(status_code=503, detail="FFmpeg is not installed or is not available on PATH. Install FFmpeg and restart the speech service.")
    except subprocess.TimeoutExpired:
        temp_dir.cleanup()
        raise HTTPException(status_code=408, detail="Audio conversion took too long. Try a shorter recording.")

    if converted.returncode != 0 or not normalized.exists() or normalized.stat().st_size < 1000:
        detail = (converted.stderr or "The audio could not be decoded.").strip()[-900:]
        temp_dir.cleanup()
        raise HTTPException(
            status_code=400,
            detail="Audio decoding failed. The recording may be incomplete, corrupted, or unsupported. Stop the recording and upload it again. " + detail,
        )

    try:
        probe = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(normalized)],
            capture_output=True, text=True, timeout=20, check=False,
        )
        duration = float(probe.stdout.strip()) if probe.returncode == 0 else 0.0
    except (FileNotFoundError, ValueError, subprocess.TimeoutExpired):
        duration = 0.0

    if duration < minimum_seconds:
        temp_dir.cleanup()
        raise HTTPException(status_code=400, detail="The recording is too short or contains no decodable speech audio.")
    if duration > MAX_AUDIO_SECONDS:
        temp_dir.cleanup()
        raise HTTPException(status_code=413, detail=f"Recording is {duration / 60:.1f} minutes long. The limit is {MAX_AUDIO_SECONDS / 60:.0f} minutes.")

    try:
        samples, sample_rate = sf.read(str(normalized), dtype="float32", always_2d=False)
        if sample_rate != 16000:
            raise ValueError(f"Expected 16000 Hz audio after FFmpeg conversion, got {sample_rate} Hz")
        if samples.ndim > 1:
            samples = np.mean(samples, axis=1)
        if samples.size == 0 or not np.isfinite(samples).all():
            raise ValueError("The audio contains no valid samples")
    except Exception as exc:
        temp_dir.cleanup()
        raise HTTPException(status_code=400, detail=f"Converted audio could not be read: {type(exc).__name__}: {exc}")

    return temp_dir, normalized, samples, duration


def encode_voice(samples: np.ndarray) -> Optional[np.ndarray]:
    encoder = load_speaker_model()
    if encoder is None:
        return None
    import torch

    # ECAPA-TDNN is most reliable on a few seconds of continuous, clean speech.
    waveform = torch.from_numpy(np.asarray(samples, dtype=np.float32)).unsqueeze(0)
    with torch.no_grad():
        embedding = encoder.encode_batch(waveform)
    vector = embedding.detach().cpu().numpy().reshape(-1).astype(np.float32)
    norm = float(np.linalg.norm(vector))
    if not np.isfinite(vector).all() or norm < 1e-8:
        raise ValueError("The voice model produced an invalid embedding")
    return vector / norm


def make_enrollment_embedding(samples: np.ndarray) -> np.ndarray:
    duration = len(samples) / 16000
    if duration < 6:
        raise HTTPException(status_code=400, detail="Please record at least 6 seconds of clear speech. About 10 seconds is recommended.")
    if duration > 45:
        raise HTTPException(status_code=400, detail="Voice enrollment samples must be 45 seconds or shorter.")
    window = 3 * 16000
    last_start = max(0, len(samples) - window)
    starts = sorted(set([0, max(0, last_start // 2), last_start]))
    embeddings = []
    for start in starts:
        part = samples[start:start + window]
        if len(part) >= 2 * 16000:
            vector = encode_voice(part)
            if vector is not None:
                embeddings.append(vector)
    if not embeddings:
        raise HTTPException(status_code=503, detail="The speaker-recognition model is not available in this runtime.")
    combined = np.mean(np.stack(embeddings), axis=0)
    return (combined / max(float(np.linalg.norm(combined)), 1e-8)).astype(np.float32)


def identify_speaker(samples: np.ndarray, start: float, end: float, embedding_file: Path):
    if not embedding_file.is_file() or speaker_model is None:
        return "Uncertain", None
    start_index = max(0, int(float(start) * 16000))
    end_index = min(len(samples), int(float(end) * 16000))
    part = samples[start_index:end_index]
    if len(part) < int(1.8 * 16000):
        return "Uncertain", None
    try:
        embedding = encode_voice(part)
        if embedding is None:
            return "Uncertain", None
        enrolled = np.load(embedding_file, allow_pickle=False).astype(np.float32).reshape(-1)
        if embedding.shape != enrolled.shape:
            logger.warning("Stored voice embedding shape does not match the current model; re-enrollment is required")
            return "Uncertain", None
        similarity = float(np.dot(embedding, enrolled) / max(float(np.linalg.norm(embedding) * np.linalg.norm(enrolled)), 1e-8))
        if similarity >= DOCTOR_MATCH_THRESHOLD:
            return "Doctor", round(similarity, 3)
        if similarity <= OTHER_SPEAKER_THRESHOLD:
            return "Patient / other", round(similarity, 3)
        return "Uncertain", round(similarity, 3)
    except Exception:
        logger.exception("Could not compare this transcript segment with the enrolled doctor voice")
        return "Uncertain", None


@app.post("/api/voice/enroll", dependencies=[Depends(require_internal_access)])
async def enroll_doctor_voice(
    audio: UploadFile = File(...),
    x_carepilot_doctor_id: str = Header(default=''),
):
    enrollment_file = embedding_file_for(x_carepilot_doctor_id)
    if load_speaker_model() is None:
        raise HTTPException(status_code=503, detail=voice_status(x_carepilot_doctor_id).get("explanation", "Voice recognition is unavailable."))
    data = await audio.read(MAX_AUDIO_BYTES + 1)
    normalized = None
    try:
        temp_dir, normalized, samples, duration = normalize_audio(data, audio.filename or "voice-sample.webm", audio.content_type, minimum_seconds=6)
        embedding = make_enrollment_embedding(samples)
        VOICE_STORE_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
        try:
            os.chmod(VOICE_STORE_DIR, 0o700)
        except OSError:
            pass
        temp_file = enrollment_file.with_suffix(".tmp.npy")
        with open(temp_file, "wb") as handle:
            np.save(handle, embedding, allow_pickle=False)
        os.chmod(temp_file, 0o600)
        temp_file.replace(enrollment_file)
        return {
            "ok": True,
            "enrolled": True,
            "duration_seconds": round(duration, 1),
            "message": "Doctor voice sample enrolled. Speaker matching is an estimate; review every label.",
            "persistence": "Saved privately for the current Colab runtime. A runtime reset requires re-enrollment.",
        }
    finally:
        if 'temp_dir' in locals():
            temp_dir.cleanup()


@app.post("/api/transcribe", dependencies=[Depends(require_internal_access)])
async def transcribe(
    audio: UploadFile = File(...),
    final: bool = Form(False),
    language: Optional[str] = Form(default="mixed"),
    x_carepilot_doctor_id: str = Header(default=''),
):
    if whisper_model is None:
        detail = "Speech model is not ready."
        if whisper_model_error:
            detail += f" Model load detail: {whisper_model_error[:500]}"
        raise HTTPException(status_code=503, detail=detail)

    data = await audio.read(MAX_AUDIO_BYTES + 1)
    temp_dir = None
    try:
        temp_dir, normalized, samples, duration = normalize_audio(data, audio.filename or "recording.webm", audio.content_type)
        enrollment_file = embedding_file_for(x_carepilot_doctor_id)
        requested_language = (language or "mixed").strip().lower()
        mixed_mode = requested_language in ("mixed", "multilingual", "code-switch")
        language_code = None if mixed_mode or requested_language in ("", "auto", "detect") else requested_language
        if language_code not in (None, "ur", "en"):
            raise HTTPException(status_code=400, detail="Unsupported transcription language. Choose mixed Urdu-English, Urdu, English, or auto-detect.")
        # Standard Whisper detects a dominant language for each finalized audio
        # clip; it does not guarantee word-level code-switch detection. An
        # optional Urdu-English fine-tune can preserve code-switching better.
        # Urdu Sukhan is opt-in only because its published weights are gated and
        # licensed CC BY-NC 4.0; use it only after access and usage rights are approved.
        specialized_codeswitch_model = "urdu-sukhan-asr-v1" in MODEL_NAME.lower()
        if mixed_mode and specialized_codeswitch_model:
            # The specialist is trained on Urdu-led mixed speech and its model
            # card recommends selecting Urdu to retain English spans in mixed clips.
            language_code = "ur"
        mixed_prompt = (
            "A Pakistani clinic conversation with code-switching between Urdu and English. "
            "Medical terms, medicine names, numbers and units may be spoken in English. "
            "Keep the words as spoken; do not translate or summarize."
        ) if mixed_mode else None
        segments_iter, info = whisper_model.transcribe(
            str(normalized), language=language_code, task="transcribe",
            multilingual=(mixed_mode and not specialized_codeswitch_model),
            initial_prompt=mixed_prompt,
            beam_size=5 if final or specialized_codeswitch_model else 3,
            # The specialist's published guidance warns VAD may drop faint
            # English after Urdu; disable it for that model, otherwise retain VAD.
            vad_filter=not specialized_codeswitch_model,
            condition_on_previous_text=not specialized_codeswitch_model,
            temperature=0.0,
            word_timestamps=False,
        )
        output_segments = []
        for segment in segments_iter:
            text = segment.text.strip()
            if not text:
                continue
            speaker, similarity = identify_speaker(samples, segment.start, segment.end, enrollment_file)
            output_segments.append({
                "id": f"{len(output_segments)}-{round(float(segment.start), 2)}",
                "start": round(float(segment.start), 2),
                "end": round(float(segment.end), 2),
                "text": text,
                "speaker": speaker,
                "speaker_confidence": similarity,
            })
        text = " ".join(segment["text"] for segment in output_segments).strip()
        status = voice_status(x_carepilot_doctor_id, attempt_load=False)
        return {
            "text": text,
            "segments": output_segments,
            "language": getattr(info, "language", None),
            "language_probability": round(float(getattr(info, "language_probability", 0) or 0), 4),
            "language_mode": ("urdu-english-code-switch-model" if specialized_codeswitch_model and mixed_mode else "mixed-clip-language-autodetect" if mixed_mode else (requested_language or "auto")),
            "duration_seconds": round(duration, 2),
            "final": final,
            "model": MODEL_NAME,
            "speaker_recognition_available": status["available"],
            "speaker_enrolled": status["enrolled"],
            "speaker_note": status["explanation"],
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Speech transcription engine failed")
        # HTTP 422 is reserved for invalid client input. Decoder/model exceptions
        # are server faults (for example, incompatible faster-whisper / PyAV builds).
        raise HTTPException(
            status_code=500,
            detail=(
                f"Speech engine error ({type(exc).__name__}): {exc}. "
                "The audio reached the speech service, but its decoder/transcription "
                "engine failed. Check the speech dependency versions and server log."
            ),
        )
    finally:
        if temp_dir is not None:
            temp_dir.cleanup()
