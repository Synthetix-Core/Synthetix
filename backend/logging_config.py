"""Terminal logging for the Synthetix Platform server."""

from __future__ import annotations

import logging
import os
import sys
import time
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from flask import Flask, Response

LOG_FORMAT = "%(asctime)s [%(levelname)s] %(message)s"
LOG_DATE_FORMAT = "%H:%M:%S"

_configured = False


def _log_level_from_env() -> int:
    raw = os.environ.get("QA_GRAPH_LOG_LEVEL", "INFO").upper()
    return getattr(logging, raw, logging.INFO)


def workspace_name() -> str:
    try:
        from backend.runtime import get_active_profile_name

        return get_active_profile_name()
    except Exception:
        return "default"


def format_workspace_message(message: str, profile: str | None = None) -> str:
    name = profile if profile is not None else workspace_name()
    return f"[workspace={name}] {message}"


def log_action(logger: logging.Logger, action: str, *, profile: str | None = None, **details: object) -> None:
    parts = [action]
    for key, value in details.items():
        if value is None:
            continue
        parts.append(f"{key}={value!r}")
    logger.info(format_workspace_message(" | ".join(parts), profile=profile))


def configure_logging() -> logging.Logger:
    """Configure stdout logging once; returns the app logger."""
    global _configured

    logger = logging.getLogger("data_game")
    if _configured:
        return logger

    level = _log_level_from_env()
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter(LOG_FORMAT, datefmt=LOG_DATE_FORMAT))

    root = logging.getLogger()
    root.handlers.clear()
    root.addHandler(handler)
    root.setLevel(level)

    for name in ("werkzeug", "data_game"):
        child = logging.getLogger(name)
        child.handlers.clear()
        child.propagate = True
        child.setLevel(level)

    logging.getLogger("werkzeug").setLevel(logging.WARNING)

    _configured = True
    return logger


def register_request_logging(app: Flask, logger: logging.Logger) -> None:
    @app.before_request
    def _start_request_timer() -> None:
        from flask import g

        g._request_started_at = time.perf_counter()

    @app.after_request
    def _log_request(response: Response) -> Response:
        from flask import g, request

        path = request.path
        if path.startswith("/vendor/"):
            return response

        duration_ms = 0.0
        started = getattr(g, "_request_started_at", None)
        if started is not None:
            duration_ms = (time.perf_counter() - started) * 1000

        profile = request.headers.get("X-Data-Game-Profile", "default")
        scope = request.view_args.get("name") if request.view_args else None
        detail = f"scope={scope}" if scope else None
        action = f"HTTP {request.method} {path} -> {response.status_code} ({duration_ms:.0f} ms)"
        if detail:
            action = f"{action} | {detail}"
        logger.info(format_workspace_message(action, profile=profile))
        return response
