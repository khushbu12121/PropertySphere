# Contributing

1. Create an issue (bug/feature template) and a branch `feature/<issue>-<slug>` from `develop`.
2. Run the stack locally (see README) and keep business rules in the API/database, not only the UI.
3. Add tests: success path, invalid input, authorization/boundary case and at least one failure path.
4. Run before pushing: `backend: npm run lint && npm test` · `analytics: ruff check app tests && pytest -q` · `frontend: npm run lint && npm run typecheck && npm test`.
5. Update `backend/openapi.yaml` and regenerate the Postman collection (`node postman/build-collection.js postman/PropertySphere.postman_collection.json`) for API changes.
6. Open a PR using the template. Migrations follow the rules in `docs/GIT_WORKFLOW.md`.
7. Never commit secrets or real personal data — use `.env` (git-ignored) and synthetic data.
