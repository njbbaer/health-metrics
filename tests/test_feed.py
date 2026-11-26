from playwright.sync_api import Page, expect

from helpers import db, go, ready


def test_weigh_in_on_a_rest_day_is_listed(page: Page):
    go(page, "/")
    rest_day = page.evaluate("dayLabel(isoDay(-7))")
    section = page.locator(
        "main section", has=page.get_by_role("heading", name=rest_day)
    )
    expect(section.get_by_text("Weigh-in")).to_be_visible()
    expect(section.get_by_text("182.8 lb")).to_be_visible()


def test_entry_note_shows_in_feed(page: Page):
    go(page, "/")
    expect(
        page.locator("main section").nth(1).get_by_text("Left elbow felt off")
    ).to_be_visible()


def test_day_note_add_edit_and_clear(page: Page):
    go(page, "/")
    dialog = page.get_by_role("dialog", name="Day note")
    page.get_by_role("heading", name="Today").click()
    expect(dialog.get_by_text("Note · Today")).to_be_visible()
    expect(dialog.get_by_role("textbox")).to_be_focused()
    page.keyboard.type("  Sick, low energy ")
    dialog.get_by_role("button", name="Save").click()
    today = page.locator("main section").first
    expect(today.get_by_text("Sick, low energy")).to_be_visible()
    assert db(page)["dayNotes"][page.evaluate("isoDay(0)")] == "Sick, low energy"

    page.reload()
    ready(page)
    today.get_by_text("Sick, low energy").click()
    expect(dialog.get_by_role("textbox")).to_have_value("Sick, low energy")
    dialog.get_by_role("textbox").fill("")
    dialog.get_by_role("button", name="Save").click()
    expect(today.get_by_text("Sick, low energy")).to_have_count(0)
    assert page.evaluate("isoDay(0)") not in db(page)["dayNotes"]


def test_cancel_discards_day_note(page: Page):
    go(page, "/")
    page.get_by_role("heading", name="Today").click()
    page.keyboard.type("Never saved")
    page.get_by_role("dialog", name="Day note").get_by_role(
        "button", name="Cancel"
    ).click()
    expect(page.get_by_text("Never saved")).to_have_count(0)


def test_formatting(page: Page):
    go(page, "/")
    assert page.evaluate("fmtNum(26.25)") == "26.25"
    assert page.evaluate("fmtNum(1870)") == "1,870"
    assert page.evaluate("dayLabel('2020-03-02')") == "Mon, Mar 2, 2020"
    recent, today = page.evaluate("isoDay(-3)"), page.evaluate("isoDay(0)")
    assert page.evaluate(f"dayLabel('{recent}')").endswith(recent[:4]) == (
        recent[:4] != today[:4]
    )
