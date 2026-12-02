<div align="center">

# Face to Face
### AI-Assisted Virtual Interview Practice

**A private, role-focused practice room for preparing for your next interview.**

Resume context · Job-specific questions · Voice-based practice · Answer-aware follow-ups

</div>

---

## What the app does

Face to Face turns a resume and job description into a structured practice interview. It keeps the original difficulty levels and question totals:

| Interview level | Total questions | Introduction | Role-focused questions |
|:---|---:|---:|---:|
| Easy | 7 | 1 | 6 |
| Medium | 10 | 1 | 9 |
| Hard | 15 | 1 | 14 |

The opening question is a self-introduction. The remaining questions explore job requirements and relevant resume experience. After each answer, the interviewer acknowledges a detail and adapts the next planned question. At the end, the app provides an overall summary, strengths, improvements, and grounded example answers.

> **Important:** This is an interview-practice tool. Company-style themes are general practice material—not verified, confidential, or guaranteed questions from any employer.

## What changed and why

The original app used Python and Streamlit. This version uses **Next.js, React, and TypeScript**, which Vercel supports directly for both the website and its server-side API routes. The change replaces the app runtime, not the interview experience: the setup, readiness check, interviewer, voice recording, adaptive questions, and feedback use the same content and visual styling.

- **Next.js App Router** serves the website and provides serverless API endpoints on Vercel. No separate Node server process is required.
- **React and TypeScript** provide the interactive, responsive UI and help catch mistakes before deployment.
- **Groq's Node SDK** handles question generation, answer-aware follow-ups, feedback, transcription, and optional question audio. API calls run on the server; server environment keys are never placed in browser JavaScript.
- **PDF.js, Mammoth, and rtf-to-text** extract text from PDF, DOCX, and RTF resumes in the browser. Text resumes are read locally too. The resume file is not uploaded to the app server.
- **Browser media APIs** test the microphone and camera locally and record interview answers. Test captures are not uploaded. An answer recording is sent to Groq only when the candidate selects **Transcribe recording**.
- **Fullscreen interview mode** is requested when the candidate continues into the interview. The interview hides the navigation and app header until feedback is shown. Exiting fullscreen shows a five-second warning; after the first two exits the app attempts to re-enter fullscreen, and after the third it returns to setup. Browsers may require a user gesture to re-enter fullscreen, so if automatic re-entry is blocked, click or press a key in the interview; websites cannot force fullscreen or lock tab switching.
- **Responsive CSS** uses fluid font sizing so text remains readable on phones and larger screens.
- **Browser local storage** remembers a candidate's own API-key override after refresh. **Use server default** removes the saved override and returns to the deployment's `GROQ_API_KEY`.

### API-key storage note

The user-provided key is stored in this browser's `localStorage`, which is persistent but **not encrypted**. Do not save it on a shared or public device. For most AI actions, the key is sent to this app's server over HTTPS in request headers; for transcription, it is sent directly from the browser to Groq. It is not written to server-side storage or logs by the app. A server-wide key can instead be set as `GROQ_API_KEY` in Vercel's environment settings.

### Deployment cache strategy

The production build gives Next.js JavaScript and CSS assets content-hashed URLs under `/_next/static/`. Next.js/Vercel can cache these versioned assets for one year as immutable; when the code changes, the output URL changes too, so browsers download the new file without users having to clear cache. The self-hosted PDF.js worker is version-named (`pdf.worker.6.5.438.min.mjs`) and also receives a one-year immutable cache policy. The HTML page must revalidate so it can point to the newest asset hashes, and API responses are marked `no-store` so interview text, transcripts, and generated answers are not cached.

## Run locally

### Prerequisites

- Node.js 22.13 or newer (the project includes an `.nvmrc`)
- A Groq API key from the [Groq Console](https://console.groq.com/keys), or a server-provided `GROQ_API_KEY`

### Install and start

```bash
npm ci
cp .env.example .env
# Add GROQ_API_KEY and, optionally, GROQ_MODEL to .env.
npm run dev
```

Open the local URL printed by Next.js. The API key can alternatively be entered in **Settings**; that key is saved only in the current browser.

### Check the app

```bash
npm run lint
npm test
npm run build
npm start
```

The tests cover question totals, theme retrieval, question-count validation, adaptive follow-ups, feedback validation, and input limits without making live Groq requests.

## Deploy to Vercel

1. Import this project into Vercel. Vercel detects the Next.js framework from `package.json`.
2. Select **Node.js 22.x** for the project runtime.
3. Add `GROQ_API_KEY` in the project's environment variables. Optionally add `GROQ_MODEL` (default: `openai/gpt-oss-120b`).
4. Deploy. The default Next.js build and output settings are already configured; no separate static-site entry point or server process is needed.

This is a Next.js app, not a standalone `index.html` site: the App Router renders the `/` page and serves the API routes that power interview features. Deploying only a static HTML file would remove those server-side capabilities.

### Troubleshooting transcription

With a server-provided `GROQ_API_KEY`, the browser uploads the recording to `/api/transcribe`; the app server sends it to Groq using the higher-accuracy `whisper-large-v3` model and the current question as speech context. With a personal API-key override entered in Settings, the browser sends the recording directly to Groq instead, avoiding dependence on the Vercel function's outbound connection. Groq allows this browser request via CORS; the personal key is sent only to Groq for this request. A connection error means no transcription response arrived, so there is no transcript to put in the edit box; the recording is preserved for retry. On Vercel, run **Settings → Groq connection check** with the server key. If that check fails, verify the key and inspect Vercel Function Logs for `Groq transcription connection failure` and its `causeCode` (for example, `ENOTFOUND` or `ETIMEDOUT`). A persistent DNS or outbound-network failure for the server key must be corrected in the hosting environment; redeploying code alone cannot restore blocked connectivity. If the API key is rejected, update the browser override or deployment's `GROQ_API_KEY`. Transcription can still be done directly from the browser using a valid personal key.

## Privacy and platform notes

- The resume is extracted in the browser. Resume text and the job description are sent to Groq only after the candidate agrees and starts the AI workflow.
- Interview text and answer transcripts are held in the current browser tab's application state. Refreshing or closing the tab ends that practice session; the API-key override is independent and remains saved until cleared.
- Fullscreen is an optional presentation mode, not a way to lock the device. Browsers and operating systems retain control over tab switching and exiting fullscreen.
- Microphone and camera checks use local browser streams and are not sent to Groq or stored by the app.
- The recorded answer used for the interview is sent to Groq only after the candidate selects **Transcribe recording**. With the server key it passes through this app's server; with a personal key it goes directly from the browser to Groq. Recordings must be 4 MB or smaller.
- Audio transcription uses Groq's Whisper service. The transcript is editable before it is used for follow-ups and feedback. Speech-recognition confidence scores are not available.
- Question playback and voice depend on Groq's text-to-speech model being available for the API key. If voice output fails, the question remains visible to read.
- Feedback is a practice aid, not a hiring assessment or verified technical grade. The model cannot assess pronunciation, vocal tone, pace, or other audio properties from text transcripts.
- Remove personal or sensitive details you do not want processed. Groq processing is subject to Groq's terms and privacy practices.

## Project structure

```text
.
├── src/
│   ├── app/
│   │   ├── api/                 Next.js serverless API routes
│   │   ├── globals.css          Global responsive styling entry
│   │   ├── layout.tsx           App metadata and document shell
│   │   └── page.tsx             Interview UI and browser state
│   ├── lib/
│   │   ├── http.ts              API input and response helpers
│   │   ├── interview.ts         Groq prompts, theme retrieval, validation, audio
│   │   └── interview.test.ts    Offline interview-service tests
│   └── types/
│       └── mammoth-browser.d.ts Browser parser type definition
├── public/
│   └── pdf.worker.6.5.438.min.mjs
├── styles.css                   Responsive site design
├── next.config.ts               Cache headers
├── package.json                 Node dependencies and scripts
└── package-lock.json            Reproducible dependency versions
```

**Face to Face — practice with purpose.**
