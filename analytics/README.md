# PropertySphere analytics & geo service

Stateless FastAPI service. See `../docs/ANALYTICS.md` for formulas and assumptions.

```bash
pip install -r requirements-dev.txt
uvicorn app.main:app --port 8013      # docs: http://localhost:8013/docs
pytest -q                             # 27 tests
python -m benchmarks.bench_geo        # correctness + performance benchmark
```

Sample requests/responses: `samples/`.
