"""Temporary: run the disposable browser checks in WebKit. Every check runs even if another fails."""
import json
import sys
import threading
import time
import traceback
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path

import playwright.sync_api as api

real = api.sync_playwright


class Swap:
    """Give the existing tests WebKit where they ask for Chromium."""
    def __init__(self, inner): self.inner = inner
    def __getattr__(self, name): return getattr(self.inner, name)
    @property
    def chromium(self):
        engine = self.inner.webkit
        class Engine:
            @staticmethod
            def launch(**options):
                options.pop("args", None)
                return engine.launch(**options)
        return Engine


class Manager:
    def __enter__(self):
        self.manager = real()
        return Swap(self.manager.__enter__())
    def __exit__(self, *details): return self.manager.__exit__(*details)


api.sync_playwright = Manager
import integrated as t  # noqa: E402
import mobile_ui  # noqa: E402
mobile_ui.sync_playwright = Manager

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[2]); OUT.mkdir(parents=True, exist_ok=True)
CHECKS = {
    "d": [("wide", 390)],
    "n": [("check_keep_typing", 390), ("check_last_findings", 390), ("check_right_day", 390), ("check_reduced_and_paused", 390), ("check_symptom_entry", 390), ("check_edit_clash", 390)],
    "a": [("check_effort", 390), ("check_undo_set", 390), ("check_two_tap", 390), ("check_finish", 390),
          ("check_food_card", 390), ("check_two_windows", 390), ("check_two_food_windows", 390),
          ("check_rescue_export", 390), ("check_compare_exports", 390), ("check_iphone_fixes", 390),
          ("check_last_note", 390), ("check_sync_engine", 390), ("calendar", 390)],
    "b": [("check_taper", 320), ("check_food_csv", 390), ("check_target_comparison", 320), ("check_sync_screens", 390),
          ("check_archive", 320), ("check_add_set", 320), ("check_keep_awake", 390), ("check_set_draft", 390),
          ("check_load_help", 390), ("check_stats", 390), ("check_daily", 390), ("check_batch_csv", 390)],
    "c": [("offline", 390), ("train_standard", 390), ("train_focus", 390),
          ("check_roaming_duck", 390), ("check_duck_emotions", 390)],
}
results = []


def record(name, work, context=None):
    errors, started = [], time.monotonic()
    try:
        work(errors)
        problem = "Page errors: " + " | ".join(errors[:5]) if errors else ""
    except Exception:
        problem = traceback.format_exc()[-3500:] + ("\nPage errors: " + " | ".join(errors[:5]) if errors else "")
        for number, page in enumerate(context.pages if context else []):
            try: page.screenshot(path=str(OUT / f"{name}-{number}.png"))
            except Exception: pass
    results.append((name, not problem))
    print(f"\n##### {'PASS' if not problem else 'FAIL'} {name} ({time.monotonic() - started:.0f}s)\n{problem}", flush=True)


def root_page(context, base, errors):
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    root = base.removesuffix("preview-v101")
    page.goto(root)
    assert page.locator("#old-download").is_disabled()
    text = '{"logs":[{"id":"made-up"}],  "x":"ø"}'
    page.evaluate("text => localStorage.setItem('fitnesspilot.web.v1', text)", text)
    page.reload()
    assert "1 saved set found" in page.locator("#old-found").inner_text()
    with page.expect_download() as download:
        page.locator("#old-download").click()
    assert Path(download.value.path()).read_text("utf-8") == text
    assert page.evaluate("localStorage.getItem('fitnesspilot.web.v1')") == text
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.get_by_role("link", name="Open FitnessPilot").click()
    page.locator("nav.bottom-tabs").wait_for()


def separate(shard):
    fixtures, reference = t.create_fixtures(), t.reference_fixture(ROOT)
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(t.UpgradeHandler, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}"
    base = origin + "/preview-v101"
    with Manager() as playwright:
        browser = playwright.chromium.launch(headless=True)
        print("WebKit", browser.version, flush=True)
        for name, width in CHECKS[shard]:
            if name == "offline":
                record(name, lambda errors: print(t.check_offline_upgrade(browser, base, fixtures, errors)))
                t.UpgradeHandler.use_upgrade = False
            elif name.startswith("train_"):
                record(name, lambda errors: print(t.run_mode(browser, origin, reference, name.removeprefix("train_"))))
            else:
                extra = {"timezone_id": "Asia/Singapore"} if name == "calendar" else {}
                with browser.new_context(accept_downloads=True, service_workers="block",
                                         viewport={"width": width, "height": 844}, **extra) as context:
                    if name == "calendar":
                        work = lambda errors: t.check_calendar_exports(context, base, fixtures, errors)
                    elif name == "wide":
                        work = lambda errors: wide(context, base, errors)
                    elif name == "root_page":
                        work = lambda errors: root_page(context, base, errors)
                    else:
                        work = lambda errors: getattr(t, name)(context, base, errors)
                    record(name, work, context)
        browser.close()
    server.shutdown()


WIDE = """() => {
  const over = () => document.documentElement.scrollWidth - innerWidth, out = [];
  const label = e => e.tagName + '#' + e.id + '.' + e.className + ' ' + JSON.stringify(e.getBoundingClientRect()) + ' ' + getComputedStyle(e).position;
  const visit = node => {
    let deeper = false;
    for (const child of node.children) {
      const old = child.style.display; child.style.setProperty('display', 'none', 'important');
      const fixed = over() <= 0; child.style.display = old;
      if (fixed) { deeper = true; visit(child); }
    }
    if (!deeper) out.push(label(node), node.outerHTML.slice(0, 600));
  };
  const first = over(); if (first > 0) visit(document.body);
  return [first, out];
}"""


def wide(context, base, errors):
    """Where does the import summary land, straight after the tap and later?"""
    page = context.new_page()
    page.goto(base + "/index.html")
    page.locator("nav.bottom-tabs").wait_for()
    t.set_seed(page, t.create_fixtures())
    page.reload()
    t.go(page, "plan")
    page.locator("#plan-older > summary").click()
    page.evaluate("""() => {
      window.seen = [];
      const note = why => { const n = document.querySelector('#v103-import [role=status]'), b = document.querySelector('[data-action="v103-apply"]'), r = e => e && [Math.round(e.getBoundingClientRect().top), Math.round(e.getBoundingClientRect().bottom)];
        seen.push([Math.round(performance.now()), why, 'scrollY', Math.round(scrollY), 'summary', r(n), 'button', r(b), 'page', document.documentElement.scrollHeight, 'behavior', getComputedStyle(document.documentElement).scrollBehavior]); };
      const real = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (o) { note('before scrollIntoView'); real.call(this, o); note('after scrollIntoView ' + JSON.stringify(o)); };
      addEventListener('scroll', () => note('scroll event'));
      new ResizeObserver(() => note('page resized')).observe(document.body);
      window.note = note;
    }""")
    for turn in range(2):
        page.get_by_role("button", name="Preview V10.3 import").click()
        page.wait_for_timeout(1200)
        page.evaluate("note('1.2 s later')")
        for line in page.evaluate("seen.splice(0)"): print("WIDE", turn, json.dumps(line))
        if turn == 0: page.locator("[data-action='v103-cancel']").click()
        page.wait_for_timeout(300)
        page.evaluate("seen.splice(0)")


def main_part(errors):
    for names in CHECKS.values():
        for name, _ in names:
            if name.startswith("check_"): setattr(t, name, lambda *args: None)
    t.check_calendar_exports = lambda *args: None
    t.check_offline_upgrade = lambda *args: []
    t.run_mode = lambda *args: None
    print("\n".join(t.smoke(ROOT)["checks"]))


def layout(errors):
    report = mobile_ui.run(ROOT, OUT / "mobile", "local")
    problems = [f"{s['screen']}@{s['width']}: {p}" for s in report["screens"] for p in s["problems"]]
    print(len(report["screens"]), "phone screens")
    assert report["result"] == "PASS", json.dumps([report.get("error"), problems, report["browserErrors"]])


if sys.argv[1] == "main":
    record("main", main_part)
elif sys.argv[1] == "layout":
    record("layout", layout)
else:
    separate(sys.argv[1])
print("\nSUMMARY", sum(ok for _, ok in results), "passed,", [name for name, ok in results if not ok], "failed")
sys.exit(not all(ok for _, ok in results))
