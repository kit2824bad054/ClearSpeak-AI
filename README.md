# ClearSpeak AI

**ClearSpeak AI** is a full-stack AI speech coaching, fluency analytics, and voice-training studio built with React, Vite, Tailwind CSS, FastAPI, `faster-whisper`, `librosa`, SQLite, and Google Gemini.

Record your voice in the browser (or upload an audio clip) to get instant metrics on **pace (WPM)**, **filler words**, **pauses**, **volume consistency**, **monotone/pitch expressiveness**, **clickable transcript playback**, **script accuracy**, **AI coaching**, **daily drills**, **timed voice games**, and **gamified XP/levels/badges**.

---

## Quick Run Commands

Open **two terminals** from the project root (`ClearAI Speak`):

### Backend (Terminal 1)
```powershell
cd backend
.\.venv\Scripts\python.exe main.py
```
> If you haven't created `.venv` yet, follow [First-Time Backend Setup](#1-backend-setup-terminal-1) below.

### Frontend (Terminal 2)
```powershell
cd frontend
npm run dev
```

- **Frontend App:** `http://localhost:5173` (open in Google Chrome or Microsoft Edge for microphone & live Web Speech games)
- **Backend API:** `http://127.0.0.1:8000`
- **Health Check:** `http://127.0.0.1:8000/health`
- **Swagger Docs:** `http://127.0.0.1:8000/docs`

---

## Key Features

- **Landing Hero & JWT Authentication:** Split hero landing page, Sign Up / Log In forms (`react-hook-form`), bcrypt password hashing, 1-day JWT tokens, automatic expired-token logout, and per-user SQLite data isolation.
- **Centerpiece Practice Studio:**
  - Large pulsing record button, live 28-bar Web Audio waveform, visible timer, pause/resume, audio file upload, and live low-volume / silence warnings.
  - **Language Selector for Whisper:** English (`en`), Tamil (`ta`), and Hindi (`hi`).
  - **Modes:** Free Practice, **Script Mode** (paste a script and see missed, added, and changed words), Interview, Presentation, and Self-introduction (with Gemini topic generation & structure feedback).
- **Rich Speech Analysis & Report:**
  - Animated circular **Clarity Score (`0–100`)**, Speaking Pace (target `130–160 WPM`), Filler Words (definite vs. `"like"` / `"actually"` possible fillers), Pauses `> 1s`, Volume Consistency, and **Monotone Detection (`0–100` Expressiveness Score)** using `librosa.yin`.
  - **Clickable Transcript:** Click any word or filler timestamp to jump and play from that exact moment (audio stays in browser memory only and is never stored on the server).
  - **PDF Report Export** via `jsPDF`.
- **Gemini AI Coach & Writing Upgrades:**
  - Context-aware coach chat quoting real numbers from your report + privacy notice.
  - **Stronger Words & Sentence Rewrite** Before/After cards that upgrade repeated or weak wording without inventing facts.
- **Daily Drills Page (`/drills`):** Tongue twisters with rep counters, interactive guided breathing timers, and a **"Your Weakest Area"** daily exercise chosen automatically from your last 5 attempts.
- **Timed Voice Games (`/games`):** Powered by a reusable, UI-free Web Speech + Web Audio `LiveSpeechEngine`:
  1. **Filler Buzzer** (60s, 3 lives, Web Audio buzzer + screen flash)
  2. **Guess Your Fillers** (45s speaking, enter guess, reveal real count from `/analyze`)
  3. **Just a Minute** (60s survival failing on repeats, `> 2s` silence, or fillers)
  4. **Debate the AI** (Gemini argues in `< 80` words, 30s spoken rebuttal scored on structure, clarity & persuasiveness)
- **History, Progress & Gamification (`/history`):**
  - Side-by-side **Attempt Comparison** with improvement percentages.
  - **Weekly Progress Summary**, streaks with **Streak Flames**, custom speaking goals, animated **Progress Badges** (First Recording, 3-Day Streak, Under 5 Fillers, 150 WPM Sweet Spot, etc.), **Daily Challenges**, beginner-fair **Improvement XP & Levels** with Level-Up modal, **Opt-in Weekly Leaderboard** (display names only), Dark/Light toggle, and global **Sound Mute**.

---

## Architecture Diagram

```mermaid
flowchart LR
    U["Browser UI<br/>(React + Vite + Tailwind + Framer Motion)"]
    SE["Live Speech Engine<br/>(Web Speech API + Web Audio)"]
    MR["MediaRecorder / Upload"]
    API["FastAPI Backend<br/>(main.py + auth.py)"]
    FF["FFmpeg / imageio-ffmpeg<br/>(16 kHz Mono WAV)"]
    WH["faster-whisper<br/>(Word Timestamps)"]
    AN["Speech Analyzer<br/>(analyzer.py + librosa)"]
    AI["Google Gemini<br/>(coach.py)"]
    DB["SQLite<br/>(clearspeak.db)"]

    U --> SE
    U --> MR -->|"POST /analyze + JWT"| API
    API -->|"Convert & 3-min check"| FF
    FF -->|"16 kHz WAV (temp)"| WH
    WH -->|"Transcript + timestamps"| AN
    AN -->|"Metrics + Pitch + Clarity / 100"| API
    API -->|"Save text, metrics, XP, streaks (no audio)"| DB
    API -->|"Delete temp audio files"| FF
    U <-->|"/chat, /chat/suggestions, /practice/*, /games/debate/*"| API <--> AI
    U <-->|"/history, /history/compare, /drills, /gamification"| API <--> DB
```

---

## Tech Stack

- **Frontend:** React 19, Vite 6, Tailwind CSS v4, `shadcn/ui` primitives, `lucide-react`, Framer Motion, Recharts, React Hook Form, React Router, `jsPDF`
- **Backend:** Python, FastAPI, Uvicorn, Pydantic, `bcrypt`, `PyJWT`
- **Speech & Audio:** `faster-whisper` (`int8` CPU), FFmpeg (`imageio-ffmpeg` fallback), `librosa`, `soundfile`, NumPy
- **AI Coaching:** Google Gemini (`google-genai` SDK)
- **Database:** SQLite (`sqlite3`)

---

## Project Structure

```text
ClearAI Speak/
├── .gitignore
├── README.md
├── backend/
│   ├── Dockerfile
│   ├── main.py                  # FastAPI routes (auth, analyze, script-diff, drills, history, coach, debate, gamification)
│   ├── auth.py                  # bcrypt + 1-day JWT authentication
│   ├── analyzer.py              # WPM, fillers, pauses, volume, pitch expressiveness, attempt compare, script diff
│   ├── transcriber.py           # Thread-safe faster-whisper wrapper (en, ta, hi)
│   ├── coach.py                 # Gemini chat, word/sentence upgrades, practice modes & Debate the AI
│   ├── drills.py                # Tongue twisters, breathing warm-ups & weakest-area recommender
│   ├── database.py              # SQLite users, attempts, goals, XP events, badges & opt-in leaderboard
│   ├── requirements.txt
│   └── tests/                   # 60 unittest unit tests
└── frontend/
    ├── package.json
    ├── tests/
    │   └── liveSpeechEngine.test.mjs
    └── src/
        ├── App.jsx              # Shell, navigation, XP/Level-Up HUD, Daily Challenges, Mute/Theme toggles
        ├── engine/
        │   └── liveSpeechEngine.js
        ├── hooks/
        │   └── useLiveSpeechEngine.js
        ├── context/AuthContext.jsx
        ├── utils/soundEffects.js
        └── components/
            ├── AuthPage.jsx
            ├── PracticeModePanel.jsx
            ├── SpeechRecorder.jsx
            ├── AnalysisReport.jsx
            ├── ScriptComparisonCard.jsx
            ├── CoachChatPanel.jsx
            ├── DrillsPage.jsx
            ├── GamesPage.jsx
            ├── games/           # FillerBuzzerGame, GuessYourFillersGame, JustAMinuteGame, DebateAiGame
            ├── HistoryPage.jsx
            ├── LevelUpModal.jsx
            └── ui/              # shadcn-style button, card, badge, skeleton, empty-state
```

---

## First-Time Setup Guide

### Prerequisites
- **Python 3.11 – 3.13**
- **Node.js 18+** and **npm**
- **FFmpeg** (optional if `imageio-ffmpeg` bundled binary is installed via `requirements.txt`, or install system-wide on Windows: `winget install Gyan.FFmpeg`)

### 1. Backend Setup (Terminal 1)

Create `backend/.env` (never commit this file — it is ignored by `.gitignore`):

```env
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-2.5-flash
JWT_SECRET_KEY=replace_with_a_long_random_secret_at_least_32_chars
```

Install dependencies and start the FastAPI server (**Windows PowerShell**):

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
.\.venv\Scripts\python.exe main.py
```

*(macOS / Linux equivalent:)*
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python main.py
```

### 2. Frontend Setup (Terminal 2)

```powershell
cd frontend
npm install
npm run dev
```

Open **`http://localhost:5173`** in Chrome or Edge. Sign up or log in, and confirm the badge shows **Backend Connected**.

---

## Environment Variables

| Variable | Side | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `GEMINI_API_KEY` | Backend (`.env`) | *(required for AI Coach/Debate)* | Google Gemini API key |
| `GEMINI_MODEL` | Backend (`.env`) | `gemini-3.5-flash-lite` | Gemini model ID |
| `JWT_SECRET_KEY` | Backend (`.env`) | *(required for Auth)* | HMAC secret for 1-day JWT tokens |
| `WHISPER_MODEL_SIZE` | Backend | `base` | Whisper model (`tiny`, `base`, `small`) |
| `FRONTEND_ORIGINS` | Backend | `http://localhost:5173,http://127.0.0.1:5173` | Allowed CORS origins |
| `CLEARSPEAK_DB_PATH` | Backend | `backend/clearspeak.db` | SQLite database file path |
| `VITE_API_URL` | Frontend | `http://127.0.0.1:8000` | Backend base URL |

---

## Running Tests & Builds

**Backend unit tests** (from project root, Windows PowerShell):
```powershell
.\backend\.venv\Scripts\python.exe -m unittest discover -s backend/tests -t backend -v
```

**Live Speech Engine tests** (from project root):
```powershell
node --test frontend/tests/liveSpeechEngine.test.mjs
```

**Frontend production build** (from project root):
```powershell
npm --prefix frontend run build
```

---

## Free Hosting & Memory Notes

- **Frontend:** Deploy `frontend/` to Vercel, Netlify, or Cloudflare Pages with `VITE_API_URL` pointing to your backend.
- **Backend RAM:** `faster-whisper` (`tiny`/`base`) + `librosa` needs roughly **450 MB – 900 MB RAM** during transcription. 512 MB free tiers (such as Render Free) can hit Out-Of-Memory errors; **Hugging Face Spaces (Docker CPU Basic — 16 GB RAM Free)** works well using `backend/Dockerfile` (`WHISPER_MODEL_SIZE=tiny`).

---

## Limitations

1. **Web Speech API Browser Support:** Live voice games use browser `SpeechRecognition`, which works best in **Google Chrome** and **Microsoft Edge** over `localhost` or HTTPS. Unsupported browsers display a fallback notice.
2. **CPU Transcription Time:** Running `faster-whisper` on CPU takes a few seconds per clip (plus initial model download on first run).
3. **Upload Caps:** Recordings are limited to **3 minutes (180 seconds)** and **25 MB**; audio files are deleted immediately after analysis and are never persisted on the server.
