import os, tempfile, logging
from pathlib import Path
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from faster_whisper import WhisperModel

logging.basicConfig(level=os.getenv("LOG_LEVEL", "WARNING"))
app = FastAPI(title="CarePilot Speech Service", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

MODEL_NAME = os.getenv("WHISPER_MODEL", "small")
DEVICE = os.getenv("WHISPER_DEVICE", "cpu")
COMPUTE_TYPE = os.getenv("WHISPER_COMPUTE_TYPE", "int8" if DEVICE == "cpu" else "float16")
model = None

@app.on_event("startup")
def load_model():
    global model
    model = WhisperModel(MODEL_NAME, device=DEVICE, compute_type=COMPUTE_TYPE,
                         cpu_threads=int(os.getenv("WHISPER_CPU_THREADS", "4")),
                         num_workers=1, download_root=os.getenv("WHISPER_MODEL_DIR", None))

@app.get("/api/health")
def health():
    return {"ok": model is not None, "model": MODEL_NAME, "device": DEVICE, "compute_type": COMPUTE_TYPE}

@app.post("/api/transcribe")
async def transcribe(audio: UploadFile = File(...), final: bool = Form(False)):
    if model is None:
        raise HTTPException(503, "Speech model is not ready")
    suffix = Path(audio.filename or "recording.webm").suffix or ".webm"
    if suffix.lower() not in {".webm", ".wav", ".mp3", ".m4a", ".ogg", ".mp4"}:
        suffix = ".webm"
    data = await audio.read()
    if not data:
        raise HTTPException(400, "Audio upload was empty")
    if len(data) > 100 * 1024 * 1024:
        raise HTTPException(413, "Recording exceeds the 100 MB prototype limit")
    path = None
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as f:
            f.write(data); path = f.name
        segments, info = model.transcribe(
            path, language=None, task="transcribe", beam_size=5 if final else 3,
            vad_filter=True, condition_on_previous_text=True,
            temperature=0.0, word_timestamps=False
        )
        parts = [s.text.strip() for s in segments if s.text.strip()]
        return {"text": " ".join(parts), "language": info.language,
                "language_probability": round(float(info.language_probability), 4),
                "final": final, "model": MODEL_NAME}
    except Exception as exc:
        logging.exception("Transcription failed")
        raise HTTPException(500, f"Transcription failed: {type(exc).__name__}: {exc}")
    finally:
        if path and os.path.exists(path): os.unlink(path)
