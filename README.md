# CarePilot AI — doctor-owned clinic platform

CarePilot is designed for an independent doctor or clinic operating inside a larger hospital. A doctor chooses to use CarePilot, creates a separate clinic workspace, and invites their own assistant. The hospital does not need to roll out CarePilot across the entire hospital. Each doctor's patients, appointments, assistants, consultations, reports, follow-ups and revenue are scoped to that doctor's workspace.

## Feature coverage

| Area | Included in this project | Important boundary |
|---|---|---|
| Independent doctor workspace | Doctor self-registration with clinic name, optional hospital affiliation and specialty. Each doctor receives a separate workspace. | Email verification, MFA and production account recovery still need deployment-level setup. |
| Dedicated clinic assistant | A doctor creates assistant accounts. Each assistant is linked to one doctor's `doctorId` and works within that clinic's data. Assistants can handle intake, appointments, lab workflow and follow-ups. | Assistants cannot use doctor voice enrollment/scribing, approve notes, release lab results to the patient portal, manage the team or view revenue. |
| Patient intake and history | Register patients with demographics, contact details, allergies, previous history, current medications and communication consent. | Staff must verify data entered at intake. |
| Patient portal | Intake can create a patient login. Patients can see their own appointments, released reports, doctor-approved notes and follow-ups. | Portal accounts require a unique email and an initial password to be provided at intake. |
| AI Medical Scribe | Patient consent, doctor voice enrollment, microphone waveform, five-second finalized audio clips, Urdu/English transcription, speaker estimates, editable transcript, symptoms, doctor-spoken measurements, note draft and doctor approval. | Speaker recognition is probabilistic. Verify all transcript, speaker and measurement fields. Urdu/mixed-language accuracy must be tested with real consented speakers. |
| Live clinical prompts | Rule-based symptom prompts refresh after finalized audio clips. Periodic Ollama enhancement can add grounded suggestions when patient speech is identified. Potential investigations are shown as considerations, never orders. | The prompts are not a diagnosis or substitute for examination. A doctor must review them. |
| Patient history summary | Clinical Assistant can summarize the selected patient's stored history, allergies and previous details. | It only knows information entered or imported into that patient's record. |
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

The package also includes `COLAB_SETUP.py` and `CarePilot_GitHub_Colab_Setup.py`. The notebook/launcher updates the cloned working tree at runtime; it does not push commits to the GitHub repository. To persist the changes in GitHub itself, the updated source files must be committed and pushed by a repository maintainer.

Local demo mode is the default and stores data in `/content/carepilot-source/server/data/carepilot-local.json`; this local file is not durable across a full Colab runtime reset. Use MongoDB Atlas for records that must persist across runtime resets. `MONGODB_URI` can be configured privately. The launcher creates separate local runtime secrets for JWT and internal speech-service authentication.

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

The launcher inherits private environment variables from the Colab runtime. Enable automatic messaging only after provider setup, message template review, patient opt-in/opt-out handling and a controlled end-to-end delivery test.

## Work still required before production

1. Integrate with each hospital's approved LIS/RIS/HIS interface and confirm the test catalogue, patient matching, order lifecycle and result release rules.
2. Configure and test WhatsApp/SMS/email providers, message templates, consent, opt-out, delivery status and retry behaviour.
3. Add production identity controls: email verification, password reset, MFA, rate limiting, session/device management and audit trails.
4. Add encryption and access controls appropriate for clinical records, plus backup/retention/deletion policies and a security review.
5. Configure each clinic's location, schedule, appointment durations, holidays, capacity and service catalogue.
6. Validate Urdu and mixed Urdu-English transcription with representative consenting speakers, especially names, medicine names and numbers.
7. Conduct clinical safety, privacy, usability and regulatory review before storing real patient information.

AI outputs are documentation and workflow assistance only. They are not diagnoses, prescriptions or automatic medical orders. The doctor is responsible for every clinical decision and final approved note.
