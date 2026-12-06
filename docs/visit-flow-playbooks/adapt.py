"""Adapt one visit-flow playbook artifact into a served Limbic guide.

    python3 docs/visit-flow-playbooks/adapt.py sources/<slug>.html content/playbooks/<slug>.html

Run with no arguments to rebuild every source in docs/visit-flow-playbooks/sources/.
Content is untouched; only the palette, fonts and the hooks the guide route and tests expect
change. See README.md."""
import sys, re
from pathlib import Path

if len(sys.argv) == 1:
    here = Path(__file__).resolve().parent
    root = here.parent.parent
    for source in sorted((here / "sources").glob("*.html")):
        import subprocess
        subprocess.run([sys.executable, __file__, str(source), str(root / "content" / "playbooks" / source.name)], check=True)
    sys.exit(0)

src, dst = sys.argv[1], sys.argv[2]
s = open(src, encoding="utf-8").read()

# Some artifacts were saved wrapped in a second, empty document (an outer doctype, head and
# body around the real page). Keep the inner page only.
outer = '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1"></head><body>\n'
if s.startswith(outer):
    s = s[len(outer):]
    assert s.rstrip().endswith("</body></html>\n</body></html>"), "unexpected wrapper ending"
    s = s.rstrip()[: -len("\n</body></html>")] + "\n"
assert s.count("<!doctype html>") == 1 and s.count("</body>") == 1

def sub1(old, new):
    global s
    assert s.count(old) == 1, (old[:60], s.count(old))
    s = s.replace(old, new)

# 1. Palette: Limbic's (same mapping as hip-examination.html and the other served guides).
i = s.index("<style>:root{"); j = s.index("*{box-sizing")
LIGHT = """--bg:#f4f4f0; --surface:#ffffff; --surface-2:#f2f5fa; --ink:#1a1a1a; --ink-2:#5a6070; --line:#e2e0d8; --line-strong:#cbc8be;
  --accent:#3b6fe0; --accent-soft:#dbe7fb; --accent-ink:#ffffff;
  --gap:#a3560f; --gap-bg:#fbeedd; --gap-line:#e9c194;
  --ok:#16794a; --ok-bg:#e2f2ea; --bad:#b0413e; --bad-bg:#f7e3e2;"""
DARK = """--bg:#0d1220; --surface:#1a2338; --surface-2:#212a44; --ink:#e7ecf7; --ink-2:#9aa8c9; --line:#2b3550; --line-strong:#3a4666;
  --accent:#6d9bf5; --accent-soft:#1c2b4c; --accent-ink:#0d1220;
  --gap:#f7ab6c; --gap-bg:#33291c; --gap-line:#5c4628; --ok:#7fe8b2; --ok-bg:#172a20; --bad:#e08883; --bad-bg:#33222a; color-scheme:dark;"""
root = f"""<style>:root{{
  /* Limbic's palette (src/app/globals.css :root), matching the other served playbooks: --bg is
     --color-bg, --surface --color-surface, --surface-2 --color-neutral-200, --ink --color-text,
     --line --color-divider, --accent --color-accent. Status colours are the darkened warn /
     success / danger hues the other guides use, so small text in them still clears 4.5:1. */
  {LIGHT}
  --display:"Plus Jakarta Sans",ui-sans-serif,system-ui,sans-serif; --body:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; --mono:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;
  color-scheme:light;
}}
@media (prefers-color-scheme: dark){{:root:not([data-theme="light"]){{
  {DARK}}}}}
:root[data-theme="dark"]{{
  {DARK}}}
"""
s = s[:i] + root + s[j:]

# 2. Fonts: one webfont family (Plus Jakarta Sans for headings), like the other guides.
s = re.sub(r'<link rel="stylesheet" href="https://fonts.googleapis.com/css2\?family=Literata[^"]*">',
           '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@600;700;800&display=swap">', s)
assert "Literata" not in s.split("</style>")[0].split(":root{")[0]
s = s.replace("font-weight:650", "font-weight:700")
sub1('<meta name="viewport" content="width=device-width,initial-scale=1">',
     '<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex, nofollow">')

# 3. A way back into Limbic, first in the sticky bar.
sub1('<div class="ctl" id="ctl">',
     '<div class="ctl" id="ctl"><a class="limbic-back" href="/student/playbooks" title="Back to Limbic Playbooks">&larr; Limbic</a>')
sub1('</style></head>',
     '.limbic-back{font-size:13.5px;font-weight:600;text-decoration:none;white-space:nowrap}\n'
     '@media print{.limbic-back{display:none!important}}\n</style></head>')

# The how-to line names the Full detail bar by its colour, which is now Limbic's blue.
s = s.replace("the green Full detail bar", "the blue Full detail bar")

# Inside Limbic's shell (lib/guides.ts inShell) the page already has the app's breadcrumb and
# navigation around the frame, so the back link is hidden there; opened on its own it stays.
sub1('</style></head>', '.in-limbic .limbic-back{display:none}\n</style></head>')
sub1('</head>', '<script>if (window.top !== window.self) document.documentElement.classList.add("in-limbic");</script>\n</head>')

# No links out to the author's claude.ai study guides: the study-guide card under the
# masthead (or its "Study guide coming" placeholder), the "STUDY GUIDE ·" chips on each step,
# and the "Study guides" list in the Library section.
n = len(re.findall(r'<(?:a|div) class="sgcard"', s))
assert n == 1, ("sgcard", n)
s = re.sub(r'<a class="sgcard"[^>]*>.*?</a>\n?', "", s, flags=re.S)
s = re.sub(r'<div class="sgcard">.*?</div>\n?', "", s, flags=re.S)
s = re.sub(r'<p class="golinks">.*?</p>\n?', "", s, flags=re.S)
lib = r'<div class="libcard"><h3>Study guides</h3><ul>.*?</ul></div>'
assert len(re.findall(lib, s, flags=re.S)) == 1, "library study-guide list"
s = re.sub(lib, "", s, flags=re.S)
assert "sgcard\"" not in s and "golinks\"" not in s and "STUDY GUIDE" not in s and "Study Guide</a>" not in s

# 4. The sections live in <main>, which is what the guide checks count.
sub1('<section id="flow" class="sec">', '<main id="main">\n<section id="flow" class="sec">')
sub1('<footer class="foot">', '</main>\n<footer class="foot">')
# The references section is the guide's #refs; its list items are the reference entries.
assert s.count('<section id="refs" class="sec">') == 1

# 5. Citation check, the same contract the other guides expose: window.playbookCites.
sub1('</body>', """<script>(function(){
  var ids = {}, linked = 0, unlinked = [];
  document.querySelectorAll('#refs li[id]').forEach(function(li){ ids[li.id] = true; });
  document.querySelectorAll('a[href^="#ref-"]').forEach(function(a){
    var id = a.getAttribute('href').slice(1);
    if (ids[id]) linked++; else unlinked.push(id);
  });
  window.playbookCites = { linked: linked, unlinked: unlinked, entries: Object.keys(ids).length };
})();</script>
</body>""")
s = s.replace('font-family="IBM Plex Mono,monospace"', 'font-family="ui-monospace,Menlo,monospace"')
assert "IBM Plex" not in s and "Literata" not in s
open(dst, "w", encoding="utf-8").write(s)
print("ok", len(s))
