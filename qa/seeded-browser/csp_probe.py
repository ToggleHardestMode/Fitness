"""Temporary: do the blocked-stylesheet messages come from the app or from taking a screenshot? Usage: csp_probe.py NAME APP_ROOT"""
import json, subprocess, sys, threading
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from verify import QuietHandler
from fixture import WORKOUT_KEY
name, root = sys.argv[1], Path(sys.argv[2]).resolve()
state = subprocess.run(["node", str(Path(__file__).with_name("week_state.mjs")), str(root / "preview-v101")], capture_output=True, text=True, check=True).stdout
server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(root))); threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_port}/preview-v101"
with sync_playwright() as p:
    browser = p.webkit.launch(); context = browser.new_context(**p.devices["iPhone 15"], service_workers="block"); page = context.new_page(); seen = []
    page.on("console", lambda m: seen.append(m.text) if m.type == "error" else None); page.on("pageerror", lambda e: seen.append(str(e)))
    page.route("**/*supabase*/**", lambda r: r.abort()); page.clock.set_fixed_time("2026-12-27T09:00:00")
    page.goto(base + "/export.html"); page.evaluate("([k, v]) => localStorage.setItem(k, v)", [WORKOUT_KEY, state]); page.goto(base + "/index.html")
    page.locator("nav.bottom-tabs button[data-page='stats']").tap(); page.locator(".st-tabs").wait_for()
    for tab in page.locator(".st-tabs button").all_inner_texts():
        page.locator(".st-tabs button", has_text=tab).tap(); page.wait_for_timeout(300)
    if page.locator(".st-tabs [data-value='week']").count():
        page.locator(".st-tabs [data-value='week']").tap(); page.locator(".wk-plot svg").first.tap(); page.locator("[data-action='week-lift']").nth(1).tap()
    page.wait_for_timeout(500); using = list(seen); page.screenshot(); page.wait_for_timeout(500)
    print(f"PROBE {name}: {len(using)} errors while using every Stats tab {using[:2]}; {len(seen) - len(using)} more from one screenshot {seen[len(using):][:1]}")
    browser.close()
sys.exit(bool(using))
