"""Temporary: repeat the duck fight check. Usage: duck_many.py chromium|webkit TIMES"""
import sys, threading, time, traceback
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
import integrated as t
root, bad = Path(__file__).resolve().parents[2], 0
server = ThreadingHTTPServer(("127.0.0.1", 0), partial(t.UpgradeHandler, directory=str(root)))
threading.Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as p:
    browser = getattr(p, sys.argv[1]).launch()
    for turn in range(int(sys.argv[2])):
        errors, started, why = [], time.monotonic(), ""
        with browser.new_context(service_workers="block", viewport={"width": 390, "height": 844}) as context:
            try: t.check_duck_emotions(context, f"http://127.0.0.1:{server.server_port}/preview-v101", errors)
            except Exception: why = traceback.format_exc()[-900:]
        why = why or " | ".join(errors); bad += bool(why)
        print(f"DUCK {sys.argv[1]} {turn} {'FAIL' if why else 'PASS'} {time.monotonic() - started:.0f}s {why}", flush=True)
    browser.close()
sys.exit(bool(bad))
