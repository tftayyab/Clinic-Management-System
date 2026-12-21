# CarePilot AI — AI workflow, mixed speech and image upgrade test report

Release: `carepilot-clinic-ai-upgrade-2026-12-21-r4`

## Passed locally

- Express/API JavaScript syntax checks: passed.
- Clinical AI helpers and workspace helpers JavaScript syntax checks: passed.
- `node --test server/test/*.test.js`: **19 passed, 0 failed**.
- Python syntax compilation for `speech/app/main.py` and `COLAB_SETUP.py`: passed.
- React JSX transpilation with the installed TypeScript JSX parser: **0 syntax diagnostics**.
- GitHub source overlay: **23 release files applied on a clean mock checkout; second run applied 0 files** (idempotency check).
- The setup notebook code cell was synchronized byte-for-byte with `COLAB_SETUP.py`.
- Mixed speech defaults to `mixed`; Urdu-script transcript portions are converted to Roman Urdu while English text remains English. Original recognition is retained for review.
- Optional Urdu-English code-switch ASR selection requires an approved Hugging Face token and explicit model selection. It is not enabled by default.
- Colab setup pulls both Ollama models: text `qwen2.5:3b` and vision `qwen2.5vl:3b`.
- Fictional demo data inventory: **18 patients, 54 appointments, 18 payments, 8 lab records, 10 notes, 5 follow-ups and 3 document-review records**.
- AI progress indicators are present for clinical assistant tasks, note generation, speech clip upload/transcription/transliteration, voice enrollment, image analysis, revenue analysis and demand forecast.

## Not run in this environment

- Full `npm install` and Vite production build: package installation was previously blocked by registry/network timeouts in this environment. Re-run in Colab; the launcher builds the frontend and stops if it fails.
- Live Ollama summarization and investigation suggestion requests.
- Live Qwen2.5-VL prescription/lab image extraction with a real uploaded image.
- Real microphone mixed Urdu-English evaluation and end-to-end Roman Urdu conversion in Colab.
- Optional `Loudness-ai/urdu-sukhan-asr-v1` model download/inference; Hugging Face access is approved manually and the weights/code are CC BY-NC 4.0 (non-commercial only). This is not automatically enabled. The Hugging Face token is isolated to the speech worker; it is not passed to Express, Ollama or the browser.
- Real hospital LIS/RIS/HIS, WhatsApp/SMS/email and MongoDB Atlas integrations.

## Important behavior and limitations

- Standard faster-whisper mixed mode autodetects a dominant language for each finalized clip; it does not guarantee word-level language switching. The UI and documentation do not claim per-word/per-segment language detection.
- For stronger Urdu-English code-switch preservation, the launcher supports the optional Urdu Sukhan model after access approval and licence review. Its authors report lower word-error rate on their Urdu-then-English sample clips than the base Whisper large-v3-turbo model, but the tests are limited, names remain a known weakness, and spontaneous Pakistani phone conversations have not been fully validated.
- The optional Urdu Sukhan model is CC BY-NC 4.0 and access-gated. Do not use it commercially unless the model authors grant a separate licence. In Colab, enable notebook access to the secrets `HF_TOKEN` and `CAREPILOT_ASR_MODEL=urdu-sukhan` after access approval.
- Urdu-script recognition is converted to Roman Urdu with the configured Qwen text model. If conversion fails, the original Urdu script is preserved for review; the application does not silently guess.
- Prescription and lab images are processed in memory. Raw image bytes are not retained; extracted fields are saved to the doctor-review inbox. Verify medicine names, strengths, doses and report values against the original image.
- AI investigation prompts are suggestions only. They are not diagnoses, prescriptions or medical orders.
- Demo patients, appointments, transactions, notes, lab records, follow-ups and document entries are fictional.

## Run instructions

Open `CarePilot_GitHub_Colab.ipynb` and run its setup cell. It preserves `https://github.com/tftayyab/Clinic-Management-System.git`, overlays this release on the cloned GitHub checkout, installs speech dependencies, pulls both Ollama models, starts the services, builds React and serves the production frontend on port 4173. No ZIP upload prompt is used.
