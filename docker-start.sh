#!/bin/sh
# Start the app in a container. In the Hindi build, the translation model is fetched once (HF_TOKEN needed, the
# model is gated) and kept in out/hf; after that translation runs on this server without the internet.
set -e
if [ -n "$HF_TOKEN" ] && python -c "import torch, transformers" 2>/dev/null; then
  python -c "
from huggingface_hub import snapshot_download
snapshot_download('ai4bharat/indictrans2-en-indic-dist-200M')
print('Hindi translation model ready')
" || echo "Hindi translation model not fetched: check HF_TOKEN and that its account accepted the model's terms"
fi
exec uvicorn src.web:app --host 0.0.0.0 --port "${PORT:-8000}"
