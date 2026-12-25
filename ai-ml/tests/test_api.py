import json
import logging

import pytest
from fastapi.testclient import TestClient

from api.logs import JsonFormatter
from api.main import create_app
from api.settings import Settings

KEY = "test-key-that-is-long-enough-000000"


@pytest.fixture
def app():
    return create_app(Settings(internal_key=KEY))


@pytest.fixture
def client(app):
    return TestClient(app, raise_server_exceptions=False)


def test_health_reports_solver_and_missing_model(client):
    response = client.get("/health", headers={"X-Internal-Key": KEY})
    assert response.status_code == 200
    body = response.json()
    assert body["solver"] == {"name": "ortools", "version": "9.15.6755", "ready": True}
    assert body["model"]["loaded"] is False
    assert body["model"]["version"] is None


@pytest.mark.parametrize("headers", [{}, {"X-Internal-Key": "wrong"}, {"X-Internal-Key": KEY[:-1]}])
def test_requests_without_the_right_key_are_refused(client, headers):
    response = client.get("/health", headers=headers)
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "UNAUTHENTICATED"


def test_liveness_needs_no_key_and_tells_nothing(client):
    response = client.get("/livez")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


@pytest.mark.parametrize(
    "method, path",
    [("GET", "/health"), ("GET", "/training"), ("POST", "/training"), ("POST", "/eta"), ("POST", "/optimisation")],
)
def test_every_other_address_still_needs_the_key(client, method, path):
    assert client.request(method, path).status_code == 401


def test_liveness_answers_reading_only(client):
    assert client.post("/livez").status_code == 405


def test_api_description_is_not_published(client):
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert client.get(path, headers={"X-Internal-Key": KEY}).status_code == 404


def test_request_id_is_returned(client):
    response = client.get("/health", headers={"X-Internal-Key": KEY, "X-Request-Id": "request-12345"})
    assert response.headers["x-request-id"] == "request-12345"


def test_unsafe_request_id_is_replaced(client):
    response = client.get("/health", headers={"X-Internal-Key": KEY, "X-Request-Id": "<script>"})
    assert response.headers["x-request-id"] != "<script>"


def test_unexpected_errors_hide_internal_details(app, client):
    @app.get("/boom")
    def boom():
        raise RuntimeError("secret detail")

    response = client.get("/boom", headers={"X-Internal-Key": KEY})
    assert response.status_code == 500
    assert response.json()["error"]["code"] == "INTERNAL_ERROR"
    assert "secret detail" not in response.text


def test_short_key_is_rejected():
    with pytest.raises(ValueError, match="at least 32"):
        Settings(internal_key="short")


def test_key_is_not_shown_when_settings_are_printed():
    assert KEY not in repr(Settings(internal_key=KEY))


def test_log_lines_are_json():
    record = logging.LogRecord("ai", logging.INFO, __file__, 1, "hello", None, None)
    record.fields = {"status": 200}
    entry = json.loads(JsonFormatter().format(record))
    assert (entry["msg"], entry["status"], entry["service"]) == ("hello", 200, "ai")
