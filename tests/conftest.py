import threading
from collections.abc import Iterator
from pathlib import Path

import pytest
from playwright.sync_api import Page, expect
from werkzeug.serving import make_server

from app import app

CDN = Path(__file__).parent / "cdn"
CDN_FILES = {
    "https://cdn.jsdelivr.net/npm/daisyui@5": ("daisyui.css", "text/css"),
    "https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4": (
        "tailwind-browser.js",
        "text/javascript",
    ),
    "https://cdn.jsdelivr.net/npm/alpinejs@3/dist/cdn.min.js": (
        "alpine.js",
        "text/javascript",
    ),
}

expect.set_options(timeout=3000)


@pytest.fixture(scope="session")
def base_url() -> Iterator[str]:
    """Runs the app on a free port for the test run; pages resolve paths against it."""
    server = make_server("127.0.0.1", 0, app, threaded=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()


@pytest.fixture(scope="session")
def browser_context_args(browser_context_args):
    return {
        **browser_context_args,
        "viewport": {"width": 412, "height": 915},
        "has_touch": True,
    }


@pytest.fixture
def page(context) -> Iterator[Page]:
    """A page in a fresh context, so each test starts from the seed data.

    The test fails on any JS error.
    """

    def serve(path: Path, content_type: str):
        return lambda route: route.fulfill(path=path, content_type=content_type)

    for url, (name, content_type) in CDN_FILES.items():
        context.route(url, serve(CDN / name, content_type))
    context.route("**/favicon.ico", lambda route: route.fulfill(status=204))
    page = context.new_page()
    page.set_default_timeout(3000)
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    yield page
    assert not errors, errors
