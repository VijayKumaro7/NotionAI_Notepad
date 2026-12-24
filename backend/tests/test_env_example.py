"""`.env.example` is the only list of settings a person deploying this reads.

A setting added to `config/settings.py` and forgotten here is a setting nobody
knows exists, and a default retyped here by hand drifts: the file would say 60
while the service runs on 90. So the file is checked against the settings object
itself: every setting is listed, nothing else is, and each stated default parses
to exactly the value the service really uses.
"""

import re
from pathlib import Path

from config.settings import Settings

EXAMPLE = Path(__file__).resolve().parent.parent / ".env.example"
ENTRY = re.compile(r"^#?\s*([A-Z][A-Z0-9_]*)=([^#\n]*)", re.M)


def entries() -> dict[str, str]:
    return {name.lower(): value.strip() for name, value in ENTRY.findall(EXAMPLE.read_text())}


def baseline() -> Settings:
    return Settings(nvidia_api_key="x", _env_file=None)


def test_every_setting_is_listed_and_nothing_else_is():
    listed, real = set(entries()), set(Settings.model_fields)
    assert real - listed == set(), "settings missing from .env.example"
    assert listed - real == set(), "entries in .env.example that are not settings"


def test_each_stated_default_is_the_real_default():
    base = baseline()
    stated = {name: value for name, value in entries().items() if value}
    # The key itself has no default; every other non-empty entry states one.
    assert stated, "no defaults were found: the pattern in this test is wrong"
    parsed = Settings(nvidia_api_key="x", _env_file=None, **stated)
    for name in stated:
        assert getattr(parsed, name) == getattr(base, name), (
            f"{name.upper()} says {stated[name]!r} in .env.example but the service defaults to "
            f"{getattr(base, name)!r}"
        )


def test_secrets_are_listed_without_a_value():
    values = entries()
    assert values["nvidia_api_key"] == ""
    assert values["chat_service_secret"] == ""
