"""Turns every error into the same response shape that the Node.js backend uses."""

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

logger = logging.getLogger("ai.errors")

CODES = {401: "UNAUTHENTICATED", 404: "NOT_FOUND", 405: "METHOD_NOT_ALLOWED"}


def error_response(request: Request, status: int, code: str, message: str, details: list | None = None) -> JSONResponse:
    error = {"code": code, "message": message, "requestId": getattr(request.state, "request_id", None)}
    if details:
        error["details"] = details
    return JSONResponse({"error": error}, status_code=status)


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(HTTPException)
    async def expected(request: Request, error: HTTPException) -> JSONResponse:
        return error_response(request, error.status_code, CODES.get(error.status_code, "REQUEST_FAILED"), str(error.detail))

    @app.exception_handler(RequestValidationError)
    async def invalid(request: Request, error: RequestValidationError) -> JSONResponse:
        # Only the field and the reason are returned; the value could be personal data.
        details = [{"field": ".".join(map(str, item["loc"][1:])), "message": item["msg"]} for item in error.errors()]
        return error_response(request, 422, "VALIDATION_FAILED", "The request does not match the contract.", details)

    @app.exception_handler(Exception)
    async def unexpected(request: Request, error: Exception) -> JSONResponse:
        fields = {"requestId": getattr(request.state, "request_id", None)}
        logger.error("unexpected error", exc_info=error, extra={"fields": fields})
        return error_response(request, 500, "INTERNAL_ERROR", "The AI service could not complete the request.")
