"""Internal AI service. It only calculates: it has no database access and never contacts users."""

import hmac
import logging
import re
import time
import uuid
from typing import Annotated, Literal

import lightgbm
import ortools
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from ortools.constraint_solver import pywrapcp  # noqa: F401 - proves at startup that the solver loads
from pydantic import BaseModel

from api.errors import register_error_handlers
from api.logs import configure_logging
from api.settings import Settings
from optimization.contract import OptimisationRequest, OptimisationResponse
from optimization.service import optimise
from prediction import eta_model

logger = logging.getLogger("ai")
VALID_REQUEST_ID = re.compile(r"[\w-]{8,64}")
# The one address without the internal key: the hosting's health check (Railway sends no key). It answers
# {"status": "ok"} and nothing about versions or models; /health keeps needing the key (deploy/README.md).
LIVENESS_PATH = "/livez"


class SolverStatus(BaseModel):
    name: Literal["ortools"] = "ortools"
    version: str = ortools.__version__
    ready: bool = True


class ModelStatus(BaseModel):
    library: Literal["lightgbm"] = "lightgbm"
    libraryVersion: str = lightgbm.__version__
    loaded: bool = False
    version: str | None = None
    available: list[str] = []


class EtaPoint(BaseModel):
    code: str
    segmentMeters: float
    segmentSeconds: float
    dwellSeconds: float
    state: Literal["pending", "arrived", "departed", "skipped", "passed"]
    arrivedAt: float | None = None
    plannedArrival: float | None = None
    students: float = 0


class EtaSituation(BaseModel):
    direction: Literal["morning", "evening"]
    bufferPercent: float = 25
    positionTime: float
    localSeconds: float
    dayOfWeek: int
    points: list[EtaPoint]
    next: int
    remainingMeters: float | None = None
    progressMeters: float | None = None
    recent: list[list[float]] = []
    positionAgeSeconds: float = 0
    accuracy: float | None = None
    startedAt: float | None = None
    plannedStart: float | None = None


class EtaRequest(BaseModel):
    modelVersion: str
    situation: EtaSituation


class EtaResponse(BaseModel):
    modelVersion: str
    arrivals: list[int | None]
    baseline: list[int | None]


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    solver: SolverStatus
    model: ModelStatus


def create_app(settings: Settings) -> FastAPI:
    configure_logging(settings.log_level)

    def require_internal_key(request: Request, x_internal_key: Annotated[str, Header()] = "") -> None:
        # The hosting's liveness check has no key; it learns only that the process answers (LIVENESS_PATH).
        if request.method == "GET" and request.url.path == LIVENESS_PATH:
            return
        # Constant-time comparison: the response time reveals nothing about the key.
        if not hmac.compare_digest(x_internal_key.encode(), settings.internal_key.encode()):
            raise HTTPException(401, "A valid internal key is required.")

    # The contract is documented in docs/04; a public description page would only widen access.
    app = FastAPI(
        title="ZOOP AI service",
        dependencies=[Depends(require_internal_key)],
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    register_error_handlers(app)

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        incoming = request.headers.get("x-request-id", "")
        request.state.request_id = incoming if VALID_REQUEST_ID.fullmatch(incoming) else str(uuid.uuid4())
        started = time.perf_counter()
        response = await call_next(request)
        response.headers["X-Request-Id"] = request.state.request_id
        fields = {
            "requestId": request.state.request_id,
            "method": request.method,
            "path": request.url.path,
            "status": response.status_code,
            "durationMs": round((time.perf_counter() - started) * 1000),
        }
        # Health checks arrive every few seconds and would hide everything else.
        level = logging.DEBUG if request.url.path == "/health" and response.status_code == 200 else logging.INFO
        logger.log(level, "request", extra={"fields": fields})
        return response

    @app.get(LIVENESS_PATH)
    def livez() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/health")
    def health() -> HealthResponse:
        loaded = eta_model.loaded_versions()
        return HealthResponse(
            solver=SolverStatus(),
            model=ModelStatus(
                loaded=bool(loaded),
                version=loaded[-1] if loaded else None,
                available=[m["version"] for m in eta_model.available()],
            ),
        )

    @app.get("/training")
    def training_status():
        from training.retraining import status
        return status()

    @app.post("/training")
    def train_candidate():
        from training.retraining import start
        try:
            return start()
        except FileNotFoundError as error:
            raise HTTPException(409, str(error)) from error

    @app.get("/models")
    def models() -> list[dict]:
        """Every ETA model on disk with its metadata (measures, dataset, checksums). Node.js records them."""
        return eta_model.available()

    @app.post("/eta")
    def eta(body: EtaRequest) -> EtaResponse:
        situation = body.situation.model_dump()
        if not 0 <= situation["next"] < len(situation["points"]):
            raise HTTPException(422, "next is not a point of the trip")
        try:
            model = eta_model.load(body.modelVersion)
        except eta_model.ModelError as error:
            raise HTTPException(404, str(error)) from error
        result = model.predict(situation)
        return EtaResponse(modelVersion=body.modelVersion, **result)

    # A plain function: FastAPI runs it in a worker thread, so a long search does not block health checks.
    @app.post("/optimisation")
    def optimisation(body: OptimisationRequest) -> OptimisationResponse:
        return optimise(body)

    return app


def __getattr__(name: str) -> FastAPI:
    """Creates the application when uvicorn asks for 'app', so tests can import this file without settings."""
    if name == "app":
        return create_app(Settings.from_environment())
    raise AttributeError(name)
