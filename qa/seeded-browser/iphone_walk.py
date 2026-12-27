"""Temporary: every O1 to O9 step a PC can do, in an iPhone-sized touch browser, with made-up records."""
import json, re, sys, threading, traceback
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from fixture import FOOD_KEY, WORKOUT_KEY, LAST_DAY, create_fixtures
from offline import UpgradeHandler
from verify import get_store, set_seed

ROOT, OUT = Path(__file__).resolve().parents[2], Path(sys.argv[1])
ENGINE, EXE = sys.argv[2], (sys.argv[3] if len(sys.argv) > 3 else None)
ONLY = sys.argv[4:]
OUT.mkdir(parents=True, exist_ok=True)
LIVE = "https://togglehardestmode.github.io/Fitness/preview-v101"
VERSION = re.search(r"FITNESSPILOT (V[\d.]+)", (ROOT / "preview-v101/index.html").read_text())[1]
store = lambda p: get_store(p, WORKOUT_KEY)
logs = lambda p: store(p)["logs"]
go = lambda p, s: p.locator(f'nav.bottom-tabs button[data-page="{s}"]').tap()
fits = lambda p: p.evaluate("document.documentElement.scrollWidth <= innerWidth")
results = []


def start(context, base, seed=True, clock=None):
    page = context.new_page()
    page.set_default_timeout(12000)
    page.errors, page.asked = [], []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.on("dialog", lambda d: (page.asked.append(d.message), d.accept()))
    if clock: page.clock.install(time=clock)
    page.goto(base + "/index.html")
    page.locator("nav.bottom-tabs").wait_for()
    if seed:
        set_seed(page, create_fixtures()); page.reload(); page.locator("nav.bottom-tabs").wait_for()
    return page


def pick(page, name):
    go(page, "train")
    label = next(o for o in page.locator("#active-workout option").all_inner_texts() if name in o)
    page.locator("#active-workout").select_option(label=label)
    page.locator("#sets-form").wait_for()


def save_set(page, row, kg, reps):
    form = page.locator("#sets-form")
    form.locator(f"[name=kg{row}]").fill(str(kg)); form.locator(f"[name=reps{row}]").fill(str(reps))
    form.locator(f"[name=done{row}]").check()
    form.locator("button[type=submit]").tap()


def v103(page):
    go(page, "plan"); page.locator("#plan-older > summary").tap()
    page.get_by_role("button", name="Preview V10.3 import").tap()
    button = page.locator("[data-action='v103-apply']")
    assert button.bounding_box()["y"] + 44 < page.locator("nav.bottom-tabs").bounding_box()["y"], "button hidden"
    button.tap()


def O1(context, base):
    page = start(context, LIVE)
    shown = page.locator(".preview-banner").inner_text()
    assert VERSION in shown, shown
    seeded = create_fixtures()
    page.reload(); page.locator("nav.bottom-tabs").wait_for()
    assert store(page) == seeded[WORKOUT_KEY] and get_store(page, FOOD_KEY) == seeded[FOOD_KEY]
    return page, f"live app shows {VERSION}; made-up records kept after reopening"


def O2(context, base):
    page = start(context, base, seed=False)
    v103(page); pick(page, "Upper A")
    for row, reps in enumerate((10, 9, 8)): save_set(page, row, 12.5, reps)
    rows = logs(page)
    assert [(r["set"], r["kg"], r["reps"]) for r in rows] == [(1, 12.5, 10), (2, 12.5, 9), (3, 12.5, 8)], rows
    assert fits(page), "sideways scroll"
    tiny = page.evaluate("[...document.querySelectorAll('#sets-form button, nav.bottom-tabs button')].filter(b => b.offsetHeight && b.offsetHeight < 44).map(b => b.innerText)")
    assert tiny == [], tiny
    page.reload(); assert len(logs(page)) == 3
    return page, "three sets saved exactly, no sideways scroll, buttons at least 44 px high"


def O3(context, base):
    page = start(context, base, clock=LAST_DAY + "T12:00:00")
    before = store(page); go(page, "train")
    page.locator("#fp-rest-toggle").tap(); page.locator('[data-rest-seconds="90"]').tap()
    page.clock.run_for(30000)
    left = page.locator("#fp-rest-fab-clock").inner_text(); assert left in ("01:00", "00:59", "01:01"), left
    for section in ("plan", "stats", "dashboard"):
        go(page, section); assert page.locator("#fp-rest-fab-clock").is_visible(), section
    page.clock.run_for(62000)
    done = page.locator("#fp-rest-done"); assert done.is_visible()
    page.clock.run_for(180000); assert done.is_visible(), "message left by itself"
    page.locator("#fp-rest-dismiss").tap(); assert not done.is_visible()
    assert store(page) == before
    return page, "counts 90 s across screens; message stays 3 minutes until tapped. Sound, silent and lock screen NOT tested"


def O4(context, base):
    page = start(context, base, seed=False)
    v103(page); before = store(page)
    pick(page, "Lower A")
    assert "[PT Review]" in page.locator(".codex-log-panel").inner_text()
    blank = lambda: page.evaluate("[...document.querySelectorAll('#sets-form input[type=number]')].map(i => i.value)")
    was = blank()
    guide = page.locator("details.fp-workout-next"); guide.locator("> summary").tap()
    text = guide.inner_text(); assert "PT review required" in text, text[:400]
    assert blank() == was and not page.locator("#sets-form input[type=checkbox]:checked").count()
    assert store(page) == before
    return page, "[PT Review] shown; guide filled in and saved nothing"


def O5(context, base):
    page = start(context, base, seed=False)
    go(page, "plan")
    if not page.locator("[data-action='vt-add']").is_visible(): page.locator("#vt-plan > summary").tap()
    page.locator("[data-action='vt-add']").tap()
    v103(page)
    state = store(page)
    assert len(state["templates"]) == 8 and not any(state["assignments"].values()), (len(state["templates"]), state["assignments"])
    pick(page, "V10.3 Home — Upper A"); save_set(page, 0, 12.5, 10); kept = logs(page); assert len(kept) == 1
    v104 = next(t["name"] for t in state["templates"] if "V10.4" in t["name"] and "Upper" in t["name"])
    pick(page, v104)
    choices = page.locator("#equivalence-candidate option").all_inner_texts()
    choice = next(c for c in choices if "Upper A" in c and "V10.3" in c)
    page.locator("#equivalence-candidate").select_option(label=choice)
    page.locator("[data-action='equivalence-link']").tap()
    assert page.locator(".eq-links li").count() == 1 and len(store(page)["exerciseEquivalences"]) == 1
    page.get_by_text("Change active sets").tap(); page.locator("#active-sets-count").select_option("1")
    page.locator("[data-action='active-sets-change']").tap()
    assert "Doing 1 of" in page.locator(".as-panel").inner_text()
    pick(page, "Lower A")
    guide = lambda: page.locator(".codex-log-panel").inner_text()
    held = "[PT Review]: previous sets are reference only. No loading recommendation."
    assert held in guide()
    page.get_by_text("Record clinician clearance").first.tap(); page.locator("#clearance-by").fill("Made up")
    page.locator("[data-action='clearance-record']").tap()
    assert "Cleared by Made up" in guide() and held not in guide()
    page.locator("[data-action='clearance-revoke']").tap()
    assert "revoked" in guide() and page.locator("[data-action='clearance-revoke']").count() == 0
    assert held in guide(), "restriction did not come back"
    assert logs(page) == kept
    return page, f"8 workouts, none on a day; linked, active sets, cleared and revoked with {len(page.asked)} confirmations; saved set unchanged"


def O6(context, base):
    fixtures = create_fixtures(); fixed = LAST_DAY + "T12:00:00"
    page = start(context, base, clock=fixed)
    go(page, "stats"); page.locator("#main [data-page='report']").tap()
    page.get_by_text("Show calculation").tap()
    text = page.locator(".volume-explanation").first.inner_text()
    log = fixtures[WORKOUT_KEY]["logs"][0]; total = str(log["kg"] * log["reps"])
    assert total in text, text
    main = page.locator("#main").inner_text(); assert "Strength Journey" in main and "1 saved set(s) on 1 date(s)" in main
    page.locator("[data-action='week-prev']").tap(); assert "No sets in this selected week" in page.locator("#main").inner_text()
    page.locator("[data-action='week-next']").tap(); assert "1 saved set(s) on 1 date(s)" in page.locator("#main").inner_text()
    assert store(page) == fixtures[WORKOUT_KEY] and fits(page)
    return page, f"calculation shows {total} kg from the one saved set; week arrows agree"


def O7(context, base):
    page = start(context, base, clock="2026-11-02T12:00:00")
    count = lambda: len(get_store(page, FOOD_KEY)["entries"])
    page.goto(base + "/food-diary.html"); page.locator("#fd-form").wait_for(); before = count()
    page.locator("#sg-food-search").fill("chicken rice"); found = page.locator("#sg-food-results button")
    found.first.wait_for(); assert count() == before, "search saved something"
    page.locator("#fd-recent button").first.tap(); assert count() == before + 1
    page.goto(base + "/index.html"); go(page, "stats"); page.locator("#main [data-page='report']").tap()
    page.get_by_text("View all 28 daily calorie values").tap()
    rows = page.locator(".fd-chart-table-scroll tbody tr").all_inner_texts()
    empty = [r for r in rows if re.search(r"(Fri|Sat|Sun)?,? ?(30|31) Oct|2026-10-3[01]|2026-11-01", r)]
    assert len(rows) == 28 and len(empty) == 3 and not any(re.search(r"\b0\b", r.split("\t", 1)[-1]) for r in empty), empty
    return page, f"search and repeat work; empty days read {empty[0].split(chr(9), 1)[-1]!r}, not zero"


def O8(context, base):
    page = start(context, base); seeded = create_fixtures()
    page.goto(base + "/encrypted-backup.html"); secret = "made-up passphrase 2026"
    page.locator("#export-pass").fill(secret); page.locator("#export-confirm").fill(secret)
    with page.expect_download() as download: page.locator("#export-button").tap()
    data = Path(download.value.path()).read_bytes(); assert b"Synthetic" not in data
    clean = context.browser.new_context(**OPTIONS); fresh = clean.new_page(); fresh.on("dialog", lambda d: d.accept())
    fresh.goto(base + "/encrypted-backup.html")
    for word, message in (("wrong passphrase 2026", "Wrong passphrase"), (secret, "Both stores restored.")):
        fresh.locator("#restore-file").set_input_files({"name": "b.json", "mimeType": "application/json", "buffer": data})
        fresh.locator("#restore-pass").fill(word); fresh.locator("#restore-word").fill("RESTORE BOTH")
        fresh.locator("#restore-button").tap(); fresh.get_by_text(message, exact=False).wait_for()
        if word != secret: assert fresh.evaluate("localStorage.getItem('%s')" % WORKOUT_KEY) is None
    assert store(fresh) == seeded[WORKOUT_KEY] and get_store(fresh, FOOD_KEY) == seeded[FOOD_KEY]
    clean.close()
    return page, "wrong passphrase refused with nothing written; right one restored both exactly"


def O9(context, base):
    page = start(context, base); old = logs(page)
    page.evaluate("navigator.serviceWorker.ready.then(() => 1)"); page.reload()
    page.wait_for_function("navigator.serviceWorker.controller !== null")
    page.close(); UpgradeHandler.down = True
    try:
        page = context.new_page(); page.errors = []; page.goto(base + "/index.html"); page.locator("nav.bottom-tabs").wait_for()
        pick(page, "Synthetic upper"); save_set(page, 0, 11, 9)
        assert len(logs(page)) == 2
        page.close(); page = context.new_page(); page.errors = []; page.goto(base + "/index.html"); page.locator("nav.bottom-tabs").wait_for()
        rows = logs(page); assert old[0] in rows and any((r["kg"], r["reps"]) == (11, 9) for r in rows), rows
    finally: UpgradeHandler.down = False
    return page, "opened with no connection, saved a set, and kept it with the earlier one after closing"


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(UpgradeHandler, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as p:
    browser = getattr(p, ENGINE).launch(headless=True, **({"executable_path": EXE} if EXE and EXE != "-" else {}))
    OPTIONS = {k: v for k, v in p.devices["iPhone 15"].items() if k != "default_browser_type"}
    print(ENGINE, browser.version, OPTIONS["viewport"], flush=True)
    for check in (O1, O2, O3, O4, O5, O6, O7, O8, O9):
        name = check.__name__
        if ONLY and name not in ONLY: continue
        context = browser.new_context(accept_downloads=True, service_workers="allow" if name == "O9" else "block", **OPTIONS)
        try:
            page, note = check(context, f"http://127.0.0.1:{server.server_port}/preview-v101"); assert not page.errors, page.errors
            ok = True
        except Exception:
            ok, note = False, traceback.format_exc()[-1500:]
        for n, shown in enumerate(context.pages): shown.screenshot(path=str(OUT / f"{name}-{n}.png"))
        results.append(ok); print(f"##### {'PASS' if ok else 'FAIL'} {name}: {note}", flush=True); context.close()
    browser.close()
print("SUMMARY", sum(results), "of", len(results)); sys.exit(not all(results))
