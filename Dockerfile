# MargSutra review app.  Build:  docker build -t margsutra .
# Run on your computer (DPR files and outputs stay on the host, mounted into the container):
#   docker run -p 8000:8000 -v "$PWD/data:/app/data" -v "$PWD/out:/app/out" -v "$PWD/projects:/app/projects" margsutra
# Run on a server: set GEMINI_API_KEY and MARGSUTRA_PASSWORD as the host's secret environment variables.
# The port is taken from PORT when the host sets one (Render, Railway, Cloud Run, Hugging Face Spaces), else 8000.
FROM python:3.12-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
ENV PYTHONUNBUFFERED=1 PYTHONIOENCODING=utf-8
EXPOSE 8000
CMD ["sh", "-c", "uvicorn src.web:app --host 0.0.0.0 --port ${PORT:-8000}"]
