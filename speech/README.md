# CarePilot speech service

FastAPI + faster-whisper transcription with FFmpeg normalization and optional
SpeechBrain ECAPA-TDNN voice matching.

Install FFmpeg/FFprobe, then install the base dependencies:

```bash
pip install -r requirements.txt
```

Voice recognition is optional. Install SpeechBrain without replacing your
preinstalled PyTorch/CUDA stack:

```bash
pip install --no-deps -r voice-requirements.txt
```

The service accepts WebM/Opus, WAV, MP3, M4A, MP4, OGG, AAC, FLAC, 3GP, MOV and
MKV input when FFmpeg can decode the file. Every accepted file is converted to
mono, 16 kHz PCM WAV in a temporary directory before transcription. Temporary
audio is deleted when the request finishes.

Run locally:

```bash
export SPEECH_INTERNAL_TOKEN='set-a-private-random-token'
export VOICE_STORE_DIR="$HOME/.carepilot-ai-private"
WHISPER_MODEL=small WHISPER_DEVICE=cpu WHISPER_COMPUTE_TYPE=int8 \
  uvicorn app.main:app --host 0.0.0.0 --port 8001
```

`POST /api/transcribe` accepts multipart fields `audio` and optional `final`.
The incoming upload is size-limited, validated and converted to mono 16 kHz PCM
WAV before faster-whisper processes it; it is never saved as a patient record.
Each Whisper segment includes a speaker estimate. Speaker labels are `Doctor`,
`Patient / other`, or `Uncertain`. The doctor must enroll a clean sample of about
10 seconds using `POST /api/voice/enroll`; `GET /api/voice/status` reports model
availability and enrollment state. Every endpoint except `/api/health` requires the private
`X-CarePilot-Internal-Token` header. The service fails closed with HTTP 503 if
`SPEECH_INTERNAL_TOKEN` is missing and rejects invalid tokens.

The ECAPA cosine thresholds are configurable with `DOCTOR_MATCH_THRESHOLD`
(default 0.35) and `OTHER_SPEAKER_THRESHOLD` (default 0.20). They are provisional,
not medically or biometrically validated. Short or ambiguous segments are
labelled `Uncertain`; clinicians must review/correct all labels. Each authenticated doctor has a separate identity-hashed embedding file in the
configured private runtime directory; embeddings are not served over HTTP. A
Colab runtime reset clears its local disk and requires voice re-enrollment.
