# CarePilot AI — Clinic Management + AI Copilot

This release keeps the existing React/Vite frontend, Express API, FastAPI speech service, MongoDB Atlas records, Ollama text/vision models, and GitHub-based Google Colab startup workflow.

## Run in Google Colab

1. Open `CarePilot_GitHub_Colab.ipynb` and run its single setup cell.
2. The launcher clones `https://github.com/tftayyab/Clinic-Management-System.git` and applies the versioned CarePilot overlay to `/content/carepilot-source`.
3. Provide a MongoDB Atlas connection string through Colab Secrets (`MONGODB_URI`) or the launcher's hidden prompt. Atlas is mandatory in this setup; local JSON fallback is disabled.
4. Provide a stable `CAREPILOT_SETTINGS_KEY` (at least 32 characters) through Colab Secrets or the hidden prompt. Keep it stable so encrypted WhatsApp/SMS/hospital API settings remain readable on later runs.
5. The launcher installs FFmpeg, Python/Node dependencies, checks CUDA/cuBLAS/cuDNN, installs the selected Whisper and Ollama models, runs the authenticated speech checks, builds React, and starts Vite Preview on port 4173. It does not expose the Vite development server or HMR.

Never paste credentials into source files or share the Colab output containing private values. WhatsApp, SMS, and hospital integrations are configured in Doctor Setup and encrypted in MongoDB. Actual delivery/connectivity requires valid provider or hospital credentials and endpoint access.

## Main workspaces

- Dashboard: clinic-level activity and summary statistics.
- Patients and Appointments: intake, patient records, and conflict-checked scheduling.
- AI Scribe: consented recording, live waveform, finalized clip status, editable transcript, speaker correction, clinical review, measurements, and doctor-approved notes. Continue resumes the same consultation after confirming patient consent again.
- Clinical Assistant: selected-patient history summary, possible investigation suggestions, clinical image analysis, and document-review inbox.
- Labs & Reports: requests, statuses, result editing/release workflow.
- Follow-ups: due dates and configured messaging channels.
- Payments: separate payment entry, transaction list, and patient-submitted proof review.
- Demand Outlook: doctor profile, child-specialist default, services/age focus, working days, appointment capacity, historical activity, and optional weather inputs.
- Analytics: clinic activity and financial performance without a payment-entry form. Payment creation and proof review stay in Payments.
- Team & Assistants: assistant profiles and activity statistics.
- Doctor Setup: specialty/clinic details, voice enrollment, encrypted WhatsApp/SMS and hospital API settings.
- AI Copilot: clinic-scoped operational Q&A. Assistant accounts do not receive revenue context.
- Patient Portal: separate overview, appointments, reports, documents, payments and profile pages; patient payment proof uploads are reviewed by the clinic.

## Speech language modes

The default Scribe mode is **Automatic detection per clip**. Each finalized six-second browser clip independently detects Urdu or English; this is the most stable option when a consultation alternates between Urdu and English phrases or sentences. **Urdu only** and **English only** modes force their selected language.

An optional **Mixed Urdu + English within a clip** mode enables faster-whisper multilingual decoding with short VAD/model windows for code-switching inside one clip. Treat this as experimental: it requests language selection across model chunks, not perfect word-by-word language diarization. Rapid switching, background noise, regional pronunciation, names, and medicine spellings still require doctor correction.

Urdu-script output is transliterated to Roman Urdu when the Ollama text model is available; English words are retained. If transliteration is unavailable, the original Urdu recognition remains available for manual review. The app does not silently discard it.

The optional Urdu Sukhan model is access-gated and CC BY-NC 4.0 non-commercial only; do not use it in a commercial clinic deployment without a separate licence from its authors.

## Demo data

The demo doctor workspace receives fictional patient, appointment, payment, lab, note, follow-up, and document records when the versioned seed marker is absent. Every seeded record is labelled as demo data. Do not use it as real clinical evidence. Existing clinic records are not overwritten by the seed process.

## Safety and operational limits

- AI suggestions are advisory and not diagnoses, prescriptions, or automatic test orders.
- A clinician must review transcripts, speaker attribution, measurements, extracted prescription/report fields, and generated notes before use.
- Medical image extraction never treats handwriting as verified; unclear fields are flagged.
- Patient uploads and report access are scoped to the patient's assigned clinic/patient ID. Lab result release and clinical note approval are doctor-controlled.
- WhatsApp/SMS delivery requires patient communication consent and valid provider credentials. Hospital API settings are stored but require an actual hospital API specification, credentials, and integration mapping to exchange data.
- This prototype has not undergone a formal clinical safety, penetration, or regulatory compliance assessment. Do not deploy it for real patient care until it has been independently reviewed and approved for the relevant jurisdiction.
