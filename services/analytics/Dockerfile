FROM python:3.12-slim
WORKDIR /app
RUN addgroup --system medicore && adduser --system --ingroup medicore medicore
COPY services/analytics/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY services/analytics/app ./app
USER medicore
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --retries=3 CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health')" || exit 1
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
