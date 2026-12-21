# CarePilot speech service

FastAPI + faster-whisper endpoint. Requires FFmpeg on PATH.

Run from this directory:

```bash
pip install -r requirements.txt
WHISPER_MODEL=small WHISPER_DEVICE=cpu WHISPER_COMPUTE_TYPE=int8 uvicorn app.main:app --host 0.0.0.0 --port 8001
```

`POST /api/transcribe` accepts multipart fields `audio` and optional `final`. Language is auto-detected by Whisper (`language=None`); no language is forced. The endpoint returns recognized text and detected language metadata.
