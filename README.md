# CarePilot AI — existing clinic app with voice-based consultation

This package upgrades the supplied CarePilot AI React/Vite, Express, MongoDB,
FastAPI, faster-whisper and Ollama project. The existing dashboard, Patients,
Appointments, Clinical Assistant, Lab & Reports, Follow-ups and Analytics pages
remain in place. AI Scribe is extended inside its existing page rather than
replacing the application.

## What's included

### Recording and transcription fixes

- The Colab launcher runs `npm run build` and then `vite preview` on port 4173.
  It does not expose `vite dev` or a Vite HMR WebSocket.
- The frontend sends speech requests through Express at `/api/speech/*`. Express
  applies the existing JWT authentication guard and adds a private internal
  service token before forwarding the request to FastAPI. That token is not
  bundled into browser JavaScript and no direct speech-service link is shown.
- The browser records independent eight-second MediaRecorder clips. Each clip
  is stopped and finalized before upload, then clips are transcribed in a single
  sequential queue and timestamped into one chronological transcript. Stop waits
  for the final clip and the complete queue; a failed clip is retained in memory
  for an explicit retry rather than silently omitted from the clinical note.
- FFmpeg converts supported browser audio (WebM/Opus, WAV, MP3, M4A, MP4, OGG,
  AAC, FLAC and other practical FFmpeg formats) into mono 16 kHz PCM WAV.
- Empty, too-short, oversized, excessively long, incomplete, corrupt and
  unsupported audio is rejected with a useful HTTP response. Temporary source
  and normalized audio files are removed after processing.
- Whisper continues automatic language detection; Urdu, English and mixed
  language audio are not forced into English during transcription.

### Doctor voice enrollment and speaker labels

- AI Scribe includes an explicit doctor voice-enrollment step. It records about
  10 seconds of the doctor's speech and creates an ECAPA-TDNN speaker embedding
  using SpeechBrain (`speechbrain/spkrec-ecapa-voxceleb`).
- Each authenticated doctor has a separate, identity-hashed embedding file under
  `/content/carepilot-private` in Colab. It is not returned by an endpoint or
  stored in MongoDB. It survives
  service restarts within the same runtime, but a Colab runtime reset clears it
  and the doctor must enroll again.
- Whisper speech segments are compared against the enrolled doctor embedding.
  Labels are `Doctor`, `Patient / other`, or `Uncertain`. Short segments,
  unavailable models, missing enrollment and borderline matches are labelled
  `Uncertain`; the app does not alternate speakers or guess from sentence
  meaning.
- A doctor can edit each segment and correct its speaker label.
- Voice matching is an approximate speaker-recognition aid, not biometric
  authentication and not a clinically validated diarization system. The
  similarity thresholds are provisional and should be validated using the
  clinic's microphones, speakers and acoustic conditions before any real use.
  If SpeechBrain cannot load, transcription remains available but labels are
  reported as `Uncertain`.

### Live consultation review

- AI Scribe uses the existing patient database for patient selection.
- Patient consent must be confirmed before consultation recording can start.
  The UI explains that audio is sent to the application's speech service and
  temporary audio is deleted after processing.
- Transcription is near-live: each finalized clip is uploaded approximately
  every eight seconds and appended to the chronological transcript. It is not
  word-by-word streaming; each clip must finish Whisper inference before the UI
  refreshes. A failed clip must be retried before note generation can proceed.
- Stop Recording finalizes the complete audio, updates the transcript and
  speaker segments, refreshes the clinical checklist and measurements, and
  requests an English clinical note from the existing Ollama workflow.
- The transcript, segment text, speaker labels, measurements and generated note
  can be reviewed/edited. Saving is still an explicit doctor approval action.

### Clinical checklist and measurements

- Patient speech can produce conservative clinical-assessment suggestions,
  including temperature measurement for fever, respiratory assessment for
  breathing difficulty and headache assessment for headache statements.
- The existing Ollama model can add suggestions. Each AI suggestion must include
  an exact phrase from the patient's transcript; suggestions are deduplicated
  and unsafe diagnosis/prescription/order wording is filtered.
- If Ollama is unavailable, the built-in conservative rule set remains active.
- Each action shows the patient statement that triggered it. The doctor can
  mark it completed or dismiss it.
- Doctor speech may create a *completion candidate*, but the app never marks an
  action completed automatically. The doctor must press **Confirm completed**.
- Temperature, blood pressure, pulse and oxygen saturation are extracted only
  from segments labelled Doctor. The source transcript segment is retained.
  Missing units or unusual values are flagged for doctor verification; values
  are editable and are not invented when absent.

## Google Colab setup

1. Open `CarePilot_Colab.ipynb` in Google Colab.
2. Choose **Runtime → Change runtime type**. A GPU is recommended but not
   mandatory.
3. Run the setup cell and upload the complete CarePilot ZIP when prompted.
4. Paste your MongoDB Atlas connection string into the hidden prompt. The URI is
   not printed and is written only to `server/.env` in the Colab runtime.
5. The launcher installs FFmpeg, Node.js if required, the existing Node/Python
   dependencies, Ollama and the configured model. SpeechBrain is installed
   without dependency resolution so the preinstalled PyTorch/torchaudio/CUDA
   stack is not unnecessarily downgraded or replaced.
6. The launcher starts Express and FastAPI, verifies that both received the
   private speech token, tests the authenticated Express-to-FastAPI speech path,
   builds React and starts **Vite Preview on port 4173**. It will stop instead
   of displaying the app if speech-token routing is broken. Open the current
   **CarePilot AI** link it prints.
7. Sign in with the existing demo account: `doctor@carepilot.demo` /
   `CarePilot123!` (replace demo authentication before production use).
8. Open **AI Scribe**, consent to voice embedding creation and select **Enroll my
   voice (10 sec)**. Speak naturally in a quiet room until enrollment finishes.
9. Select a patient. Confirm that patient consent has been obtained, then choose
   **Start Recording**. Use **Stop Recording** to finalize and generate the draft.
10. Correct the transcript and speaker labels, verify measurements, review or
    dismiss checklist suggestions, edit the note, then choose **Approve & save
    note**. No unverified draft is silently saved.

The Python launcher is also available as `COLAB_SETUP.py`. It prompts for the
Atlas URI using hidden input if `MONGODB_URI` is not already configured.

### Colab services and private files

- Frontend production preview: port 4173. Port 5173 is reserved for intentional local Vite development and is not used by the Colab launcher.
- Authenticated Express API: port 5000, bound to localhost only.
- Private FastAPI speech service: port 8001, bound to localhost only; no public speech-service link is created.
- Ollama: port 11434.
- Logs: `/content/carepilot-api.log`, `/content/carepilot-speech.log`,
  `/content/carepilot-web.log`, `/content/carepilot-ollama.log`.
- Private per-doctor voice embeddings: `/content/carepilot-private/doctor-<identity-hash>-voice-embedding.npy`.
- Private model cache: `/content/carepilot-models/ecapa`.
- JWT and speech internal service secrets: `/content/carepilot-jwt-secret` and
  `/content/carepilot-speech-token`.

The secrets and voice embedding are local to the Colab runtime. Downloading or
sharing the project ZIP does not include them. A full Colab runtime reset clears
these files. The doctor will need to enroll their voice again after a reset.

### Hardware selection

The launcher checks both GPU memory and whether the installed CTranslate2
package can see a CUDA device. It uses `large-v3-turbo` with 24 GiB or more,
`small` with 7–24 GiB, and `base` on CPU when CUDA is unavailable or the GPU is
smaller. The requirements select CTranslate2 4.6+ for Colab's Python 3.13
runtime; PyTorch and torchaudio are not reinstalled or downgraded.

Override `WHISPER_MODEL`, `WHISPER_DEVICE`, `WHISPER_COMPUTE_TYPE` and
`OLLAMA_MODEL` in the private Colab environment before running the launcher.


### Recovering from an older Colab session

If you previously ran a Vite development server, use **Runtime → Restart
session** in Colab, then open the `CarePilot_Colab.ipynb` included in this updated
ZIP and run its setup cell. Use only the new **4173 production preview** link. The
launcher kills stale listeners on 5173/4173/5000/8001 and refuses to display the
frontend unless both backend processes report that the shared private token is
configured and the authenticated Express-to-FastAPI speech-status request
succeeds. If setup stops, inspect `/content/carepilot-api.log` and
`/content/carepilot-speech.log`; it will no longer present a broken voice UI as
a successful launch.

## Running locally

Install Node.js 20+, Python 3.10+ (3.11 is recommended for the widest package
compatibility), FFmpeg/FFprobe, MongoDB or Atlas access, and Ollama.

### 1. Speech service

```bash
cd speech
python -m venv .venv
# Linux/macOS:
source .venv/bin/activate
# Windows PowerShell:
# .venv\Scripts\Activate.ps1
pip install -r requirements.txt
pip install --no-deps -r voice-requirements.txt

# Use the same token configured in server/.env.
export SPEECH_INTERNAL_TOKEN='a-private-random-token-at-least-32-characters'
export VOICE_STORE_DIR="$HOME/.carepilot-ai-private"
WHISPER_MODEL=small WHISPER_DEVICE=cpu WHISPER_COMPUTE_TYPE=int8 \
  uvicorn app.main:app --host 127.0.0.1 --port 8001
```

If SpeechBrain's import fails because a compatible non-Torch dependency is
missing, install that dependency separately. Do not replace a working CUDA
PyTorch/torchaudio stack just to enable speaker matching. The service reports
voice recognition as unavailable and retains transcription if the ECAPA model
cannot be loaded.

### 2. Ollama

```bash
ollama serve
ollama pull qwen2.5:3b
```

### 3. Express backend

Create `server/.env` from `.env.example` and set a private JWT secret (at least
32 characters), MongoDB URI, Ollama settings and the same
`SPEECH_INTERNAL_TOKEN` used by FastAPI. Then:

```bash
cd server
npm install
npm start
```

For standalone local development, the existing app still supports local JSON
storage when `MONGODB_URI` is omitted. The Colab launcher requires Atlas and
checks `db: atlas` before displaying the frontend link. Existing Atlas records
are not overwritten; demo records are seeded only when the demo doctor's
record collection is empty.

### 4. React frontend

```bash
cd client
npm install
npm run build
npm run preview -- --host 0.0.0.0 --port 4173
```

The production preview proxies `/api` to Express. Speech requests use
`/api/speech/...` and pass through the same authenticated Express proxy.
`npm run dev` remains available for intentional local development, but the
Colab launcher never starts it.

## API additions

- `GET /api/health` — Express/database status plus a boolean speech-token configuration check (never returns the token).
- `POST /api/consultation/analyze` — authenticated extraction of checklist
  suggestions, doctor-spoken measurements and possible completion candidates.
- `GET /api/speech/api/voice/status` through the authenticated Express proxy.
- `POST /api/speech/api/voice/enroll` through the authenticated Express proxy.
- `POST /api/speech/api/transcribe` through the authenticated Express proxy.
- `GET /api/health` on FastAPI port 8001 — speech model health; only check it
  from the local runtime, not by sharing the service port.

## Files changed

| File | Change |
|---|---|
| `client/src/main.jsx` | Existing AI Scribe upgraded with doctor voice enrollment, consent, patient selection, near-live transcription, segment label correction, consultation finalization, action checklist, measurements, editable notes and explicit approval. Stale drafts are invalidated after clinical edits. Other app pages retained. |
| `client/src/style.css` | Added responsive styles for enrollment and consultation-review controls; retained the existing theme. |
| `client/vite.config.js` | Shared `/api` proxy to Express; Vite development HMR disabled as a safeguard; Colab production preview configured for 4173. |
| `server/src/index.js` | Added JWT-protected streaming proxy to the private speech service and a consultation analysis endpoint; forwards no browser JWT/cookies to FastAPI and binds the API to localhost. Existing patient/database/auth routes remain. |
| `server/src/consultation.js` | Added grounded action suggestions, doctor-spoken measurement extraction, completion-candidate logic and safe Ollama suggestion merging. |
| `server/test/consultation.test.js` | Added unit tests for suggestions, measurement attribution, review flags and safe AI suggestion merging. |
| `server/package.json` | Added `npm test`. |
| `server/.env.example` | Added speech proxy port and private service-token settings. |
| `speech/app/main.py` | Added FFmpeg normalization, validation, structured transcript segments, optional ECAPA speaker matching, private embedding enrollment and clear errors. |
| `speech/requirements.txt` | Added SoundFile and a CTranslate2 4.6+ floor for Python 3.13 compatibility; does not pin or replace PyTorch. |
| `speech/voice-requirements.txt` | Isolated optional SpeechBrain dependency for no-deps installation. |
| `speech/README.md` | Documented endpoints, security, runtime persistence and speaker-matching limitations. |
| `COLAB_SETUP.py` | Reworked hidden Atlas prompt, explicit isolated backend environments, stale port cleanup, direct token and authenticated proxy self-checks, React production build and preview on 4173; only the frontend gets a public Colab link. |
| `CarePilot_Colab.ipynb` | Updated notebook to upload the ZIP and run the new launcher. |
| `README.md` | Updated exact Colab/local setup instructions, privacy notes, limitations, changed files and test status. |

## Test results

### Passed in this working environment

- `node --check server/src/index.js` and `node --check server/src/consultation.js`.
- `node --test server/test/consultation.test.js` — 5 tests passed.
- `python -m py_compile COLAB_SETUP.py`.
- SpeechBrain ECAPA Python import check passed in the working environment.
- Python speech-service integration checks using generated WAV and WebM/Opus
  samples with a stub Whisper backend — FFmpeg conversion to mono 16 kHz WAV,
  structured segments, per-doctor voice-status isolation, enrollment route and
  Doctor/Uncertain label paths, plus empty/corrupt-audio errors.
- `python -m py_compile speech/app/main.py` and JSON validation for the Colab
  notebook and both package manifests.
- Hotfix probe verified FastAPI reports only whether the internal token is set,
  accepts the configured token, rejects a wrong token, and never returns the
  token in its health response.
- Static launcher audit verified preview port 4173, stale listener cleanup,
  separate Express/FastAPI environments, and the authenticated speech-proxy
  startup check.
- TypeScript parser validation of the React JSX and Vite config syntax, including the final recorder-stop and review-state edits.

### Not verified here; requires the target runtime or external services

- The React/Vite production build and browser render could not be run because
  `npm install` could not reach `registry.npmjs.org` in this execution
  environment (DNS `EAI_AGAIN`). The Colab launcher runs the build and stops if
  it fails; it does not claim a successful build in advance.
- Actual `faster-whisper` model load and real model-generated transcription
  are not verified here: the package/model weights could not be downloaded in
  this network-restricted environment. The speech-route test used a stub model
  to validate audio transport, conversion and response handling only.
- ECAPA model download/load and real doctor-versus-patient matching require
  internet access to the model host and actual microphone samples. The route
  test used a deterministic stub embedding encoder; the pretrained model and
  similarity thresholds are not calibrated or clinically validated.
- MongoDB Atlas connectivity, authentication against your actual database,
  Ollama model downloads, browser microphone permission, HTTPS Colab proxy
  audio uploads, and a complete end-to-end clinical consultation require your
  Colab session and credentials.

## Privacy and clinical safety

This remains a prototype and is not certified for clinical use. Do not use real
patient data without an appropriate privacy/security review, consent process,
access controls, encryption, retention/deletion policies, audit logging and
clinical validation. The demo credentials and seeded demo users are not
production-ready. Voice matching is an estimate, not identity authentication.
All speaker labels, transcript wording, measurements, checklist suggestions and
AI-generated notes require doctor review. The application must not be used to
autonomously diagnose, prescribe or place medical orders.
