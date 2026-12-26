"""Settings, read once from environment variables."""

import os
from dataclasses import dataclass, field

MIN_KEY_LENGTH = 32


@dataclass(frozen=True)
class Settings:
    # repr=False keeps the key out of logs and error messages.
    internal_key: str = field(repr=False)
    log_level: str = "INFO"

    def __post_init__(self) -> None:
        if len(self.internal_key) < MIN_KEY_LENGTH:
            raise ValueError(f"AI_INTERNAL_KEY must have at least {MIN_KEY_LENGTH} characters")

    @classmethod
    def from_environment(cls) -> "Settings":
        level = os.environ.get("LOG_LEVEL", "info").upper()
        # The backend also accepts names that Python's logging does not have.
        level = {"WARN": "WARNING", "FATAL": "CRITICAL", "SILENT": "CRITICAL"}.get(level, level)
        return cls(internal_key=os.environ.get("AI_INTERNAL_KEY", ""), log_level=level)
