from playwright.sync_api import Page, expect

from helpers import arrive, go, set_date, today_section


def test_repeat_last_entry_with_extra_set(page: Page):
    go(page, "/entries/new?exercise=1")
    page.get_by_role("button", name="+", exact=True).first.click()
    page.get_by_role("button", name="+ Add set").click()
    page.get_by_role("button", name="Save").click()
    arrive(page, "/")
    today = today_section(page)
    expect(today).to_contain_text("Lat Pulldown")
    expect(today.get_by_text("155×10", exact=True)).to_have_count(1)
    expect(today.get_by_text("130×8", exact=True)).to_have_count(2)


def test_create_exercise_and_log_it(page: Page):
    go(page, "/exercises")
    page.get_by_placeholder("Search or create").fill("Hip Thrust")
    page.get_by_role("button", name="Create").click()
    page.get_by_role("button", name="Weight and reps").click()
    arrive(page, r"/entries/new\?exercise=\d+")
    page.get_by_role("button", name="Save").click()
    expect(page.locator("main input:user-invalid")).to_have_count(2)
    assert "/entries/new" in page.url
    page.get_by_label("Set 1 lb", exact=True).fill("185")
    page.get_by_label("Set 1 reps", exact=True).fill("8")
    page.get_by_role("button", name="Save").click()
    arrive(page, "/")
    expect(today_section(page)).to_contain_text("185×8")


def test_log_cardio_and_weigh_in(page: Page):
    go(page, "/cardio/new")
    page.get_by_label("steps", exact=True).fill("1900")
    page.get_by_role("button", name="Save").click()
    arrive(page, "/")
    go(page, "/weigh-ins/new")
    page.get_by_role("button", name="−").click()
    page.get_by_role("button", name="Save").click()
    arrive(page, "/")
    today = today_section(page)
    expect(today).to_contain_text("1,900 steps")
    expect(today).to_contain_text("181.8 lb")


def test_delete_entry(page: Page):
    go(page, "/")
    day = page.locator("main section").nth(1)
    day.get_by_text("Lat Pulldown").click()
    arrive(page, r"/entries/\d+")
    page.get_by_role("button", name="Delete entry").click()
    page.get_by_role("button", name="Tap again to delete").click()
    arrive(page, "/")
    expect(page.locator("main section").nth(1)).not_to_contain_text("Lat Pulldown")


def test_save_shows_only_when_an_existing_entry_changes(page: Page):
    save = page.get_by_role("button", name="Save")
    go(page, "/entries/10")
    expect(page.get_by_label("Set 1 lb", exact=True)).to_have_value("150")
    expect(save).to_be_hidden()
    page.get_by_role("button", name="+", exact=True).first.click()
    expect(save).to_be_visible()
    page.get_by_role("button", name="−", exact=True).first.click()
    expect(save).to_be_hidden()

    go(page, "/cardio/3")
    expect(save).to_be_hidden()
    page.get_by_text("+ Note").click()
    page.locator("main textarea").fill("Felt easy")
    expect(save).to_be_visible()

    go(page, "/weigh-ins/4")
    expect(save).to_be_hidden()
    set_date(page, 3)
    expect(save).to_be_visible()


def test_save_always_shows_on_a_new_form(page: Page):
    for path in ("/entries/new?exercise=1", "/cardio/new", "/weigh-ins/new"):
        go(page, path)
        expect(page.get_by_role("button", name="Save")).to_be_visible()
