import re
from urllib.parse import urlparse

from playwright.sync_api import Page, expect

from helpers import arrive, go, ready

VISIBLE_MAIN = "[...document.querySelectorAll('main')].find((m) => m.offsetParent)"
SCROLLED_TO = f"(top) => Math.round({VISIBLE_MAIN}?.scrollTop ?? -1) === top"


def open_lat_pulldown_from_feed(page: Page) -> None:
    go(page, "/")
    page.get_by_role("link", name="Exercise").click()
    arrive(page, "/exercises")
    page.get_by_role("link", name="Lat Pulldown").click()
    arrive(page, r"/entries/new\?exercise=1")


def test_back_arrow_returns_to_previous_page(page: Page):
    open_lat_pulldown_from_feed(page)
    page.get_by_role("link", name="Back").click()
    arrive(page, "/exercises")


def test_back_after_save_leaves_app(page: Page):
    open_lat_pulldown_from_feed(page)
    page.get_by_role("button", name="Save").click()
    arrive(page, "/")
    page.go_back()
    page.wait_for_url("about:blank")


def test_history_does_not_pile_up(page: Page):
    open_lat_pulldown_from_feed(page)
    page.get_by_role("button", name="Save").click()
    arrive(page, "/")
    page.get_by_role("link", name="Cardio").click()
    arrive(page, "/cardio/new")
    page.get_by_label("steps", exact=True).fill("1900")
    page.get_by_role("button", name="Save").click()
    arrive(page, "/")
    pages = page.evaluate(
        """navigation.entries()
            .slice(0, navigation.currentEntry.index + 1)
            .map(e => new URL(e.url).pathname)"""
    )
    assert pages.count("/") == 1, pages


def test_scroll_position_is_restored(page: Page):
    page.set_viewport_size({"width": 412, "height": 700})
    go(page, "/")
    page.evaluate(f"{VISIBLE_MAIN}.scrollTop = 700")
    page.wait_for_function(SCROLLED_TO, arg=700)

    page.locator("main:visible a").nth(8).click()
    page.wait_for_url(lambda url: urlparse(url).path != "/")
    page.go_back()
    ready(page)
    page.wait_for_function(SCROLLED_TO, arg=700)

    page.get_by_role("link", name="Exercise").click()
    arrive(page, "/exercises")
    page.wait_for_function(SCROLLED_TO, arg=0)

    page.locator("main:visible a").nth(1).click()
    arrive(page, r"/entries/new\?exercise=\d+")
    page.get_by_role("button", name="Save").click()
    arrive(page, "/")
    page.wait_for_function(SCROLLED_TO, arg=700)


def test_last_time_box_opens_that_entry(page: Page):
    go(page, "/entries/new?exercise=1")
    last = page.get_by_role("link", name=re.compile("^Last time"))
    href = last.get_attribute("href")
    assert href
    last.click()
    arrive(page, re.escape(href))
    assert re.fullmatch(r"/entries/\d+", href), href
    page.get_by_role("link", name="Back").click()
    arrive(page, r"/entries/new\?exercise=1")


def test_unsaved_edits_survive_a_detour(page: Page):
    go(page, "/entries/new?exercise=1")
    weight = page.get_by_label("Set 1 lb", exact=True)
    page.get_by_role("button", name="+", exact=True).first.click()
    page.get_by_role("button", name="+ Add set").click()
    expect(weight).to_have_value("155")
    page.get_by_role("link", name=re.compile("^Last time")).click()
    arrive(page, r"/entries/\d+")
    page.get_by_role("link", name="Back").click()
    arrive(page, r"/entries/new\?exercise=1")
    expect(weight).to_have_value("155")
    expect(page.get_by_role("button", name="Remove set")).to_have_count(5)


def test_unsaved_edits_survive_a_reload(page: Page):
    go(page, "/cardio/new")
    page.get_by_label("steps", exact=True).fill("1900")
    page.reload()
    ready(page)
    expect(page.get_by_label("steps", exact=True)).to_have_value("1900")


def test_saved_form_starts_fresh_when_revisited(page: Page):
    go(page, "/")
    page.get_by_role("link", name="Weigh-in", exact=True).click()
    arrive(page, "/weigh-ins/new")
    page.get_by_text("+ Note").click()
    page.locator("main textarea").fill("After coffee")
    page.get_by_role("button", name="Save").click()
    arrive(page, "/")
    page.go_forward()
    arrive(page, "/weigh-ins/new")
    expect(page.locator("main textarea")).to_have_value("")


def test_deleted_entry_shows_feed(page: Page):
    go(page, "/")
    page.locator("main section").nth(1).get_by_text("Lat Pulldown").click()
    arrive(page, "/entries/10")
    page.get_by_role("button", name="Delete entry").click()
    page.get_by_role("button", name="Tap again to delete").click()
    arrive(page, "/")
    page.go_forward()
    arrive(page, "/")
    expect(page.get_by_role("link", name="Exercise")).to_be_visible()


def test_unknown_ids_show_feed(page: Page):
    for path in (
        "/entries/999",
        "/entries/new?exercise=999",
        "/cardio/999",
        "/weigh-ins/999",
    ):
        go(page, path)
        arrive(page, "/")
        expect(page.get_by_role("link", name="Exercise")).to_be_visible()
