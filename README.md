# ClearSpeak AI

**ClearSpeak AI** is a full-stack speech coaching web app. Record your voice in the browser (or upload an audio clip) and receive instant feedback on **speaking pace**, **filler words**, **pauses**, **volume consistency**, and an overall **clarity score out of 100**, plus a **History** page to track your improvement over time.

---

## Architecture Diagram

```mermaid
flowchart LR
    U["User Browser<br/>(React + Vite + Tailwind + Recharts)"]
    MR["MediaRecorder API /<br/>Audio File Upload"]
    API["FastAPI Backend<br/>(main.py)"]
    FF["FFmpeg<br/>(16 kHz Mono WAV)"]
    WH["faster-whisper<br/>(Word Timestamps)"]
    AN["Speech Analyzer<br/>(analyzer.py + librosa)"]
    DB["SQLite<br/>(clearspeak.db)"]

    U --> MR -->|"POST /analyze (.webm)"| API
    API -->|"Convert & 3-min check"| FF
    FF -->|"16 kHz WAV (temp)"| WH
    FF -->|"Audio waveform"| AN
    WH -->|"Transcript + timestamps"| AN
    AN -->|"JSON Metrics + Clarity / 100"| API
    API -->|"Save scores & text only"| DB
    API -->|"Delete temp audio files"| FF
    API -->|"JSON Report"| U
    U <-->|"GET /history & DELETE /history/{id}"| DB
```

---

## Tech Stack

- **Frontend:** React 19, Vite, Tailwind CSS v4, Recharts
- **Backend:** FastAPI, Python, Uvicorn
- **Speech-to-Text:** `faster-whisper` (CTranslate2, `int8` CPU)
- **Audio Processing:** FFmpeg, `librosa`, `soundfile`, NumPy
- **Database:** SQLite (`sqlite3` built into Python)

---

## Project Structure

```text
ClearAI Speak/
├── .gitignore
├── README.md
├── backend/
│   ├── Dockerfile               # Ready for Docker deployment (e.g., HF Spaces)
│   ├── .dockerignore
│   ├── main.py                  # FastAPI routes (/health, /analyze, /history)
│   ├── analyzer.py              # WPM, fillers, pauses, volume, clarity score
│   ├── transcriber.py           # Thread-safe faster-whisper wrapper
│   ├── database.py              # SQLite persistence (no audio stored)
│   ├── requirements.txt         # Python dependencies
│   └── tests/
│       ├── test_analyzer.py
│       ├── test_analyze_endpoint.py
│       └── test_history.py
└── frontend/
    ├── index.html
    ├── package.json
    ├── vite.config.js
    └── src/
        ├── App.jsx
        ├── index.css
        ├── main.jsx
        └── components/
            ├── SpeechRecorder.jsx
            ├── AnalysisReport.jsx
            └── HistoryPage.jsx
```

---

## Local Setup Steps (Windows PowerShell)

### Prerequisites
- **Python 3.11 or 3.12** (recommended for smooth `faster-whisper` wheel support; Python 3.13 also works if prebuilt wheels exist for your OS)
- **Node.js 18+** and **npm**
- **FFmpeg** on your system `PATH` (required to convert browser `.webm` recordings to 16 kHz WAV):
  ```powershell
  winget install Gyan.FFmpeg
  ```
  *(Close and reopen PowerShell after installing so `ffmpeg` is on `PATH`.)*

### 1. Start the Backend (Terminal 1)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
.\.venv\Scripts\python.exe main.py
```

- Backend URL: `http://127.0.0.1:8000`
- Health check: `http://127.0.0.1:8000/health`
- Interactive Swagger docs: `http://127.0.0.1:8000/docs`

### 2. Start the Frontend (Terminal 2)

```powershell
cd frontend
npm install
npm run dev
```

Open **`http://localhost:5173`** in Chrome or Edge. When both terminals are running, the header badge displays **Backend Connected**.

---

## Environment Variables (Optional)

| Variable | Side | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `VITE_API_URL` | Frontend | `http://127.0.0.1:8000` | Backend base URL for production builds |
| `FRONTEND_ORIGINS` | Backend | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated allowed CORS origins |
| `WHISPER_MODEL_SIZE` | Backend | `base` (`tiny` in Docker) | Whisper model size (`tiny`, `base`, `small`) |
| `CLEARSPEAK_DB_PATH` | Backend | `backend/clearspeak.db` | Custom path for the SQLite database file |
| `HOST` / `PORT` | Backend | `127.0.0.1` / `8000` | Bind address and port |

---

## Running Tests & Building

**Backend unit tests** (from inside `backend/`):
```powershell
.\.venv\Scripts\python.exe -m unittest -v
```

**Frontend production build** (from inside `frontend/`):
```powershell
npm run build
```

---

## Free Hosting & Whisper Memory Check

- **Frontend (Free):** Deploy `frontend/` on **Vercel**, **Netlify**, or **Cloudflare Pages** (set `VITE_API_URL` to your deployed backend URL).
- **Backend Memory Check:** `faster-whisper` (`tiny`/`base`) + `librosa` + `scipy` + FastAPI typically uses **~450 MB – 900 MB RAM** during model loading and inference.
  - **Render Free (512 MB RAM)** & **Railway Free (~500 MB RAM):** Too tight for Whisper + `librosa` — can crash with Out-Of-Memory (OOM) errors.
  - **Hugging Face Spaces (Docker SDK, CPU Basic — 16 GB RAM Free):** Recommended free host for this backend. Use the included `backend/Dockerfile` (`WHISPER_MODEL_SIZE=tiny`).

---

## Limitations

1. **CPU Transcription Speed & Cold Starts:** Running `faster-whisper` on CPU takes roughly 5–30 seconds for short clips (and the very first request downloads the model weights). Free cloud hosts may also sleep after inactivity.
2. **Recording Limits:** Uploads are capped at **3 minutes (180 seconds)** and **25 MB** to prevent long processing times and memory spikes.
3. **Context-Sensitive Fillers:** Words like `"like"` and `"actually"` can be valid grammar (e.g., *"I like coding"*), so they are flagged as *possible fillers* rather than definite fillers.
4. **Microphone Access Rules:** Browser `MediaRecorder` requires **HTTPS** in production (or `localhost` locally) and microphone permission granted by the user.
5. **Ephemeral Storage on Free Cloud Containers:** On free Docker platforms like Hugging Face Spaces, SQLite files stored in `/tmp` reset when the container restarts or rebuilds. Audio files are intentionally never stored.
6. **Single-User History:** There is no user login/authentication yet, so all attempts share one local history list.
