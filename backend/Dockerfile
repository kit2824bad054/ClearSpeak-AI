FROM python:3.12-slim

WORKDIR /app

# Install ffmpeg and libsndfile for audio conversion and librosa
RUN apt-get update && \
    apt-get install -y --no-install-recommends ffmpeg libsndfile1 && \
    rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# Default to Whisper "tiny" for faster CPU cold starts (override with "base" if desired)
ENV WHISPER_MODEL_SIZE=tiny
ENV HOST=0.0.0.0
ENV PORT=7860
ENV UVICORN_RELOAD=false
ENV CLEARSPEAK_DB_PATH=/tmp/clearspeak.db

EXPOSE 7860

CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-7860}"]
