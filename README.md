# CarePilot AI — Urdu + English Medical Scribe Upgrade

This is an upgrade to the supplied React + Vite / Express / MongoDB / Ollama prototype. The existing dashboard, navigation, patient list, appointments, clinical assistant, lab reports, follow-ups, analytics, and English UI are retained.

## What changed

- Replaced the English-only browser Web Speech API (`en-US`) with a separate Python FastAPI speech service powered by **faster-whisper**.
- Automatic Whisper language detection; no language selector is shown. Urdu, English, and mixed-language speech are accepted. The transcript is kept in its recognized original language; note generation is instructed to produce English.
- Added microphone permission handling, visible recording status, Stop Recording, live transcript editing, transcription errors, and final transcription before note generation.
- Added a final full-recording pass after Stop.
- Improved the Ollama prompt for English structured medical notes, attribution, uncertainty, and non-invention.
- Notes still require the doctor to approve them before saving.
- Kept local JSON persistence available for a separate local development setup. The Colab launcher now requires MongoDB Atlas and fails clearly rather than silently switching databases.
- Replaced the brittle Colab launcher and added a notebook.

## Transcription behaviour: near-live, not word-by-word streaming

The browser records with `MediaRecorder` and sends the accumulated recording to the speech service approximately every eight seconds. The transcript area is refreshed with the latest complete interim result, avoiding concatenating duplicate partial text. When recording stops, the browser sends the complete recording for a final pass.

This is **near-live progressive transcription**, not true low-latency token/word streaming. Each interim update reprocesses accumulated audio, so latency and compute cost grow during long consultations. For production-scale simultaneous sessions, consider replacing this endpoint with WhisperLiveKit or ScribeCrate Live WebSocket streaming.

## Architecture

```text
React / Vite
  ├── /api/*  ───────────────> Express :5000
  │                              ├── MongoDB Atlas (optional)
  │                              └── Local JSON file mode
  │                              └── Ollama :11434 (English note generation)
  └── /speech/* ──────────────> FastAPI :8001
                                 └── faster-whisper + FFmpeg
```

No browser Web Speech API is used. No language is forced to English.

## GitHub research and selection

Repositories reviewed:

1. [faster-whisper](https://github.com/SYSTRAN/faster-whisper) — selected inference engine. It supports multilingual Whisper models, language detection, CPU INT8/GPU FP16 and VAD.
2. [Open Medical Scribe](https://github.com/BirgerMoell/open-medical-scribe) — reviewed for its modular medical scribe and Ollama workflow; not imported because CarePilot already has an Express/Ollama flow.
3. [ScribeCrate Live](https://github.com/hwdsl2/scribecrate-live) — reviewed as a self-hosted WebSocket option with VAD and CPU/GPU support; not deployed in this version to avoid an extra Docker dependency in Colab.
4. [WhisperLiveKit](https://github.com/QuentinFuxa/WhisperLiveKit) — reviewed for advanced simultaneous streaming, VAD and diarization; not imported because the selected near-live implementation is smaller and easier to maintain in this project.

No external repository code is copied into this project. The speech service uses the published `faster-whisper` package.

## Run in Google Colab

### Recommended quick start

1. Open `CarePilot_Colab.ipynb` in Google Colab.
2. Select **Runtime → Change runtime type** and choose a GPU if available.
3. Run the first setup cell. If the project folder is not already extracted in `/content`, the cell asks you to upload this project ZIP.
5. Optionally paste your MongoDB Atlas URI. Press Enter to use local JSON mode.
6. Wait for Express, Whisper and Vite health checks to pass.
7. Open the CarePilot preview link.
8. Sign in with `doctor@carepilot.demo` / `CarePilot123!`.
9. Open **AI Scribe**, choose a patient, and click **Start Recording**.
10. Allow microphone permission. Speak Urdu, English, or both.
11. Click **Stop Recording**, review/edit the final transcript, click **Generate English Notes**, review the note, and click **Approve & save note**.

The same launcher is available as `COLAB_SETUP.py`. In a Colab notebook, upload/extract the ZIP and run:

```python
%run /content/carepilot-upgraded/COLAB_SETUP.py
```

The launcher can also clone a GitHub repository URL when asked. The repository must contain `server/package.json`, `client/package.json`, and `speech/requirements.txt`.

### What the launcher installs and starts

- FFmpeg
- Node.js 20 if the runtime's Node version is older or missing
- Express and React dependencies
- Python speech dependencies
- Ollama and a modest `qwen2.5:3b` model by default
- Express API on port 5000
- FastAPI speech service on port 8001
- Vite frontend on port 5173, exposed using the Colab proxy

If the Ollama install shell script fails, the launcher prints the installer error and attempts the official Linux binary archive. If this also fails, it stops with an actionable error rather than pretending the service started.

### Hardware selection

The launcher checks NVIDIA VRAM:

| Available GPU memory | Whisper selection |
|---|---|
| 24 GiB or more | `large-v3-turbo`, CUDA FP16 |
| 7–24 GiB | `small`, CUDA FP16 |
| No GPU / less than 7 GiB | `base`, CPU INT8 |

This deliberately avoids defaulting to `large-v3` on a typical Colab GPU while Ollama is also running. `small` is a practical baseline, not a guarantee of medical-grade accuracy. If GPU memory is scarce, use CPU `base` or reduce Ollama model size. You can override `WHISPER_MODEL`, `WHISPER_DEVICE`, `WHISPER_COMPUTE_TYPE`, and `OLLAMA_MODEL` before launching.

## Run locally

### 1. Speech service

Install FFmpeg, then:

```bash
cd speech
python -m venv .venv
# Linux/macOS:
source .venv/bin/activate
# Windows PowerShell:
# .venv\Scripts\Activate.ps1
pip install -r requirements.txt
WHISPER_MODEL=small WHISPER_DEVICE=cpu WHISPER_COMPUTE_TYPE=int8 uvicorn app.main:app --host 0.0.0.0 --port 8001
```

For an NVIDIA GPU, use a compatible CUDA/cuDNN environment and set `WHISPER_DEVICE=cuda` and `WHISPER_COMPUTE_TYPE=float16`.

### 2. Ollama

Install Ollama, then:

```bash
ollama serve
ollama pull qwen2.5:3b
```

### 3. Express backend

```bash
cd server
npm install
cp .env.example .env
# Set JWT_SECRET and optionally MONGODB_URI.
# Set OLLAMA_MODEL=qwen2.5:3b if using the Colab default.
npm start
```

For standalone local development, the backend can still use `server/data/carepilot-local.json` when no MongoDB URI is set. The Colab launcher always asks for an Atlas URI and verifies the API reports `db: atlas`; if Atlas is unavailable, startup stops instead of creating a second, disconnected local dataset. Existing Atlas records are not overwritten; demo records are seeded only when the demo doctor's collection is empty.

### 4. React frontend

```bash
cd client
npm install
npm run dev -- --host 0.0.0.0
```

Open `http://localhost:5173`.

## API endpoints

- `GET /api/health` — Express and database mode.
- `GET /api/health` on port 8001 — speech service/model health.
- `POST /api/transcribe` on the speech service — multipart audio; `final=true` requests a final pass.
- Vite proxies `/api` to Express and `/speech` to the speech service.

## Changed files

| File | Reason |
|---|---|
| `client/src/main.jsx` | Replace `en-US` browser recognition with MediaRecorder + near-live/final Whisper uploads; recording status and errors |
| `client/src/style.css` | Small responsive recording/status styles; existing theme retained |
| `client/vite.config.js` | Proxy speech requests to FastAPI |
| `server/src/index.js` | Optional Atlas/local JSON storage, health endpoint, safe seeding, stricter AI note prompt, approval-only note save |
| `speech/app/main.py` | New FastAPI faster-whisper transcription service |
| `speech/requirements.txt` | Speech dependencies |
| `COLAB_SETUP.py` | Repaired, hardware-aware Colab setup with optional Atlas and Ollama fallback |
| `CarePilot_Colab.ipynb` | One-cell Colab upload + launch notebook |
| `README.md` | Setup, architecture, limitations and usage instructions |

## Testing and limitations

The supplied ZIP contained only ten files and no automated test suite, sample consultation audio, or existing backend/frontend tests. This upgrade can be checked with syntax/build/health tests, but a real Urdu/English recognition benchmark requires actual recorded test samples and a running Whisper model.

Do not interpret successful server startup as proof of Urdu medical terminology accuracy. Accuracy depends on microphone quality, accents, code-switching, background noise, model size and available compute. Mixed Urdu-English speech may be transcribed inconsistently; the doctor must correct the transcript and approve every note.

Browser microphone access requires HTTPS or localhost. The Colab proxy provides the browser-facing HTTPS preview. If permission is denied, allow the microphone in browser site settings and restart recording.

The current near-live approach reprocesses the entire accumulated audio approximately every eight seconds. Long recordings can be slow and resource-intensive. It is a prototype trade-off, not a production streaming architecture.

**Privacy and clinical safety:** This is a prototype. Do not use real patient data without appropriate consent, authentication hardening, access controls, encryption, retention/deletion policies, audit logging, security review and clinical validation. The demo JWT secret and demo credentials are not production-ready. A clinician must review all transcription and AI-generated notes; the software must not autonomously diagnose or prescribe.

## Colab reliability fixes (December 2026)

The Colab launcher now keeps a stable JWT signing secret in `/content/carepilot-jwt-secret` across notebook reruns, stops stale listeners on ports 5000/8001/5173 before starting services, and patches the frontend Axios client to read the current token from localStorage on every request. A transient bootstrap/network failure no longer clears the user's session; only an actual HTTP 401 invalidates the session. The Colab Vite configuration allows proxy hosts and disables HMR WebSockets because Colab's HTTPS proxy may reject Vite's direct WebSocket handshake. Refresh the page after frontend code changes.

**Credential warning:** Never commit MongoDB credentials to GitHub or paste them into public notebooks. If a database password has been exposed in chat, rotate it in MongoDB Atlas and use the replacement only in the private Colab cell / environment.


## Colab fixes in this package

- The launcher securely prompts for the MongoDB Atlas URI at runtime and does not print it.
- Atlas connection failures stop startup; they do not silently create a local JSON database.
- The JWT signing secret is kept in `/content/carepilot-jwt-secret` across reruns in the same Colab runtime. If the runtime is reset, the browser may need a fresh login.
- Vite HMR WebSockets are disabled for the Colab proxy; refresh the preview after frontend code changes.
- Frontend dependencies are pinned and a production `npm run build` script is included.
- A stale/invalid token is cleared on an actual 401 response; transient network errors are logged without deleting the session.


## Google Colab frontend and login stability

The Colab launcher builds the React app and serves the production preview on port
5173 instead of using `vite dev`. This avoids the Vite HMR WebSocket tunnel, which
Colab's HTTPS proxy may reject. Frontend API calls continue to use same-origin
`/api` and `/speech` paths through the preview proxy.

Authenticated API calls send the JWT in `X-CarePilot-Token`. The API accepts that
header as well as standard Bearer authorization, avoiding possible reserved-header
handling by hosted notebook proxies. Close old tabs and open the new frontend link
after rerunning the complete Colab setup cell.


## Google Colab frontend and login stability

The Colab launcher builds the React app and serves the production preview on port
5173 instead of using `vite dev`. This avoids the Vite HMR WebSocket tunnel, which
Colab's HTTPS proxy may reject. Frontend API calls continue to use same-origin
`/api` and `/speech` paths through the preview proxy.

Authenticated API calls send the JWT in `X-CarePilot-Token`. The API accepts that
header as well as standard Bearer authorization, avoiding possible reserved-header
handling by hosted notebook proxies. Close old tabs and open the new frontend link
after rerunning the complete Colab setup cell.
