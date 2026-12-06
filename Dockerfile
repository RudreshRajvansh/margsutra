# MargSutra review app.  Build:  docker build -t margsutra .
# Run (DPR files and outputs stay on the host, mounted into the container):
#   docker run -p 8000:8000 -v "$PWD/data:/app/data" -v "$PWD/out:/app/out" margsutra
FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
EXPOSE 8000
CMD ["uvicorn", "src.web:app", "--host", "0.0.0.0", "--port", "8000"]
