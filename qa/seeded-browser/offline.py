"""B098 disposable browser checks for offline shell and cache-name upgrades.

Imported by integrated.py. No standalone runner, no filesystem mutation.
"""
import re
import threading
import time
from pathlib import Path

from fixture import WORKOUT_KEY, FOOD_KEY
from verify import QuietHandler, get_store, set_seed


UPGRADE_SUFFIX = "-b098-upgrade"


class UpgradeHandler(QuietHandler):
    """Serve a test-only new SW cache name from memory, without changing source."""
    use_upgrade = False
    silent = None  # An Event while testing a connection that opens but sends nothing.

    down = False

    def do_GET(self):
        if self.down:
            self.close_connection = True
            return
        if self.silent is not None:
            self.silent.wait(30)
            self.close_connection = True
            return
        if self.use_upgrade and self.path.split("?", 1)[0] in ("/preview-v101/", "/preview-v101/index.html"):
            page = (Path(self.directory) / "preview-v101/index.html").read_bytes()
            data = page.replace(b'role="status">FITNESSPILOT V', b'role="status">NEXT V', 1)
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if self.use_upgrade and self.path.split("?", 1)[0] == "/preview-v101/sw.js":
            source = (Path(self.directory) / "preview-v101/sw.js").read_text("utf-8")
            pattern = r"(?m)^(const CACHE = ')([^']+)(';)"
            replacement = lambda m: m.group(1) + m.group(2) + UPGRADE_SUFFIX + m.group(3)
            changed, count = re.subn(pattern, replacement, source, count=1)
            if count != 1:
                raise RuntimeError("Cannot identify the current preview service-worker cache.")
            data = changed.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/javascript; charset=utf-8")
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        super().do_GET()


def check_offline_upgrade(browser, base, fixtures, errors):
    """Exercise the real SW in a fresh local browser origin and compare both stores."""
    findings = []
    UpgradeHandler.use_upgrade = False
    try:
        with browser.new_context(
            accept_downloads=True, service_workers="allow",
            viewport={"width": 390, "height": 844},
        ) as context:
            page = context.new_page()
            page.set_default_timeout(30000)
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.goto(base + "/index.html", wait_until="domcontentloaded")
            page.locator("nav.bottom-tabs button[data-page='train']").wait_for()
            set_seed(page, fixtures)
            page.evaluate("() => navigator.serviceWorker.ready.then(() => true)")
            page.reload(wait_until="domcontentloaded")
            page.wait_for_function("navigator.serviceWorker.controller !== null")
            assert get_store(page, WORKOUT_KEY) == fixtures[WORKOUT_KEY]
            assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
            cache_names = page.evaluate("async () => caches.keys()")
            original = [name for name in cache_names if name.startswith("fitnesspilot-preview-")]
            assert len(original) == 1, "Expected exactly one installed preview cache."
            setattr(UpgradeHandler, "down", True)
            try:
                page.reload(wait_until="domcontentloaded")
                page.locator("nav.bottom-tabs button[data-page='train']").wait_for()
                assert get_store(page, WORKOUT_KEY) == fixtures[WORKOUT_KEY]
                assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
            finally:
                setattr(UpgradeHandler, "down", False)
            findings.append("Real service worker reopens cached app while offline and preserves two stores.")

            # Weak signal: the network accepts connections and never answers.
            UpgradeHandler.silent = threading.Event()
            started = time.monotonic()
            try:
                page.reload(wait_until="domcontentloaded")
                page.locator("nav.bottom-tabs button[data-page='train']").wait_for(timeout=8000)
                seconds = time.monotonic() - started
                page.goto(base + "/food-diary.html", wait_until="domcontentloaded", timeout=8000)
                page.locator("#fd-name").wait_for(timeout=8000)
                page.goto(base + "/index.html?v=24", wait_until="domcontentloaded", timeout=8000)
                page.locator("nav.bottom-tabs button[data-page='train']").wait_for(timeout=8000)
            finally:
                UpgradeHandler.silent.set()
                UpgradeHandler.silent = None
            assert seconds < 5, seconds
            findings.append(f"Opens from the saved copy in {seconds:.1f}s when the network never answers.")

            # The test server changes the served SW cache name and one banner word.
            old_cache = original[0]
            new_cache = old_cache + UPGRADE_SUFFIX
            UpgradeHandler.use_upgrade = True
            page.evaluate("""async () => {
                const registration = await navigator.serviceWorker.getRegistration();
                if (!registration) throw Error('No service-worker registration');
                await registration.update();
            }""")
            button = page.locator("#update-ready")
            button.wait_for()
            page.reload(wait_until="domcontentloaded")
            button.wait_for()
            assert page.locator(".preview-banner").inner_text().startswith("FITNESSPILOT V"), "Old version changed early."
            for width in (320, 390):
                page.set_viewport_size({"width": width, "height": 844})
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            button.click()
            page.locator(".preview-banner", has_text="NEXT V").wait_for()
            assert button.count() == 0
            page.wait_for_function(
                """async ({oldCache, newCache}) => {
                    const controller = navigator.serviceWorker.controller;
                    if (!controller || controller.state !== 'activated') {
                        return false;
                    }
                    const names = await caches.keys();
                    return names.includes(newCache) && !names.includes(oldCache);
                }""",
                arg={"oldCache": old_cache, "newCache": new_cache},
            )
            assert get_store(page, WORKOUT_KEY) == fixtures[WORKOUT_KEY]
            assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]

            setattr(UpgradeHandler, "down", True)
            try:
                response = page.reload(wait_until="domcontentloaded")
                assert response is not None and response.from_service_worker, (
                    "Expected offline navigation to be served by the replacement service worker."
                )
                page.locator("nav.bottom-tabs button[data-page='train']").wait_for()
                assert get_store(page, WORKOUT_KEY) == fixtures[WORKOUT_KEY]
                assert get_store(page, FOOD_KEY) == fixtures[FOOD_KEY]
            finally:
                setattr(UpgradeHandler, "down", False)
            findings.append("Replacement service worker reopens the app offline and preserves both stores.")
    finally:
        UpgradeHandler.use_upgrade = False
    return findings
