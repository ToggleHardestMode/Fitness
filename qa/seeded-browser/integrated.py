"""B096 local-only Chromium smoke across real FitnessPilot preview screens.

Runs exclusively in disposable Playwright contexts on a localhost static checkout.
Offline reload and service-worker cache-name upgrades run in a separate disposable context.
No personal browser profile, public Pages URL, server upload, or real records.
"""
import argparse
from functools import partial
from http.server import ThreadingHTTPServer
import json
import re
from pathlib import Path
import threading
import traceback

from fixture import FOOD_KEY, WORKOUT_KEY, LAST_DAY, create_fixtures, validate_fixture
from verify import check_repo, get_store, select_day, set_seed
from offline import UpgradeHandler, check_offline_upgrade
from sync_server import EMAIL, PASSWORD as SYNC_PASSWORD, MadeUpSyncServer
from train_ui_30 import reference_fixture, run_mode


SYNTHETIC_CSV = (
    "day,workout,exercise,muscle,sets,rep_min,rep_max,rest_seconds\n"
    "Wed,Synthetic Browser Imported,Synthetic Cable Row,Back,1,8,12,90\n"
)
PASSPHRASE = "Synthetic browser-only recovery passphrase 2026!"
WALKER_KEY = "fitnesspilot.preview.v101.ui.walker.v1"
SYNTHETIC_WALKER = "data:image/webp;base64,UklGRhwAAABXRUJQVlA4TBAAAAAvA8AAAAcQBSxg/wMR0f8A"


def go(page, section):
    page.locator('nav.bottom-tabs button[data-page="' + section + '"]').click()


def go_report(page):
    """The former Dashboard opens from Stats as the full weekly report."""
    go(page, "stats")
    page.locator("#main [data-page='report']").click()


def upload_bytes(page, selector, filename, payload, mime="application/json"):
    page.locator(selector).set_input_files({
        "name": filename, "mimeType": mime, "buffer": payload
    })


def assert_absent(page):
    assert page.evaluate("(key) => localStorage.getItem(key)", WORKOUT_KEY) is None
    assert page.evaluate("(key) => localStorage.getItem(key)", FOOD_KEY) is None


def check_dashboard_layout(page):
    from playwright.sync_api import expect

    summary = page.get_by_role("region", name="Weekly insights")
    expect(summary).to_be_visible()
    assert summary.bounding_box()["y"] < page.get_by_role("region", name="Recorded insights").bounding_box()["y"]
    expect(page.locator("[data-action='week-current']")).to_have_count(1)

    chart = page.get_by_role("img", name="Completed sets by day", exact=False)
    page.get_by_role("button", name="Latest logged week").click()
    visible_bars = chart.locator(".bar")
    expect(visible_bars).to_have_count(1)
    expect(visible_bars).to_be_visible()
    expect(visible_bars).to_have_css("display", "block")
    page.get_by_role("button", name="Current week").click()

    shortcuts = page.get_by_role("navigation", name="Nutrition quick links")
    expect(shortcuts).to_have_css("display", "grid")
    widths = []
    for name in ("Nutrition", "Cheatsheet", "Food Diary"):
        link = shortcuts.get_by_role("link", name=name, exact=True)
        expect(link).to_be_visible()
        box = link.bounding_box()
        assert box["height"] >= 48, name
        widths.append(box["width"])
    assert abs(widths[0] - widths[1]) < 1, widths
    assert abs(widths[0] - widths[2]) < 1, widths
    for width in (320, 390, 428):
        page.set_viewport_size({"width": width, "height": 844})
        boxes = [shortcuts.get_by_role("link", name=name, exact=True).bounding_box()
                 for name in ("Nutrition", "Food Diary", "Cheatsheet")]
        assert all(box["height"] >= 48 for box in boxes), boxes
        assert abs(boxes[0]["y"] - boxes[1]["y"]) < 1, boxes
        assert boxes[0]["x"] < boxes[1]["x"] < boxes[2]["x"], boxes
        assert boxes[2]["x"] + boxes[2]["width"] <= width + 1, boxes
    page.set_viewport_size({"width": 699, "height": 844})
    expect(shortcuts).to_have_css("display", "grid")
    page.set_viewport_size({"width": 700, "height": 844})
    expect(shortcuts).to_have_css("display", "flex")
    page.set_viewport_size({"width": 390, "height": 844})


def check_avatar(context, base, errors):
    from playwright.sync_api import expect

    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    try:
        page.goto(base + "/index.html", wait_until="domcontentloaded")
        go_report(page)
        banner = page.locator(".fp-walker-banner")
        stage = page.locator(".fp-walker-stage")
        avatar = banner.locator("img")
        platform = stage.locator(".fp-walker-platform")
        status = page.locator("#walker-render-status")
        expect(stage).to_have_css("pointer-events", "none")
        expect(banner).to_have_css("padding-right", "118px")
        expect(stage).to_have_css("width", "112px")
        expect(avatar).to_be_visible()
        expect(avatar).to_have_css("width", "98px")
        page.set_viewport_size({"width": 391, "height": 844})
        expect(banner).to_have_css("padding-right", "150px")
        expect(stage).to_have_css("width", "132px")
        expect(avatar).to_have_css("width", "106px")

        def check_image(data_url, reduced_motion, text, source=None):
            page.emulate_media(reduced_motion=reduced_motion)
            page.evaluate("([key, value]) => localStorage.setItem(key, value)", [WALKER_KEY, data_url])
            page.reload(wait_until="domcontentloaded")
            go_report(page)
            expect(status).to_contain_text(text)
            expect(avatar).to_have_count(1)
            expect(avatar).to_be_visible()
            page.wait_for_function("() => document.querySelector('.fp-walker-banner img')?.naturalWidth > 0")
            assert avatar.get_attribute("alt") == ""
            if source is not None:
                assert avatar.get_attribute("src") == source
            else:
                assert avatar.get_attribute("src").startswith("data:image/png;base64,")

        check_image(SYNTHETIC_WALKER, "no-preference", "Personal walker loaded", SYNTHETIC_WALKER)
        expect(platform).to_have_css("backdrop-filter", "blur(8px)")
        check_image(SYNTHETIC_WALKER, "reduce", "Your character (still frame)")
        expect(platform).to_have_css("backdrop-filter", "none")
        check_image("data:image/webp;base64,UklGRbad", "no-preference",
                    "Personal image could not be displayed", "./adventurer-idle.svg")
    finally:
        page.evaluate("key => localStorage.removeItem(key)", WALKER_KEY)
        page.close()


def check_nutrition_navigation(context, base, errors):
    from playwright.sync_api import expect

    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    try:
        page.goto(base + "/index.html", wait_until="domcontentloaded")
        shortcuts = page.get_by_role("navigation", name="Nutrition quick links")
        shortcuts.get_by_role("link", name="Nutrition", exact=True).click()
        page.wait_for_url(base + "/nutrition.html")
        expect(page.locator(".preview-banner")).to_contain_text("FITNESSPILOT V")
        page.go_back(wait_until="domcontentloaded")
        shortcuts.get_by_role("link", name="Log food", exact=True).click()
        page.wait_for_url(base + "/food-diary.html")
        expect(page.locator("#fd-date")).to_be_visible()
        expect(page.locator(".preview-banner")).to_contain_text("DAILY FOOD DIARY")
        page.go_back(wait_until="domcontentloaded")
        shortcuts.get_by_role("link", name="Cheatsheet", exact=True).click()
        page.wait_for_url(base + "/nutrition-cheatsheet.html")
        expect(page.locator(".preview-banner")).to_contain_text("FITNESSPILOT V")
        table = page.locator("#vitamin-table-body")
        vitamin_d = table.get_by_role("row").filter(has_text="Vitamin D")
        expect(vitamin_d).to_contain_text("2.5 µg (100 IU)")
        page.locator("#vitamin-standard").select_option("international")
        expect(vitamin_d).to_contain_text("15 µg (600 IU)")
        form = page.locator("#vitamin-convert-form")
        form.locator("#vitamin-method").select_option("d-iu-to-mcg")
        form.locator("#vitamin-input").fill("600")
        form.get_by_role("button", name="Convert", exact=True).click()
        expect(page.locator("#vitamin-result")).to_have_text("Result: 15 µg vitamin D")
        expect(page.get_by_text("Display is educational, not dosing instructions.", exact=False)).to_be_visible()
    finally:
        page.close()


def check_taper(context, base, errors):
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    fixtures = create_fixtures()
    set_seed(page, fixtures)
    page.reload(wait_until="domcontentloaded")
    go(page, "plan")
    page.locator("#vt-plan > summary").click()
    page.get_by_text("Compare weekly volume and overlap", exact=True).click()
    page.locator("#vt-extra").select_option("0")
    assert "Lats 8 → 9" in page.locator("#vt-impact").inner_text()
    assert page.locator("#vt-impact .v102-overlap-scroll").evaluate("el => el.scrollWidth <= el.clientWidth + 2")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 2")
    with page.expect_download() as plan_file:
        page.get_by_role("button", name="Download V10.4 CSV").click()
    assert plan_file.value.suggested_filename == "V10.4_V-taper_FitnessPilot_Import.csv"
    add = page.locator('[data-action="vt-add"]')
    page.once("dialog", lambda dialog: dialog.dismiss())
    add.click()
    assert get_store(page, WORKOUT_KEY) == fixtures[WORKOUT_KEY]
    changed = {**fixtures[WORKOUT_KEY], "progressionStepKg": 2.5}
    set_seed(page, {WORKOUT_KEY: changed})
    page.once("dialog", lambda dialog: dialog.accept())
    add.click()
    assert get_store(page, WORKOUT_KEY) == changed
    page.get_by_text("Your records changed in another window. This page is now up to date. Tap again to add the workouts.", exact=True).wait_for()
    assert add.is_visible()
    set_seed(page, fixtures)
    page.reload(wait_until="domcontentloaded")
    go(page, "plan")
    page.locator("#vt-plan > summary").click()
    page.once("dialog", lambda dialog: dialog.accept())
    add.click()
    saved = get_store(page, WORKOUT_KEY)
    assert len(saved["templates"]) == len(fixtures[WORKOUT_KEY]["templates"]) + 4
    assert {**saved, "templates": saved["templates"][:-4]} == fixtures[WORKOUT_KEY]
    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
    assert add.count() == 0
    page.reload(wait_until="domcontentloaded")
    go(page, "train")
    page.locator("#active-workout").select_option(saved["templates"][-2]["id"])
    assert "upper ribs" in page.locator(".codex-log-panel h2").first.inner_text()
    assert get_store(page, WORKOUT_KEY) == saved

    # Three weekly visits to one lift, plus a day with unrelated history in the fixture.
    demo = {**saved, "assignments": {"0": saved["templates"][-4]["id"], "3": saved["templates"][-2]["id"]},
            "logs": list(saved["logs"])}
    for date in ("2026-11-02", "2026-11-09", "2026-11-16"):
        for n in (1, 2):
            demo["logs"].append({"id": f"row-{date}-{n}", "date": date, "templateId": demo["assignments"]["0"],
                                 "exerciseIndex": 0, "set": n, "reps": 10, "kg": 14, "rest": 150,
                                 "rpe": 8, "technique": "controlled"})
    set_seed(page, {WORKOUT_KEY: demo})
    page.reload(wait_until="domcontentloaded")
    go_report(page)
    page.locator("[data-action=week-latest]").click()
    review = page.locator("#vt-week")
    review.locator(":scope > summary").click()
    for summary in review.locator("details > summary").all():
        summary.click()
    muscles = review.locator(".vt-muscle")
    assert muscles.count() == 13
    upper = muscles.filter(has=page.locator("summary", has_text="Upper Back"))
    assert "0 direct + 1 from assists" in upper.inner_text()
    assert "Assist · Chest-supported DB row" in upper.inner_text()
    assert "Logged · Mon × 2" in upper.inner_text()
    assert "Mon · Thu · 2 full days between" in upper.inner_text()
    assert "2026-11-09 → 2026-11-16" in upper.inner_text()
    assert "Possible plateau" in review.inner_text()
    assert "Journal incomplete" in review.inner_text()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 2")
    cells = review.get_by_role("row", name="Lats", exact=False).get_by_role("cell")
    assert cells.first.inner_text() == "8"
    assert cells.locator("strong").all_text_contents() == ["8", "2"]
    assert cells.locator("small").all_text_contents() == ["8 + 0", "2 + 0"]
    assert review.locator(".v102-overlap-scroll").evaluate("el => el.scrollWidth <= el.clientWidth + 2")
    page.locator("[data-action=week-prev]").click()
    assert "0 possible plateaus" in review.inner_text()
    assert get_store(page, WORKOUT_KEY) == demo
    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
    check_weekly_grades(page, saved)
    check_preview_audit(page, saved)


def check_weekly_grades(page, saved):
    # Miss the Upper A reverse flies. Direct work and assists should differ.
    a, b = saved["templates"][-4], saved["templates"][-2]
    state = {**saved, "assignments": {"0": a["id"], "3": b["id"]}, "logs": [], "symptomLogs": []}
    for t, date in [(a, "2026-11-16"), (b, "2026-11-19")]:
        for i, e in enumerate(t["exercises"]):
            if t is a and e["muscle"] == "Rear Delts":
                continue
            for n in range(1, e["sets"] + 1):
                state["logs"].append({"id": f"set-{date}-{i}-{n}", "date": date, "templateId": t["id"],
                                      "exerciseIndex": i, "set": n, "reps": e["min"], "kg": 10, "rest": e["rest"],
                                      "rpe": 8, "technique": "controlled"})
        for phase in ("before", "after", "next_day"):
            state["symptomLogs"].append({"id": date + phase, "date": date, "templateId": t["id"],
                                         "exerciseIndex": None, "timepoint": phase, "severity": 0,
                                         "tingling": False, "numbness": False, "location": "none",
                                         "side": "none", "functionChange": "none", "notes": ""})
    food = get_store(page, FOOD_KEY)
    set_seed(page, {WORKOUT_KEY: state})
    page.reload(wait_until="domcontentloaded")
    go_report(page)
    page.locator("[data-action=week-latest]").click()
    review = page.locator("#vt-week")
    review.locator(":scope > summary").click()
    # The same chart must distinguish Monday's 14 sets from Thursday's 16 under the live CSP.
    heights = page.locator(".day-bars .bar").evaluate_all("bars => bars.map(b => b.offsetHeight)")
    assert heights == [97, 111], heights
    assert review.locator(".vt-priorities .vt-grade").all_inner_texts() == [
        "Excellent\n3/3", "Good\n3/4", "Review\n3/4"]
    review.locator(".vt-balance > summary").click()
    rear = review.locator(".vt-muscle").filter(has=page.locator("summary", has_text="Rear Delts"))
    rear.locator("summary").click()
    assert "reverse fly" in rear.locator(".vt-checks").inner_text()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 2")
    assert get_store(page, WORKOUT_KEY) == state
    assert get_store(page, FOOD_KEY) == food


def check_preview_audit(page, saved):
    def assert_fill(selector, percent):
        fill, track = page.locator(selector).evaluate(
            "el => [el.getBoundingClientRect().width, el.parentElement.clientWidth]")
        assert track > 0 and abs(fill - track * percent / 100) <= 1, (selector, percent, fill, track)

    seed = {**saved, "logs": [], "metrics": []}
    page.clock.set_fixed_time("2026-11-01T12:00:00")
    page.emulate_media(reduced_motion="reduce")
    set_seed(page, {WORKOUT_KEY: seed})
    page.reload(wait_until="domcontentloaded")
    go_report(page)
    assert_fill(".v151-milestone-fill", 0)
    # The fixture has diary entries on three of the seven selected days and no weigh-ins.
    assert_fill('.fp-evidence-row:has-text("Food diary dates") .fp-evidence-track > span', 43)
    assert_fill('.fp-evidence-row:has-text("Weigh-ins") .fp-evidence-track > span', 0)

    go(page, "train")
    upper_b = saved["templates"][-2]
    assert "Upper B" in upper_b["name"]
    page.evaluate("window.scrollTo(0, 0)")
    page.locator("#active-workout").select_option(upper_b["id"])
    assert page.locator('[data-action="focus-toggle"]').get_attribute("aria-pressed") == "false"
    page.wait_for_function("""() => {
        const kg = document.querySelector('#sets-form [name=kg0]').getBoundingClientRect();
        const tabs = document.querySelector('nav.bottom-tabs').getBoundingClientRect();
        return kg.top >= 0 && kg.height > 0 && kg.bottom <= tabs.top;
    }""")
    assert_fill(".codex-session .progress-fill", 0)
    assert page.locator("#fp-rest-toggle").evaluate("""timer =>
        timer.getBoundingClientRect().bottom <= document.querySelector('.preview-banner').getBoundingClientRect().bottom
    """)

    dialogs = []
    accept = False
    def discard(dialog):
        dialogs.append((dialog.type, dialog.message))
        if accept:
            dialog.accept()
        else:
            dialog.dismiss()

    page.on("dialog", discard)
    first, second = (page.locator(f'[data-exercise="{i}"]') for i in (0, 1))
    kg, reps = (page.locator(f'#sets-form [name="{name}"]') for name in ("kg0", "reps0"))
    second.click()
    assert "active" in second.get_attribute("class").split()
    go(page, "plan")
    assert page.locator("#schedule-form").is_visible() and not dialogs
    go(page, "train")
    first.click()
    kg.fill("19")
    second.click()
    assert kg.input_value() == "19" and "active" in first.get_attribute("class").split()
    accept = True
    second.click()
    assert "active" in second.get_attribute("class").split()
    reps.fill("11")
    accept = False
    go(page, "plan")
    assert reps.input_value() == "11"
    accept = True
    go(page, "plan")
    assert page.locator("#schedule-form").is_visible()
    assert dialogs == [("confirm", "Discard your unsaved set changes?")] * 4, dialogs
    assert get_store(page, WORKOUT_KEY) == seed
    page.remove_listener("dialog", discard)
    go(page, "train")
    kg.fill("19")
    reps.fill("10")
    page.locator('#sets-form [name="done0"]').check()
    page.get_by_role("button", name="Save checked sets").click()
    assert_fill(".codex-session .progress-fill", round(100 / sum(ex["sets"] for ex in upper_b["exercises"])))
    go_report(page)
    assert_fill(".v151-milestone-fill", 4)


def check_target_comparison(context, base, errors):
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    fixtures = create_fixtures()
    state = fixtures[WORKOUT_KEY]
    first = state["logs"][0]
    first.update(technique="controlled", rpe=8)
    state["logs"].append({**first, "id": "fixture-set-002", "set": 2, "rpe": 7})
    state["symptomLogs"] = [
        dict(id="check-" + phase, date=first["date"], timepoint=phase, templateId=first["templateId"],
             exerciseIndex=0, severity=0, tingling=False, numbness=False, functionChange="none",
             location="none", side="none", notes="")
        for phase in ("before", "after", "next_day")
    ]
    set_seed(page, fixtures)
    page.reload(wait_until="domcontentloaded")
    go(page, "train")
    page.locator("#active-date").fill(LAST_DAY)
    page.locator("#active-date").dispatch_event("change")
    page.locator("#active-workout").select_option(first["templateId"])
    panel = page.locator("#strength-target")
    for focus in (False, True):
        if focus:
            page.locator('[data-action="focus-toggle"]').click()
        form = page.locator("#sets-form")
        draft = form.locator('[name="reps0"]')
        draft.fill("9")
        form.get_by_role("link", name="Why?", exact=True).first.click()
        assert panel.evaluate("el => el === document.activeElement")
        assert "one more rep in total on set 2" in panel.inner_text()
        assert "10 kg × 11" in panel.inner_text()
        assert panel.locator("tbody tr").nth(1).locator("small").last.inner_text() == "+1 rep"
        panel.locator(".strength-rule summary").click()
        assert "two consecutive sessions" in panel.inner_text()
        assert panel.evaluate("el => el.scrollWidth <= el.clientWidth")
        panel.get_by_role("link", name="Back to logging").click()
        assert draft.input_value() == "9"
        assert get_store(page, WORKOUT_KEY) == state
        assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
        draft.fill("10")


def check_effort(context, base, errors):
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    fixtures = create_fixtures()
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    page.locator("nav.bottom-tabs").wait_for()
    set_seed(page, fixtures)
    day = "2026-10-29"

    def open_workout():
        page.reload(wait_until="domcontentloaded")
        go(page, "train")
        page.locator("#active-date").fill(day)
        page.locator("#active-date").dispatch_event("change")
        page.locator("#active-workout").select_option("fixture-upper-001")
        return page.locator("#sets-form")

    form = open_workout()
    before = get_store(page, WORKOUT_KEY)
    effort = form.locator('details[data-effort="0"]')
    rpe = effort.locator('input[name="rpe0"]')
    assert not rpe.is_visible()
    for choice, value in [("0", "10"), ("1", "9"), ("2", "8"), ("3", "7"), ("4+", "6"), ("unsure", "")]:
        form.locator(f'input[name="rir0"][value="{choice}"]').check()
        assert rpe.input_value() == value, choice
        assert not form.locator('input[name="done0"]').is_checked()
        assert get_store(page, WORKOUT_KEY) == before

    form.locator('input[name="rir1"][value="2"]').check()
    manual = form.locator('details[data-effort="1"]')
    manual.locator("summary").click()
    manual.locator('input[name="rpe1"]').fill("7.5")
    assert form.locator('input[name="rir1"]:checked').count() == 0
    for index in range(2):
        form.locator(f'input[name="kg{index}"]').fill("14")
        form.locator(f'input[name="reps{index}"]').fill("10")
        form.locator(f'input[name="done{index}"]').check()
    assert get_store(page, WORKOUT_KEY) == before
    form.locator('button[type="submit"]').click()
    saved = get_store(page, WORKOUT_KEY)
    assert len(saved["logs"]) == len(before["logs"]) + 2
    assert {row["set"]: row["rpe"] for row in saved["logs"] if row["date"] == day} == {1: None, 2: 7.5}

    form = open_workout()
    assert form.locator('input[name="rpe0"]').input_value() == ""
    assert form.locator('input[name="rpe1"]').input_value() == "7.5"
    assert manual.locator("summary").inner_text() == "RPE 7.5"
    assert get_store(page, WORKOUT_KEY) == saved
    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]

    timed = fixtures[WORKOUT_KEY]
    timed["templates"][0]["exercises"][0].update(name="Synthetic hold", repUnit="seconds_per_side")
    timed["logs"] = []
    set_seed(page, {WORKOUT_KEY: timed})
    form = open_workout()
    hold = form.locator(".set-effort").first
    assert "How hard was the hold?" in hold.locator("legend").inner_text()
    assert hold.locator("label span").all_text_contents() == ["Easy", "Moderate", "Hard", "Very hard", "Max", "Unsure"]
    hold.get_by_role("radio", name="Hard", exact=True).check()
    assert rpe.input_value() == "8"
    assert get_store(page, WORKOUT_KEY) == timed


def check_undo_set(context, base, errors):
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    fixtures = create_fixtures()
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    page.locator("nav.bottom-tabs").wait_for()
    set_seed(page, fixtures)
    day = "2026-10-29"
    undo = page.locator('[data-action="undo-set"]')
    messages = []

    def open_workout():
        page.reload(wait_until="domcontentloaded")
        go(page, "train")
        page.locator("#active-date").fill(day)
        page.locator("#active-date").dispatch_event("change")
        page.locator("#active-workout").select_option("fixture-upper-001")

    def save(index, kg):
        form = page.locator("#sets-form")
        form.locator(f'input[name="kg{index}"]').fill(kg)
        form.locator(f'input[name="reps{index}"]').fill("10")
        form.locator(f'input[name="done{index}"]').check()
        form.locator('button[type="submit"]').click()

    def press(*answers):
        replies = list(answers)

        def answer(dialog):
            messages.append(dialog.message)
            dialog.accept() if replies.pop(0) else dialog.dismiss()

        page.on("dialog", answer)
        undo.click()
        page.remove_listener("dialog", answer)
        assert not replies, messages

    open_workout()
    empty = get_store(page, WORKOUT_KEY)
    assert undo.count() == 0
    save(0, "14")
    one = get_store(page, WORKOUT_KEY)
    save(1, "14")
    two = get_store(page, WORKOUT_KEY)
    save(1, "41")
    press(False)
    assert get_store(page, WORKOUT_KEY)["logs"][-1]["kg"] == 41
    press(True)
    assert "from 41 kg × 10 reps to 14 kg × 10 reps" in messages[-1], messages
    assert get_store(page, WORKOUT_KEY) == two

    # Unsaved typing is protected before anything is removed.
    page.locator('input[name="kg0"]').fill("99")
    press(False)
    assert messages[-1] == "Discard your unsaved set changes?"
    assert page.locator('input[name="kg0"]').input_value() == "99"
    assert get_store(page, WORKOUT_KEY) == two

    # A reload loses the in-memory history but the last added set can still be removed.
    page.once("dialog", lambda dialog: dialog.accept())
    open_workout()
    press(True)
    assert "Remove set 2 of Synthetic seated press (14 kg × 10 reps)" in messages[-1], messages
    assert get_store(page, WORKOUT_KEY) == one
    assert "1 / 2 sets logged" in page.locator(".train-progress").inner_text()
    page.locator('[data-action="focus-toggle"]').click()
    press(True)
    assert get_store(page, WORKOUT_KEY) == empty
    assert "Set 1 of 2" in page.locator(".v152-focus-header").inner_text()
    assert undo.count() == 0
    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
    page.close()


def check_stats(context, base, errors):
    """The Stats page shows hand-checked V-taper totals, fits small phones and writes nothing."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.clock.set_fixed_time("2026-10-30T12:00:00")
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    page.evaluate("""async key => {
      const c = await import('./core.js'), v = await import('./v-taper.js');
      const s = v.addTaper(c.emptyState()).state;
      for (const t of s.templates) s.assignments[t.day] = t.id;
      for (const t of s.templates.slice(0, 3)) t.exercises.forEach((e, x) => {
        for (let n = 1; n <= e.sets; n++) s.logs.push({id: [t.id, x, n].join(), date: c.addDays('2026-10-26', t.day),
          templateId: t.id, exerciseIndex: x, set: n, kg: 10, reps: 10, rpe: 8, rest: 90, notes: '', tempo: ''});
      });
      localStorage.setItem(key, JSON.stringify(s));
    }""", WORKOUT_KEY)
    page.reload(wait_until="domcontentloaded")
    before = page.evaluate("() => JSON.stringify({...localStorage})")
    # Home: the workout first, this week's gaps, and one tap into the right logging mode.
    home = " ".join(page.locator("#main").inner_text().split())
    for text in ("Lower B", "5 exercises · 9 sets", "PT review required", "8 Covered 4 Started 1 Not yet",
                 "Not yet: Hamstrings", "Today’s workout trains all of these", "8 of 8 Lats", "All time Since"):
        assert text in home, (text, home)
    for width in (320, 390, 428):
        page.set_viewport_size({"width": width, "height": 844})
        layout = page.evaluate("""() => ({wide: document.documentElement.scrollWidth > innerWidth,
          small: [...document.querySelectorAll('#main button, #main a')].filter(b => b.offsetHeight < 44).map(b => b.textContent),
          start: document.querySelector('.hm-start').getBoundingClientRect().bottom < 480})""")
        assert layout == {"wide": False, "small": [], "start": True}, (width, layout)
    page.get_by_role("button", name="Start in Focus Mode").click()
    assert page.locator('[data-action="save-controlled"]').count() == 1
    assert page.locator("#active-date").input_value() == "2026-10-30"
    go(page, "dashboard")
    page.get_by_role("button", name="Standard logging").click()
    assert page.locator('[data-action="save-controlled"]').count() == 0
    assert page.locator("#active-workout option:checked").inner_text().endswith("Lower B [PT Review]")
    go(page, "dashboard")
    lifts_up = page.locator(".hm-life-row > span").nth(2).locator("strong").inner_text()
    page.locator(".hm-life").click()
    if lifts_up != "–":
        assert f"All time: {lifts_up} lifts up" in page.locator("#st-lifetime").inner_text()
    go(page, "dashboard")
    page.locator(".hm-tile").filter(has_text="Waist").click()
    assert page.locator("[data-body='waist']").is_visible()
    # Week: the answer first, [PT Review] sets never "to go", and "See all" keeps the chosen week.
    page.locator("[data-action='stats-tab'][data-value='week']").click()
    week = " ".join(page.locator(".wk").inner_text().split())
    for text in ("Yes, apart from sets marked [PT Review].", "42 of 51 planned sets", "9 sets marked [PT Review] are not counted as to go",
                 "3 of 4 workouts finished", "Tue Lower A [PT Review]", "Hamstrings 0 of 2 sets Not yet",
                 "No weight saved yet", "All-time sets 42", "Thu 29 Oct Upper B 16"):
        assert text in week, (text, week)
    # Every design shows the same counts, and choosing one keeps the picker open.
    page.locator(".wk-design summary").click()
    for design in ("line", "chart", "left", "tally", "app", "blend", "bold", "blue", "gold", "orange", "green", "lime", "calm"):
        page.locator(f".wk-design [data-value='{design}']").click()
        assert page.locator(f".wk-design [data-value='{design}'][aria-pressed='true']").is_visible()
        shown = " ".join(page.locator(".wk").inner_text().split())
        for text in ("Yes, apart from sets marked [PT Review].", "42 of 51 planned sets", "3 of 4 workouts", "Lower A [PT Review]"):
            assert text in shown, (design, text, shown)
        assert page.evaluate("() => document.documentElement.scrollWidth <= innerWidth"), design
    # Only the chosen design is saved. It is then removed, so the check below still covers everything else on this page.
    stored = page.evaluate("() => ({...localStorage})")
    assert json.loads(stored.pop("fitnesspilot.preview.v101.ui.stats-views.v1"))["week"] == "tally"
    assert stored == json.loads(before)
    page.evaluate("() => localStorage.removeItem('fitnesspilot.preview.v101.ui.stats-views.v1')")
    page.locator("[data-action='week-prev']").click()
    dates = page.locator(".st-week strong").inner_text()
    page.locator("[data-action='stats-see'][data-value='muscles']").click()
    assert page.evaluate("() => document.activeElement.dataset.value") == "muscles"
    assert page.locator(".st-week strong").inner_text() == dates
    page.locator("[data-action='week-current']").click()
    page.locator("[data-action='stats-tab'][data-value='muscles']").click()
    for muscle, total, status in (("Biceps", "8 of 8 sets", "Covered"), ("Quads", "4 of 6 sets", "Started"),
                                  ("Hamstrings", "0 of 2 sets", "Not yet"), ("Side Delts", "5 of 5 sets", "Covered")):
        text = " ".join(page.locator(f"[data-muscle='{muscle}']").inner_text().split())
        assert total in text and status in text, text
    assert "42 sets saved this week · 42 counted here." in " ".join(page.locator("#st-reconcile").inner_text().split())
    page.locator("[data-action='stats-sort'][data-value='gaps']").click()
    assert page.locator("[data-muscle]").first.get_attribute("data-muscle") == "Hamstrings"
    for width in (320, 390, 428):
        page.set_viewport_size({"width": width, "height": 844})
        for tab in ("week", "muscles", "overlap", "body", "lifts"):
            page.locator(f"[data-action='stats-tab'][data-value='{tab}']").click()
            layout = page.evaluate("""() => ({
              wide: document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll('nav.bottom-tabs button')]
                .some(b => b.getBoundingClientRect().right > innerWidth || b.getBoundingClientRect().left < 0),
              small: [...document.querySelectorAll('#main button, #main summary')].filter(b => b.offsetParent && b.offsetHeight < 44).length})""")
            assert layout == {"wide": False, "small": 0}, (width, tab, layout)
    assert page.evaluate("() => JSON.stringify({...localStorage})") == before
    check_stats_views(page, before)
    # A waist reading always lands on today, even when Train last showed another date.
    go(page, "train")
    page.locator("#active-date").fill("2026-10-27")
    page.locator("#active-date").dispatch_event("change")
    go(page, "stats")
    page.locator("[data-action='stats-tab'][data-value='body']").click()
    page.locator("[data-action='open-checkin'][data-field='waist']").click()
    assert page.locator("#daily-date").input_value() == "2026-10-30"
    assert page.evaluate("() => document.activeElement.name") == "waist"
    page.keyboard.type("81.5")
    page.get_by_role("button", name="Save daily check-in").click()
    assert get_store(page, WORKOUT_KEY)["metrics"] == [
        {"date": "2026-10-30", "weight": None, "calories": None, "protein": None, "sleep": None, "recovery": None, "waist": 81.5}]
    go(page, "stats")
    assert "81.5 cm" in page.locator("[data-body='waist']").inner_text()
    page.close()


def check_app_look(context, base, errors):
    """Calm by default on every page; every other look is one tap away, is remembered, and changes no record."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.emulate_media(color_scheme="light")
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    background = "() => getComputedStyle(document.documentElement).backgroundColor"
    calm, dark = "rgb(242, 243, 241)", "rgb(16, 19, 30)"
    before = page.evaluate("() => ({...localStorage})")
    assert page.evaluate(background) == calm
    go(page, "tools")
    looks = {"blend": "rgb(16, 24, 39)", "bold": "rgb(0, 0, 0)", "blue": "rgb(243, 244, 246)", "gold": "rgb(233, 236, 239)",
             "orange": "rgb(244, 246, 249)", "green": "rgb(243, 244, 241)", "lime": "rgb(246, 249, 253)"}
    for name, colour in (("classic", dark), ("calm", calm), *looks.items(), ("classic", dark)):
        page.locator(f"[data-action='app-look'][data-value='{name}']").click()
        assert page.evaluate("() => document.activeElement.dataset.value") == name
        assert page.locator(f"[data-action='app-look'][data-value='{name}'][aria-pressed='true']").count() == 1
        assert page.evaluate(background) == colour, name
        for view in ("dashboard", "train", "daily", "plan", "stats", "tools"):
            go(page, view)
            assert page.evaluate(background) == colour or view == "stats", (name, view)
            assert page.evaluate("() => document.documentElement.scrollWidth <= innerWidth"), (name, view)
    pages = ("index", "food-diary", "nutrition", "nutrition-cheatsheet", "encrypted-backup", "compare-exports", "qa")
    for name in pages:
        page.goto(f"{base}/{name}.html", wait_until="domcontentloaded")
        assert page.evaluate("() => document.documentElement.dataset.appLook") == "classic", name
    # A separate page has the chosen look too. The Week tab keeps its own design until App is chosen there.
    views = "fitnesspilot.preview.v101.ui.stats-views.v1"
    for name in pages:
        page.evaluate("key => localStorage.setItem(key, JSON.stringify({ app: 'gold' }))", views)
        page.goto(f"{base}/{name}.html", wait_until="load")
        assert page.evaluate(background) == looks["gold"], name
    for look, colour in (("calm", calm), ("lime", looks["lime"]), ("app", looks["gold"])):
        page.evaluate("([key, look]) => localStorage.setItem(key, JSON.stringify({ app: 'gold', look }))", [views, look])
        page.goto(base + "/index.html", wait_until="domcontentloaded")
        go(page, "stats")
        assert page.evaluate(background) == colour, look
    page.evaluate("key => localStorage.setItem(key, JSON.stringify({ app: 'classic' }))", views)
    after = page.evaluate("() => ({...localStorage})")
    assert json.loads(after.pop("fitnesspilot.preview.v101.ui.stats-views.v1"))["app"] == "classic"
    before.pop("fitnesspilot.preview.v101.ui.stats-views.v1", None)
    assert after == before
    page.evaluate("() => localStorage.removeItem('fitnesspilot.preview.v101.ui.stats-views.v1')")
    page.close()


def check_daily(context, base, errors):
    """The check-in has its own date, keeps typed values, saves only the day on screen and never moves Train's date."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    asked, answer = [], {"accept": False}
    page.on("dialog", lambda d: (asked.append(d.message), d.accept() if answer["accept"] else d.dismiss()))
    page.clock.set_fixed_time("2026-10-30T23:50:00")
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    page.evaluate("""async key => { const c = await import('./core.js'); let s = c.emptyState();
      s = c.addWorkouts(s, c.parseWorkouts(c.STARTER_CSV)).state;
      localStorage.setItem(key, JSON.stringify(s)); }""", WORKOUT_KEY)
    page.reload(wait_until="domcontentloaded")
    weight, date = page.locator("#metrics-form [name=weight]"), page.locator("#daily-date")
    metrics = lambda: {m["date"]: m for m in get_store(page, WORKOUT_KEY)["metrics"]}
    empty = {"weight": None, "calories": None, "protein": None, "sleep": None, "recovery": None}

    def pick(selector, day):
        page.locator(selector).fill(day)
        page.locator(selector).dispatch_event("change")

    # Train opens Daily on the workout date, on the recovery box, and shows the saved value afterwards.
    go(page, "train")
    assert page.locator("#metrics-form").count() == 0
    pick("#active-date", "2026-10-28")
    page.locator("#train-recovery button").click()
    assert date.input_value() == "2026-10-28" and page.evaluate("() => document.activeElement.name") == "recovery"
    page.keyboard.type("4")
    page.locator("#metrics-form [type=submit]").click()
    assert metrics() == {"2026-10-28": {"date": "2026-10-28", **empty, "recovery": 4}}, metrics()
    pick("#daily-date", "2026-10-27")
    go(page, "train")
    assert page.locator("#active-date").input_value() == "2026-10-28"
    assert "4 of 5" in page.locator("#train-recovery").inner_text()
    pick("#active-date", "2026-10-31")
    page.locator("#train-recovery button").click()
    assert "Choose today or an earlier day" in page.locator("#toast").inner_text()
    assert page.locator("#active-date").count() == 1 and asked == []

    # The tab opens on today. A future or cleared date is refused, and typed values are never dropped without asking.
    go(page, "daily")
    assert date.input_value() == "2026-10-30"
    for wrong in ("2026-10-31", ""):
        pick("#daily-date", wrong)
        assert date.input_value() == "2026-10-30", wrong
    weight.fill("71.4")
    day = page.locator("[data-action='open-day'][data-value='2026-10-28']")
    day.click()
    go(page, "plan")
    page.locator(".hm-log-food").click()
    pick("#daily-date", "2026-10-28")
    assert len(asked) == 4 and set(asked) == {"Discard your unsaved check-in?"}, asked
    assert weight.input_value() == "71.4" and date.input_value() == "2026-10-30"
    page.evaluate("window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))")  # Browser Back, then Forward.
    assert weight.input_value() == "71.4"

    # Another window saves, and midnight passes: the typed weight stays, and so does its day.
    page.clock.set_fixed_time("2026-10-31T00:10:00")
    page.evaluate("""key => { const s = JSON.parse(localStorage.getItem(key)); s.metrics.push({date: '2026-10-29', weight: 70, calories: null,
      protein: null, sleep: null, recovery: null}); localStorage.setItem(key, JSON.stringify(s)); window.dispatchEvent(new Event('storage')); }""", WORKOUT_KEY)
    assert "Weight 70 kg" in page.locator("#daily-week").inner_text()
    assert weight.input_value() == "71.4" and date.input_value() == "2026-10-30"
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    assert weight.input_value() == "71.4"
    page.locator("#metrics-form [type=submit]").click()
    assert sorted(metrics()) == ["2026-10-28", "2026-10-29", "2026-10-30"] and metrics()["2026-10-30"]["weight"] == 71.4, metrics()

    # An untouched page left open on "today" moves on to the new day when the app is shown again.
    go(page, "tools")
    go(page, "daily")
    page.clock.set_fixed_time("2026-11-01T07:00:00")
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    assert date.input_value() == "2026-11-01"

    # Correcting an earlier day changes only that day.
    before = metrics()
    page.locator("[data-action='open-day'][data-value='2026-10-30']").click()
    assert weight.input_value() == "71.4" and page.evaluate("() => scrollY") == 0
    weight.fill("71.9")
    page.locator("#metrics-form [type=submit]").click()
    assert metrics() == {**before, "2026-10-30": {**before["2026-10-30"], "weight": 71.9}}, metrics()
    page.locator(".dl-head [data-action='open-day']").click()
    assert date.input_value() == "2026-11-01" and weight.input_value() == ""
    for width in (320, 390, 768):
        page.set_viewport_size({"width": width, "height": 844})
        layout = page.evaluate("""() => ({wide: document.documentElement.scrollWidth > innerWidth,
          cut: [...document.querySelectorAll('nav.bottom-tabs button')].filter(b => b.scrollWidth > b.clientWidth || b.offsetWidth < 44).length,
          small: [...document.querySelectorAll('#main button, #main a')].filter(b => b.offsetHeight < 44).length})""")
        assert layout == {"wide": False, "cut": 0, "small": 0}, (width, layout)
    page.evaluate("key => localStorage.removeItem(key)", WORKOUT_KEY)
    page.close()


def check_right_day(context, base, errors):
    """Open screens follow midnight and food saved elsewhere, and Week and the report count the same."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    main = lambda: page.locator("#main").inner_text()

    def seed(sets, kcal=450):
        page.clock.set_fixed_time("2026-11-01T23:55:00")  # A Sunday.
        page.goto(base + "/index.html", wait_until="domcontentloaded")
        page.evaluate("""async ([key, foodKey, sets, kcal]) => { const c = await import('./core.js'), v = await import('./v-taper.js');
          const s = v.addTaper(c.emptyState()).state, t = s.templates[0]; s.assignments = { 0: t.id, 6: t.id }; s.activeSets = { [t.id + '|0']: 1 };
          s.logs = sets.map((date, i) => ({ id: 'synthetic-' + i, date, templateId: t.id, exerciseIndex: 0, set: 1,
            kg: 15, reps: 10, rpe: 7, rest: 90, notes: '', tempo: '' }));
          localStorage.setItem(key, JSON.stringify(s));
          localStorage.setItem(foodKey, JSON.stringify({ version: 1, entries: [{ id: 'synthetic-meal', date: '2026-11-01', name: 'Rice', occasion: 'meal',
            servings: 1, kcal, protein: 20, carbs: null, fat: null }] })); }""", [WORKOUT_KEY, FOOD_KEY, sets, kcal])
        page.reload(wait_until="domcontentloaded")

    def midnight():
        page.clock.set_fixed_time("2026-11-02T00:10:00")
        page.evaluate("() => document.dispatchEvent(new Event('visibilitychange'))")

    # An untouched Train moves to the new day. A started workout stays until the owner switches.
    page.once("dialog", lambda dialog: dialog.accept())
    seed([])
    page.locator("button[data-page=train]:visible").first.click()
    assert page.locator("#active-date").input_value() == "2026-11-01"
    midnight()
    assert page.locator("#active-date").input_value() == "2026-11-02" and page.locator("#train-kept").count() == 0
    seed(["2026-11-01"])
    page.locator("button[data-page=train]:visible").first.click()
    midnight()
    assert page.locator("#active-date").input_value() == "2026-11-01"
    page.locator("[data-action='train-today']").click()
    assert page.locator("#active-date").input_value() == "2026-11-02" and page.locator("#train-kept").count() == 0

    # Daily follows food saved in another window, keeps what was typed, and opens the Food Diary on its own day.
    seed([])
    page.locator("button[data-page=daily]:visible").first.click()
    assert "450" in main()
    page.locator("#metrics-form [name=sleep]").fill("7")
    page.evaluate("""key => { localStorage.setItem(key, localStorage.getItem(key).replace('450', '590')); window.dispatchEvent(new StorageEvent('storage')); }""", FOOD_KEY)
    assert "590" in main() and "450" not in main()
    assert page.locator("#metrics-form [name=sleep]").input_value() == "7"
    midnight()
    assert page.locator("#metrics-form").get_attribute("data-date") == "2026-11-01"
    page.locator("#metrics-form [type=submit]").click()
    assert [m["date"] for m in get_store(page, WORKOUT_KEY)["metrics"]] == ["2026-11-01"]
    page.locator(".hm-food a").click()
    page.wait_for_function("() => document.querySelector('#fd-status')?.textContent.startsWith('Food Diary is saved')")  # The page has started.
    assert page.locator("#fd-date").input_value() == "2026-11-01", page.locator("#fd-date").input_value()

    # A later record and a reduced set count no longer split Week from the report. See all keeps the chosen week.
    seed(["2026-11-01", "2026-11-05"])
    page.locator("button[data-page=stats]:visible").first.click()
    sentence = page.locator(".wk-card strong").all_inner_texts()
    page.locator("[data-page=report]").click()
    assert page.locator("#report-week p strong").inner_text() in main() and "1 saved set is dated after" in main()
    assert "Not yet." in page.locator("#report-week p strong").inner_text() and sentence
    page.locator("button[data-page=stats]:visible").first.click()
    page.locator("[data-action='week-prev']").click()
    page.locator("[data-action='stats-tab'][data-value='body']").click()
    assert "As of 25 Oct" in main()
    page.locator("[data-action='week-current']").click()
    assert "As of" not in main()
    page.evaluate("() => localStorage.clear()")
    page.close()


def check_last_findings(context, base, errors):
    """Changing weeks keeps the keyboard's place, windows keep each other's look, and a later check-in can be corrected."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.clock.set_fixed_time("2026-10-30T10:00:00")
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    page.evaluate("""async key => { const c = await import('./core.js'); const s = c.emptyState();
      s.metrics = [{ date: '2026-10-31', weight: null, waist: null, calories: null, protein: null, sleep: null, recovery: 4 }];
      localStorage.setItem(key, JSON.stringify(s)); }""", WORKOUT_KEY)
    page.reload(wait_until="domcontentloaded")
    views = "fitnesspilot.preview.v101.ui.stats-views.v1"

    page.locator("button[data-page=stats]:visible").first.click()
    page.locator("[data-action='week-prev']").focus()
    page.keyboard.press("Enter")
    assert page.evaluate("() => document.activeElement.dataset.action") == "week-prev"
    page.keyboard.press("Enter")
    page.locator("[data-action='week-current']").focus()
    page.keyboard.press("Enter")
    assert page.evaluate("() => document.activeElement.dataset.action") == "week-prev"

    # Another window saves a look. Choosing a layout here must not put the old look back.
    page.evaluate("key => localStorage.setItem(key, JSON.stringify({ app: 'classic' }))", views)
    page.locator(".wk-design").evaluate("d => { d.open = true; }")
    page.locator(".wk-design [data-tab=week][data-value=chart]").click()
    saved = get_store(page, views)
    assert (saved["app"], saved["week"]) == ("classic", "chart"), saved

    page.locator("button[data-page=daily]:visible").first.click()
    page.locator("#daily-later .dl-day").click()
    assert page.locator("#metrics-form").get_attribute("data-date") == "2026-10-31"
    page.locator("#metrics-form [name=recovery]").fill("2")
    page.locator("#metrics-form [type=submit]").click()
    assert [(m["date"], m["recovery"]) for m in get_store(page, WORKOUT_KEY)["metrics"]] == [("2026-10-31", 2)]
    page.evaluate("() => localStorage.clear()")
    page.close()


def check_reduced_and_paused(context, base, errors):
    """Every screen follows the reduced set count, and no screen offers a paused lift. Recording a set stays possible."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.clock.set_fixed_time("2026-10-30T10:00:00")

    def seed(symptoms, active):
        page.goto(base + "/index.html", wait_until="domcontentloaded")
        page.evaluate("""async ([key, symptoms, active]) => { const c = await import('./core.js'), v = await import('./v-taper.js');
          const s = v.addTaper(c.emptyState()).state, t = s.templates[0]; s.assignments = { 4: t.id };
          for (const x of [0, 1]) s.logs.push({ id: 'earlier-' + x, date: '2026-10-23', templateId: t.id, exerciseIndex: x, set: 1,
            kg: 15, reps: 10, rpe: 7, rest: 90, notes: '', tempo: '' });
          if (active) s.activeSets = { [t.id + '|0']: 1 };
          s.symptomLogs = symptoms.map(e => ({ id: 'synthetic', date: '2026-10-30', timepoint: 'before', templateId: null, exerciseIndex: null,
            side: 'right', location: 'none', severity: 0, tingling: false, numbness: false, functionChange: 'none', notes: '',
            createdAt: '2026-10-30T09:00:00.000Z', ...e }));
          localStorage.setItem(key, JSON.stringify(s)); }""", [WORKOUT_KEY, symptoms, active])
        page.reload(wait_until="domcontentloaded")

    save = page.locator("[data-action='save-controlled']")
    field = lambda name: page.locator(f"#sets-form [name={name}]")
    main = lambda: page.locator("#main").inner_text()

    # One of two sets: Focus Mode moves on, and Train counts like Home.
    seed([], True)
    page.get_by_role("button", name="Start in Focus Mode").click()
    assert "Set 1 of 1" in page.locator(".v152-focus-header").inner_text()
    save.click()
    assert page.locator(".v152-exercise-picker summary").inner_text().startswith("Exercise 2")
    assert "1 / 15 sets logged" in page.locator(".train-progress").inner_text()
    go(page, "dashboard")
    assert "1 of 15 sets saved" in main()

    # Weakness: no start button, empty boxes, nothing saved in one tap, and a typed set is still recorded.
    seed([{"functionChange": "new_weakness"}], False)
    assert "Every lift today is paused" in main() and "in Focus Mode" not in main(), main()
    page.get_by_role("button", name="Open workout").click()
    if save.count() == 0:
        page.locator("[data-action='focus-toggle']").first.click()
    assert [field("kg0").input_value(), field("reps0").input_value()] == ["", ""]
    assert save.inner_text() == "Record a set you did · controlled form"
    save.click()
    assert len(get_store(page, WORKOUT_KEY)["logs"]) == 2
    field("kg0").fill("10")
    field("reps0").fill("8")
    save.click()
    assert len(get_store(page, WORKOUT_KEY)["logs"]) == 3
    assert "Next:" not in page.locator("#toast").inner_text() and field("kg0").input_value() == "10"

    # Logging the symptom in Train empties the boxes at once, and leaves no unfinished set behind.
    seed([], False)
    page.get_by_role("button", name="Start in Focus Mode").click()
    assert field("kg0").input_value() == "15"
    symptom = lambda name: page.locator(f"#symptom-form [name={name}]")
    for name, value in (("templateId", ""), ("timepoint", "before"), ("side", "none"), ("location", "none"), ("functionChange", "new_weakness")):
        symptom(name).select_option(value)
    symptom("severity").fill("0")
    page.locator("#symptom-form [type=submit]").click()
    assert len(get_store(page, WORKOUT_KEY)["symptomLogs"]) == 1
    assert [field("kg0").input_value(), field("reps0").input_value()] == ["", ""]
    page.reload(wait_until="domcontentloaded")
    page.locator(".hm-food").wait_for()
    page.close()


def check_keep_typing(context, base, errors):
    """Unsaved entries come back after a reload, a typed food survives a day change, and a later workout day is asked about."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    asked, answer = [], {"accept": True}
    page.on("dialog", lambda d: (asked.append(d.message), d.accept() if answer["accept"] else d.dismiss()))
    page.clock.set_fixed_time("2026-10-29T10:00:00")
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    page.evaluate("""async ([key, food]) => { const c = await import('./core.js'), v = await import('./v-taper.js');
      const s = v.addTaper(c.emptyState()).state; s.assignments = { 4: s.templates[0].id };
      localStorage.setItem(key, JSON.stringify(s)); localStorage.removeItem(food); }""", [WORKOUT_KEY, FOOD_KEY])
    page.reload(wait_until="domcontentloaded")

    # A set for tomorrow is asked about.
    page.get_by_role("button", name="Open next workout").click()
    page.locator("#train-later").wait_for()
    if page.locator("[data-action='save-controlled']").count():
        page.locator("[data-action='focus-toggle']").first.click()
    page.locator("#sets-form [name=kg0]").fill("15")
    page.locator("#sets-form [name=reps0]").fill("10")
    page.locator("#sets-form [name=done0]").check()
    answer["accept"] = False
    page.locator("#sets-form [type=submit]").click()
    assert asked == ["This is Friday 30 October, not today. Save it there?"] and not get_store(page, WORKOUT_KEY)["logs"], asked
    answer["accept"] = True
    page.locator("#train-later button").click()
    assert page.locator("#active-date").input_value() == "2026-10-29" and page.locator("#train-later").count() == 0

    # A symptom entry and a check-in come back, marked as unsaved, and can be given up.
    page.locator("#symptom-form [name=notes]").fill("synthetic, unsaved")
    page.reload(wait_until="domcontentloaded")
    page.locator("#symptom-form .form-draft-note").wait_for()
    assert page.locator("#symptom-form [name=notes]").input_value() == "synthetic, unsaved"
    page.locator("[data-action='form-draft-discard']").click()
    assert page.locator(".form-draft-note").count() == 0 and page.locator("#symptom-form [name=notes]").input_value() == ""
    go(page, "daily")
    page.locator("#metrics-form [name=weight]").fill("80")
    page.reload(wait_until="domcontentloaded")
    page.locator("#metrics-form .form-draft-note").wait_for()
    page.locator("#metrics-form [type=submit]").click()
    assert page.locator(".form-draft-note").count() == 0 and get_store(page, WORKOUT_KEY)["metrics"][0]["weight"] == 80
    assert not get_store(page, WORKOUT_KEY).get("symptomLogs")

    # Food: the day can change, the page can reload, and quick-add asks first.
    page.goto(base + "/food-diary.html", wait_until="domcontentloaded")
    page.locator("#fd-name").fill("Synthetic soup")
    page.locator("#fd-date").fill("2026-10-28")
    page.locator("#fd-date").dispatch_event("change")
    page.reload(wait_until="domcontentloaded")
    assert [page.locator("#fd-name").input_value(), page.locator("#fd-date").input_value()] == ["Synthetic soup", "2026-10-28"]
    answer["accept"] = False
    page.locator("#fd-staple-three").click()
    assert asked[-1] == "Discard the food you are typing?" and page.locator("#fd-name").input_value() == "Synthetic soup"
    page.locator("#fd-save").click()
    assert [(food["name"], food["date"]) for food in get_store(page, FOOD_KEY)["entries"]] == [("Synthetic soup", "2026-10-28")]
    page.evaluate("key => localStorage.removeItem(key)", FOOD_KEY)
    page.close()


def check_symptom_entry(context, base, errors):
    """An unfinished symptom entry stays through redraws, is never dropped without asking, and keeps the exercise that was chosen."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    asked, answer = [], {"accept": False}
    page.on("dialog", lambda d: (asked.append(d.message), d.accept() if answer["accept"] else d.dismiss()))
    page.clock.set_fixed_time("2026-10-30T10:00:00")
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    page.evaluate("""async key => { const c = await import('./core.js'), v = await import('./v-taper.js');
      const s = v.addTaper(c.emptyState()).state; s.assignments = { 4: s.templates[0].id };
      localStorage.setItem(key, JSON.stringify(s)); }""", WORKOUT_KEY)
    page.reload(wait_until="domcontentloaded")
    go(page, "train")
    field = lambda name: page.locator(f"#symptom-form [name={name}]")
    entry = lambda: [field(name).input_value() for name in ("exerciseIndex", "severity", "notes")]
    other = get_store(page, WORKOUT_KEY)["templates"][1]["id"]
    field("templateId").select_option(other)
    field("exerciseIndex").select_option("3")
    field("severity").fill("4")
    field("notes").fill("synthetic, unsaved")
    typed = ["3", "4", "synthetic, unsaved"]

    # Redraws: another view, a saved set, and records from another window.
    page.locator("[data-action='focus-toggle']").first.click()
    assert entry() == typed, entry()
    if page.locator("[data-action='save-controlled']").count() == 0:
        page.locator("[data-action='focus-toggle']").first.click()
    page.locator("#sets-form [name^=kg]").first.fill("15")
    page.locator("#sets-form [name^=reps]").first.fill("10")
    page.locator("[data-action='save-controlled']").click()
    assert len(get_store(page, WORKOUT_KEY)["logs"]) == 1 and entry() == typed, entry()
    change = """([key, code, id]) => { const s = JSON.parse(localStorage.getItem(key));
      if (code === 'weight') s.metrics.push({ date: '2026-10-29', weight: 80, calories: null, protein: null, sleep: null, recovery: 4 });
      else s.templates.find(t => t.id === id).exercises[3].name = 'Another movement';
      localStorage.setItem(key, JSON.stringify(s)); window.dispatchEvent(new StorageEvent('storage')); }"""
    page.evaluate(change, [WORKOUT_KEY, "weight", other])
    assert entry() == typed and not asked, (entry(), asked)

    # Leaving asks first.
    go(page, "plan")
    page.locator("#train-recovery button").click()
    assert asked == ["Discard your unsaved symptom entry?"] * 2 and entry() == typed, (asked, entry())

    # A replaced exercise must be chosen again; it never turns into the whole workout.
    page.evaluate(change, [WORKOUT_KEY, "exercise", other])
    for name, value in (("timepoint", "before"), ("side", "left"), ("location", "calf"), ("functionChange", "none")):
        field(name).select_option(value)
    save = page.locator("#symptom-form [type=submit]")
    save.click()
    assert entry() == ["?", *typed[1:]] and not get_store(page, WORKOUT_KEY).get("symptomLogs")
    field("exerciseIndex").select_option("3")
    save.click()
    saved = get_store(page, WORKOUT_KEY)["symptomLogs"]
    assert [(e["templateId"], e["exerciseIndex"], e["severity"]) for e in saved] == [(other, 3, 4)], saved
    assert entry()[1:] == ["", ""]
    go(page, "plan")
    assert len(asked) == 2, asked

    # An exercise chosen alone is an entry too, also while it waits to be chosen again.
    go(page, "train")
    field("templateId").select_option(other)
    field("exerciseIndex").select_option("2")
    page.evaluate(change.replace("exercises[3].name = 'Another movement'", "exercises[2].name = 'Another movement too'"), [WORKOUT_KEY, "exercise", other])
    page.locator("[data-action='focus-toggle']").first.click()
    assert field("exerciseIndex").input_value() == "?"
    go(page, "plan")
    assert len(asked) == 3 and field("exerciseIndex").count() == 1, asked
    page.close()


def check_edit_clash(context, base, errors):
    """A box changed here and somewhere else is never overwritten without a choice. Boxes changed in one place are both kept."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("dialog", lambda d: d.accept())
    page.clock.set_fixed_time("2026-10-30T10:00:00")
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    page.evaluate("""async key => { const c = await import('./core.js'), v = await import('./v-taper.js');
      const s = v.addTaper(c.emptyState()).state; s.assignments = { 4: s.templates[0].id };
      s.metrics = [{ date: '2026-10-30', weight: 80, calories: null, protein: null, sleep: null, recovery: 3 }];
      localStorage.setItem(key, JSON.stringify(s)); }""", WORKOUT_KEY)
    page.reload(wait_until="domcontentloaded")
    elsewhere = lambda change: page.evaluate("""([key, change]) => { const s = JSON.parse(localStorage.getItem(key));
      if (change.set) { const t = s.templates[0], e = t.exercises[0]; s.logs = [{ id: 'synthetic-clash', date: '2026-10-30', templateId: t.id,
        exerciseIndex: 0, exerciseName: e.name, muscle: e.muscle, set: 1, rpe: null, rest: 90, notes: '', tempo: '', ...change.set }]; }
      else Object.assign(s.metrics[0], change);
      localStorage.setItem(key, JSON.stringify(s)); window.dispatchEvent(new StorageEvent('storage')); }""", [WORKOUT_KEY, change])
    box = page.locator(".edit-clash")
    checkin = lambda: [get_store(page, WORKOUT_KEY)["metrics"][0][key] for key in ("weight", "recovery")]

    go(page, "daily")
    field, save = page.locator("#metrics-form [name=recovery]"), page.locator("#metrics-form [type=submit]")
    field.fill("5")
    elsewhere({"weight": 79})
    assert box.count() == 0
    elsewhere({"recovery": 1})
    save.click()
    assert checkin() == [79, 1], checkin()
    box.get_by_role("button", name="Keep saved: 1").click()
    assert field.input_value() == "1" and box.count() == 0
    field.fill("5")
    elsewhere({"recovery": 2})
    box.get_by_role("button", name="Use mine: 5").click()
    assert checkin() == [79, 2], "choosing saves nothing by itself"
    save.click()
    assert checkin() == [79, 5], checkin()

    # A box typed back to where it started follows the newer value once the other question is settled.
    weight = page.locator("#metrics-form [name=weight]")
    weight.fill("78")
    field.fill("4")
    elsewhere({"weight": 81, "recovery": 1})
    weight.fill("79")
    box.get_by_role("button", name="Use mine: 4").click()
    assert weight.input_value() == "81" and box.count() == 0
    save.click()
    assert checkin() == [81, 4], checkin()

    # A set's numbers stay together, and a reload cannot hide the question.
    go(page, "train")
    if page.locator("[data-action='save-controlled']").count() == 0:
        page.locator("[data-action='focus-toggle']").first.click()
    page.locator("#sets-form [name=kg0]").fill("12")
    page.locator("#sets-form [name=reps0]").fill("10")
    elsewhere({"set": {"kg": 17, "reps": 8}})
    page.reload(wait_until="domcontentloaded")
    page.locator("[data-action='save-controlled']").click()
    sets = lambda: [(row["kg"], row["reps"]) for row in get_store(page, WORKOUT_KEY)["logs"]]
    assert sets() == [(17, 8)] and "Keep saved: 17 kg × 8" in box.inner_text(), (sets(), box.inner_text())
    box.get_by_role("button", name="Use mine: 12 kg × 10").click()
    page.locator("[data-action='save-controlled']").click()
    assert sets() == [(12, 10)], sets()
    page.close()

    # Food: the untouched box follows, the shared one asks.
    pages = [context.new_page(), context.new_page()]
    entry = {"id": "synthetic-clash", "date": "2026-10-30", "name": "Synthetic", "occasion": "meal", "servings": 1, "kcal": 450, "protein": 30, "carbs": None, "fat": None}
    for each in pages:
        each.on("pageerror", lambda exc: errors.append(str(exc)))
        each.clock.set_fixed_time("2026-10-30T10:00:00")
        each.goto(base + "/food-diary.html", wait_until="domcontentloaded")
        each.evaluate("([key, value]) => localStorage.setItem(key, value)", [FOOD_KEY, json.dumps({"version": 1, "entries": [entry]})])
        each.reload(wait_until="domcontentloaded")
        each.locator("#fd-list").get_by_role("button", name="Edit").click()
    here, there = pages
    here.locator("#fd-name").fill("Renamed")
    here.locator("#fd-protein").fill("31")
    there.locator("#fd-kcal").fill("590")
    there.locator("#fd-protein").fill("40")
    there.locator("#fd-save").click()
    here.locator(".edit-clash").wait_for()
    here.locator("#fd-save").click()
    food = lambda: [get_store(here, FOOD_KEY)["entries"][0][key] for key in ("name", "kcal", "protein")]
    assert food() == ["Synthetic", 590, 40], food()
    here.locator(".edit-clash").get_by_role("button", name="Use mine: 31").click()
    here.locator("#fd-save").click()
    assert food() == ["Renamed", 590, 31], food()
    for each in pages:
        each.evaluate("key => localStorage.removeItem(key)", FOOD_KEY)
        each.close()


def check_stats_views(page, before):
    """Every view shows the same totals, is remembered after a reload and leaves the records alone."""
    records = json.loads(before)
    for tab in ("muscles", "overlap"):
        check_views_of(page, tab, records)


def check_views_of(page, tab, records):
    page.locator(f"[data-action='stats-tab'][data-value='{tab}']").click()
    names = page.locator("[data-action='stats-view']").evaluate_all("all => all.map(b => b.dataset.value)")
    assert names[0] == "bars" and len(names) > 1, names
    for name in [*names[1:], "bars"]:
        page.locator(".st-view summary").focus()
        page.keyboard.press("Enter")
        choice = page.locator(f"[data-action='stats-view'][data-value='{name}']")
        choice.focus()
        page.keyboard.press("Enter")
        assert page.evaluate("() => document.activeElement.matches('.st-view summary') && !document.querySelector('.st-view').open"), name
        page.reload(wait_until="domcontentloaded")
        go(page, "stats")
        page.locator(f"[data-action='stats-tab'][data-value='{tab}']").click()
        assert page.locator(f"[data-value='{name}'][aria-pressed='true']").count() == 1, name
        if tab == "muscles":
            for muscle, done, goal in (("Biceps", 8, 8), ("Quads", 4, 6), ("Hamstrings", 0, 2), ("Side Delts", 5, 5)):
                text = " ".join(page.locator(f"[data-muscle='{muscle}']").inner_text().split())
                assert (f"{done} {goal}" if name == "table" else f"{done} of {goal}") in text, (name, text)
        else:
            text = " ".join(page.locator("[data-muscle='Biceps']").inner_text().split())
            assert ("8 sets a week becomes 8.5. Limit: 9." if name == "add" else "2 Biceps 6" if name == "balance" else "6 of 8") in text, (name, text)
        if name == "add":
            lift = page.locator("#st-add-lift")
            lift.select_option(label="Neutral close-grip lat pulldown")
            assert "No, keep it at 2 sets" in page.locator(".st-answer").inner_text()
            lift.select_option(label="Flat DB bench press")
            assert "Yes, you can add 1 set" in page.locator(".st-answer").inner_text()
            assert "6 sets a week becomes 7. Limit: 8." in page.locator("[data-muscle='Chest']").inner_text()
            assert page.evaluate("() => document.activeElement.id") == "st-add-lift"
            assert page.get_by_role("button", name="Add set 3 to Train").is_visible()
        if name == "flow":
            page.locator("[data-action='stats-muscle'][data-value='Triceps']").focus()
            page.keyboard.press("Enter")
            assert "Triceps gets 4 of its 6 weekly sets" in " ".join(page.locator(".st-from").inner_text().split())
            assert page.evaluate("() => document.activeElement.dataset.value") == "Triceps"
        for width in (320, 390, 428):
            page.set_viewport_size({"width": width, "height": 844})
            layout = page.evaluate("""() => ({wide: document.documentElement.scrollWidth > innerWidth,
              cut: [...document.querySelectorAll('.st-card *')].filter(e => !e.children.length && e.clientWidth && e.scrollWidth > e.clientWidth + 1).length,
              small: [...document.querySelectorAll('#main button, #main summary')].filter(b => b.offsetParent && b.offsetHeight < 44).length})""")
            assert layout == {"wide": False, "cut": 0, "small": 0}, (name, width, layout)
        stored = json.loads(page.evaluate("() => JSON.stringify({...localStorage})"))
        stored.pop("fitnesspilot.preview.v101.ui.stats-views.v1")
        assert stored == records, name


def check_add_set(context, base, errors):
    """A yes answer can be added to Train, saved and counted; nothing else changes, and cancelling changes nothing."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.clock.set_fixed_time("2026-10-30T12:00:00")
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    page.evaluate("""async ([key, view]) => {
      const c = await import('./core.js'), v = await import('./v-taper.js');
      const s = v.addTaper(c.emptyState()).state;
      s.templates.forEach((t, i) => { t.id = 'w' + i; s.assignments[t.day] = t.id; });
      for (const set of [1, 2]) s.logs.push({id: 'r' + set, date: '2026-10-26', templateId: 'w0', exerciseIndex: 0, exerciseName: s.templates[0].exercises[0].name,
        muscle: 'Lats', set, kg: 20, reps: 10, rpe: 8, rest: 150, notes: '', tempo: ''});
      localStorage.setItem(view, JSON.stringify({overlap: 'add'}));
      localStorage.setItem(key, JSON.stringify(s));
    }""", [WORKOUT_KEY, "fitnesspilot.preview.v101.ui.stats-views.v1"])
    page.reload(wait_until="domcontentloaded")
    stored = lambda: json.loads(page.evaluate("key => localStorage.getItem(key)", WORKOUT_KEY))
    before = stored()
    go(page, "stats")
    page.locator("[data-action='stats-tab'][data-value='overlap']").click()
    button = page.get_by_role("button", name="Add set 3 to Train")
    box = button.bounding_box()
    assert box["height"] >= 44 and box["x"] + box["width"] <= page.viewport_size["width"], box
    page.once("dialog", lambda dialog: dialog.dismiss())
    button.click()
    assert stored() == before, "cancelling changes nothing"
    asked = []
    page.once("dialog", lambda dialog: (asked.append(dialog.message), dialog.accept()))
    button.click()
    assert "Do 3 sets of" in asked[0]
    assert "No, keep it at 3 sets" in page.locator(".st-answer").inner_text() and button.count() == 0
    after = stored()
    assert after["templates"][0]["exercises"][0].pop("sets") == 3
    before["templates"][0]["exercises"][0].pop("sets")
    assert after == before, "only the one set count changes"
    go(page, "train")
    page.locator("#active-date").fill("2026-10-26")
    page.locator("#active-date").dispatch_event("change")
    form = page.locator("#sets-form")
    for name, value in (("kg2", "20"), ("reps2", "9")):
        form.locator(f"[name={name}]").fill(value)
    form.locator("[name=done2]").check()
    form.locator("[type=submit]").first.click()
    rows = [log for log in stored()["logs"] if log["exerciseIndex"] == 0]
    assert [(r["set"], r["reps"]) for r in rows] == [(1, 10), (2, 10), (3, 9)], rows
    go(page, "stats")
    page.locator("[data-action='stats-tab'][data-value='muscles']").click()
    assert "3 of 9" in " ".join(page.locator("[data-muscle='Lats'], .st-muscle, main").first.inner_text().split())


def check_archive(context, base, errors):
    """Older versions stay out of the lists, except when scheduled or used that day, and records never change."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.clock.set_fixed_time("2026-10-30T12:00:00")
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    page.evaluate("""async key => {
      const c = await import('./core.js'), v = await import('./v-taper.js'), a = await import('./v103-data.js');
      const s = c.addWorkouts(v.addTaper(c.emptyState(), i => 'new' + Math.random()).state, a.v103Templates(), false).state;
      s.templates.forEach((t, i) => { t.id = 'w' + i; });
      s.assignments[0] = 'w4';
      const old = s.templates[5];
      s.logs.push({id: 'one', date: '2026-10-22', templateId: old.id, exerciseIndex: 0, set: 1, kg: 10, reps: 10, rpe: 8, rest: 90, notes: '', tempo: ''});
      localStorage.setItem(key, JSON.stringify(s));
    }""", WORKOUT_KEY)
    page.reload(wait_until="domcontentloaded")
    records = page.evaluate("key => localStorage.getItem(key)", WORKOUT_KEY)
    unchanged = lambda: page.evaluate("key => localStorage.getItem(key)", WORKOUT_KEY) == records
    ids = lambda selector: page.locator(selector + " option").evaluate_all("all => all.map(o => o.value).filter(Boolean)")
    new = ["w0", "w1", "w2", "w3"]
    go(page, "train")
    assert ids("#active-workout") == ids("#symptom-template") == [*new, "w4"], ids("#active-workout")
    page.locator("#active-date").fill("2026-10-22")
    page.locator("#active-date").dispatch_event("change")
    assert ids("#active-workout") == [*new, "w4", "w5"], "a day shows the workout used then"
    page.locator("#active-date").fill("2026-10-30")
    page.locator("#active-date").dispatch_event("change")
    go(page, "plan")
    assert ids("#day1") == [*new, "w4"]
    assert page.locator(".codex-library-entry").count() == 5
    assert page.get_by_text("Still on an older version: Mon.").is_visible()
    assert not page.locator("#v103-import").is_visible() and not page.locator(".plan-archived").is_visible()
    # Unsaved schedule choices survive a move; a workout chosen above cannot be archived.
    page.locator("#day2").select_option("w0")
    page.locator("#plan-older > summary").click()
    assert page.locator(".plan-archived li").count() == 3
    layout = page.evaluate("""() => ({wide: document.documentElement.scrollWidth > innerWidth,
      small: [...document.querySelectorAll('#plan-older button')].filter(b => b.offsetParent && b.offsetHeight < 44).length})""")
    assert layout == {"wide": False, "small": 0}, layout
    page.locator("[data-action='archive-show'][data-value='w5']").focus()
    page.keyboard.press("Enter")
    assert "w5" in ids("#day1") and page.locator("#day2").input_value() == "w0"
    assert page.locator("#plan-older").evaluate("el => el.open") and page.locator(".plan-archived li").count() == 2
    for value, gone in (("w0", False), ("w1", True)):
        entry = page.locator(".codex-library-entry").filter(has=page.locator(f"[data-action='archive-hide'][data-value='{value}']"))
        entry.locator("summary").click()
        entry.locator("[data-action='archive-hide']").click()
        assert (value not in ids("#day1")) == gone, value
    assert unchanged()
    page.reload(wait_until="domcontentloaded")
    go(page, "plan")
    assert ids("#day1") == ["w0", "w2", "w3", "w4", "w5"] and not page.locator("#plan-older").evaluate("el => el.open")
    # Leaving the schedule archives an older plan. Adding it again brings the saved copy back without a duplicate.
    page.locator("#day0").select_option("")
    page.locator("#schedule-form button[type=submit]").click()
    assert "w4" not in ids("#day1") and get_store(page, WORKOUT_KEY)["assignments"] == {}
    records = page.evaluate("key => localStorage.getItem(key)", WORKOUT_KEY)
    page.locator("#plan-older > summary").click()
    page.get_by_role("button", name="Preview V10.3 import").click()
    page.get_by_role("button", name="Confirm and add V10.3 templates").click()
    assert ids("#day1") == ["w0", "w2", "w3", "w4", "w5", "w6", "w7"] and unchanged()
    page.close()


def check_keep_awake(context, base, errors):
    """The screen lock follows today's open workout and never touches either record store."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.add_init_script("""
        window.locks = [];
        Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => {
            const lock = new EventTarget();
            lock.released = false;
            lock.release = async () => { lock.released = true; lock.dispatchEvent(new Event('release')); };
            window.locks.push(lock);
            return lock;
        } } });
    """)
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    set_seed(page, create_fixtures())
    page.reload(wait_until="domcontentloaded")
    before = page.evaluate("key => localStorage.getItem(key)", WORKOUT_KEY)

    def held(count):
        page.wait_for_function("n => window.locks.filter(lock => !lock.released).length === n", arg=count, timeout=5000)

    go(page, "train")
    page.locator("#active-workout").select_option(index=1)
    held(0)
    page.locator("#fp-rest-toggle").click()
    assert not page.locator("#fp-awake").is_checked()
    page.locator("#fp-awake").check()
    held(1)
    assert page.locator("#fp-awake-note").inner_text().startswith("On now")
    for width in (320, 390):
        page.set_viewport_size({"width": width, "height": 844})
        box = page.locator("#fp-rest-panel").bounding_box()
        assert box["x"] >= 0 and box["x"] + box["width"] <= width and box["y"] >= 0, box
    page.locator("#fp-rest-hide").click()
    go(page, "stats")
    held(0)
    go(page, "train")
    held(1)
    page.locator("#active-date").fill("2026-01-05")
    page.locator("#active-date").dispatch_event("change")
    held(0)
    assert page.evaluate("key => localStorage.getItem(key)", WORKOUT_KEY) == before

    # Finishing: still held after the first set, released by the last one.
    page.reload(wait_until="domcontentloaded")
    go(page, "train")
    page.locator("#active-workout").select_option(index=1)
    held(1)
    form = page.locator("#sets-form")
    for index, count in ((0, 1), (1, 0)):
        form.locator(f'[name="kg{index}"]').fill("10")
        form.locator(f'[name="reps{index}"]').fill("8")
        form.locator(f'[name="done{index}"]').check()
        form.locator('button[type="submit"]').click()
        held(count)
    page.wait_for_timeout(750)
    page.locator('[data-action="finish-back"]').click()
    assert "2 / 2 sets logged" in page.locator(".train-progress").inner_text()
    page.close()


def check_set_draft(context, base, errors):
    """Typing survives a reload, is never saved by itself, and ends when saved or discarded."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    fixtures = create_fixtures()
    set_seed(page, fixtures)
    page.reload(wait_until="domcontentloaded")
    form, note = page.locator("#sets-form"), page.locator("#draft-note")
    draft = lambda: page.evaluate("() => [sessionStorage, localStorage].map(s => s.getItem("
                                  "'fitnesspilot.preview.v101.ui.set-draft.v1')).find(Boolean) ?? null")

    def reload():
        page.reload(wait_until="domcontentloaded")
        page.locator("nav.bottom-tabs button").first.wait_for()

    go(page, "train")
    page.locator("#active-workout").select_option(index=1)
    assert draft() is None, "looking at a set is not a draft"
    reload()
    assert page.locator(".hm-today").count() == 1 and note.count() == 0

    # Focus Mode: weight, a shortcut button, reps left and technique all come back, on the same set.
    go(page, "train")
    page.locator("#active-workout").select_option(index=1)
    page.locator('[data-action="focus-toggle"]').click()
    page.locator('[data-focus-set="1"]').last.click()
    before = get_store(page, WORKOUT_KEY)
    form.locator('[name="kg1"]').fill("17.5")
    form.locator('[name="reps1"]').fill("9")
    page.locator('[data-action="quick-reps-plus"]').click()
    form.locator('label:has(input[name="rir1"][value="2"])').click()
    form.locator('[name="technique"]').select_option("unstable")
    for _ in range(2):
        reload()
        assert note.is_visible() and note.inner_text().startswith("Not saved yet")
        got = [form.locator(f'[name="{name}"]').input_value() for name in ("kg1", "reps1", "rpe1", "technique")]
        assert got == ["17.5", "10", "8", "unstable"], got
        assert form.locator('input[name="rir1"][value="2"]').is_checked()
        assert "17.5 kg × 10" in page.locator('[data-action="save-controlled"]').inner_text()
        assert get_store(page, WORKOUT_KEY) == before, "restoring must not save a set"
    for width in (320, 390):
        page.set_viewport_size({"width": width, "height": 844})
        assert page.evaluate("() => document.documentElement.scrollWidth <= innerWidth")

    # Leaving still asks. Staying keeps the draft; discarding removes it for good.
    page.once("dialog", lambda dialog: dialog.dismiss())
    page.locator("nav.bottom-tabs button[data-page='stats']").click()
    assert form.count() == 1 and draft()
    page.once("dialog", lambda dialog: dialog.accept())
    page.locator('[data-action="draft-discard"]').click()
    assert draft() is None and note.count() == 0
    reload()
    assert note.count() == 0 and get_store(page, WORKOUT_KEY) == before

    # Two tabs: saving in the first must not delete newer typing in the second.
    def open_set(tab):
        go(tab, "train")
        tab.locator("#active-workout").select_option(index=1)

    other = context.new_page()
    other.on("pageerror", lambda exc: errors.append(str(exc)))
    other.goto(base + "/index.html", wait_until="domcontentloaded")
    open_set(page)
    open_set(other)
    form.locator('[name="kg0"]').fill("11")
    other.locator('#sets-form [name="kg1"]').fill("44")
    page.once("dialog", lambda dialog: dialog.accept())
    page.locator("nav.bottom-tabs button[data-page='stats']").click()
    other.reload(wait_until="domcontentloaded")
    assert other.locator('#sets-form [name="kg1"]').input_value() == "44"
    # A fresh tab stands for the app reopened after the phone closed it.
    fresh = context.new_page()
    fresh.goto(base + "/index.html", wait_until="domcontentloaded")
    assert fresh.locator('#sets-form [name="kg1"]').input_value() == "44"
    fresh.close()
    # Typing in one tab last must not replace what the other shows after its own reload.
    open_set(page)
    form.locator('[name="kg0"]').fill("12")
    other.reload(wait_until="domcontentloaded")
    assert other.locator('#sets-form [name="kg1"]').input_value() == "44"
    reload()
    assert form.locator('[name="kg0"]').input_value() == "12"
    page.once("dialog", lambda dialog: dialog.accept())
    page.locator('[data-action="draft-discard"]').click()
    other.once("dialog", lambda dialog: dialog.accept())
    other.locator('[data-action="draft-discard"]').click()
    assert draft() is None
    other.close()

    # Standard logging: ticks come back too, and one save records the set once and ends the draft.
    go(page, "train")
    page.locator("#active-workout").select_option(index=1)
    form.locator('[name="kg0"]').fill("12.5")
    form.locator('[name="done0"]').check()
    reload()
    assert form.locator('[name="done0"]').is_checked() and form.locator('[name="kg0"]').input_value() == "12.5"
    form.locator('button[type="submit"]').click()
    after = get_store(page, WORKOUT_KEY)
    assert len(after["logs"]) == len(before["logs"]) + 1 and after["logs"][-1]["kg"] == 12.5
    assert draft() is None
    reload()
    assert note.count() == 0 and get_store(page, WORKOUT_KEY) == after
    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
    page.close()


def check_load_help(context, base, errors):
    """One missing file must leave help on screen, not a blank page, and never touch saved data."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    page.locator("nav.bottom-tabs button").first.wait_for()
    assert page.locator(".boot-help").count() == 0
    before = page.evaluate("() => JSON.stringify({...localStorage})")
    context.route("**/muscle-stats.js", lambda route: route.abort())
    page.close()
    page = context.new_page()
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    help_card = page.locator(".boot-help")
    assert not help_card.is_visible()
    help_card.wait_for(state="visible", timeout=8000)
    assert "does not delete your saved workouts" in help_card.inner_text()
    for width in (320, 390):
        page.set_viewport_size({"width": width, "height": 844})
        assert page.evaluate("() => document.documentElement.scrollWidth <= innerWidth")
    assert [link.inner_text() for link in help_card.locator("a").all()] == ["Try again", "Download my records"]
    assert all(link.bounding_box()["height"] >= 44 for link in help_card.locator("a").all())
    context.unroute("**/muscle-stats.js")
    help_card.get_by_role("link", name="Try again").click()
    page.locator(".hm-today").wait_for()
    assert page.locator(".boot-help").count() == 0
    assert page.evaluate("() => JSON.stringify({...localStorage})") == before
    page.close()


def check_two_tap(context, base, errors):
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    fixtures = create_fixtures()
    state = fixtures[WORKOUT_KEY]
    template = state["templates"][0]
    press = template["exercises"][0]
    template["exercises"] = [press] + [{**press, "name": f"Synthetic {name} (SS1)"} for name in ("curl", "extension")]
    day = "2026-10-29"
    state["logs"] = [dict(id=f"earlier-{e}-{s}", date="2026-10-26", templateId=template["id"], exerciseIndex=e,
                          set=s, kg=10, reps=10, rpe=7, rest=90, notes="", tempo="")
                     for e in range(3) for s in (1, 2)]
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    page.locator("nav.bottom-tabs").wait_for()
    set_seed(page, fixtures)
    controlled = page.locator('[data-action="save-controlled"]')
    title = page.locator(".codex-log-panel .card-head h2")
    form = page.locator("#sets-form")

    def today():
        return [row for row in get_store(page, WORKOUT_KEY)["logs"] if row["date"] == day]

    def open_focus():
        page.reload(wait_until="domcontentloaded")
        go(page, "train")
        page.locator("#active-date").fill(day)
        page.locator("#active-date").dispatch_event("change")
        page.locator("#active-workout").select_option(template["id"])
        page.locator('[data-action="focus-toggle"]').click()

    def tap_set():
        form.locator('label:has(input[type="radio"][value="2"])').first.click()
        controlled.click()

    open_focus()

    form.locator('[name="technique"]').select_option("unstable")
    controlled.click()
    assert today() == [] and form.locator('[name="technique"]').input_value() == "unstable"
    form.locator('[name="technique"]').select_option("")
    form.locator('[name="reps0"]').fill("")
    controlled.click()
    assert today() == [] and form.locator('[name="technique"]').input_value() == ""
    form.locator('[name="reps0"]').fill("9")
    assert controlled.inner_text() == "Save 10 kg × 9 · controlled form"
    page.locator('[data-action="quick-reps-plus"]').click()
    assert controlled.inner_text() == "Save 10 kg × 10 · controlled form"
    page.locator('[data-action="quick-reps-minus"]').click()

    # Two taps save one set; the second tap of a double tap is ignored.
    form.locator('label:has(input[type="radio"][value="2"])').first.click()
    # Press whatever button is there straight after the save, so the next set is really hit.
    controlled.evaluate("""button => {
        button.click();
        document.querySelector('[data-action="save-controlled"]').click();
        document.querySelector('#sets-form button[type="submit"]').click();
    }""")
    assert [(r["set"], r["reps"], r["rpe"], r["technique"]) for r in today()] == [(1, 9, 8, "controlled")]
    page.wait_for_timeout(750)
    form.locator('button[type="submit"]').click()
    assert "technique" not in today()[-1] and today()[-1]["rpe"] is None

    # Automatic rest: off by default, then only after a completed superset round.
    clock = page.locator("#fp-rest-fab-clock")
    assert clock.is_hidden()
    page.clock.set_fixed_time(day + "T12:00:00")
    page.locator("#fp-rest-toggle").click()
    page.locator("#fp-rest-auto").check()
    page.locator("#fp-rest-hide").click()

    # A save the browser refuses must not start a rest.
    before = get_store(page, WORKOUT_KEY)
    page.evaluate("() => { window.realSet = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw Error('full'); }; }")
    controlled.click()
    page.evaluate("() => { Storage.prototype.setItem = window.realSet; }")
    assert get_store(page, WORKOUT_KEY) == before and clock.is_hidden()
    open_focus()

    order = []
    for index in range(4):
        order.append(title.inner_text().strip().split()[1])
        if index in (1, 2):
            # Reopening mid-pair or between rounds resumes at the set that was due next.
            open_focus()
            assert title.inner_text().strip().split()[1] == order[-1]
        tap_set()
        assert clock.is_visible() == (index == 1), (index, clock.is_visible())
        if index == 0:
            assert "Next: set 1 of Synthetic extension (SS1)." in page.locator("#toast").inner_text()
    assert order == ["curl", "extension", "curl", "extension"], order
    # The last set opens the finish screen; the workout stays one tap away.
    page.wait_for_timeout(750)
    page.locator('[data-action="finish-back"]').click()
    assert len(today()) == 6 and "6 / 6 sets logged" in page.locator(".train-progress").inner_text()

    # Standard logging: unticking a saved set asks first, then removes only that set.
    page.locator('[data-action="focus-toggle"]').click()
    page.locator('[data-exercise="0"]').click()
    before = get_store(page, WORKOUT_KEY)
    form.locator('[name="done0"]').uncheck()
    page.once("dialog", lambda dialog: dialog.dismiss())
    form.locator('button[type="submit"]').click()
    assert get_store(page, WORKOUT_KEY) == before and not form.locator('[name="done0"]').is_checked()
    messages = []
    page.once("dialog", lambda dialog: (messages.append(dialog.message), dialog.accept()))
    form.locator('button[type="submit"]').click()
    assert "You unticked set 1 (10 kg × 9 reps)" in messages[0], messages
    assert [(r["exerciseIndex"], r["set"]) for r in today()] == [(0, 2), (1, 1), (2, 1), (1, 2), (2, 2)]
    form.locator('[name="done1"]').uncheck()
    page.once("dialog", lambda dialog: dialog.accept())
    form.locator('button[type="submit"]').click()
    assert all(r["exerciseIndex"] for r in today())
    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
    page.close()


def check_batch_csv(context, base, errors):
    from playwright.sync_api import expect

    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    fixtures = create_fixtures()
    set_seed(page, fixtures)
    page.reload(wait_until="domcontentloaded")
    go(page, "train")

    def file(name, text):
        return {"name": name, "mimeType": "text/csv", "buffer": text.encode()}

    header = "date,workout,exercise,set,kg,reps\n"
    a = file("day-one.csv", header + "2026-10-27,Synthetic upper-body workout,Synthetic seated press,1,10,8\n")
    b = file("day-two.csv", header + "2026-10-28,Synthetic upper-body workout,Synthetic seated press,1,12,8\n")
    upload = page.locator("#completed-workout-file")
    preview = page.locator(".completed-csv-preview")
    before = get_store(page, WORKOUT_KEY)
    upload.set_input_files([a, b])
    expect(preview).to_contain_text("2 new working set(s)")
    assert get_store(page, WORKOUT_KEY) == before
    preview.get_by_role("button", name="Cancel", exact=True).click()
    assert get_store(page, WORKOUT_KEY) == before
    upload.set_input_files([a, b, a])
    expect(preview).to_contain_text("1 batch duplicates")
    page.locator("#completed-import-backup-ack").check()
    page.once("dialog", lambda dialog: dialog.accept())
    preview.get_by_role("button", name="Import 2 completed set(s)").click()
    assert len(get_store(page, WORKOUT_KEY)["logs"]) == len(before["logs"]) + 2
    saved = get_store(page, WORKOUT_KEY)
    upload.set_input_files([a, b])
    expect(preview).to_contain_text("All completed rows already exist")
    assert get_store(page, WORKOUT_KEY) == saved
    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]

    page.goto(base + "/food-diary.html", wait_until="domcontentloaded")
    header = "date,name,occasion,servings,kcal,protein,carbs,fat\n"
    a = file("food-one.csv", header + "2026-10-29,Synthetic new meal,meal,1,100,5,10,3\n")
    b = file("food-two.csv", header + "2026-10-30,Synthetic new meal,meal,1,200,,20,4\n")
    upload = page.locator("#fd-csv-file")
    preview = page.locator("#fd-csv-preview")
    before = get_store(page, FOOD_KEY)
    upload.set_input_files([a, b])
    expect(preview).to_contain_text("2 new, 0 corrected, 0 unchanged")
    assert get_store(page, FOOD_KEY) == before
    preview.get_by_role("button", name="Cancel CSV preview").click()
    assert get_store(page, FOOD_KEY) == before
    upload.set_input_files([a, b, a])
    expect(preview).to_contain_text("Duplicate file, skipped")
    preview.get_by_role("checkbox").check()
    page.once("dialog", lambda dialog: dialog.accept())
    preview.get_by_role("button", name="Import 2 food entries").click()
    assert len(get_store(page, FOOD_KEY)["entries"]) == len(before["entries"]) + 2
    saved_food = get_store(page, FOOD_KEY)
    upload.set_input_files([a, b])
    expect(preview).to_contain_text("All rows already match saved entries")
    assert get_store(page, FOOD_KEY) == saved_food
    # A day after today is named, and needs a yes.
    upload.set_input_files([file("later.csv", header + "2099-01-01,Synthetic later meal,meal,1,100,5,10,3\n")])
    expect(page.locator("#fd-csv-later")).to_contain_text("1 date is after today: 2099-01-01")
    asked = []
    page.once("dialog", lambda dialog: (asked.append(dialog.message), dialog.dismiss()))
    preview.get_by_role("button", name="Import 1 food entries").click()
    assert "2099-01-01" in asked[0] and get_store(page, FOOD_KEY) == saved_food
    preview.get_by_role("button", name="Cancel CSV preview").click()
    assert get_store(page, WORKOUT_KEY) == saved
    page.close()


def check_calendar_exports(context, base, fixtures, errors):
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    page.locator("nav.bottom-tabs button[data-page='tools']").wait_for()
    set_seed(page, fixtures)
    page.reload(wait_until="domcontentloaded")
    go(page, "tools")
    export = page.get_by_role("button", name="Export Calendar reminders (.ics)", exact=True)
    downloads = []
    for now, filename_date in (
        ("2026-11-16T10:29:00Z", "2026-11-16"),
        ("2026-11-17T10:29:00Z", "2026-11-17"),
    ):
        page.clock.set_fixed_time(now)
        with page.expect_download() as calendar:
            export.click()
        download = calendar.value
        assert download.suggested_filename == f"FitnessPilot-weekly-reminders-{filename_date}.ics"
        lines = Path(download.path()).read_bytes().decode("utf-8").split("\r\n")
        assert lines.count("BEGIN:VEVENT") == lines.count("BEGIN:VALARM") == 1
        assert "RRULE:FREQ=WEEKLY" in lines and "TRIGGER:PT0M" in lines
        downloads.append(lines)

    first, second = downloads
    assert [line for line in first if line.startswith("UID:")] == [
        line for line in second if line.startswith("UID:")
    ] == ["UID:fitnesspilot-0-fixture-upper-001@local"]
    assert "DTSTAMP:20261116T102900Z" in first and "DTSTAMP:20261117T102900Z" in second
    assert "DTSTART:20261116T183000" in first and "DTEND:20261116T193000" in first
    assert "DTSTART:20261123T183000" in second and "DTEND:20261123T193000" in second
    assert get_store(page, WORKOUT_KEY) == fixtures[WORKOUT_KEY]
    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]

    unassigned = {**fixtures[WORKOUT_KEY], "assignments": {}}
    set_seed(page, {**fixtures, WORKOUT_KEY: unassigned})
    page.reload(wait_until="domcontentloaded")
    go(page, "tools")
    unexpected_downloads = []
    page.on("download", lambda download: unexpected_downloads.append(download))
    export.click()
    page.get_by_text("Assign at least one workout day before exporting calendar reminders.", exact=True).wait_for()
    assert not unexpected_downloads
    assert get_store(page, WORKOUT_KEY) == unassigned
    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]


def check_food_csv(context, base, errors):
    from playwright.sync_api import expect

    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(base + "/food-diary.html", wait_until="domcontentloaded")
    select_day(page, "2030-01-03")
    csv = (
        "date,name,occasion,servings,kcal,protein,carbs,fat\n"
        "2030-01-02,Synthetic lunch,meal,1,300,20,40,6\n"
        "2030-01-01,Synthetic lunch,meal,1,220,18,30,3\n"
    )
    upload_bytes(page, "#fd-csv-file", "food.csv", csv.encode(), "text/csv")
    preview = page.locator("#fd-csv-preview")
    expect(preview).to_contain_text("2 dates (2030-01-01 to 2030-01-02)")
    assert_absent(page)
    select_day(page, "2030-01-02")
    asked = []
    page.once("dialog", lambda dialog: (asked.append(dialog.message), dialog.accept()))  # Both days are after today.
    preview.get_by_role("button", name="Import 2 food entries").click()
    expect(page.locator("#fd-total-kcal")).to_have_text("300 kcal")
    assert "2 dates are after today: 2030-01-01, 2030-01-02" in asked[0], asked
    select_day(page, "2030-01-01")
    expect(page.locator("#fd-total-kcal")).to_have_text("220 kcal")
    saved = get_store(page, FOOD_KEY)

    upload_bytes(page, "#fd-csv-file", "food.csv", csv.encode(), "text/csv")
    expect(preview).to_contain_text("All rows already match saved entries.")
    assert get_store(page, FOOD_KEY) == saved

    correction = csv.replace(",220,", ",250,")
    upload_bytes(page, "#fd-csv-file", "corrected.csv", correction.encode(), "text/csv")
    expect(preview).to_contain_text("2030-01-01 · Correct: Synthetic lunch")
    expect(preview).to_contain_text("220 → 250")
    apply = preview.get_by_role("button", name="Add 0 · Correct 1")
    page.once("dialog", lambda dialog: dialog.dismiss())
    apply.click()
    assert get_store(page, FOOD_KEY) == saved
    page.once("dialog", lambda dialog: dialog.accept())
    apply.click()
    expect(page.locator("#fd-total-kcal")).to_have_text("250 kcal")
    assert get_store(page, FOOD_KEY)["entries"][0] == saved["entries"][0]
    assert page.evaluate("(key) => localStorage.getItem(key)", WORKOUT_KEY) is None


def check_iphone_qa(context, base, version, workout, food, errors):
    from playwright.sync_api import TimeoutError as PlaywrightTimeoutError, expect

    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    try:
        page.goto(base + "/qa.html", wait_until="domcontentloaded")
        expect(page.locator("#preview-version")).to_have_text(version + " · main app banner")
        headings = page.locator("#checks h2").all_text_contents()
        check_ids = [f"O{i}" for i in range(1, 12)]
        assert [title.split(" · ", 1)[0] for title in headings] == check_ids
        expect(page.locator("#counts")).to_have_text("0 Pass · 0 Fail · 0 Blocked · 11 Not run")

        rows = page.locator("#checks article")
        rows.nth(0).locator("select").select_option("pass")
        rows.nth(0).locator("textarea").fill("Synthetic version check.")
        rows.nth(1).locator("select").select_option("fail")
        rows.nth(10).locator("select").select_option("blocked")
        expect(page.locator("#counts")).to_have_text("1 Pass · 1 Fail · 1 Blocked · 8 Not run")

        download = page.locator("#download-report")
        for width in (320, 390, 428):
            page.set_viewport_size({"width": width, "height": 844})
            assert page.evaluate("document.documentElement.scrollWidth") <= width
            download.click(trial=True)
        with page.expect_download() as event:
            download.click()
        report_file = event.value
        assert report_file.suggested_filename == f"fitnesspilot-{version.lower().replace('.', '')}-qa.json"
        report = json.loads(Path(report_file.path()).read_bytes())
        assert report["schema"] == "fitnesspilot-qa-v1"
        assert report["previewVersion"] == version
        assert [entry["id"] for entry in report["results"]] == check_ids
        assert report["counts"] == {"pass": 1, "fail": 1, "blocked": 1, "not-run": 8}
        assert [entry["status"] for entry in report["results"]] == [
            "pass", "fail", *(["not-run"] * 8), "blocked"
        ]
        assert report["results"][0]["note"] == "Synthetic version check."
        assert set(report) == {"schema", "previewVersion", "checkedAt", "results", "counts", "note"}
        assert get_store(page, WORKOUT_KEY) == workout
        assert get_store(page, FOOD_KEY) == food

        page.route(base + "/index.html", lambda route: route.fulfill(
            content_type="text/html", body="<!doctype html><title>Missing banner fixture</title>"
        ))
        page.reload(wait_until="load")
        expect(page.locator("#preview-version")).to_contain_text("Version unavailable")
        expect(page.locator("#counts")).to_have_text("0 Pass · 0 Fail · 0 Blocked · 11 Not run")
        try:
            with page.expect_download(timeout=1000):
                download.click()
        except PlaywrightTimeoutError:
            expect(page.locator("#export-status")).to_contain_text("Export failed")
        else:
            raise AssertionError("QA report downloaded without a preview banner")
        assert get_store(page, WORKOUT_KEY) == workout
        assert get_store(page, FOOD_KEY) == food
    finally:
        page.close()


def smoke(repo, chromium_binary=None, headed=False):
    from playwright.sync_api import sync_playwright

    check_repo(repo)
    if not (repo / "preview-v101/encrypted-backup.html").is_file():
        raise ValueError("Expected B110 preview vault is missing.")
    fixtures = create_fixtures()
    validate_fixture(fixtures)
    benchmark_fixture = reference_fixture(repo)

    server = ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(UpgradeHandler, directory=str(repo))
    )
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.server_port}/preview-v101"
    findings = []
    errors = []

    try:
        with sync_playwright() as playwright:
            kwargs = {"headless": not headed}
            if chromium_binary is not None:
                kwargs["executable_path"] = str(chromium_binary)
            browser = playwright.chromium.launch(**kwargs)
            try:
                UpgradeHandler.use_upgrade = False
                with browser.new_context(
                    accept_downloads=True,
                    service_workers="block",
                    viewport={"width": 390, "height": 844},
                ) as context:
                    page = context.new_page()
                    page.set_default_timeout(15000)
                    page.on("pageerror", lambda exc: errors.append(str(exc)))
                    page.add_init_script("""window.blockedStyles = [];
                        document.addEventListener("securitypolicyviolation", event => {
                            if (event.effectiveDirective.startsWith("style-src"))
                                window.blockedStyles.push(event.effectiveDirective + " " + event.blockedURI);
                        });""")
                    page.goto(base + "/index.html", wait_until="domcontentloaded")
                    page.locator("nav.bottom-tabs button[data-page='plan']").wait_for()
                    set_seed(page, fixtures)
                    page.reload(wait_until="domcontentloaded")
                    page.locator("nav.bottom-tabs button[data-page='plan']").wait_for()
                    assert "FITNESSPILOT V" in page.locator(".preview-banner").inner_text()
                    assert get_store(page, WORKOUT_KEY) == fixtures[WORKOUT_KEY]
                    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
                    findings.append("Main app loaded two separate fictional stores without changing either.")

                    # Dashboard controls rerender the selected week without changing either store.
                    walker = page.locator("#main .fp-walker-banner")
                    assert walker.count() == 0
                    go_report(page)
                    assert walker.count() == 1
                    week_heading = page.locator(".section-label").filter(has_text="Selected training week")
                    current_week = week_heading.inner_text()
                    page.locator("[data-action='week-prev']").click()
                    assert week_heading.inner_text() != current_week
                    page.locator("[data-action='week-current']").click()
                    assert week_heading.inner_text() == current_week
                    assert get_store(page, WORKOUT_KEY) == fixtures[WORKOUT_KEY]
                    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
                    for section in ("train", "plan", "tools"):
                        go(page, section)
                        assert walker.count() == 0
                    go_report(page)
                    assert walker.count() == 1
                    findings.append("Dashboard week controls preserve both stores and the avatar stays in the full weekly report.")

                    check_dashboard_layout(page)
                    blocked = page.evaluate("window.blockedStyles")
                    assert blocked == [], blocked
                    check_nutrition_navigation(context, base, errors)
                    check_avatar(context, base, errors)
                    assert get_store(page, WORKOUT_KEY) == fixtures[WORKOUT_KEY]
                    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
                    findings.append("Dashboard bars, responsive Nutrition links, converter and avatar display/fallback passed.")

                    go(page, "dashboard")
                    # Home workout shortcut must replace stale Train date/selection without saving.
                    scheduled = page.locator("[data-action='open-scheduled-workout']").first
                    expected_date = scheduled.get_attribute("data-workout-date")
                    expected_id = scheduled.get_attribute("data-workout-id")
                    go(page, "train")
                    page.locator("#active-date").fill("2026-10-01")
                    go(page, "dashboard")
                    scheduled.click()
                    assert page.locator("#active-date").input_value() == expected_date
                    assert page.locator("#active-workout").input_value() == expected_id
                    go(page, "dashboard")
                    page.locator("[data-action='open-today-workout']").click()
                    local_today = page.evaluate("""() => {
                        const d = new Date();
                        return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'),
                            String(d.getDate()).padStart(2,'0')].join('-');
                    }""")
                    assert page.locator("#active-date").input_value() == local_today
                    assert get_store(page, WORKOUT_KEY) == fixtures[WORKOUT_KEY]
                    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
                    findings.append("Dashboard workout shortcuts open the displayed date and preserve both stores.")

                    # Plan must be an explicit save, never a silent assignment rewrite.
                    go(page, "plan")
                    page.locator("#schedule-form").wait_for()
                    before = get_store(page, WORKOUT_KEY)
                    page.locator("#day2").select_option("fixture-upper-001")
                    assert get_store(page, WORKOUT_KEY) == before
                    page.locator("#schedule-form button[type=submit]").click()
                    planned = get_store(page, WORKOUT_KEY)
                    assert planned["assignments"]["2"] == "fixture-upper-001"
                    assert planned["logs"] == before["logs"]
                    findings.append("Plan changes only the explicitly saved weekday assignment; existing sets remain.")

                    # CSV import previews first and adds only a new template.
                    before = get_store(page, WORKOUT_KEY)
                    upload_bytes(page, "#csv-file", "synthetic.csv",
                                 SYNTHETIC_CSV.encode(), "text/csv")
                    page.locator("[data-action='confirm-csv']").wait_for()
                    assert get_store(page, WORKOUT_KEY) == before
                    page.locator("[data-action='confirm-csv']").click()
                    imported = get_store(page, WORKOUT_KEY)
                    assert len(imported["templates"]) == len(before["templates"]) + 1
                    assert imported["logs"] == before["logs"]
                    assert imported["assignments"] == before["assignments"]
                    assert any(t["name"] == "Synthetic Browser Imported"
                               for t in imported["templates"])
                    findings.append("CSV import stayed read-only until confirmation; only one synthetic template added.")

                    # Open the editor from the moved library, then cancel without writing either store.
                    library = page.locator(".codex-library-entry").filter(has_text="Synthetic upper-body workout")
                    library.locator("summary").click()
                    library.get_by_role("button", name="Customize").click()
                    editor = page.locator("#template-version-form")
                    assert editor.locator("input[name=name]").input_value() == "Synthetic seated press"
                    editor.get_by_role("button", name="Cancel", exact=True).click()
                    assert not editor.is_visible()
                    assert get_store(page, WORKOUT_KEY) == imported

                    # Exercise both paths through the Plan's V10.3 import preview and its CSV button.
                    program = page.locator("#v103-import")
                    assert not program.is_visible()
                    page.locator("#plan-older > summary").click()
                    preview_program = program.get_by_role("button", name="Preview V10.3 import")
                    with page.expect_download() as canonical:
                        program.get_by_role("button", name="Download canonical V10.3 CSV").click()
                    assert canonical.value.suggested_filename == "V10.3_Home_FitnessPilot_Import.csv"
                    assert Path(canonical.value.path()).read_text(encoding="utf-8").startswith("day,workout,exercise,")
                    preview_program.click()
                    pending = program.get_by_role("status")
                    assert pending.get_by_text("[PT Review]", exact=False).count() == 2
                    assert "4 templates" in pending.inner_text()
                    assert get_store(page, WORKOUT_KEY) == imported
                    pending.get_by_role("button", name="Cancel import").click()
                    assert not pending.is_visible()
                    assert get_store(page, WORKOUT_KEY) == imported
                    preview_program.click()
                    confirm = pending.get_by_role("button", name="Confirm and add V10.3 templates")
                    assert confirm.bounding_box()["y"] + confirm.bounding_box()["height"] < page.locator("nav.bottom-tabs").bounding_box()["y"]
                    raw = page.evaluate("(key) => localStorage.getItem(key)", WORKOUT_KEY)
                    changed = raw + " "
                    page.evaluate("([key, value]) => localStorage.setItem(key, value)", [WORKOUT_KEY, changed])
                    confirm.click()
                    page.get_by_text("Saved workout data changed after your V10.3 preview. Preview it again.", exact=True).wait_for()
                    assert not pending.is_visible()
                    assert page.evaluate("(key) => localStorage.getItem(key)", WORKOUT_KEY) == changed
                    page.evaluate("([key, value]) => localStorage.setItem(key, value)", [WORKOUT_KEY, raw])
                    preview_program.click()
                    page.once("dialog", lambda dialog: dialog.dismiss())
                    confirm.click()
                    assert pending.is_visible()
                    assert get_store(page, WORKOUT_KEY) == imported
                    page.once("dialog", lambda dialog: dialog.accept())
                    confirm.click()
                    after_program = get_store(page, WORKOUT_KEY)
                    assert len(after_program["templates"]) == len(imported["templates"]) + 4
                    assert after_program["assignments"] == imported["assignments"]
                    assert after_program["logs"] == imported["logs"]
                    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
                    findings.append("Plan editor cancel and V10.3 download, preview, stale rejection, cancel and explicit import passed.")

                    # The overlap panel follows the saved schedule and reads both stores without modifying them.
                    upper_a = next(t for t in after_program["templates"]
                                   if t.get("sourceVersion") == "V10.3 Home" and t["day"] == 0)
                    schedule = page.locator("#schedule-form")
                    schedule.locator("#day0").select_option(upper_a["id"])
                    schedule.locator("button[type=submit]").click()
                    scheduled = get_store(page, WORKOUT_KEY)
                    go_report(page)
                    overlap = page.locator("section.v102-overlap").filter(
                        has=page.get_by_role("heading", name="V10.3 muscle overlap", exact=True))
                    assert "17 physical sets planned · 0 distinct sets logged" in overlap.inner_text()
                    chest = overlap.get_by_role("row").filter(has=page.get_by_role("rowheader", name="Chest", exact=True))
                    assert chest.get_by_role("cell").all_text_contents() == ["5", "0", "5", "0", "0", "0"]
                    assert get_store(page, WORKOUT_KEY) == scheduled
                    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
                    findings.append("Dashboard V10.3 panel shows scheduled sets and Chest equivalents without changing either store.")

                    # Save one actual synthetic working set, then update it without duplicating.
                    go(page, "train")
                    page.locator("#active-date").fill("2026-10-29")
                    page.locator("#active-date").dispatch_event("change")
                    page.locator("#active-workout").select_option("fixture-upper-001")
                    form = page.locator("#sets-form")

                    # Train still wires the workout guide and protects unsaved Focus edits.
                    before_focus = get_store(page, WORKOUT_KEY)
                    guide = page.locator('details[aria-label="Full workout next-session guide"]')
                    guide.locator("summary").first.click()
                    assert guide.get_by_role("rowheader", name="Synthetic seated press").is_visible()
                    assert "Nothing here is automatically saved" in guide.inner_text()
                    assert get_store(page, WORKOUT_KEY) == before_focus
                    toggle = page.locator("[data-action='focus-toggle']")
                    # On some weekdays the Home shortcuts above already opened Focus Mode. Start from standard logging.
                    if toggle.get_attribute("aria-pressed") == "true":
                        toggle.click()
                    assert toggle.get_attribute("aria-pressed") == "false"
                    toggle.click()
                    assert toggle.get_attribute("aria-pressed") == "true"
                    kg = form.locator("input[name=kg0]")
                    rir = form.locator('input[name="rir0"][value="2"]')
                    effort = form.locator('details[data-effort="0"]')
                    rpe = effort.locator('input[name="rpe0"]')
                    rir.check()
                    assert rpe.input_value() == "8"
                    assert rir.is_checked()
                    effort.locator("summary").click()
                    rpe.fill("7.5")
                    assert form.locator('input[name="rir0"]:checked').count() == 0
                    rir.check()
                    effort.locator('[data-action="quick-rpe"][data-quick-rpe="7"]').click()
                    assert rpe.input_value() == "7"
                    assert form.locator('input[name="rir0"]:checked').count() == 0
                    assert get_store(page, WORKOUT_KEY) == before_focus
                    default_kg = kg.input_value()
                    kg.fill("19")
                    with page.expect_event("dialog", predicate=lambda dialog: "Discard your unsaved set changes?" in dialog.message) as dismissed:
                        page.once("dialog", lambda dialog: dialog.dismiss())
                        go(page, "plan")
                    assert dismissed.value.type == "confirm"
                    assert kg.input_value() == "19"
                    with page.expect_event("dialog", predicate=lambda dialog: "Discard your unsaved set changes?" in dialog.message) as accepted:
                        page.once("dialog", lambda dialog: dialog.accept())
                        go(page, "plan")
                    assert accepted.value.type == "confirm"
                    assert page.locator("#schedule-form").is_visible()
                    go(page, "train")
                    assert kg.input_value() == default_kg
                    assert get_store(page, WORKOUT_KEY) == before_focus
                    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
                    toggle.click()
                    assert toggle.get_attribute("aria-pressed") == "false"
                    findings.append("Train guide is read-only, and canceling or accepting Focus discard preserves both stores.")

                    kg.fill("14.27")
                    assert kg.evaluate("input => input.checkValidity()")
                    form.locator("input[name=kg0]").fill("14")
                    form.locator("input[name=reps0]").fill("10")
                    form.locator('details[data-effort="0"] > summary').click()
                    form.locator("input[name=rpe0]").fill("7")
                    form.locator('input[name="rir1"][value="0"]').check()
                    assert form.locator("[name=rpe1]").input_value() == "10"
                    assert form.locator("[name=rpe0]").input_value() == "7"
                    form.locator('input[name="rir1"][value="unsure"]').check()
                    assert form.locator("[name=rpe1]").input_value() == ""
                    assert not form.locator("[name=done1]").is_checked()
                    three_left = form.locator('input[name="rir0"][value="3"]')
                    three_left.check()
                    form.locator("[name=technique]").select_option("controlled")
                    assert get_store(page, WORKOUT_KEY) == before_focus
                    page.locator("#strength-step").fill("2.27")
                    page.locator("#strength-step-form button").click()
                    assert get_store(page, WORKOUT_KEY) == {
                        **before_focus, "exerciseStepsKg": {"fixture-upper-001|0": 2.27}
                    }
                    assert page.locator("#strength-step").input_value() == "2.27"
                    assert three_left.is_checked()
                    assert form.locator("[name=kg0]").input_value() == "14"
                    form.locator("input[name=done0]").check()
                    old = get_store(page, WORKOUT_KEY)
                    form.locator("button[type=submit]").click()
                    saved = get_store(page, WORKOUT_KEY)
                    assert len(saved["logs"]) == len(old["logs"]) + 1
                    new_log = [l for l in saved["logs"] if l["date"] == "2026-10-29"]
                    assert len(new_log) == 1
                    assert (new_log[0]["kg"], new_log[0]["reps"], new_log[0]["rpe"]) == (14, 10, 7)
                    assert any(l == old["logs"][0] for l in saved["logs"])
                    assert new_log[0]["technique"] == "controlled"
                    findings.append("RIR edits only the selected set. Saving its exercise increment preserves the draft.")
                    original_id = new_log[0]["id"]
                    page.locator("#sets-form button[type=submit]").click()
                    again = get_store(page, WORKOUT_KEY)
                    assert len(again["logs"]) == len(saved["logs"])
                    assert next(l["technique"] for l in again["logs"] if l["id"] == original_id) == "controlled"
                    assert next(l["id"] for l in again["logs"] if l["date"] == "2026-10-29") == original_id
                    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
                    findings.append("Train saves one synthetic working set and re-save does not create duplicates.")

                    # Countdown remains active when the operator switches pages.
                    before_timer = get_store(page, WORKOUT_KEY)
                    page.locator("#fp-rest-toggle").click()
                    page.locator("[data-rest-seconds='60']").click()
                    assert "running" in (page.locator("#fp-rest-toggle").get_attribute("class") or "")
                    go(page, "plan")
                    assert "running" in (page.locator("#fp-rest-toggle").get_attribute("class") or "")
                    page.locator("#fp-rest-toggle").click()
                    page.locator("#fp-rest-stop").click()
                    assert "running" not in (page.locator("#fp-rest-toggle").get_attribute("class") or "")
                    assert get_store(page, WORKOUT_KEY) == before_timer
                    findings.append("Timer runs across Plan navigation and stops without mutating saved sets.")

                    # Tools export must be exactly the currently saved workout JSON.
                    go(page, "tools")
                    before_export = get_store(page, WORKOUT_KEY)
                    vault_status = page.locator("#storage-persistence-status[role='status']")
                    vault_status.filter(has_text="Persistent storage").wait_for()
                    with page.expect_popup() as qa_popup:
                        page.get_by_role("link", name="Open iPhone QA checklist").click()
                    qa_tab = qa_popup.value
                    qa_tab.wait_for_load_state("domcontentloaded")
                    assert qa_tab.url == base + "/qa.html"
                    qa_tab.locator("#checks article").first.wait_for()
                    qa_tab.close()
                    page.locator("[data-action='tracking-reset-apply']").click()
                    page.get_by_text("First download and check a matching current backup in Tools.", exact=True).wait_for()
                    with page.expect_download() as logbook:
                        page.get_by_role("button", name="Download full history (.csv)").click()
                    assert logbook.value.suggested_filename.startswith("FitnessPilot-workout-history-")
                    assert "Synthetic seated press" in Path(logbook.value.path()).read_text(encoding="utf-8")
                    with page.expect_download() as calendar:
                        page.get_by_role("button", name="Export Calendar reminders (.ics)").click()
                    assert calendar.value.suggested_filename.endswith(".ics")
                    assert "BEGIN:VEVENT" in Path(calendar.value.path()).read_text(encoding="utf-8")
                    assert get_store(page, WORKOUT_KEY) == before_export
                    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
                    findings.append("Tools QA link, persistence status, reset guard and read-only exports passed.")
                    with page.expect_download() as event:
                        page.locator("[data-action='backup-export']").click()
                    download = event.value
                    assert download.suggested_filename.endswith(".json")
                    backup_bytes = Path(download.path()).read_bytes()
                    assert json.loads(backup_bytes) == before_export
                    upload_bytes(page, "#backup-check-file",
                                 download.suggested_filename, backup_bytes)
                    page.get_by_text("Last checked workout backup: today.", exact=False).wait_for()
                    assert get_store(page, WORKOUT_KEY) == before_export
                    page.locator("#tracking-reset-ack").check()
                    page.locator("#tracking-reset-word").fill("RESET LOGS")
                    with page.expect_event("dialog", predicate=lambda dialog: "Permanently remove" in dialog.message):
                        page.once("dialog", lambda dialog: dialog.dismiss())
                        page.locator("[data-action='tracking-reset-apply']").click()
                    assert get_store(page, WORKOUT_KEY) == before_export
                    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
                    upload_bytes(page, "#backup-file",
                                 download.suggested_filename, backup_bytes)
                    page.locator("[data-action='restore-cancel']").wait_for()
                    assert get_store(page, WORKOUT_KEY) == before_export
                    page.locator("[data-action='restore-cancel']").click()
                    findings.append("Workout export matches saved data; checked-file preview never restores over records.")
                    # Plain workout JSON must restore from the actual file into a distinct clean profile.
                    with browser.new_context(
                        accept_downloads=True, service_workers="block",
                        viewport={"width": 390, "height": 844},
                    ) as clean_workout:
                        clean_page = clean_workout.new_page()
                        clean_page.set_default_timeout(15000)
                        clean_page.on("pageerror", lambda exc: errors.append(str(exc)))
                        clean_page.goto(base + "/index.html", wait_until="domcontentloaded")
                        clean_page.locator("nav.bottom-tabs button[data-page='tools']").wait_for()
                        assert clean_page.evaluate(
                            "(key) => localStorage.getItem(key)", WORKOUT_KEY
                        ) is None
                        go(clean_page, "tools")
                        upload_bytes(clean_page, "#backup-file",
                                     download.suggested_filename, backup_bytes)
                        clean_page.locator("[data-action='restore-confirm']").wait_for()
                        assert clean_page.evaluate(
                            "(key) => localStorage.getItem(key)", WORKOUT_KEY
                        ) is None
                        clean_page.locator("#restore-word").fill("REPLACE")
                        clean_page.on("dialog", lambda dialog: dialog.accept())
                        clean_page.locator("[data-action='restore-confirm']").click()
                        assert get_store(clean_page, WORKOUT_KEY) == before_export
                        clean_page.reload(wait_until="domcontentloaded")
                        assert get_store(clean_page, WORKOUT_KEY) == before_export
                    findings.append("Downloaded plain workout JSON restores identical records in a clean context.")


                    # B110: one authenticated download containing both stores.
                    expected_workout = get_store(page, WORKOUT_KEY)
                    expected_food = get_store(page, FOOD_KEY)
                    banner = page.locator(".preview-banner").inner_text().split()
                    assert banner[0] == "FITNESSPILOT" and re.fullmatch(r"V\d+\.\d+\.\d+", banner[1])
                    assert page.get_by_role("link", name="Open iPhone QA checklist").get_attribute("href") == "./qa.html"
                    check_iphone_qa(context, base, banner[1], expected_workout, expected_food, errors)
                    findings.append("iPhone QA renders O1–O11, downloads the banner version, and rejects export without it; both stores are unchanged.")
                    page.goto(base + "/encrypted-backup.html", wait_until="domcontentloaded")
                    page.locator("#export-pass").fill(PASSPHRASE)
                    page.locator("#export-confirm").fill(PASSPHRASE)
                    with page.expect_download() as event:
                        page.locator("#export-button").click()
                    encrypted = Path(event.value.path()).read_bytes()
                    assert b"Synthetic Upper" not in encrypted
                    assert b"Synthetic Snack" not in encrypted
                    assert get_store(page, WORKOUT_KEY) == expected_workout
                    assert get_store(page, FOOD_KEY) == expected_food

                    # Fresh context holds zero entries. Wrong and tampered files reject.
                    with browser.new_context(
                        accept_downloads=True,
                        service_workers="block",
                        viewport={"width": 390, "height": 844},
                    ) as clean:
                        fresh = clean.new_page()
                        fresh.set_default_timeout(15000)
                        fresh.on("pageerror", lambda exc: errors.append(str(exc)))
                        fresh.goto(base + "/encrypted-backup.html",
                                   wait_until="domcontentloaded")
                        assert_absent(fresh)
                        upload_bytes(fresh, "#restore-file", "encrypted.json", encrypted)
                        fresh.locator("#restore-pass").fill("Incorrect synthetic passphrase 2026!")
                        fresh.locator("#restore-word").fill("RESTORE BOTH")
                        fresh.locator("#restore-button").click()
                        fresh.get_by_text("Wrong passphrase or corrupted encrypted backup.").wait_for()
                        assert_absent(fresh)

                        changed = json.loads(encrypted)
                        cipher = changed["data"]
                        changed["data"] = ("A" if cipher[0] != "A" else "B") + cipher[1:]
                        upload_bytes(fresh, "#restore-file", "corrupted.json",
                                     json.dumps(changed).encode())
                        fresh.locator("#restore-pass").fill(PASSPHRASE)
                        fresh.locator("#restore-word").fill("RESTORE BOTH")
                        fresh.locator("#restore-button").click()
                        fresh.get_by_text("Wrong passphrase or corrupted encrypted backup.").wait_for()
                        assert_absent(fresh)
                        findings.append("Wrong passphrase and authenticated-ciphertext tamper reject without writes.")

                        upload_bytes(fresh, "#restore-file", "encrypted.json", encrypted)
                        fresh.locator("#restore-pass").fill(PASSPHRASE)
                        fresh.locator("#restore-word").fill("RESTORE BOTH")
                        fresh.on("dialog", lambda dialog: dialog.accept())
                        fresh.locator("#restore-button").click()
                        fresh.get_by_text("Both stores restored.", exact=False).wait_for()
                        assert get_store(fresh, WORKOUT_KEY) == expected_workout
                        assert get_store(fresh, FOOD_KEY) == expected_food
                        fresh.goto(base + "/food-diary.html",
                                   wait_until="domcontentloaded")
                        fresh.locator("#fd-form").wait_for()
                        fresh.locator("#fd-date").fill(LAST_DAY)
                        fresh.locator("#fd-date").dispatch_event("change")
                        assert fresh.locator("#fd-count").inner_text() == "3 food/drink entries"
                        fresh.goto(base + "/index.html", wait_until="domcontentloaded")
                        fresh.locator("nav.bottom-tabs button[data-page='train']").wait_for()
                        assert get_store(fresh, WORKOUT_KEY) == expected_workout
                        assert get_store(fresh, FOOD_KEY) == expected_food
                        findings.append("Two-store encrypted restore in separate clean browser preserved exact records after reload.")

                with browser.new_context(service_workers="block", viewport={"width": 320, "height": 800}) as taper:
                    check_taper(taper, base, errors)
                    findings.append("V-taper preview, cancellation, append-only import and Train reload passed.")
                with browser.new_context(service_workers="block", viewport={"width": 390, "height": 844}) as food_csv:
                    check_food_csv(food_csv, base, errors)
                    findings.append("Food CSV imported by row date without a backup; reimport and correction checks passed.")
                with browser.new_context(service_workers="block", viewport={"width": 320, "height": 760}) as targets:
                    check_target_comparison(targets, base, errors)
                    findings.append("Standard and Focus show prior and suggested sets without changing drafts or storage.")
                with browser.new_context(service_workers="block", viewport={"width": 390, "height": 844}) as effort:
                    check_effort(effort, base, errors)
                    check_undo_set(effort, base, errors)
                    check_two_tap(effort, base, errors)
                    check_finish(effort, base, errors)
                    check_food_card(effort, base, errors)
                    check_two_windows(effort, base, errors)
                    check_two_food_windows(effort, base, errors)
                    check_rescue_export(effort, base, errors)
                    check_compare_exports(effort, base, errors)
                    check_iphone_fixes(effort, base, errors)
                    check_last_note(effort, base, errors)
                    check_sync_engine(effort, base, errors)
                with browser.new_context(service_workers="block", viewport={"width": 390, "height": 844}) as syncing:
                    check_sync_screens(syncing, base, errors)
                    findings.append("Sync signs in, asks about conflicts, stops for missing records and lets go before a restore or reset.")
                with browser.new_context(service_workers="block", viewport={"width": 390, "height": 844}) as roaming:
                    check_roaming_duck(roaming, base, errors)
                    findings.append("The wandering duck moves and pecks, passes taps through, leaves in Focus Mode and changes no record.")
                with browser.new_context(service_workers="block", viewport={"width": 390, "height": 844}) as feelings:
                    check_duck_emotions(feelings, base, errors)
                    findings.append("Ducks bump, react and fight; faces only and off work; typing and Focus Mode end a fight; no record changes.")
                with browser.new_context(service_workers="block", viewport={"width": 320, "height": 844}) as archive:
                    check_archive(archive, base, errors)
                    findings.append("Older plans leave every list but not the records; each can be shown, hidden and added again.")
                with browser.new_context(service_workers="block", viewport={"width": 320, "height": 844}) as extra:
                    check_add_set(extra, base, errors)
                    findings.append("An extra V10.4 set is added only after a yes and a confirmation, then saved and counted.")
                with browser.new_context(service_workers="block", viewport={"width": 390, "height": 844}) as awake:
                    check_keep_awake(awake, base, errors)
                    findings.append("Keep screen on is off by default and follows today's open workout only.")
                with browser.new_context(service_workers="block", viewport={"width": 390, "height": 844}) as drafts:
                    check_set_draft(drafts, base, errors)
                    findings.append("Unsaved set entries return after a reload, are never saved by themselves, and end when saved or discarded.")
                with browser.new_context(service_workers="block", viewport={"width": 390, "height": 844}) as load_help:
                    check_load_help(load_help, base, errors)
                    findings.append("A missing app file shows load help, and Try again opens the app with data unchanged.")
                with browser.new_context(service_workers="block", viewport={"width": 390, "height": 844}) as stats:
                    check_stats(stats, base, errors)
                    check_app_look(stats, base, errors)
                    check_daily(stats, base, errors)
                    check_reduced_and_paused(stats, base, errors)
                    check_right_day(stats, base, errors)
                    check_keep_typing(stats, base, errors)
                    check_last_findings(stats, base, errors)
                    check_symptom_entry(stats, base, errors)
                    check_edit_clash(stats, base, errors)
                    findings.append("Stats totals match a hand-checked V-taper week at three phone widths without changing storage.")
                    findings.append("Every Stats view shows the same totals, works by keyboard, survives a reload and leaves records alone.")
                    findings.append("All reps-left choices update only the draft. Unsure and exact half-step RPE survive save and reload.")
                with browser.new_context(service_workers="block", viewport={"width": 390, "height": 844}) as batch_csv:
                    check_batch_csv(batch_csv, base, errors)
                    findings.append("Multi-file workout and food CSV previews, cancellation, import and retry preserved both stores.")
                with browser.new_context(
                    accept_downloads=True, service_workers="block",
                    timezone_id="Asia/Singapore", viewport={"width": 390, "height": 844},
                ) as calendar:
                    check_calendar_exports(calendar, base, fixtures, errors)
                    findings.append(
                        "Two actual Tools .ics downloads one day apart kept the same UID, "
                        "advanced the occurrence, preserved both stores, and rejected an empty schedule."
                    )
                findings.extend(check_offline_upgrade(browser, base, fixtures, errors))
                assert not errors, "Browser JavaScript errors: " + " | ".join(errors[:5])
                train_baseline = [
                    run_mode(browser, base.removesuffix('/preview-v101'), benchmark_fixture, mode)
                    for mode in ('standard', 'focus')
                ]
            finally:
                browser.close()
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=3)

    return {"result": "PASS", "browser": "isolated Playwright Chromium",
            "checks": findings, "automated_30_set_baseline": train_baseline,
            "offline": "PASS in disposable Chromium: reload and cache-name upgrade; Safari not tested"}


def check_finish(context, base, errors):
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    fixtures = create_fixtures()
    state = fixtures[WORKOUT_KEY]
    template = state["templates"][0]
    press = {**template["exercises"][0], "sets": 1}
    template["exercises"] = [{**press, "name": "Synthetic press"}, {**press, "name": "Synthetic row"}]
    day, last = "2026-10-29", "2026-10-22"
    state["assignments"] = {"3": template["id"]}
    state["metrics"], state["symptomLogs"] = [], []
    row = lambda e, date, reps: dict(id=f"{date}-{e}", date=date, templateId=template["id"], exerciseIndex=e,
                                     set=1, kg=10, reps=reps, rpe=7, rest=90, notes="", tempo="")
    state["logs"] = [row(e, last, press["min"]) for e in (0, 1)]
    page.clock.set_fixed_time(day + "T12:00:00")
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    page.locator("nav.bottom-tabs").wait_for()
    set_seed(page, fixtures)
    page.reload(wait_until="domcontentloaded")
    form, stage = page.locator("#sets-form"), page.locator("#duck-stage")
    saved = lambda: get_store(page, WORKOUT_KEY)
    today = lambda: [r for r in saved()["logs"] if r["date"] == day]
    heading = lambda: page.locator("#main h1").inner_text()

    def save(reps):
        form.locator('[name="reps0"]').fill(str(reps))
        form.locator('label:has(input[type="radio"][value="2"])').first.click()
        page.locator('[data-action="save-controlled"]').click()

    page.locator(".hm-start").click()
    assert page.locator(".train-finish").count() == 0
    save(press["min"] + 1)
    assert len(today()) == 1 and stage.count() == 0, "the screen waits for the last set"
    assert page.locator(".train-finish").inner_text() == "Finish workout"

    # A refused save must not claim the workout is finished.
    page.wait_for_timeout(750)
    page.evaluate("() => { window.realSet = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw Error('full'); }; }")
    save(press["min"])
    page.evaluate("() => { Storage.prototype.setItem = window.realSet; }")
    assert len(today()) == 1 and form.count() == 1 and stage.count() == 0

    # The last set opens the results. A second tap cannot press the new screen or save a symptom check.
    asked = []
    page.on("dialog", lambda dialog: (asked.append(dialog.message), dialog.accept()))
    page.locator('[data-action="save-controlled"]').evaluate("""button => {
        button.click();
        document.querySelector('[data-action="finish-clear"]').click();
        document.querySelector('[data-page="dashboard"].btn').click();
    }""")
    burst = stage.locator('.duck-anchor').nth(2).locator('.duck-sprite')
    assert burst.count() == 1 and "/teleport.png" in burst.evaluate("el => el.style.backgroundImage"), "level-up burst"
    assert len(today()) == 2 and heading() == "1 lift went up", heading()
    assert saved()["symptomLogs"] == [] and asked == []
    text = page.locator("#main").inner_text()
    assert "Same top set: Synthetic row" in text and "2 of 2 planned sets this week" in text, text
    assert "Full power" in text and stage.locator(".duck-sprite").count() > 1
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

    # The saved set leaves no unsaved draft behind, so a reload opens Home.
    drafts = "[...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter(k => /draft/i.test(k))"
    assert page.evaluate(drafts) == [], page.evaluate(drafts)
    page.reload(wait_until="domcontentloaded")
    assert page.locator("#hm-muscles, .hm-today").count() and form.count() == 0 and asked == []
    page.locator('[data-action="open-finish"]').click()

    # The symptom check asks first, saves one entry and then stays answered.
    page.wait_for_timeout(750)
    page.locator('[data-action="finish-clear"]').click()
    entry, = saved()["symptomLogs"]
    assert (entry["date"], entry["timepoint"], entry["templateId"], entry["severity"], entry["location"]) == (day, "after", template["id"], 0, "none")
    assert "no pain, tingling, numbness, weakness or walking change" in asked[0]
    assert page.locator('[data-action="finish-clear"]').count() == 0
    with page.expect_download() as download:
        page.locator('[data-action="backup-export"]').click()
    assert json.loads(Path(download.value.path()).read_text("utf-8")) == saved()

    # Themes and the off switch change only their own setting.
    before = saved()
    for theme in ("shadow", "storm", "ocean", "garden", "champion", "elements", "ninja"):
        page.locator("#duck-theme").select_option(theme)
        assert page.evaluate("localStorage.getItem('fitnesspilot.preview.v101.ui.duck.v1')") == theme
        assert stage.locator(".duck-sprite").count() > 1
    go(page, "tools")
    page.locator("#duck-theme").select_option("off")
    assert stage.count() == 0
    go(page, "dashboard")
    page.locator('[data-action="open-finish"]').click()
    assert heading() == "1 lift went up" and stage.count() == 0
    assert saved() == before

    # Undo stays reachable, and symptoms open the full form without saving anything.
    page.wait_for_timeout(750)
    page.locator('[data-action="finish-back"]').click()
    page.locator('[data-action="undo-set"]').click()
    assert len(today()) == 1
    before = saved()
    before["symptomLogs"] = []
    page.evaluate("([key, value]) => localStorage.setItem(key, value)", [WORKOUT_KEY, json.dumps(before)])
    page.reload(wait_until="domcontentloaded")
    go(page, "train")
    page.locator(".train-finish").click()
    assert heading() == "1 lift went up" and "Not done: Synthetic row" in page.locator("#main").inner_text()
    page.wait_for_timeout(750)
    page.locator('[data-action="finish-symptoms"]').click()
    symptoms = page.locator("#symptom-form")
    assert symptoms.locator('[name="timepoint"]').input_value() == "after"
    assert symptoms.locator('[name="templateId"]').input_value() == template["id"]
    assert saved() == before
    for name, value in (("side", "left"), ("location", "foot"), ("functionChange", "none")):
        symptoms.locator(f'[name="{name}"]').select_option(value)
    symptoms.locator('[name="severity"]').fill("4")
    symptoms.locator('button[type="submit"]').click()
    page.locator(".train-finish").click()
    text = page.locator("#main").inner_text()
    assert "Recovery first" in text and "Any symptoms right now?" not in text and page.locator("#fn-next").count() == 0
    page.close()
    check_weakness_pause(context, base, errors)


def check_weakness_pause(context, base, errors):
    """Weakness keeps every lift paused until the owner confirms a later general entry."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    fixtures = create_fixtures()
    weak = dict(id="synthetic-weak", date="2026-10-20", timepoint="after", templateId="fixture-upper-001", exerciseIndex=0, side="none",
                location="none", severity=0, tingling=False, numbness=False, functionChange="new_weakness", notes="")
    fixtures[WORKOUT_KEY]["symptomLogs"] = [weak]
    page.clock.set_fixed_time("2026-10-29T12:00:00")
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    set_seed(page, fixtures)
    page.reload(wait_until="domcontentloaded")
    go(page, "train")
    page.locator("#active-workout").select_option("fixture-upper-001")
    paused = page.get_by_text("Weakness or a walking change was recorded on 2026-10-20")
    assert paused.count() > 0
    assert "Private on this device" not in page.locator("#main").inner_text()
    asked = []

    def save(workout, accept, time="before"):
        def answer(dialog):
            asked.append(dialog.message)
            dialog.accept() if accept else dialog.dismiss()
        page.once("dialog", answer)
        form = page.locator("#symptom-form")
        form.locator('[name="templateId"]').select_option(workout)
        for name, value in (("timepoint", time), ("side", "none"), ("location", "none"), ("functionChange", "none")):
            form.locator(f'[name="{name}"]').select_option(value)
        form.locator('[name="severity"]').fill("0")
        form.locator('button[type="submit"]').click()
        page.remove_listener("dialog", answer) if len(asked) == 0 else None
        return len(get_store(page, WORKOUT_KEY)["symptomLogs"])

    assert save("fixture-upper-001", True) == 2 and asked == [] and paused.count() > 0
    assert save("", False, "before") == 3 and len(asked) == 1 and paused.count() > 0
    assert "2026-10-20" in asked[0] and "keep the pause" in asked[0]
    # Notes that leave no room for the confirmation are kept in the form, and the limit is named.
    page.locator('#symptom-form [name="notes"]').fill("x" * 450)
    assert save("", True, "after") == 3 and len(asked) == 2 and paused.count() > 0
    assert page.get_by_text("shorten them to 429 characters").count() > 0
    assert page.locator('#symptom-form [name="notes"]').input_value() == "x" * 450
    page.locator('#symptom-form [name="notes"]').fill("y" * 429)
    assert save("", True, "after") == 4 and len(asked) == 3 and paused.count() == 0
    assert "2026-10-20 was assessed or has resolved" in get_store(page, WORKOUT_KEY)["symptomLogs"][-1]["notes"]
    page.close()


def check_food_card(context, base, errors):
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    fixtures = create_fixtures()
    day = "2026-10-29"
    page.clock.set_fixed_time(day + "T12:00:00")
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    page.locator("nav.bottom-tabs").wait_for()
    entry = lambda n, date, kcal, protein, servings=1: dict(id=f"synthetic-{n}", date=date, name="Synthetic", occasion="meal",
                                                          servings=servings, kcal=kcal, protein=protein, carbs=None, fat=None)
    card = lambda: " ".join(page.locator(".hm-food").inner_text().split())

    def seed(entries):
        fixtures[FOOD_KEY] = {"version": 1, "entries": entries}
        set_seed(page, fixtures)

    seed([entry(1, "2026-10-28", 900, 90)])
    page.reload(wait_until="domcontentloaded")
    assert "No Food Diary entries today." in card(), card()
    # Returning to a frozen copy of Home reads the diary again.
    seed([entry(1, "2026-10-28", 900, 90), entry(2, day, 250.4, 20.5, 2), entry(3, day, 99, None)])
    page.evaluate("window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))")
    assert "600 calories" in card() and "At least 41 g protein · 1 blank" in card(), card()
    before = page.evaluate("JSON.stringify(localStorage)")
    page.evaluate("key => localStorage.setItem(key, '{broken')", FOOD_KEY)
    page.reload(wait_until="domcontentloaded")
    assert "could not be read" in card() and page.evaluate("key => localStorage.getItem(key)", FOOD_KEY) == "{broken"
    page.evaluate("text => Object.entries(JSON.parse(text)).forEach(([k, v]) => localStorage.setItem(k, v))", before)

    # Every listed feature lands on its own part of the right screen.
    page.reload(wait_until="domcontentloaded")
    page.locator('.hm-backup [data-value="backup"]').click()
    assert page.evaluate("document.activeElement.id") == "tools-backup"
    go(page, "train")
    page.locator("#active-date").fill("2026-10-20")
    page.locator("#active-date").dispatch_event("change")
    ids = page.evaluate("import('./features.js').then(m => m.FEATURES.flatMap(g => g.items).filter(i => i.id))")
    assert len(ids) == 23, len(ids)
    for item in ids:
        go(page, "tools")
        page.locator(f'.feature-list [data-value="{item["id"]}"]').click()
        if item.get("target"):
            assert page.evaluate("s => document.activeElement === document.querySelector(s)", item["target"]), item
            box = page.locator(item["target"]).bounding_box()
            assert -1 <= box["y"] < 800, (item, box)
        if item.get("tab"):
            assert page.locator(f'[data-action="stats-tab"][data-value="{item["tab"]}"]').get_attribute("aria-pressed") == "true", item
        if item["page"] == "train":
            assert page.locator("#active-date").input_value() == day
        if item["page"] == "daily":
            assert page.locator("#daily-date").input_value() == day
    assert page.evaluate("JSON.stringify(localStorage)") == before, "opening features changes nothing"
    page.close()


def check_two_windows(context, base, errors):
    """Two open copies of the app: neither may erase what the other saved."""
    page = context.new_page()
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    set_seed(page, create_fixtures())
    page.close()
    # The first window ignores the live notice, as a frozen phone page would.
    old, new = context.new_page(), context.new_page()
    old.add_init_script("window.addEventListener('storage', e => { if (!window.hear) e.stopImmediatePropagation(); }, true)")
    for each in (old, new):
        each.on("pageerror", lambda exc: errors.append(str(exc)))
        each.goto(base + "/index.html", wait_until="domcontentloaded")
        go(each, "train")
        each.locator("#active-workout").select_option(index=1)
        if each.locator("#sets-form [name=done1]").count() == 0:
            each.locator("[data-action='focus-toggle']").first.click()
    logs = lambda: old.evaluate("key => JSON.parse(localStorage.getItem(key)).logs", WORKOUT_KEY)
    start = len(logs())

    def save(each, index, kg, reps):
        form = each.locator("#sets-form")
        form.locator(f"[name=done{index}]").check()
        form.locator(f"[name=kg{index}]").fill(kg)
        form.locator(f"[name=reps{index}]").fill(reps)
        form.locator("button[type=submit]").click()

    save(new, 0, "21", "9")
    assert len(logs()) == start + 1
    save(old, 1, "33", "7")
    assert "Not saved yet" in old.locator("#toast").inner_text()
    assert [row["kg"] for row in logs()[start:]] == [21], logs()[start:]
    form = old.locator("#sets-form")
    assert form.locator("[name=done0]").is_checked() and form.locator("[name=kg0]").input_value() == "21"
    assert form.locator("[name=done1]").is_checked() and form.locator("[name=kg1]").input_value() == "33"
    form.locator("button[type=submit]").click()
    assert [(row["set"], row["kg"]) for row in logs()[start:]] == [(1, 21), (2, 33)], logs()[start:]

    back = old.locator("[data-action='finish-back']")
    if back.count():  # Both sets finished the small sample workout.
        old.wait_for_timeout(750)
        back.first.click()

    # A window that hears the notice updates by itself and keeps unsaved typing. Check-ins: see check_daily.
    new.wait_for_function("document.querySelector('#sets-form [name=done1]').checked")
    old.evaluate("window.hear = true")
    old.locator("#symptom-form [name=notes]").fill("synthetic, unsaved")
    save(new, 0, "22", "9")
    old.wait_for_function("document.querySelector('#sets-form [name=kg0]').value === '22'")
    assert old.locator("#symptom-form [name=notes]").input_value() == "synthetic, unsaved"

    # Data that turns unreadable is locked, never replaced. Clearing it still lets the open copy be saved.
    old.evaluate("window.hear = false")
    good = old.evaluate("key => localStorage.getItem(key)", WORKOUT_KEY)
    new.evaluate("key => localStorage.setItem(key, '{broken')", WORKOUT_KEY)
    save(old, 1, "34", "7")
    assert old.evaluate("key => localStorage.getItem(key)", WORKOUT_KEY) == "{broken"
    assert old.locator(".error-strip").is_visible()
    new.evaluate("([key, text]) => localStorage.setItem(key, text)", [WORKOUT_KEY, good])
    old.evaluate("window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))")
    assert old.locator(".error-strip").count() == 0
    new.evaluate("key => localStorage.removeItem(key)", WORKOUT_KEY)
    save(old, 1, "35", "7")
    assert [(row["set"], row["kg"]) for row in logs()[start:]] == [(1, 22), (2, 35)], logs()[start:]
    old.close()
    new.close()

    # Focus Mode, a reload after a refused save, and adding the V-taper plan.
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    set_seed(page, create_fixtures())
    page.reload(wait_until="domcontentloaded")
    # Same tab, so no notice arrives: this page is now older than what is stored.
    behind = lambda name: page.evaluate("""([key, id]) => {
        const data = JSON.parse(localStorage.getItem(key));
        data.logs.push({ ...data.logs[0], id, date: '2026-01-0' + id.length % 9 });
        localStorage.setItem(key, JSON.stringify(data));
    }""", [WORKOUT_KEY, name])
    rows = lambda: page.evaluate("key => JSON.parse(localStorage.getItem(key)).logs", WORKOUT_KEY)
    ids = lambda: [row["id"] for row in rows()]
    go(page, "train")
    page.locator("#active-workout").select_option(index=1)
    if page.locator("[data-action='save-controlled']").count() == 0:
        page.locator("[data-action='focus-toggle']").first.click()
    behind("synthetic-focus")
    count = len(rows())
    page.locator("#sets-form [name^=kg]").first.fill("27")
    page.locator("#sets-form [name^=reps]").first.fill("8")
    page.locator('#sets-form label:has(input[type=radio][value="2"])').first.click()
    page.locator("[data-action='save-controlled']").click()
    assert "Not saved yet" in page.locator("#toast").inner_text() and len(rows()) == count
    page.reload(wait_until="domcontentloaded")
    assert page.locator("#draft-note").is_visible()
    assert page.locator("#sets-form [name^=kg]").first.input_value() == "27"
    page.locator("[data-action='save-controlled']").click()
    saved = rows()
    assert len(saved) == count + 1 and "synthetic-focus" in ids(), len(saved)
    assert (saved[-1]["kg"], saved[-1]["reps"], saved[-1]["technique"]) == (27, 8, "controlled"), saved[-1]
    assert saved[-1].get("rpe") == 8, saved[-1]

    go(page, "plan")
    page.locator("#vt-plan").evaluate("el => { el.open = true; }")
    behind("synthetic-taper-row")
    page.locator("[data-action='vt-add']").click()
    assert "changed in another window" in page.locator("#toast").inner_text()
    go(page, "daily")
    page.locator("#metrics-form [name=weight]").fill("71.2")
    page.locator("#metrics-form button[type=submit]").click()
    assert "synthetic-taper-row" in ids(), "a check that only compares must not let an older copy save"

    # An open workout edit survives another window's save.
    hear = lambda: page.evaluate("window.dispatchEvent(new StorageEvent('storage'))")
    go(page, "plan")
    page.locator('[data-template-edit]').first.evaluate("el => el.click()")
    name = page.locator("#template-version-form [name=rest]")
    name.fill("7")
    behind("synthetic-edit")
    hear()
    assert name.input_value() == "7"

    # Typing never moves to a different exercise when the plan itself was replaced.
    go(page, "train")
    if page.locator("#sets-form [name=done1]").count() == 0:
        page.locator("[data-action='focus-toggle']").first.click()
    page.locator("#sets-form [name=kg0]").fill("91")
    page.evaluate("""([key, id]) => {
        const data = JSON.parse(localStorage.getItem(key));
        for (const exercise of data.templates.find(t => t.id === id).exercises) exercise.name += ' replaced';
        localStorage.setItem(key, JSON.stringify(data));
    }""", [WORKOUT_KEY, page.locator("#active-workout").input_value()])
    hear()
    assert "replaced" in page.locator("#main").inner_text()
    assert page.locator("#sets-form [name=kg0]").input_value() != "91"
    page.close()


def check_two_food_windows(context, base, errors):
    """Two open Food Diaries: neither may erase what the other saved."""
    old, new = context.new_page(), context.new_page()
    # The first window ignores the live notice, as a frozen phone page would.
    old.add_init_script("window.addEventListener('storage', e => { if (!window.hear) e.stopImmediatePropagation(); }, true)")
    old.goto(base + "/food-diary.html", wait_until="domcontentloaded")
    old.evaluate("localStorage.clear()")
    day = "2030-02-01"
    for each in (old, new):
        each.on("pageerror", lambda exc: errors.append(str(exc)))
        each.on("dialog", lambda dialog: dialog.accept())
        each.goto(base + "/food-diary.html", wait_until="domcontentloaded")
        select_day(each, day)
    raw = lambda: old.evaluate("key => localStorage.getItem(key)", FOOD_KEY)
    foods = lambda: [(row["name"], row["kcal"]) for row in json.loads(raw())["entries"]]
    status = lambda each: each.locator("#fd-status").inner_text()
    listed = lambda each: each.locator("#fd-list").inner_text()

    def add(each, name, kcal):
        each.locator("#fd-name").fill(name)
        each.locator("#fd-kcal").fill(kcal)
        each.locator("#fd-save").click()

    add(new, "Rice", "200")
    add(old, "Eggs", "150")
    assert foods() == [("Rice", 200)], foods()
    assert "Not saved yet" in status(old) and "Rice" in listed(old)
    assert old.locator("#fd-name").input_value() == "Eggs" and old.locator("#fd-kcal").input_value() == "150"
    assert old.locator("#fd-date").input_value() == day
    box = old.locator("#fd-status").bounding_box()
    assert 0 <= box["y"] < 844, box
    old.locator("#fd-save").click()
    assert foods() == [("Rice", 200), ("Eggs", 150)], foods()

    # Delete, repeat and undo are refused in the same way.
    new.wait_for_function("document.querySelector('#fd-list').innerText.includes('Eggs')")
    add(new, "Milk", "90")
    old.locator("#fd-list article", has_text="Rice").get_by_role("button", name="Delete").click()
    assert len(foods()) == 3 and "Milk" in listed(old), foods()
    old.locator("#fd-list article", has_text="Rice").get_by_role("button", name="Delete").click()
    assert foods() == [("Eggs", 150), ("Milk", 90)], foods()
    new.wait_for_function("!document.querySelector('#fd-list').innerText.includes('Rice')")
    add(new, "Tofu", "80")
    old.locator("#fd-undo").click()
    assert len(foods()) == 3, foods()
    old.locator("#fd-undo").click()
    assert sorted(foods()) == [("Eggs", 150), ("Milk", 90), ("Rice", 200), ("Tofu", 80)], foods()

    # An edit whose food was deleted elsewhere says so, and typing survives a live update.
    new.wait_for_function("document.querySelector('#fd-list').innerText.includes('Rice')")
    old.evaluate("window.hear = true")
    old.locator("#fd-list article", has_text="Milk").get_by_role("button", name="Edit").click()
    old.locator("#fd-kcal").fill("95")
    new.locator("#fd-list article", has_text="Milk").get_by_role("button", name="Delete").click()
    old.wait_for_function("document.querySelector('#fd-status').textContent.includes('deleted in another window')")
    assert old.locator("#fd-kcal").input_value() == "95" and old.locator("#fd-save").inner_text() == "Save food"

    # Unreadable data is never replaced. Missing data can be written back by the open copy.
    old.evaluate("window.hear = false")
    good = raw()
    new.evaluate("key => localStorage.setItem(key, '{broken')", FOOD_KEY)
    old.locator("#fd-save").click()
    assert raw() == "{broken" and "cannot be read" in status(old), status(old)
    new.evaluate("([key, text]) => localStorage.setItem(key, text)", [FOOD_KEY, good])
    old.evaluate("window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))")
    new.evaluate("key => localStorage.removeItem(key)", FOOD_KEY)
    old.locator("#fd-save").click()
    assert sorted(foods()) == [("Eggs", 150), ("Milk", 95), ("Rice", 200), ("Tofu", 80)], foods()
    old.close()
    new.close()


def check_rescue_export(context, base, errors):
    """The rescue page downloads exact records with every app script missing."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    fixtures = create_fixtures()
    page.goto(base + "/export.html", wait_until="domcontentloaded")
    page.evaluate("localStorage.clear()")
    page.reload(wait_until="domcontentloaded")
    assert page.locator("button:enabled").count() == 0 and "Home Screen" in page.locator("#export-status").inner_text()
    set_seed(page, fixtures)
    page.route("**/*.js", lambda route: route.continue_() if route.request.url.endswith("/export.js") else route.abort())
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    page.get_by_role("link", name="Download my records").click()
    page.wait_for_url(base + "/export.html")
    stored = lambda: page.evaluate("JSON.stringify(Object.entries(localStorage).sort())")
    raw = lambda key: page.evaluate("key => localStorage.getItem(key)", key)
    before = stored()

    def fetch(button):
        with page.expect_download() as event:
            page.locator(button).click()
        return event.value.suggested_filename, Path(event.value.path()).read_bytes().decode("utf-8")

    name, text = fetch("#export-both")
    both = json.loads(text)
    assert name.startswith("fitnesspilot-rescue-20") and both["format"] == "fitnesspilot-raw-v1", name
    assert (both["workout"], both["food"]) == (raw(WORKOUT_KEY), raw(FOOD_KEY))
    workouts = fetch("#export-workout")[1]
    assert workouts == raw(WORKOUT_KEY)
    foods = fetch("#export-food")[1]
    assert foods == raw(FOOD_KEY)
    count = len(fixtures[WORKOUT_KEY]["logs"])
    assert f"Workouts: {count} saved set" in page.locator("#found-workout").inner_text()
    assert stored() == before
    for width in (320, 390, 428):
        page.set_viewport_size({"width": width, "height": 844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
        assert all(box["height"] >= 44 for box in (item.bounding_box() for item in page.locator("button").all()))

    # Damaged records leave exactly as stored, emoji and all, and the app's own warning links here.
    broken = '{"logs":[{"kg":20,"note":"caf\u00e9 \U0001f986"'
    page.evaluate("([key, text]) => localStorage.setItem(key, text)", [WORKOUT_KEY, broken])
    page.reload(wait_until="domcontentloaded")
    assert "damaged" in page.locator("#found-workout").inner_text() and page.locator("#export-workout").is_disabled()
    assert json.loads(fetch("#export-both")[1])["workout"] == broken
    page.unroute("**/*.js")
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    page.locator(".error-strip").get_by_role("link", name="Download the stored records").click()
    page.wait_for_url(base + "/export.html")
    assert raw(WORKOUT_KEY) == broken

    # A rescued file goes back in through the app's own restore screens.
    page.on("dialog", lambda dialog: dialog.accept())
    page.evaluate("localStorage.clear()")
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    go(page, "tools")
    upload_bytes(page, "#backup-file", "workouts.json", workouts.encode(), "application/json")
    page.locator("#restore-word").fill("REPLACE")
    page.locator('[data-action="restore-confirm"]').click()
    assert get_store(page, WORKOUT_KEY)["logs"] == fixtures[WORKOUT_KEY]["logs"]
    page.goto(base + "/food-diary.html", wait_until="domcontentloaded")
    upload_bytes(page, "#fd-import", "food.json", foods.encode(), "application/json")
    page.wait_for_function("key => localStorage.getItem(key)", arg=FOOD_KEY)
    assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
    page.close()


def check_compare_exports(context, base, errors):
    """Two made-up backups are compared without a request, a write or any markup from the files."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    phone = create_fixtures()[WORKOUT_KEY]
    phone["templates"][0]["name"] = "Synthetic <img src=x> workout"
    pc = json.loads(json.dumps(phone))
    pc["logs"][0].update(id="pc-set", reps=9)
    phone["logs"].append({**phone["logs"][0], "id": "phone-only", "set": 2})
    pc["metrics"][0]["weight"] = 9999  # Damaged on purpose.
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    set_seed(page, create_fixtures())
    page.reload(wait_until="domcontentloaded")
    locked = page.evaluate("""async ([workout, secret]) => (await import('./encrypted-backup-core.js'))
        .encryptBoth({ workout, food: { version: 1, entries: [] } }, secret)""", [phone, PASSPHRASE])
    go(page, "tools")
    page.get_by_role("link", name="Compare two backups").click()
    page.wait_for_url(base + "/compare-exports.html")
    page.wait_for_load_state("networkidle")
    stored = lambda: page.evaluate("JSON.stringify(Object.entries(localStorage).sort())")
    status, report, before, requests = page.locator("#vault-status"), page.locator("#report"), stored(), []
    page.on("request", lambda request: requests.append(request.url))

    def compare(a, b, secret=""):
        upload_bytes(page, "#file-a", "phone.json", a.encode())
        upload_bytes(page, "#file-b", "pc.json", b.encode())
        page.locator("#pass-a").fill(secret)
        page.locator("#compare").click()
        page.locator("#compare:enabled").wait_for()
        assert page.locator("#pass-a").input_value() == ""
        return status.inner_text()

    for file, secret in ((json.dumps(phone), ""), (locked, PASSPHRASE)):
        assert compare(file, json.dumps(pc), secret) == "3 records to check, and 1 damaged. Nothing was saved or changed."
        text = report.text_content()
        assert "reps: phone 10, PC 9" in text and "Only on the phone (2)" in text and "Damaged records (1)" in text, text
        assert "Synthetic <img src=x> workout" in text and report.locator("img").count() == 0
    for width in (320, 390, 428):
        page.set_viewport_size({"width": width, "height": 844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
    assert "identical" in compare(json.dumps(phone), json.dumps(phone))
    assert "passphrase" in compare(locked, json.dumps(pc)) and report.is_hidden()
    assert "Wrong passphrase" in compare(locked, json.dumps(pc), "Synthetic wrong passphrase")
    assert "not readable JSON" in compare("{", json.dumps(pc))
    assert requests == [] and stored() == before, requests
    page.close()


def check_iphone_fixes(context, base, errors):
    """No field small enough to make an iPhone zoom, a real Home Screen icon, and a rest that survives a reload."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    set_seed(page, create_fixtures())
    page.reload(wait_until="domcontentloaded")
    size = page.evaluate("""async () => {
        const image = new Image();
        image.src = document.querySelector('link[rel="apple-touch-icon"]').href;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 180;
        const draw = canvas.getContext('2d');
        draw.drawImage(image, 0, 0);
        return [image.src.split('.').pop(), image.naturalWidth, image.naturalHeight, draw.getImageData(0, 0, 1, 1).data[3]];
    }""")
    assert size == ["png", 180, 180, 255], size

    def fields(where):
        small = page.evaluate("""() => [...document.querySelectorAll('input,select,textarea')]
            .filter(e => !['checkbox', 'radio', 'file', 'hidden'].includes(e.type) && parseFloat(getComputedStyle(e).fontSize) < 16)
            .map(e => e.id || e.name)""")
        assert small == [], (where, small)
        for width in (320, 390):
            page.set_viewport_size({"width": width, "height": 844})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (where, width)

    go(page, "train")
    page.locator("#active-workout").select_option(index=1)
    fields("train")
    page.locator("[data-action='focus-toggle']").first.click()
    fields("focus")
    for name in ("plan", "stats", "tools"):
        go(page, name)
        fields(name)
    page.locator('.feature-list [data-value="report"]').click()
    fields("report")

    go(page, "train")
    page.locator("#fp-rest-toggle").click()
    page.locator('[data-rest-seconds="90"]').click()
    page.reload(wait_until="domcontentloaded")
    clock = page.locator("#fp-rest-fab-clock")
    clock.wait_for()
    assert clock.inner_text() in ("01:30", "01:29", "01:28", "01:27", "01:26"), clock.inner_text()
    go(page, "train")
    page.locator("#fp-rest-toggle").click()
    page.locator("#fp-rest-stop").click()
    page.reload(wait_until="domcontentloaded")
    assert not clock.is_visible() and page.locator("#fp-rest-done").is_hidden()
    for name in ("food-diary", "nutrition", "nutrition-cheatsheet", "encrypted-backup", "compare-exports", "export", "qa"):
        page.goto(base + f"/{name}.html", wait_until="domcontentloaded")
        fields(name)
    page.close()


def check_roaming_duck(context, base, errors):
    """The duck moves and pecks on ordinary screens, never blocks a tap or a record, and leaves in Focus Mode."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    fixtures = create_fixtures()
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    page.locator("nav.bottom-tabs").wait_for()
    set_seed(page, fixtures)
    page.reload(wait_until="domcontentloaded")
    before = page.evaluate("key => localStorage.getItem(key)", WORKOUT_KEY)
    layer, body = page.locator(".roam"), "document.querySelector('.roam-body')"
    peck = body + ".getAnimations().length > 0"
    spot = "() => { const r = document.querySelector('.roam-mover').getBoundingClientRect(); return [r.left, r.top]; }"

    def until(test, seconds, why):
        # The page's security policy blocks wait_for_function, so poll.
        for _ in range(int(seconds * 12.5)):
            if test():
                return
            page.wait_for_timeout(80)
        raise AssertionError(why)

    def moved(start):
        now = page.evaluate(spot)
        return abs(now[0] - start[0]) + abs(now[1] - start[1]) > 12

    until(lambda: page.evaluate(peck), 40, "the duck never pecked")
    first = page.evaluate(spot)
    until(lambda: moved(first), 40, "the duck never moved")
    assert layer.get_attribute("aria-hidden") == "true"
    assert layer.evaluate("el => [el, ...el.querySelectorAll('*')].every(n => getComputedStyle(n).pointerEvents === 'none')")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

    # Standard logging has the duck; it holds still while a number is typed; Focus Mode removes it.
    go(page, "train")
    page.locator("#workout-choice, #sets-form, main select").first.wait_for()
    if page.locator("#sets-form").count() == 0:
        page.locator("main select").first.select_option(index=1)
    page.locator("#sets-form").wait_for()
    toggle = page.locator('[data-action="focus-toggle"]')
    if toggle.get_attribute("aria-pressed") == "true":
        toggle.click()
    assert layer.get_attribute("hidden") is None
    field = page.locator('#sets-form [name="reps0"]')
    field.focus()
    page.wait_for_timeout(150)
    held = page.evaluate(spot)
    page.wait_for_timeout(2500)
    assert page.evaluate(spot) == held and not page.evaluate(peck), "it must hold still while typing"
    walking = "document.querySelector('.roam-mover').getAnimations().some(a => a.playState === 'running')"
    for busy in (walking, peck):
        field.blur()
        until(lambda: page.evaluate(busy), 40, "the duck did not start again")
        field.focus()
        page.wait_for_timeout(150)
        held = page.evaluate(spot)
        page.wait_for_timeout(900)
        assert page.evaluate(spot) == held and not page.evaluate(peck) and not page.evaluate(walking), "typing stops it at once"
    field.blur()
    toggle.click()
    assert toggle.get_attribute("aria-pressed") == "true" and layer.get_attribute("hidden") is not None
    page.wait_for_timeout(1500)
    assert layer.get_attribute("hidden") is not None and page.evaluate(body + ".getAnimations({subtree: true}).filter(a => a.playState === 'running').length") == 0
    go(page, "stats")
    assert layer.get_attribute("hidden") is None

    # The food pages have it too, and the switch in Tools is remembered everywhere.
    for name in ("food-diary", "nutrition", "nutrition-cheatsheet"):
        page.goto(f"{base}/{name}.html", wait_until="domcontentloaded")
        until(lambda: page.locator(".roam-mover").count() and page.evaluate("document.querySelector('.roam-mover').getAnimations().length > 0"), 15, name)
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    go(page, "tools")
    # A full flock is all in view, passes taps through, shrinks again, and leaves together.
    page.locator("#duck-emotions").select_option("off")
    page.locator("#duck-roam").select_option("30")
    go(page, "dashboard")
    seen = '''() => [...document.querySelectorAll('.roam:not([hidden]) .roam-mover:not(.away)')].filter(m => {
        const r = m.getBoundingClientRect(); return r.top > 0 && r.top < innerHeight && r.left > 0 && r.left < innerWidth; }).length'''
    until(lambda: page.evaluate(seen) >= 28, 25, "the flock did not arrive")
    assert layer.count() == 30 and page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.locator('nav.bottom-tabs button[data-page="tools"]').click()
    page.locator("#duck-roam").select_option("3")
    assert page.locator(".roam:not([hidden])").count() == 3
    page.reload(wait_until="domcontentloaded")
    page.locator("nav.bottom-tabs").wait_for()
    assert layer.count() == 3
    go(page, "tools")
    page.locator("#duck-roam").select_option("0")
    assert page.locator(".roam:not([hidden])").count() == 0
    page.reload(wait_until="domcontentloaded")
    page.locator("nav.bottom-tabs").wait_for()
    assert layer.count() == 0
    page.goto(base + "/food-diary.html", wait_until="load")
    assert layer.count() == 0
    page.evaluate("localStorage.setItem('fitnesspilot.preview.v101.ui.duck-roam.v1', 'on')")

    # Reduce Motion keeps it in one place.
    page.emulate_media(reduced_motion="reduce")
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    page.wait_for_timeout(1500)
    held = page.evaluate(spot)
    page.wait_for_timeout(4000)
    assert page.evaluate(spot) == held and not page.evaluate(peck)
    assert page.evaluate("key => localStorage.getItem(key)", WORKOUT_KEY) == before


def check_duck_emotions(context, base, errors):
    """Ducks bump, react and fight; each setting does what it says; typing and Focus Mode end a fight; records stay untouched."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    set_seed(page, create_fixtures())
    page.evaluate("localStorage.setItem('fitnesspilot.preview.v101.ui.duck-roam.v1', '30')")
    page.reload(wait_until="domcontentloaded")
    page.locator("nav.bottom-tabs").wait_for()
    before = page.evaluate("key => localStorage.getItem(key)", WORKOUT_KEY)
    # Every bump makes both angry, and an idle duck always walks (never pecks, turns or hugs), so ducks keep meeting.
    page.evaluate("""async () => {
        const m = await import('./duck-emotions.js'), luck = Math.random;
        m.ODDS.splice(0, 4, ['Angry', 100]);
        Math.random = () => 0.4 + luck() * 0.36;
    }""")
    faces, cloud, gone = (page.locator(s) for s in (".roam [data-mood]", ".roam-top .duck-sprite", ".roam-mover.gone"))

    def until(test, seconds, why):
        for _ in range(int(seconds * 12.5)):
            if test():
                return
            page.wait_for_timeout(80)
        raise AssertionError(why)

    assert page.locator(".roam:not([hidden])").count() == 12, "emotions limit the flock"
    until(lambda: cloud.count() == 1, 90, "no fight")
    assert gone.count() == 2 and page.locator(".roam-top").get_attribute("aria-hidden") == "true"
    assert page.locator(".roam-top").evaluate("el => [el, ...el.querySelectorAll('*')].every(n => getComputedStyle(n).pointerEvents === 'none')")
    until(lambda: cloud.count() == 0 and gone.count() == 0, 6, "the fight did not end")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

    # Typing while the loser is in the air must not leave it stuck there.
    page.evaluate("document.body.append(Object.assign(document.createElement('input'), {id: 'typing-test', style: 'position:fixed;top:0;left:0;width:20px'}))")
    until(lambda: page.evaluate('''() => {
        const face = document.querySelector('.roam [data-mood="Dizzy"]');
        if (!face) return false;
        face.closest('.roam-mover').id = 'loser';
        document.querySelector('#typing-test').focus({preventScroll: true});
        return true;
    }'''), 90, "no loser was thrown")
    page.wait_for_timeout(1000)
    page.evaluate("document.querySelector('#typing-test').remove()")
    until(lambda: page.evaluate("document.querySelector('#loser').getAnimations({subtree: true}).some(a => a.playState === 'running' && !(a instanceof CSSAnimation))"), 15, "the loser stayed stuck")

    # Turning the phone must not leave a duck hanging off the page and widen it.
    size = page.viewport_size
    for _ in range(4):
        page.set_viewport_size({"width": 428, "height": 844})
        page.wait_for_timeout(2000)
        page.set_viewport_size({"width": 320, "height": 844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "a duck widened the page"
    page.set_viewport_size(size)

    # Typing ends a fight at once and clears every face.
    go(page, "train")
    if page.locator("#sets-form").count() == 0:
        page.locator("main select").first.select_option(index=1)
    page.locator("#sets-form").wait_for()
    toggle = page.locator('[data-action="focus-toggle"]')
    if toggle.get_attribute("aria-pressed") == "true":
        toggle.click()
    until(lambda: cloud.count() == 1, 90, "no fight in Train")
    page.locator('#sets-form [name="reps0"]').focus()
    page.wait_for_timeout(150)
    assert (cloud.count(), gone.count(), faces.count()) == (0, 0, 0), "typing clears a fight"
    page.locator('#sets-form [name="reps0"]').blur()
    until(lambda: faces.count() > 0, 90, "no bump after typing")
    toggle.click()
    assert page.locator(".roam:not([hidden])").count() == 0 and page.locator(".roam-top").count() == 0 and faces.count() == 0

    # Faces without fights, then off. Both are remembered.
    go(page, "tools")
    page.locator("#duck-emotions").select_option("faces")
    go(page, "dashboard")
    until(lambda: faces.count() > 0, 90, "no faces")
    for _ in range(50):
        assert cloud.count() == 0 and page.locator('[data-mood="Furious"]').count() == 0
        page.wait_for_timeout(100)
    go(page, "tools")
    page.locator("#duck-emotions").select_option("off")
    page.reload(wait_until="domcontentloaded")
    page.locator("nav.bottom-tabs").wait_for()
    assert page.locator(".roam:not([hidden])").count() == 30 and page.locator(".roam-top").count() == 0
    for _ in range(60):
        assert faces.count() == 0
        page.wait_for_timeout(100)
    go(page, "tools")
    assert page.locator("#duck-emotions").input_value() == "off"
    assert page.evaluate("key => localStorage.getItem(key)", WORKOUT_KEY) == before


def check_sync_engine(context, base, errors):
    """The sync engine, which the app does not load yet, with the browser's own database and window lock."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    result = page.evaluate("async () => (await import('/qa/seeded-browser/sync-engine-check.js')).default()")
    assert result.startswith("ok"), result
    page.close()


def check_sync_screens(context, base, errors):
    """Sync with a made-up server on the same address. The real one is never contacted: its settings are swapped out here."""
    from urllib.parse import parse_qsl, urlsplit

    server, fixtures, real = MadeUpSyncServer(), create_fixtures(), []
    page = context.new_page()
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    set_seed(page, fixtures)

    # As shipped: offered in Tools, off, and nothing is sent before the owner signs in, not even after a save.
    context.on("request", lambda request: real.append(request.url) if "supabase" in request.url else None)
    page.reload(wait_until="networkidle")
    go(page, "tools")
    page.locator("#sync-panel").get_by_text("Sync is off on this device").wait_for()
    assert "NO DEVICE SYNC" in page.locator(".preview-banner").inner_text()
    go(page, "daily")
    page.locator("#metrics-form [name=weight]").fill("80")
    page.locator("#metrics-form [type=submit]").click()
    page.wait_for_function("key => JSON.parse(localStorage.getItem(key)).metrics.some(m => m.weight === 80)", arg=WORKOUT_KEY)
    page.evaluate("window.dispatchEvent(new Event('online'))")
    page.wait_for_timeout(2500)  # Longer than the wait between a save and its sync.
    assert real == [], real
    assert page.evaluate("async () => (await indexedDB.databases()).length") == 0

    # With no server set, sync is not part of the app at all.
    context.route("**/sync-config.js", lambda route: route.fulfill(body="export const SYNC_SERVER = null;", content_type="text/javascript"))
    set_seed(page, fixtures)
    page.reload(wait_until="networkidle")
    go(page, "tools")
    assert page.locator("#tools-sync, #sync-panel, [data-sync]").count() == 0
    assert "NO DEVICE SYNC" in page.locator(".preview-banner").inner_text()
    assert page.evaluate("async () => (await indexedDB.databases()).length") == 0

    def answer(route):
        request, url = route.request, urlsplit(route.request.url)
        if not server.online:
            return route.abort()
        status, data = server.reply(request.method, url.path.removeprefix("/made-up"), dict(parse_qsl(url.query)),
                                    request.post_data, request.headers.get("authorization"))
        route.fulfill(status=status, body="" if data is None else json.dumps(data), content_type="application/json")

    context.route("**/made-up/**", answer)
    context.route("**/sync-config.js", lambda route: route.fulfill(
        body="export const SYNC_SERVER = { url: location.origin + '/made-up', key: 'made-up' };", content_type="text/javascript"))
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    panel = page.locator("#sync-panel")

    def ready():
        page.wait_for_function("() => { const b = document.querySelector('[data-sync=now]'); return b && !b.disabled; }")

    def sync_now():
        ready()
        panel.get_by_role("button", name="Sync now").click()
        ready()

    def stored():
        return get_store(page, WORKOUT_KEY)

    def sign_in(password):
        page.locator("#sync-login-form [name=email]").fill(EMAIL)
        page.locator("#sync-login-form [name=password]").fill(password)
        page.locator("#sync-login-form button").click()

    # Signing in, and a wrong password.
    page.reload(wait_until="domcontentloaded")
    go(page, "tools")
    before = stored()
    panel.get_by_text("Sync is off on this device").wait_for()
    assert server.requests == []
    sign_in("wrong")
    panel.get_by_text("The email or password is wrong.").wait_for()
    assert server.rows == {}
    sign_in(SYNC_PASSWORD)
    ready()
    assert "Last synced today" in panel.inner_text() and "SYNC ON" in page.locator(".preview-banner").inner_text()
    assert stored() == before and len(server.rows) >= len(before["logs"]) + len(before["templates"])
    assert SYNC_PASSWORD not in page.evaluate("() => JSON.stringify([{...localStorage}, {...sessionStorage}])")

    # Edits below stand in for another window, which the app hears about through a storage event.
    # Both devices change one set: this device keeps its value until the owner chooses.
    log = before["logs"][0]
    key = ("set", log["date"], log["templateId"], log["exerciseIndex"], log["set"])
    for side, name, expected in (("theirs", "Use the other one", 5), ("mine", "Keep this device’s", 7)):
        server.other_device("set", {**log, "reps": 5, "notes": "<img src=x> " + side}, *key[1:])
        page.evaluate("""([key, id]) => { const s = JSON.parse(localStorage.getItem(key));
            s.logs.find(l => l.id === id).reps = 7; localStorage.setItem(key, JSON.stringify(s));
            window.dispatchEvent(new Event('storage')); }""", [WORKOUT_KEY, log["id"]])
        sync_now()
        card = page.locator(".sync-conflicts li")
        assert card.count() == 1 and "<img src=x>" in card.inner_text() and card.locator("img").count() == 0
        assert next(l for l in stored()["logs"] if l["id"] == log["id"])["reps"] == 7
        for width in (320, 390, 428):
            page.set_viewport_size({"width": width, "height": 844})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
        page.set_viewport_size({"width": 390, "height": 844})
        card.get_by_role("button", name=name).click()
        page.wait_for_function("() => !document.querySelector('.sync-conflicts')")
        ready()
        assert next(l for l in stored()["logs"] if l["id"] == log["id"])["reps"] == expected
        assert server.rows[json.dumps(list(key))]["value"]["reps"] == expected

    # A save in the app is sent by itself, and a half-typed set survives records arriving.
    go(page, "daily")
    page.locator("#metrics-form [name=weight]").fill("81")
    page.locator("#metrics-form [type=submit]").click()
    page.wait_for_function("key => JSON.parse(localStorage.getItem(key)).metrics.some(m => m.weight === 81)", arg=WORKOUT_KEY)
    for _ in range(50):
        if any(r["key"][0] == "checkin" and (r["value"] or {}).get("weight") == 81 for r in server.rows.values()):
            break
        page.wait_for_timeout(200)
    else:
        raise AssertionError("a saved check-in was not sent")
    page.locator("#metrics-form [name=weight]").fill("83")
    server.other_device("checkin", {"date": "2001-01-01", "weight": 70}, "2001-01-01")
    page.evaluate("window.dispatchEvent(new Event('online'))")
    page.wait_for_function("key => JSON.parse(localStorage.getItem(key)).metrics.some(m => m.weight === 70)", arg=WORKOUT_KEY)
    assert page.locator("#metrics-form [name=weight]").input_value() == "83"

    # The other device then changes the very box being typed in: both values are shown, and nothing is saved before a choice.
    today = next(m for m in stored()["metrics"] if m["weight"] == 81)
    server.other_device("checkin", {**today, "weight": 84}, today["date"])
    page.evaluate("window.dispatchEvent(new Event('online'))")
    clash = page.locator("#metrics-form .edit-clash")
    clash.wait_for()
    page.locator("#metrics-form [type=submit]").click()
    assert next(m for m in stored()["metrics"] if m["date"] == today["date"])["weight"] == 84
    clash.get_by_role("button", name="Use mine: 83").click()
    assert clash.count() == 0 and page.locator("#metrics-form [name=weight]").input_value() == "83"
    page.once("dialog", lambda dialog: dialog.accept())  # Leaving Daily asks before it drops the typed weight.
    go(page, "tools")

    # A symptom entry the devices disagree about shows beside the targets at once, without losing what is typed.
    entry = {"id": "made-up", "date": "2001-01-02", "timepoint": "after", "templateId": None, "exerciseIndex": None, "side": "none",
             "location": "none", "severity": 0, "tingling": False, "numbness": False, "functionChange": "none", "notes": ""}
    page.evaluate("""([key, entry]) => { const s = JSON.parse(localStorage.getItem(key));
        s.symptomLogs = [...(s.symptomLogs ?? []), entry]; localStorage.setItem(key, JSON.stringify(s)); window.dispatchEvent(new Event('storage')); }""", [WORKOUT_KEY, entry])
    server.other_device("symptom", {**entry, "severity": 4}, "2001-01-02", "after", None, None)
    go(page, "train")
    page.locator("#active-workout").select_option(log["templateId"])  # The schedule may have none today.
    page.locator("#strength-target").wait_for()
    assert page.locator(".sync-note").count() == 0
    page.locator("#symptom-form [name=notes]").fill("synthetic, unsaved")
    page.evaluate("window.dispatchEvent(new Event('online'))")
    page.locator("#strength-target .sync-note", has_text="disagree about a symptom entry").wait_for()
    assert page.locator("#symptom-form [name=notes]").input_value() == "synthetic, unsaved"
    page.once("dialog", lambda dialog: dialog.accept())  # Leaving Train asks before it drops the entry.
    go(page, "tools")
    page.locator(".sync-conflicts").get_by_role("button", name="Use the other one").click()
    page.wait_for_function("() => !document.querySelector('.sync-conflicts')")
    ready()

    # Entries that were not saved come back after a reload, and stay marked as unsaved once the sync state is known.
    go(page, "train")
    page.locator("#active-workout").select_option(log["templateId"])
    page.locator("#sets-form [name^=kg]").first.fill("27")
    page.reload(wait_until="networkidle")
    page.locator("#strength-target").wait_for()
    page.wait_for_function("() => document.querySelector('.preview-banner').textContent.includes('SYNC ON')")
    assert page.locator("#draft-note").is_visible()
    assert page.locator("#sets-form [name^=kg]").first.input_value() == "27"
    page.once("dialog", lambda dialog: dialog.accept())
    page.locator("[data-action='draft-discard']").click()
    go(page, "tools")

    # Offline is explained, and nothing is lost.
    server.online = False
    sync_now()
    panel.get_by_text("cannot be reached").wait_for()
    server.online = True

    # Records that vanish here are never removed from the other device without a yes.
    count = len(stored()["logs"])
    page.evaluate("key => { const s = JSON.parse(localStorage.getItem(key)); s.logs = []; localStorage.setItem(key, JSON.stringify(s));"
                  " window.dispatchEvent(new Event('storage')); }", WORKOUT_KEY)
    sync_now()
    panel.get_by_text("missing on this device").wait_for()
    assert server.rows[json.dumps(list(key))]["value"] is not None
    panel.get_by_role("button", name="Bring them back").click()
    page.wait_for_function("([key, n]) => JSON.parse(localStorage.getItem(key)).logs.length === n", arg=[WORKOUT_KEY, count])
    ready()

    # Restoring a backup lets go of the server first, so the other device keeps its records.
    rows = json.dumps(server.rows)
    smaller = {**stored(), "logs": []}
    page.on("dialog", lambda dialog: dialog.accept())
    upload_bytes(page, "#backup-file", "backup.json", json.dumps(smaller).encode())
    page.locator("#restore-word").fill("REPLACE")
    page.locator("[data-action='restore-confirm']").click()
    page.wait_for_function("key => JSON.parse(localStorage.getItem(key)).logs.length === 0", arg=WORKOUT_KEY)
    page.locator("#sync-login-form").wait_for()
    page.reload(wait_until="networkidle")
    assert json.dumps(server.rows) == rows and stored()["logs"] == []
    go(page, "tools")
    page.locator("#sync-login-form").wait_for()
    assert real == [], real
    page.close()


def check_last_note(context, base, errors):
    """Last session's note is shown above the sets in both modes, as text, and is never copied into today's note."""
    page = context.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    fixtures = create_fixtures()
    note = "Left shoulder tight <b>& slow</b> " + "x" * 90
    for log in fixtures[WORKOUT_KEY]["logs"]:
        log["notes"] = note
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    set_seed(page, fixtures)
    page.reload(wait_until="domcontentloaded")
    before = get_store(page, WORKOUT_KEY)
    go(page, "train")
    page.locator("#active-workout").select_option(index=1)
    shown = page.locator(".last-note")
    for _mode in range(2):
        text = shown.inner_text()
        assert note in text and "26 Oct" in text, text
        assert shown.locator("b").count() == 0
        assert page.locator('#sets-form [name="notes"]').input_value() == ""
        assert shown.bounding_box()["y"] < page.locator("#sets-form").bounding_box()["y"]
        for width in (320, 390):
            page.set_viewport_size({"width": width, "height": 844})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
        page.locator("[data-action='focus-toggle']").first.click()
    assert get_store(page, WORKOUT_KEY) == before
    page.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo-root", type=Path, required=True,
                        help="Existing local Fitness checkout, read only")
    parser.add_argument("--chromium", type=Path, default=None,
                        help="Optional Playwright-compatible browser executable")
    parser.add_argument("--headed", action="store_true",
                        help="Show only the disposable browser")
    args = parser.parse_args()
    root = args.repo_root.expanduser().resolve()
    if not root.is_dir():
        parser.error("--repo-root is not an existing directory: " + str(root))
    try:
        report = smoke(root, args.chromium, args.headed)
    except (AssertionError, RuntimeError, ValueError) as error:
        traceback.print_exc()
        parser.exit(1, "B096 BROWSER SMOKE FAILED: " + str(error) + "\n")
    print(json.dumps(report, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
