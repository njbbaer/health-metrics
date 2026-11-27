import re

from PIL import Image
from playwright.sync_api import Page, expect

from helpers import arrive, box, db, go, ready

TRASH = re.compile(r"^(Remove set|Tap again to remove)$")


def test_tapping_a_number_selects_it(page: Page):
    go(page, "/entries/new?exercise=1")
    weight = page.get_by_label("Set 1 lb", exact=True)
    reps = page.get_by_label("Set 1 reps", exact=True)
    expect(weight).to_have_value("150")
    weight.click()
    page.keyboard.type("155")
    expect(weight).to_have_value("155")
    reps.click()
    page.keyboard.type("9")
    reps.click()
    page.keyboard.type("8")
    expect(reps).to_have_value("8")


def test_invalid_values_block_save(page: Page):
    go(page, "/entries/new?exercise=1")
    page.get_by_label("Set 1 reps", exact=True).click()
    page.keyboard.type("8.5")
    emptied = page.get_by_label("Set 2 lb", exact=True)
    emptied.fill("")
    page.get_by_role("button", name="Save").click()
    expect(page.locator("main input:user-invalid")).to_have_count(2)
    assert page.url.endswith("/entries/new?exercise=1")
    error_color = page.evaluate(
        """() => {
            const d = document.createElement('div');
            d.style.color = 'var(--color-error)';
            document.body.append(d);
            const c = getComputedStyle(d).color;
            d.remove();
            return c;
        }"""
    )
    assert emptied.evaluate("e => getComputedStyle(e).borderTopColor") == error_color


def test_remove_set_takes_two_taps(page: Page):
    go(page, "/entries/new?exercise=1")
    trash = page.get_by_role("button", name=TRASH)
    armed = page.get_by_role("button", name="Tap again to remove")
    expect(trash).to_have_count(4)
    trash.nth(3).click()
    expect(armed).to_have_count(1)
    expect(trash).to_have_count(4)
    page.get_by_role("button", name="+", exact=True).first.click()
    expect(armed).to_have_count(0)
    trash.nth(3).click()
    trash.nth(3).click()
    expect(trash).to_have_count(3)


def test_save_disabled_with_no_sets(page: Page):
    go(page, "/entries/new?exercise=7")
    for _ in range(3):
        page.get_by_role("button", name="Remove set").first.click()
        page.get_by_role("button", name="Tap again to remove").click()
    expect(page.get_by_role("button", name="Save")).to_be_disabled()


def test_added_weight_zero_saves_as_null(page: Page):
    go(page, "/entries/new?exercise=5")
    added = page.get_by_label("Set 1 added lb", exact=True)
    page.get_by_role("button", name="+", exact=True).nth(1).click()
    expect(added).to_have_value("5")
    page.get_by_role("button", name="−", exact=True).nth(1).click()
    expect(added).to_have_value("0")
    page.get_by_role("button", name="Save").click()
    arrive(page, "/")
    pullup = [e for e in db(page)["entries"] if e["exerciseId"] == 5][-1]
    assert pullup["sets"][0]["weight"] is None, pullup


def test_note_stays_open_when_cleared(page: Page):
    go(page, "/entries/new?exercise=1")
    page.get_by_text("+ Note").click()
    page.locator("main textarea").fill("x")
    page.locator("main textarea").press("Backspace")
    expect(page.locator("details")).to_have_attribute("open", "")


def test_clearing_date_keeps_previous(page: Page):
    go(page, "/entries/new?exercise=1")
    page.evaluate(
        """() => {
            const el = document.querySelector('input[type=date]');
            el.value = '';
            el.dispatchEvent(new Event('change', {bubbles: true}));
        }"""
    )
    expect(page.get_by_role("button", name="Today")).to_be_visible()


def open_edit(page: Page, exercise_id: int):
    go(page, f"/entries/new?exercise={exercise_id}")
    page.get_by_role("button", name="Edit exercise").click()
    return page.locator("dialog[open]")


def test_edit_name_and_note(page: Page):
    dialog = open_edit(page, 8)
    dialog.get_by_label("Name").fill("Rope Pushdown")
    dialog.get_by_label("Note").fill("Rope attachment, high pulley")
    dialog.get_by_role("button", name="Save").click()
    expect(dialog).to_be_hidden()
    expect(page.get_by_role("heading", name="Rope Pushdown")).to_be_visible()
    ex = next(e for e in db(page)["exercises"] if e["id"] == 8)
    assert (ex["name"], ex["notes"]) == (
        "Rope Pushdown",
        "Rope attachment, high pulley",
    ), ex


def test_rename_to_existing_name_is_blocked(page: Page):
    dialog = open_edit(page, 8)
    name = dialog.get_by_label("Name")
    name.fill("bicep curl")
    dialog.get_by_role("button", name="Save").click()
    expect(dialog).to_be_visible()
    assert "already exists" in name.evaluate("e => e.validationMessage")
    assert (
        next(e["name"] for e in db(page)["exercises"] if e["id"] == 8)
        == "Tricep Pushdown"
    )


def test_cancel_discards_edits(page: Page):
    dialog = open_edit(page, 1)
    dialog.get_by_label("Name").fill("Something else")
    dialog.get_by_role("button", name="Cancel").click()
    expect(dialog).to_be_hidden()
    expect(page.get_by_role("heading", name="Lat Pulldown")).to_be_visible()
    page.get_by_role("button", name="Edit exercise").click()
    expect(page.locator("dialog[open]").get_by_label("Name")).to_have_value(
        "Lat Pulldown"
    )


def test_icon_is_shrunk_and_shown_in_picker(page: Page, tmp_path):
    icon = tmp_path / "icon.png"
    Image.new("RGBA", (1024, 1024), (200, 60, 40, 255)).save(icon)
    dialog = open_edit(page, 2)
    dialog.locator("input[type=file]:not([capture])").set_input_files(icon)
    expect(dialog.get_by_role("button", name="Replace")).to_be_visible()
    dialog.get_by_role("button", name="Save").click()
    expect(page.locator("header img")).to_be_visible()
    size = page.evaluate(
        """async () => {
            const b = await createImageBitmap(await getImage(2, 'icon'));
            return [b.width, b.height];
        }"""
    )
    assert size == [256, 256], size
    go(page, "/exercises")
    expect(
        page.locator("main:visible .list-row", has_text="Incline DB Press").locator(
            "img"
        )
    ).to_be_visible()


def test_photo_add_and_remove(page: Page, tmp_path):
    photo = tmp_path / "machine.jpg"
    Image.new("RGB", (600, 800), (70, 80, 95)).save(photo)
    dialog = open_edit(page, 1)
    dialog.locator("input[capture]").set_input_files(photo)
    dialog.get_by_role("button", name="Save").click()
    expect(dialog).to_be_hidden()
    page.reload()
    ready(page)
    page.get_by_role("button", name="Edit exercise").click()
    expect(dialog.get_by_role("button", name="Retake")).to_be_visible()
    dialog.get_by_role("button", name="Remove").last.click()
    dialog.get_by_role("button", name="Save").click()
    page.get_by_role("button", name="Edit exercise").click()
    expect(dialog.get_by_role("button", name="Take photo")).to_be_visible()


def test_edit_dialog_does_not_focus_a_text_field(page: Page):
    open_edit(page, 1)
    assert page.evaluate("document.activeElement.tagName") == "DIALOG"


def test_header_taps(page: Page):
    go(page, "/entries/new?exercise=1")
    dialog = page.locator("dialog[aria-label='Edit exercise']")
    edit = box(page.get_by_role("button", name="Edit exercise"))
    name = box(page.get_by_role("heading", name="Lat Pulldown"))
    middle = edit["y"] + edit["height"] / 2
    # The icon, the name, and the empty space after the name.
    for x, y in (
        (edit["x"] + 24, middle),
        (name["x"] + 10, name["y"] + name["height"] / 2),
        (edit["x"] + edit["width"] - 30, middle),
    ):
        page.mouse.click(x, y)
        expect(dialog).to_have_attribute("open", "")
        page.get_by_role("button", name="Cancel").click()
        expect(dialog).not_to_have_attribute("open", "")
    page.get_by_role("button", name="Today").click()
    expect(dialog).not_to_have_attribute("open", "")


def test_negative_added_weight_for_assist(page: Page):
    go(page, "/entries/new?exercise=10")
    expect(
        page.locator("main:visible").get_by_text("−50×10", exact=True)
    ).to_be_visible()
    added = page.get_by_label("Set 1 added lb", exact=True)
    expect(added).to_have_value("-50")
    page.get_by_role("button", name="−", exact=True).nth(1).click()
    expect(added).to_have_value("-55")
    page.get_by_role("button", name="Save").click()
    arrive(page, "/")
    expect(
        page.locator("main section").first.get_by_text("−55×10", exact=True)
    ).to_be_visible()
    dip = [e for e in db(page)["entries"] if e["exerciseId"] == 10][-1]
    assert [s["weight"] for s in dip["sets"]] == [-55, -50, -50], dip


def test_empty_added_weight_shows_faded_zero(page: Page):
    go(page, "/entries/new?exercise=5")
    expect(page.get_by_label("Set 1 added lb", exact=True)).to_have_attribute(
        "placeholder", "0"
    )
    expect(page.get_by_label("Set 1 reps", exact=True)).not_to_have_attribute(
        "placeholder", "0"
    )
