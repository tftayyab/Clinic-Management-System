# CarePilot AI — Clinic Management Prototype

Mobile-first, multi-role clinic prototype for an independent doctor and their assistant.

## Stack
- React + Vite + Tailwind-style responsive CSS
- Node.js + Express + MongoDB Atlas (Mongoose)
- Ollama (`qwen2.5:7b`) for note drafting, history summaries, and advisory suggestions
- Browser speech recognition where supported; text transcript fallback

## Run in Colab
Use the Colab cell supplied with this project. It asks for:
1. Optional GitHub repository URL (your own copy/fork of this project). Leave blank to use the extracted project.
2. MongoDB Atlas connection string. MongoDB Atlas URI is required; the backend does not store data without it.

The cell installs Node, Python audio dependencies, Ollama, downloads the model, starts API and frontend, then exposes the frontend using a Colab tunnel.

## Demo login
After first start, demo accounts are seeded:
- Doctor: `doctor@carepilot.demo` / `CarePilot123!`
- Assistant: `assistant@carepilot.demo` / `CarePilot123!`
- Patient: `patient@carepilot.demo` / `CarePilot123!`

Change these credentials before any real deployment.

## Prototype modules
- Dashboard, patient records, appointments
- AI scribe: transcript → draft SOAP note → doctor approval
- Patient history summary
- Advisory test suggestions (never auto-orders)
- Clinic analytics and revenue
- Follow-up reminders queue
- Hospital lab request/report status + patient report portal

## Safety and privacy
This is a demonstration only. Do not upload real patient data. No medical decisions are made automatically. The clinician must review and approve notes and recommendations. Production use needs consent, encryption, access controls, audit logs, backups, secure hosting, and legal/regulatory review. Browser speech recognition may send audio to the browser vendor; obtain consent and use a privacy-reviewed transcription service for real use.
