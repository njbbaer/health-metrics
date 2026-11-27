import json
import re
from urllib.parse import urlsplit

from playwright.sync_api import FloatRect, Locator, Page


def ready(page: Page) -> None:
    page.wait_for_function(
        "() => window.Alpine && !document.querySelector('[x-cloak]')"
    )


def go(page: Page, path: str) -> None:
    page.goto(path)
    ready(page)


def arrive(page: Page, path_pattern: str) -> None:
    """Waits for the app to show the URL whose path and query match the regex."""
    pattern = re.compile(path_pattern)

    def matches(url: str) -> bool:
        parts = urlsplit(url)
        path = parts.path + (f"?{parts.query}" if parts.query else "")
        return pattern.fullmatch(path) is not None

    page.wait_for_url(matches)


def db(page: Page) -> dict:
    return json.loads(page.evaluate("localStorage.getItem('health-metrics-mock-v2')"))


def set_date(page: Page, days_ago: int) -> None:
    page.evaluate(
        """(n) => {
            const el = document.querySelector('input[type=date]');
            const d = new Date();
            d.setDate(d.getDate() - n);
            el.value = d.toLocaleDateString('en-CA');
            el.dispatchEvent(new Event('change', {bubbles: true}));
        }""",
        days_ago,
    )


def today_section(page: Page):
    return page.locator("main section").first


def box(locator: Locator) -> FloatRect:
    rect = locator.bounding_box()
    assert rect, f"{locator} isn't visible"
    return rect
