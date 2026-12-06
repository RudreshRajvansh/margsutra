# MargSutra review app.
#   docker build -t margsutra .                              the app (no Hindi translation suite)
#   docker build -t margsutra --build-arg WITH_HINDI=1 .     the app + on-machine Hindi translation (about 3 GB more)
#
# Run on your computer (DPR files and outputs stay on the host, mounted into the container):
#   docker run -p 8000:8000 -v "$PWD/projects:/app/projects" -v "$PWD/out:/app/out" margsutra
#
# Run on a server: set these as the host's secret environment variables
#   MARGSUTRA_PASSWORD   asked for before anything is shown (always set it on a server)
#   GEMINI_API_KEY       optional: AI second opinion and Ask with Gemini
#   HF_TOKEN             Hindi build only: a Hugging Face read token from an account that accepted the terms of
#                        ai4bharat/indictrans2-en-indic-dist-200M; the model is fetched once at first start
# The port is taken from PORT when the host sets one (Render, Railway, Cloud Run, Hugging Face Spaces), else 8000.
FROM python:3.12-slim
ARG WITH_HINDI=0
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
    && if [ "$WITH_HINDI" = "1" ]; then apt-get install -y --no-install-recommends build-essential; fi \
    && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
RUN if [ "$WITH_HINDI" = "1" ]; then \
      pip install --no-cache-dir torch==2.15.0 --index-url https://download.pytorch.org/whl/cpu \
      && pip install --no-cache-dir transformers==4.46.3 sentencepiece==0.2.3 huggingface_hub \
      && (pip install --no-cache-dir IndicTransToolkit==1.1.1 || echo "IndicTransToolkit not built: plain tagging is used"); \
    fi
COPY . .
# some hosts (Hugging Face Spaces) run the container as a non-root user: projects, outputs and the model cache
# are written under /app, so it must be writable by any user
RUN mkdir -p projects out && chmod -R a+rwX /app
# the model cache sits in out/, so a mounted disk keeps it across restarts
ENV PYTHONUNBUFFERED=1 PYTHONIOENCODING=utf-8 HF_HOME=/app/out/hf
EXPOSE 8000
CMD ["sh", "docker-start.sh"]
