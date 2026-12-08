"""Pre-WAL secret and PII scrubber for operational telemetry and postmortems."""

from __future__ import annotations

import re
from typing import Any

_SCRUB_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    # Connection strings with credentials: postgres://user:pass@host/db
    (
        re.compile(r"\b(?:postgres(?:ql)?|mysql|redis|rediss|mongodb(?:\+srv)?|amqp)://[^/\s:@]+:[^@\s]+@[^\s\"'`]+", re.I),
        "[REDACTED_DSN]",
    ),
    # Bearer / JWT headers (require >=12 token chars with digits/punctuation so English prose like "bearer verification" isn't flagged)
    (re.compile(r"Bearer\s+(?=[A-Za-z0-9\-._~+/]*[0-9._~+/=-])[A-Za-z0-9\-._~+/]{12,}=*", re.I), "Bearer [REDACTED_TOKEN]"),
    (re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b"), "[REDACTED_JWT]"),
    # Cloud & vendor secrets
    (re.compile(r"\bAKIA[0-9A-Z]{16}\b"), "[REDACTED_AWS_KEY]"),
    (re.compile(r"\b(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{20,}\b"), "[REDACTED_GITHUB_TOKEN]"),
    (re.compile(r"\bsk-[A-Za-z0-9_-]{20,}\b"), "[REDACTED_API_KEY]"),
    (re.compile(r"\bAIza[0-9A-Za-z_-]{30,}\b"), "[REDACTED_GOOGLE_KEY]"),
    # Key=value secrets in stacktraces or env dumps
    (
        re.compile(
            r"(?i)\b(password|passwd|secret|api_key|webhook_secret|auth_token|signing_key)\s*[:=]\s*['\"]?([^\s'\",;]+)['\"]?"
        ),
        r"\1=[REDACTED]",
    ),
    # Email addresses
    (re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"), "[REDACTED_EMAIL]"),
)


def scrub_text(text: str) -> tuple[str, int]:
    """Scrub credentials, DSNs, JWTs, and emails from text before WAL persistence.

    Returns the sanitized string and the total count of redacted matches.
    """
    if not text:
        return text, 0
    redactions = 0
    cleaned = text
    for pattern, replacement in _SCRUB_PATTERNS:
        cleaned, count = pattern.subn(replacement, cleaned)
        redactions += count
    return cleaned, redactions


def scrub_payload(value: Any) -> tuple[Any, int]:
    """Recursively sanitize strings inside dicts and lists."""
    if isinstance(value, str):
        return scrub_text(value)
    if isinstance(value, dict):
        total = 0
        out = {}
        for k, v in value.items():
            cleaned, count = scrub_payload(v)
            out[k] = cleaned
            total += count
        return out, total
    if isinstance(value, list):
        total = 0
        out_list = []
        for item in value:
            cleaned, count = scrub_payload(item)
            out_list.append(cleaned)
            total += count
        return out_list, total
    return value, 0
