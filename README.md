# CarePilot AI — doctor-owned clinic platform

CarePilot is designed for an independent doctor or clinic operating inside a larger hospital. A doctor chooses to use CarePilot, creates a separate clinic workspace, and invites their own assistant. The hospital does not need to roll out CarePilot across the entire hospital. Each doctor's patients, appointments, assistants, consultations, reports, follow-ups and revenue are scoped to that doctor's workspace.

## Feature coverage

| Area | Included in this project | Important boundary |
|---|---|---|
| Independent doctor workspace | Doctor self-registration with clinic name, optional hospital affiliation and specialty. Each doctor receives a separate workspace. | Email verification, MFA and production account recovery still need deployment-level setup. |
| Dedicated clinic assistant | A doctor creates assistant accounts. Each assistant is linked to one doctor's `doctorId` and works within that clinic's data. Assistants can handle intake, appointments, lab workflow and follow-ups. | Assistants cannot use doctor voice enrollment/scribing, approve notes, release lab results to the patient portal, manage the team or view revenue. |
| Patient intake and history | Register patients with demographics, contact details, allergies, previous history, current medications and communication consent. | Staff must verify data entered at intake. |
| Patient portal | Intake can create a patient login. Patients can see their own appointments, released reports, doctor-approved notes and follow-ups. | Portal accounts require a unique email and an initial password to be provided at intake. |
| AI Medical Scribe | Patient consent, doctor voice enrollment, microphone waveform, eight-second finalized audio clips, mixed Urdu-English recognition with per-clip language detection, Roman Urdu rendering for Urdu-script clauses and English terms preserved, speaker estimates, editable transcript, symptoms, doctor-spoken measurements, note draft and doctor approval. Original Urdu recognition remains available for comparison. | Speaker recognition is probabilistic. Verify all transcript, speaker and measurement fields. Pakistani Urdu-English code-switch recognition and Roman Urdu transliteration must be tested with real consented speakers; standard Whisper may miss switches within short clips, and names, medicines and numbers can still be misheard. The optional Urdu Sukhan model is access-gated and non-commercial only (CC BY-NC 4.0); review its licence before using it. |
| Live clinical prompts | Rule-based symptom prompts refresh after finalized audio clips. Periodic Ollama enhancement can add grounded suggestions when patient speech is identified. Potential investigations are shown as considerations, never orders. | The prompts are not a diagnosis or substitute for examination. A doctor must review them. |
| Patient history summary | Clinical Assistant sends the selected patient ID and summarizes the actual stored appointments, allergies, notes, medicines and lab records. A local structured summary is returned if Ollama is unavailable. | It only knows information entered or imported into that patient's record. |
| AI progress feedback | Shared progress indicators show when history, test suggestions, note drafting, demand planning and image understanding are running. | Progress indicates a request is active, not that its output is clinically correct. |
| Prescription / report image understanding | Staff and patient portal can submit JPG, PNG or WEBP images (up to 6 MB). Qwen2.5-VL extracts readable prescription fields, lab values, referrals and document text; uncertain handwriting is flagged. Extracted fields are saved in a doctor-review inbox. | The uploaded image is processed in memory and not retained. The model must not be trusted for medicine names, strengths, dose, route or lab results without a doctor comparing the original. Image analysis requires Ollama 0.7+ and `qwen2.5vl:3b`. |
| Appointment scheduling | Create and update appointments; prevent a doctor from double-booking the same date/time. | Full calendar sync, rooms, durations, holidays and multi-resource scheduling are future integrations. |
| Predictive demand outlook | Uses the clinic's recent appointment pattern and optional Open-Meteo weather forecast to estimate next-day demand and surface cold-weather signals. | This is a planning estimate, not a validated epidemiological or operational prediction. |
| Lab/resource coordination | Create local investigation requests, set priority, track processing and enter report results. Released reports appear in the patient portal. | Real hospital LIS/RIS/HIS connection is not included. It requires the hospital's approved APIs, credentials and test catalogue. A local request is not a hospital order. |
| Revenue and analytics | Record consultation payments, total revenue, paid visits, average fee, month comparisons and ask natural-language revenue questions based on recorded transactions. | The figures are only as complete as the transactions entered. Verify financial records before relying on AI explanations. |
| Due-date follow-ups | Schedule due-date reminders and manually send through WhatsApp Cloud API, Twilio SMS or SMTP when configured and the patient has opted in. | Automatic dispatch is disabled by default. Provider credentials, message templates, opt-in/opt-out handling and local messaging compliance must be configured and tested. |

## Important clinical workflow

1. A clinic assistant registers the patient and records relevant history, allergies and contact preferences.
2. The doctor opens the patient's record and reviews the available history summary.
3. Before recording, the patient provides consent. Raw audio is temporarily processed by the private speech service; voice enrollment stores a private speaker embedding for matching.
4. During the consultation, CarePilot transcribes finalized clips, displays the waveform and updates clinical prompts. Speaker labels remain estimates.
5. When recording stops, CarePilot asks the doctor to review the transcript, symptoms and measurements. Possible clinical actions and investigations remain suggestions only.
6. The doctor corrects the record, reviews the AI-generated note and explicitly approves it before the note is saved.
7. Any lab request is tracked locally until an external hospital integration is configured. A result can be released to the patient's portal by clinic staff.

## GitHub + Google Colab

The included notebook preserves the existing GitHub workflow:

`https://github.com/tftayyab/Clinic-Management-System.git`

Open `CarePilot_GitHub_Colab.ipynb` and run its setup cell. It clones the repository into `/content/carepilot-source`, applies the included versioned CarePilot source payload to that checkout, installs dependencies, starts Express and FastAPI, builds React and serves the production preview on port 4173. No ZIP upload prompt is used by the notebook.

The package also includes `COLAB_SETUP.py` and `CarePilot_GitHub_Colab_Setup.py`. The launcher pulls both the text model (`qwen2.5:3b` by default) and the image/document model (`qwen2.5vl:3b` by default); image analysis requires Ollama 0.7.0 or later. For improved Urdu-English code-switch recognition, an optional model is available: add the Colab secrets `HF_TOKEN` (an approved Hugging Face token) and `CAREPILOT_ASR_MODEL` with value `urdu-sukhan` (enable notebook access to both secrets). The notebook reads these optional secrets without displaying their values; the Hugging Face token is passed only to the speech worker and is not passed to Express, Ollama or the browser. This loads `Loudness-ai/urdu-sukhan-asr-v1` after its authors approve access. The model and its code are licensed CC BY-NC 4.0 (non-commercial use only), so do not enable it for a commercial clinic deployment unless the model authors grant a separate licence. If not enabled, CarePilot uses the default faster-whisper model and best-effort language autodetection; review mixed-language speech carefully. The notebook/launcher updates the cloned working tree at runtime; it does not push commits to the GitHub repository. To persist the changes in GitHub itself, the updated source files must be committed and pushed by a repository maintainer.

Local demo mode is the default and seeds 18 fictional patient profiles, 54 appointments, 18 sample payments, eight lab requests/reports, ten sample notes, five follow-ups and three sample document-review records. Demo records are marked as fictional and are not real medical information. The data is stored in `/content/carepilot-source/server/data/carepilot-local.json`; this local file is not durable across a full Colab runtime reset. Use MongoDB Atlas for records that must persist across runtime resets. `MONGODB_URI` can be configured privately. The launcher creates separate local runtime secrets for JWT and internal speech-service authentication.

## Demo accounts

- Doctor: `doctor@carepilot.demo` / `CarePilot123!`
- Assistant: `assistant@carepilot.demo` / `CarePilot123!`
- Patient portal: `patient@carepilot.demo` / `CarePilot123!` (Ali Raza demo profile)

A new doctor can also select **Create your independent clinic workspace** on the login screen. After creating a workspace, that doctor can add their own assistants from **Team & Assistants**. Change demo credentials and add email verification/MFA before production use.

## Optional messaging configuration

The server accepts these optional environment variables. Keep them out of GitHub and the browser bundle:

- WhatsApp Cloud API: `WHATSAPP_CLOUD_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`
- Twilio SMS: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`
- SMTP email: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
- Automatic reminders: `AUTO_FOLLOWUP_ENABLED=true` (default is false)
- MongoDB Atlas: `MONGODB_URI`

The launcher inherits private environment variables from the Colab runtime. `OLLAMA_VISION_MODEL` can override the vision model tag. Enable automatic messaging only after provider setup, message template review, patient opt-in/opt-out handling and a controlled end-to-end delivery test.

## Work still required before production

1. Integrate with each hospital's approved LIS/RIS/HIS interface and confirm the test catalogue, patient matching, order lifecycle and result release rules.
2. Configure and test WhatsApp/SMS/email providers, message templates, consent, opt-out, delivery status and retry behaviour.
3. Add production identity controls: email verification, password reset, MFA, rate limiting, session/device management and audit trails.
4. Add encryption and access controls appropriate for clinical records, plus backup/retention/deletion policies and a security review.
5. Configure each clinic's location, schedule, appointment durations, holidays, capacity and service catalogue.
6. Validate mixed Urdu-English recognition and Roman Urdu transliteration with representative consenting speakers, especially names, medicine names and numbers. Standard Whisper chooses a dominant language for each finalized clip and may miss language switches inside a clip; do not describe this as word-level language detection.
7. Validate Qwen2.5-VL image extraction against real, consented prescription and lab-report examples; handwriting and medication details require doctor comparison with the original.
7. Conduct clinical safety, privacy, usability and regulatory review before storing real patient information.

AI outputs are documentation and workflow assistance only. They are not diagnoses, prescriptions or automatic medical orders. The doctor is responsible for every clinical decision and final approved note.
