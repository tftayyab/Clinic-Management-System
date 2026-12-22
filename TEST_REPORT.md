# CarePilot AI — Verification Report (Clinic Platform vNext)

## Passed in this environment

- 19 Node backend unit tests pass (`node --test server/test/*.test.js`).
- 5 speech-mode configuration tests pass (`python -m unittest discover -s speech/test -v`).
- Python syntax compilation passes for the FastAPI service, transcription-mode helper, and Colab launcher.
- React JSX parser validation passes using TypeScript's React JSX parser (0 diagnostics).
- Express syntax check passes (`node --check server/src/index.js`).
- The versioned GitHub overlay writes all 25 release files on a clean test checkout and writes 0 files on its second run (idempotency check).
- The launcher source checks confirm the Atlas-only setup, separate Urdu/English and auto modes, mixed-mode configuration, Roman Urdu pass, image analysis, patient proof upload, doctor setup, assistant stats, Copilot, and Scribe review workflow.
- Notebook JSON validation and launcher-cell synchronization pass.
- ZIP integrity verification passes.

## Important checks that could not be completed here

- `npm install` did not finish within the available environment time limit, so the full Vite production build was not verified in this run.
- No live Google Colab runtime, MongoDB Atlas credentials, live microphone, Ollama models, or T4 GPU are available here. The Colab launcher runs service health, authenticated proxy, and synthetic audio decoder checks when executed in Colab; those runtime checks were not run in this environment.
- Speech quality on Pakistani Urdu-English mixed speech must be tested with representative microphone recordings. The stable default detects one language per finalized six-second clip. The optional mixed mode enables faster-whisper multilingual decoding within model chunks but is experimental and cannot guarantee word-level code-switch recognition.
- Roman Urdu conversion depends on the configured Ollama text model; when unavailable, the original Urdu-script text is retained for manual review rather than silently discarded.
- The gated Urdu Sukhan model is optional only. Its repository/model card states CC BY-NC 4.0 and manual approval; it is not enabled by default for commercial use.
- WhatsApp, SMS, and hospital LIS/RIS/HIS integrations need real provider credentials/API documentation and successful sandbox tests.

## Security and clinical notes

- MongoDB Atlas is mandatory in the included Colab launcher; local JSON fallback is disabled.
- Doctor integration settings are encrypted using `CAREPILOT_SETTINGS_KEY`; retain the same key across launches.
- No live patient data was used in tests. Seeded examples are fictional demonstration records.
- AI output remains advisory/draft until reviewed by the doctor. It does not diagnose, prescribe, or automatically place test orders.
- This prototype has not undergone formal clinical safety, penetration, or regulatory compliance assessment. Do not deploy for real patient care until independently reviewed and approved for the relevant jurisdiction.
