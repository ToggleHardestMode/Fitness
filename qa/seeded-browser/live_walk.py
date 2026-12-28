"""Temporary: messages and cut-off parts of each page, for comparing this change with the live version. Usage: live_walk.py LABEL"""
import sys, threading
from collections import Counter
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from verify import QuietHandler
CUT = "() => [...document.querySelectorAll('main button, main h1, main h2, nav button')].filter(e => e.checkVisibility() && e.clientWidth && e.scrollWidth > e.clientWidth + 1).map(e => e.className + ' ' + e.scrollWidth + '>' + e.clientWidth)"
with sync_playwright() as p:
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(Path(__file__).resolve().parents[2]))); threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}/preview-v101"; browser = p.webkit.launch()
    for name in "index food-diary nutrition nutrition-cheatsheet encrypted-backup compare-exports export qa".split():
        context = browser.new_context(**{**p.devices["iPhone 15"], "service_workers": "block", "viewport": {"width": 320, "height": 700}}); page = context.new_page(); seen = []
        page.on("console", lambda m: seen.append(m.text.split("because")[0][:90]) if m.type == "error" else None); page.on("pageerror", lambda e: seen.append("PAGE " + str(e)))
        page.goto(f"{base}/{name}.html"); page.wait_for_timeout(700); cut = []
        if name == "index": page.locator("nav.bottom-tabs button[data-page='tools']").tap(); cut = page.evaluate(CUT)
        print("COMPARE", sys.argv[1], name, dict(Counter(seen)), cut, flush=True); context.close()
