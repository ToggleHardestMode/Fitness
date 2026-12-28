"""Temporary: every look and layout in WebKit with iPhone settings, chosen by tapping. Usage: designs_walk.py OUT light|dark"""
import json, subprocess, sys, threading
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from verify import QuietHandler
from fixture import WORKOUT_KEY
ROOT, OUT, SCHEME = Path(__file__).resolve().parents[2], Path(sys.argv[1]), sys.argv[2]; OUT.mkdir(parents=True, exist_ok=True)
STATE = json.loads(subprocess.run(["node", str(ROOT / "qa/seeded-browser/week_state.mjs"), str(ROOT / "preview-v101")], capture_output=True, text=True, check=True).stdout)
STATE["logs"] = [l for l in STATE["logs"] if l["date"] < "2026-12-24"]
LOOKS = "calm app blend bold blue gold orange green lime".split(); LAYOUTS = "tally line chart left".split()
FIT = """() => { const v = e => e.checkVisibility(); return {over: document.documentElement.scrollWidth - innerWidth,
  small: [...document.querySelectorAll('.wk button, .wk summary, .st-tabs button')].filter(e => v(e) && e.offsetHeight < 44).map(e => e.textContent.trim()),
  cut: [...document.querySelectorAll('.wk *, .st-tabs *')].filter(e => v(e) && !e.closest('svg') && e.clientWidth && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent.trim().slice(0, 40))}; }"""
good = {"over": 0, "small": [], "cut": []}; bad = checked = 0
def say(ok, *what):
    global bad, checked; checked += 1; bad += not ok
    if not ok: print("FAIL", *what, flush=True)
with sync_playwright() as p:
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(ROOT))); threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}/preview-v101"; browser = p.webkit.launch(); print("WebKit", browser.version, SCHEME)
    for width in (320, 390):
        context = browser.new_context(**{**p.devices["iPhone 15"], "color_scheme": SCHEME, "service_workers": "block", "viewport": {"width": width, "height": 700}})
        page = context.new_page(); page.set_default_timeout(12000); errors, pictures = [], []
        page.on("pageerror", lambda e: errors.append(str(e))); page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.route("**/*supabase*/**", lambda r: r.abort()); page.clock.set_fixed_time("2026-12-27T09:00:00")
        page.goto(base + "/export.html"); page.evaluate("([k, v]) => localStorage.setItem(k, v)", [WORKOUT_KEY, json.dumps(STATE)])
        def open_stats():
            page.goto(base + "/index.html"); page.locator("nav.bottom-tabs button[data-page='stats']").tap(); page.locator(".wk").wait_for()
        open_stats(); before = page.evaluate("k => localStorage.getItem(k)", WORKOUT_KEY); page.locator(".wk-design summary").tap(); backgrounds = set()
        for look in LOOKS:
            page.locator(f".wk-design [data-value='{look}']").tap()
            for layout in LAYOUTS:
                page.locator(f".wk-design [data-value='{layout}']").tap(); name = f"{width} {look} {layout}"
                found = page.evaluate(FIT); say(found == good, name, found)
                text = " ".join(page.locator(".wk").inner_text().split())
                say("24 of 51 planned sets" in text and "16 sets to go" in text and "1 of 4 workouts" in text and "Lower A [PT Review]" in text, name, "numbers", text[:300])
                say(page.locator(".wk").get_attribute("data-look") == look and page.locator(".wk-design").get_attribute("open") is not None, name, "chosen and still open")
            backgrounds.add(page.evaluate("() => getComputedStyle(document.body).backgroundColor"))
        say(len(backgrounds) >= 6, "backgrounds differ", backgrounds)
        page.locator(".wk-design [data-value='gold']").tap(); page.locator(".wk-design [data-value='chart']").tap(); open_stats()
        say(page.locator(".wk").get_attribute("data-look") == "gold" and page.locator(".wk-columns").count() == 1, width, "remembered after reopening")
        page.locator(".wk-plot svg").first.tap(); say(page.locator(".wk-read").first.inner_text() != "", width, "chart still reads")
        say(page.evaluate("k => localStorage.getItem(k)", WORKOUT_KEY) == before, width, "records unchanged"); say(not errors, width, "errors before any picture", errors[:3])
        if width == 390:
            page.locator(".wk-design summary").tap()
            for look, layout in (("app", "tally"), ("bold", "left"), ("gold", "chart"), ("lime", "line"), ("orange", "tally")):
                page.locator(f".wk-design [data-value='{look}']").tap(); page.locator(f".wk-design [data-value='{layout}']").tap(); page.locator(".wk-design").evaluate("e => e.open = false")
                page.evaluate("() => scrollTo(0, 0)"); page.screenshot(path=str(OUT / f"{SCHEME}-{look}-{layout}.png")); page.locator(".wk-design summary").tap()
        context.close()
    browser.close()
print(f"{checked} checks, {bad} failed"); sys.exit(bool(bad))
