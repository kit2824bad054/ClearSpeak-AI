# ClearSpeak AI

**ClearSpeak AI** is a full-stack web app that helps you practice speaking with confidence. Record your voice in the browser and get instant feedback on **speaking pace**, **filler words**, **pauses**, **volume consistency**, and an overall **clarity score out of 100**, plus a **History** page to track your improvement over time.

---

## Features

- **In-Browser Voice Recording** — Record directly using the `MediaRecorder` API with a live timer (up to 3 minutes), audio playback, and instant analysis.
- **Speech-to-Text Transcription** — Converts browser `.webm` audio to 16 kHz mono WAV via `ffmpeg` and transcribes with word-level timestamps using `faster-whisper`.
- **Detailed Speech Analysis**:
  - **Speaking Pace (WPM)**: Compares your pace against the `130–160 WPM` target range.
  - **Filler Words & Timestamps**: Detects `"um"`, `"uh"`, `"you know"`, and `"basically"`, and flags `"like"` and `"actually"` as *possible fillers*, highlighting them directly in your transcript.
  - **Long Pauses**: Flags pauses longer than `1.0` second.
  - **Volume Consistency**: Uses `librosa` RMS energy across active speech intervals.
  - **Clarity Score (`/ 100`)**: Weighted score combining Pace (30 pts), Low Fillers (30 pts), Pause Control (20 pts), and Volume Consistency (20 pts).
- **Progress History (SQLite)** — Saves past scores, pace, filler counts, and transcripts in SQLite (audio files are **never** stored; temporary files are deleted immediately after analysis) with Recharts trend charts and delete support.

---

## Tech Stack

- **Frontend:** React, Vite, Tailwind CSS, Recharts
- **Backend:** FastAPI, Python, Uvicorn
- **Speech-to-Text:** faster-whisper
- **Audio Processing:** FFmpeg, librosa, soundfile, NumPy
- **Database:** SQLite (`sqlite3`)

---

## Project Structure

```text
ClearAI Speak/
├── .gitignore
├── README.md
├── backend/
│   ├── main.py                  # FastAPI app (/health, /analyze, /history)
│   ├── analyzer.py              # WPM, fillers, pauses, volume, clarity score
│   ├── transcriber.py           # faster-whisper speech-to-text wrapper
│   ├── database.py              # SQLite storage for analysis history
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

## Prerequisites

- **Python 3.11 – 3.13** (Python 3.11/3.12 recommended if `faster-whisper` lacks wheels on newer versions)
- **Node.js 18+** and **npm**
- **FFmpeg** installed and available on your system `PATH` (required by `/analyze` to convert browser `.webm` recordings to 16 kHz WAV):
  ```powershell
  winget install Gyan.FFmpeg
  ```
  *(Restart your terminal after installing FFmpeg so `ffmpeg` is on `PATH`.)*

---

## How to Run Locally (Windows PowerShell)

Open **two terminals** inside the project folder.

### 1. Start the Backend (FastAPI)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
.\.venv\Scripts\python.exe main.py
```

- API root: `http://127.0.0.1:8000`
- Health check: `http://127.0.0.1:8000/health`
- Interactive Swagger docs: `http://127.0.0.1:8000/docs`

### 2. Start the Frontend (React + Vite)

```powershell
cd frontend
npm install
npm run dev
```

Open **`http://localhost:5173`** in your browser. When both servers are running, the header badge will display **Backend Connected**.

---

## API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Check if the FastAPI backend is running |
| `POST` | `/analyze` | Upload a browser `.webm` recording (max 3 min), transcribe, analyze, and save to SQLite |
| `GET` | `/history` | List all saved speech analysis attempts (newest first) |
| `DELETE` | `/history/{attempt_id}` | Delete a saved attempt by ID |

---

## Running Backend Unit Tests

From inside the `backend` folder:

```powershell
.\.venv\Scripts\python.exe -m unittest -v
```

*(Or from the project root: `.\backend\.venv\Scripts\python.exe -m unittest discover -s backend/tests -t backend -v`)*
