# CarePilot AI — Test Report

**Run date:** 21 December 2026

## Passed in this environment

| Check | Result | What it confirms |
|---|---|---|
| `node --check server/src/index.js` | Passed | Express backend JavaScript parses. |
| `node --check server/src/consultation.js` | Passed | Consultation analysis module parses. |
| `node --test server/test/consultation.test.js` | Passed — 5/5 | Patient action suggestions, measurement attribution, missing-unit/range review flags, uncertain-speaker behavior, and safe/grounded AI suggestions. |
| `python -m py_compile COLAB_SETUP.py speech/app/main.py` | Passed | Colab launcher and FastAPI speech-service Python syntax. |
| JSON validation | Passed | Both package manifests and the Colab notebook parse as JSON. |
| TypeScript parser validation | Passed | React JSX and Vite configuration parse; this is not a production build. |
| Speech FastAPI integration checks | Passed with test doubles | Real FFmpeg decoding/conversion for generated WAV and WebM/Opus; authenticated internal-token checks; private per-doctor enrollment file permissions; Doctor/Uncertain routing with a deterministic fake embedding model; useful 400 responses for empty and corrupt uploads. |
| SpeechBrain import check | Passed | The optional SpeechBrain ECAPA Python module can be imported in this environment; pretrained weights were not downloaded or tested. |

## Not verified — requires Colab, network access, credentials, or real devices

- React/Vite production build and browser rendering. `npm install` could not reach `registry.npmjs.org` in this execution environment (`EAI_AGAIN`). The Colab launcher performs `npm run build` and stops if the build fails.
- Express server runtime, live JWT login, existing API/database workflows, and the Express-to-FastAPI streaming proxy end-to-end. Node syntax checks passed, but the Node dependencies could not be installed here.
- Real faster-whisper model download/load and model-generated transcription. The speech integration test used a stub Whisper model while exercising the real FastAPI routes and FFmpeg conversion.
- Real ECAPA-TDNN model weight download/load, speaker similarity accuracy, and calibration. The speech integration test used a deterministic fake embedding encoder. The default similarity thresholds are provisional and not biometrically validated.
- Actual microphone capture, the browser's MediaRecorder behavior on the target device, HTTPS Colab proxy uploads, and the complete stop/retry/review flow in a live browser.
- MongoDB Atlas connection, authentication against an actual Atlas database, Ollama installation/model download, and the complete Colab startup sequence.

## Important safety note

This is a prototype, not a certified medical device or a clinically validated biometric identity system. A doctor must review and correct the transcript, speaker labels, measurements, suggestions, and clinical notes. The application does not autonomously diagnose, prescribe, or place medical orders. Do not use real patient data until the deployment has undergone an appropriate privacy, security, retention, and clinical review.
