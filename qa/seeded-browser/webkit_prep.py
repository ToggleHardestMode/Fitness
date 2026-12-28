"""Temporary: the same small WebKit adjustments as the run of 27 December, applied to the copy in the current folder."""
import re
def sub(f, a, b, n=None):
    s = open(f).read(); c = s.count(a); assert c and (n is None or c == n), (f, a, c); open(f, "w").write(s.replace(a, b))
q = "qa/seeded-browser/"
sub(q + "integrated.py", "b.offsetParent && b.offsetHeight < 44", "b.offsetParent && b.offsetHeight && b.offsetHeight < 44")  # Closed sections report height 0.
sub(q + "offline.py", "context.set_offline(True)", 'setattr(UpgradeHandler, "down", True)', 2)  # WebKit cannot be set offline.
sub(q + "offline.py", "context.set_offline(False)", 'setattr(UpgradeHandler, "down", False)', 2)
sub(q + "offline.py", "    def do_GET(self):\n        if self.silent", "    down = False\n\n    def do_GET(self):\n        if self.down:\n            self.close_connection = True\n            return\n        if self.silent", 1)
s = open(q + "integrated.py").read()
if "Start from standard logging" not in s:  # The live copy still has the Monday problem.
    a = """                    toggle.click()
                    assert toggle.get_attribute("aria-pressed") == "true"
                    kg = form"""
    assert s.count(a) == 1
    open(q + "integrated.py", "w").write(s.replace(a, """                    if toggle.get_attribute("aria-pressed") == "true":
                        toggle.click()
""" + a))
