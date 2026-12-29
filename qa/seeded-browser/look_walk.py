"""Temporary: the app look in WebKit with iPhone settings, on every screen, chosen by tapping. Usage: look_walk.py OUT light|dark"""
import json, subprocess, sys, threading
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from verify import QuietHandler
from fixture import WORKOUT_KEY, FOOD_KEY, create_fixtures
ROOT, OUT, SCHEME = Path(__file__).resolve().parents[2], Path(sys.argv[1]), sys.argv[2]; OUT.mkdir(parents=True, exist_ok=True)
STATE = json.loads(subprocess.run(["node", str(ROOT / "qa/seeded-browser/week_state.mjs"), str(ROOT / "preview-v101")], capture_output=True, text=True, check=True).stdout)
CALM, GOLD = {"light": "rgb(242, 243, 241)", "dark": "rgb(16, 18, 20)"}[SCHEME], "rgb(16, 19, 30)"
BAR = {"light": "#f2f3f1", "dark": "#101214"}[SCHEME]
PAGES = "food-diary nutrition nutrition-cheatsheet encrypted-backup compare-exports qa".split()
INFO = """() => { const v = e => e.checkVisibility(), root = getComputedStyle(document.documentElement); return {over: document.documentElement.scrollWidth - innerWidth, back: root.backgroundColor, scheme: root.colorScheme,
  look: document.documentElement.dataset.appLook, bar: document.querySelector('meta[name=theme-color]')?.content,
  cut: [...document.querySelectorAll('main button, main h1, main h2, nav button')].filter(e => v(e) && !e.matches('.duck-stage') && e.clientWidth && e.scrollWidth > e.clientWidth + 1 && !/auto|scroll/.test(getComputedStyle(e).overflowX)).map(e => e.textContent.trim().slice(0, 40))}; }"""
bad = checked = 0
def say(ok, *what):
    global bad, checked; checked += 1; bad += not ok
    if not ok: print("FAIL", *what, flush=True)
with sync_playwright() as p:
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(ROOT))); threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}/preview-v101"; browser = p.webkit.launch(); print("WebKit", browser.version, SCHEME)
    for width in (320, 390):
        context = browser.new_context(**{**p.devices["iPhone 15"], "color_scheme": SCHEME, "service_workers": "block", "viewport": {"width": width, "height": 700}})
        page = context.new_page(); page.set_default_timeout(12000); errors, shots = [], []
        page.on("pageerror", lambda e: errors.append(str(e))); page.on("console", lambda m: errors.append(page.url.rsplit("/", 1)[1] + " " + m.text) if m.type == "error" and not page.url.endswith("qa.html") else None)
        page.route("**/*supabase*/**", lambda r: r.abort()); page.clock.set_fixed_time("2026-12-24T09:00:00")
        page.goto(base + "/export.html"); page.evaluate("([k, v, f, d]) => { localStorage.setItem(k, v); localStorage.setItem(f, d); }", [WORKOUT_KEY, json.dumps(STATE), FOOD_KEY, json.dumps(create_fixtures()[FOOD_KEY])])
        records = lambda: page.evaluate("([a, b]) => [localStorage.getItem(a), localStorage.getItem(b)]", [WORKOUT_KEY, FOOD_KEY])
        before = records(); tab = lambda name: page.locator(f"nav.bottom-tabs button[data-page='{name}']").tap()
        def walk(look, back, bar, picture):
            for name in ("dashboard", "train", "daily", "plan", "stats", "tools"):
                tab(name); found = page.evaluate(INFO); say(found["over"] <= 0 and found["back"] == (CALM if name == "stats" else back) and found["look"] == look and not found["cut"] and (bar is None or found["bar"] == bar), width, look, name, found)
                if picture: page.evaluate("() => scrollTo(0, 0)"); page.screenshot(path=str(OUT / f"{SCHEME}-{look}-{name}.png"))
            for name in PAGES:
                page.goto(f"{base}/{name}.html"); found = page.evaluate(INFO); say(found["over"] <= 0 and found["look"] == look, width, look, name, found)
                if look == "calm": say(found["back"] == back or page.evaluate("() => getComputedStyle(document.body).backgroundColor") == back, width, name, "background", found)
                if picture: page.screenshot(path=str(OUT / f"{SCHEME}-{look}-{name}.png"))
            page.goto(base + "/index.html"); page.locator("nav.bottom-tabs").wait_for()
        page.goto(base + "/index.html"); page.locator("nav.bottom-tabs").wait_for()
        walk("calm", CALM, BAR, False); say(page.evaluate("async () => { await document.fonts.ready; return [...document.fonts].some(f => f.status === 'loaded'); }"), width, "font loaded")
        tab("tools"); page.locator("[data-action='app-look'][data-value='classic']").tap(); walk("classic", GOLD, None, False)
        say(not errors, width, "errors before any picture", errors[:3])
        if width == 390:
            walk("classic", GOLD, None, True); tab("tools"); page.locator("[data-action='app-look'][data-value='calm']").tap(); walk("calm", CALM, BAR, True)
        say(records() == before, width, "records unchanged"); context.close()
    browser.close()
print(f"{checked} checks, {bad} failed"); sys.exit(bool(bad))
