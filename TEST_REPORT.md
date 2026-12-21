# CarePilot AI — Hotfix Test Report

**Run date:** 21 December 2026

## Changes specifically addressing the reported Colab errors

- The Colab launcher now uses Vite production preview on port **4173**; port
  **5173** is no longer used for the app entry point. It first terminates stale
  listeners on 5000, 8001, 5173 and 4173.
- The launcher selects the directory containing the launcher itself before
  falling back to old `/content` extractions, avoiding accidental execution of
  a stale project copy.
- Express and FastAPI now receive separate, explicitly populated environment
  dictionaries. `SPEECH_INTERNAL_TOKEN` is passed directly to both services.
  MongoDB/JWT/speech secrets are stripped from the frontend preview environment.
- Both backend health endpoints report only a boolean indicating whether the
  private token is configured; the token itself is never returned.
- Startup performs a direct FastAPI token check and an authenticated
  Express-to-FastAPI speech-status request using a doctor JWT. The launcher
  refuses to display the frontend if either check fails.
- Frontend speech requests now use the same `/api` proxy as all other API
  traffic, avoiding a separate `/speech` rewrite path.

## Passed in this environment

| Check | Result | What it confirms |
|---|---|---|
| Python compile: `COLAB_SETUP.py`, `speech/app/main.py` | Passed | Launcher and speech service syntax. |
| Node parse: `server/src/index.js`, `server/src/consultation.js` | Passed | Express and consultation JavaScript syntax. |
| Node unit tests: `server/test/consultation.test.js` | Passed if command output reports 5/5 | Clinical suggestion/measurement unit tests. |
| Frontend request-path audit | Passed | All speech requests use `/api/speech/...`; no old `/speech/api/...` references remain. |
| Launcher configuration audit | Passed | Preview port 4173, stale port cleanup, direct-token health checks, and authenticated proxy self-test are present. |
| Speech health/auth unit probe with a stub Whisper module | Passed | The speech health response reports token configuration without exposing the token, and the internal auth dependency accepts the configured value. |
| ZIP integrity | Passed | The delivered archive can be listed and extracted without CRC errors. |

## Not verified — requires the user's live Colab session

- The updated project has not been run inside the user's Colab runtime. A real
  launch must still install dependencies, connect to Atlas, load faster-whisper
  and SpeechBrain weights, and start the three services.
- The browser microphone permission, MediaRecorder audio capture, actual audio
  uploads through Colab's HTTPS proxy, and real transcription require the
  target browser/microphone and a live Colab session.
- ECAPA-TDNN voice enrollment is only available when the SpeechBrain model
  weights successfully load. If not, the app reports voice matching as
  unavailable rather than inventing speaker identities; transcription itself
  should still operate once the speech token and Whisper service checks pass.
- MongoDB Atlas, Ollama, the AI note generation workflow, and the complete
  doctor review/save flow still require the user's credentials and live runtime.

## Expected launch behaviour

The current notebook should print a frontend URL whose hostname begins with
`4173-...prod.r.colab.dev`. The user should open that link, not an older
`5173-...` tab. A current production preview must not request `/@vite/client`
or attempt a Vite HMR WebSocket. The launcher will stop before showing the UI
if either backend reports that `SPEECH_INTERNAL_TOKEN` is absent or if the
authenticated speech-status proxy request fails.

## Clinical safety

This remains a clinical documentation prototype, not a certified medical device
or a clinically validated biometric identity system. Doctor review and approval
are required for transcripts, speaker attribution, measurements, suggestions,
and generated notes.
