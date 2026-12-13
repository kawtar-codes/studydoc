# StudyDoc RAG service (FastAPI). Ollama runs in its own container.
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    # Hugging Face models (e5-base, 1.1 GB) are cached in a volume mounted here
    HF_HOME=/models \
    INDEX_DIR=/data/faiss_indexes

WORKDIR /app

# Dependencies first: this layer is rebuilt only when the list changes
COPY requirements-service.txt .
RUN pip install -r requirements-service.txt

COPY app ./app

# Run as a normal user, not root
RUN useradd --create-home rag \
    && mkdir -p /models /data/faiss_indexes \
    && chown -R rag:rag /models /data
USER rag

EXPOSE 8000

# /health answers as soon as the embedding model is loaded.
# The first start downloads it: allow a long start period.
HEALTHCHECK --interval=15s --timeout=5s --start-period=600s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4)"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
