import re

from playwright.sync_api import Page, expect

from helpers import go, set_date


def test_existing_cardio_can_switch_machine(page: Page):
    go(page, "/cardio/3")
    page.get_by_label("Treadmill").check()
    expect(
        page.locator("main").get_by_text(re.compile(r"^mph$", re.IGNORECASE))
    ).to_be_visible()


def test_weigh_in_refills_on_date_change(page: Page):
    go(page, "/weigh-ins/new")
    set_date(page, 5)
    expect(page.get_by_label("Weight")).to_have_value("182.8")


def test_treadmill_fields_fill_two_rows(page: Page):
    go(page, "/cardio/1")
    boxes = [
        page.get_by_label(name, exact=True).bounding_box()
        for name in ("minutes", "mph", "incline %", "distance (mi)")
    ]
    rows = sorted({round(b["y"]) for b in boxes})
    assert len(rows) == 2, boxes


def test_steps_spans_the_row(page: Page):
    go(page, "/cardio/new")
    steps = page.get_by_label("steps", exact=True).bounding_box()
    left = page.get_by_role("radio", name="Treadmill").bounding_box()
    right = page.get_by_role("radio", name="Stairstepper").bounding_box()
    assert abs(steps["x"] - left["x"]) < 2, (steps, left)
    assert abs(steps["x"] + steps["width"] - right["x"] - right["width"]) < 2, (
        steps,
        right,
    )
