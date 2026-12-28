"""Temporary: the Week tab in WebKit with iPhone settings and made-up records. Every step reports; none stops the rest."""
import json, subprocess, sys, threading, traceback
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from verify import QuietHandler
from fixture import WORKOUT_KEY

ROOT, OUT = Path(__file__).resolve().parents[2], Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
STATE = json.loads(subprocess.run(["node", str(ROOT / "qa/seeded-browser/week_state.mjs"), str(ROOT / "preview-v101")], capture_output=True, text=True, check=True).stdout)
SYMPTOM = dict(id="s1", date="2026-12-26", timepoint="before", templateId=None, exerciseIndex=None, side="none", location="back", severity=3, tingling=False, numbness=False, functionChange="none", notes="")
bad = 0
def say(ok, name, detail=""):
    global bad; bad += not ok; print(f"{'PASS' if ok else 'FAIL'} {name} {detail}", flush=True)
BG = "() => getComputedStyle(document.body).backgroundColor"
LAYOUT = """() => ({over: document.documentElement.scrollWidth - innerWidth,
  small: [...document.querySelectorAll('#main button, #main .wk-plot')].filter(b => b.offsetParent && b.offsetHeight && b.offsetHeight < 44).map(b => b.textContent.trim()),
  cut: [...document.querySelectorAll('.wk *, .st-tabs *')].filter(e => !e.children.length && e.clientWidth && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent)})"""

def open_week(browser, device, scheme, state, **extra):
    context = browser.new_context(**{**device, "color_scheme": scheme, "service_workers": "block", **extra})
    page = context.new_page(); page.set_default_timeout(12000); page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.on("console", lambda m: page.errors.append(m.text) if m.type == "error" else None)
    page.route("**/*supabase*/**", lambda r: r.abort())
    page.clock.set_fixed_time("2026-12-27T09:00:00")
    page.goto(BASE + "/export.html"); page.evaluate("([k, v]) => localStorage.setItem(k, v)", [WORKOUT_KEY, json.dumps(state)])
    page.goto(BASE + "/index.html"); page.locator("nav.bottom-tabs button[data-page='stats']").tap(); page.locator(".wk").wait_for()
    page.evaluate("() => document.fonts.ready.then(() => 0)")
    return context, page

def walk(browser, device, scheme):
    context, page = open_week(browser, device, scheme, STATE); before = page.evaluate("() => JSON.stringify({...localStorage})")
    want = {"light": "rgb(242, 243, 241)", "dark": "rgb(16, 18, 20)"}[scheme]
    say(page.evaluate(BG) == want, f"{scheme}: calm background", page.evaluate(BG))
    say(page.evaluate("() => [...document.fonts].some(f => /Instrument/.test(f.family) && f.status === 'loaded')"), f"{scheme}: font loaded")
    page.screenshot(path=str(OUT / f"{scheme}-top.png")); page.screenshot(path=str(OUT / f"{scheme}-full.png"), full_page=True)
    text = " ".join(page.locator(".wk").inner_text().split())
    for part in ("Yes, apart from sets marked [PT Review].", "40 of 51 planned sets", "2 of 4 workouts finished", "1 down", "Down 0.8 kg in 4 weeks", "All-time sets 397", "Lower A [PT Review] 8"):
        say(part in text, f"{scheme}: says '{part}'")
    plot, weight = page.locator(".wk-plot").nth(0), page.locator(".wk-plot").nth(1); read = lambda p: p.locator(".wk-read").inner_text()
    plot.scroll_into_view_if_needed(); box = plot.locator("svg").bounding_box()
    page.touchscreen.tap(box["x"] + box["width"] * 41 / 340, box["y"] + 70); say(read(plot) == "2 Nov: 46 kg × 8", f"{scheme}: tap the first point", read(plot))
    page.touchscreen.tap(box["x"] + box["width"] * .5, box["y"] + 70); say(read(plot) == "23 Nov: 47.5 kg × 8", f"{scheme}: tap the middle", read(plot))
    drag = page.evaluate("""() => { const p = document.querySelector('.wk-plot'), b = p.querySelector('svg').getBoundingClientRect(), seen = [];
      for (const [type, at] of [['pointerdown', .15], ['pointermove', .6], ['pointermove', .95]]) {
        p.dispatchEvent(new PointerEvent(type, {bubbles: true, pointerType: 'touch', buttons: 1, clientX: b.left + b.width * at, clientY: b.top + 60})); seen.push(p.querySelector('.wk-read').textContent); }
      return seen; }""")
    say(len(set(drag)) == 3 and drag[-1] == "21 Dec: 44 kg × 8", f"{scheme}: slide along the chart", str(drag))
    say(page.evaluate("() => getComputedStyle(document.querySelector('.wk-plot')).touchAction") == "pan-y", f"{scheme}: the page can still scroll over a chart")
    weight.focus(); page.keyboard.press("Home"); page.keyboard.press("ArrowRight")
    say(read(weight) == "Week to 6 Dec: no reading" and not weight.locator(".picked").is_visible(), f"{scheme}: a missing week stays blank", read(weight))
    page.locator("[data-action='week-lift']").nth(2).tap(); chosen = page.locator(".wk-lift h3").inner_text()
    say(chosen.startswith("Incline DB press"), f"{scheme}: tap another lift", chosen)
    page.locator("[data-action='week-prev']").tap(); say("Up to 20 Dec" in page.locator(".wk").inner_text(), f"{scheme}: past week"); page.locator("[data-action='week-current']").tap()
    page.locator("[data-action='stats-see'][data-value='lifts']").tap()
    say(page.evaluate(BG) != want and page.locator(".st-tabs [aria-pressed=true]").inner_text() == "Lifts", f"{scheme}: See all opens Lifts in the app's own look", page.evaluate(BG))
    page.screenshot(path=str(OUT / f"{scheme}-lifts-tab.png"))
    page.locator(".st-tabs [data-value='week']").tap(); say(page.evaluate(BG) == want, f"{scheme}: back to calm")
    for section in ("dashboard", "train", "plan", "tools"):
        page.locator(f"nav.bottom-tabs button[data-page='{section}']").tap(); say(page.evaluate(BG) != want, f"{scheme}: {section} keeps its own look")
    say(page.evaluate("() => JSON.stringify({...localStorage})") == before, f"{scheme}: records unchanged"); say(not page.errors, f"{scheme}: no errors", str(page.errors[:3]))
    context.close()

with sync_playwright() as p:
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(ROOT))); threading.Thread(target=server.serve_forever, daemon=True).start()
    BASE = f"http://127.0.0.1:{server.server_port}/preview-v101"; browser = p.webkit.launch(); print("WebKit", browser.version); phone = p.devices["iPhone 15"]
    for scheme in ("light", "dark"):
        try: walk(browser, phone, scheme)
        except Exception: say(False, scheme, traceback.format_exc()[-1500:])
    for width in (320, 375, 390, 430, 768):
        for name, state in (("week", STATE), ("symptom", {**STATE, "symptomLogs": [SYMPTOM]}), ("empty", {**STATE, "logs": [], "metrics": []})):
            try:
                context, page = open_week(browser, phone, "light", state, viewport={"width": width, "height": 800})
                found = page.evaluate(LAYOUT); say(found == {"over": 0, "small": [], "cut": []}, f"{width}px {name}: fits", str(found))
                if name == "symptom": say("nothing is shown as still to do" in page.locator(".wk").inner_text() and "to go" not in page.locator(".wk").inner_text(), f"{width}px symptom: nothing to go")
                if width == 390: page.screenshot(path=str(OUT / f"{name}-390.png"), full_page=True)
                context.close()
            except Exception: say(False, f"{width}px {name}", traceback.format_exc()[-900:])
    browser.close()
print("ALL PASSED" if not bad else f"{bad} FAILED"); sys.exit(bool(bad))
