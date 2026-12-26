# syntax=docker/dockerfile:1
# ai: route optimisation and ETA prediction (FastAPI, OR-Tools, LightGBM). Private network only; only the api
# calls it, with AI_INTERNAL_KEY (deploy/README.md). Build context: the repository root (see .dockerignore).
FROM ghcr.io/astral-sh/uv:0.13.16@sha256:492bbd8e3e2c99944a4c1d7b27710e89394d969552b744997797029223094c09 AS uv

FROM python:3.13.18-slim-trixie@sha256:8ecf205d1da0963036b80808e1d91b2a92c6eb305ecf9e663b5b4934e33d0f1f AS build
COPY --from=uv /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never UV_PROJECT_ENVIRONMENT=/opt/venv
WORKDIR /app
COPY ai-ml/pyproject.toml ai-ml/uv.lock ./
# The service's packages exactly as locked; not the test tools (dev) or the map cutter (maps).
RUN uv sync --frozen --no-default-groups --no-install-project

FROM python:3.13.18-slim-trixie@sha256:8ecf205d1da0963036b80808e1d91b2a92c6eb305ecf9e663b5b4934e33d0f1f
# LightGBM needs the OpenMP runtime, which the slim image leaves out.
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgomp1 \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin ai
COPY --from=build /opt/venv /opt/venv
# The service runs from /opt/venv, which uv made without pip. The system Python's pip is never used, and its vendored
# packages (urllib3, msgpack, pkg_resources from setuptools 70.3.0) were the image's only scan findings (Trivy,
# 27 Dec 2026), so it is uninstalled.
RUN python -m pip uninstall --yes --root-user-action=ignore pip
ENV PATH=/opt/venv/bin:$PATH PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
# The repository's layout: prediction/eta_baseline.py reads ../shared/eta-baseline.json, shared with the backend.
WORKDIR /app/ai-ml
COPY shared/eta-baseline.json /app/shared/eta-baseline.json
COPY ai-ml/api api
COPY ai-ml/optimization optimization
COPY ai-ml/prediction prediction
COPY ai-ml/preprocessing preprocessing
# Only the registered model (trained on simulated data); its files are checked against their checksums here.
COPY ai-ml/artifacts/eta-lgbm-1.0.0 artifacts/eta-lgbm-1.0.0
RUN python -c "import api.main; from prediction import eta_model; eta_model.load('eta-lgbm-1.0.0'); print(eta_model.loaded_versions())"
USER ai
EXPOSE 8000
# One worker: the model and the solver stay in one process. An empty host listens on every address, IPv4 and IPv6
# (Railway's private network is IPv6). "::" alone would be IPv6 only: asyncio sets IPV6_V6ONLY, so the api's IPv4
# connections were refused in the container test (26 Dec 2026).
CMD ["sh", "-c", "exec uvicorn api.main:app --host '' --port \"${PORT:-8000}\" --workers 1 --no-access-log --no-server-header --timeout-graceful-shutdown 10"]
