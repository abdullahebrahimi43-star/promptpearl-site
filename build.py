"""Builds the PromptPearl website from src/*.html. Run: python build.py

- src/index.html and src/get.html are full pages (home and the "get the app" link behind the QR code).
- The other src files are page bodies (legal pages) wrapped in the shared header and footer.

When the app is LIVE on Google Play, set PLAY_LIVE = True and run this again: every
"Coming soon" badge becomes a real "Get it on Google Play" button.
"""
import pathlib, re
ROOT = pathlib.Path(__file__).parent
SUPPORT = "support@promptpearl.app"
COMPANY = "PrimeEdge Solutions LLC"
EFFECTIVE = "November 4, 2026"
PLAY_LIVE = False
PLAY_URL = "https://play.google.com/store/apps/details?id=com.primeedge.promptpearl"
WEB_APP = "/app/"
NAV = [("privacy.html", "Privacy"), ("terms.html", "Terms"), ("content-policy.html", "Content Policy"),
       ("subscriptions.html", "Subscriptions & Refunds"), ("delete-account.html", "Delete account")]
FULL_PAGES = {"index.html", "get.html"}

PLAY_ICON = ('<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" '
             'd="M17 1H7a3 3 0 0 0-3 3v16a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3V4a3 3 0 0 0-3-3Zm-5 20.2a1.2 1.2 0 1 1 0-2.4 '
             '1.2 1.2 0 0 1 0 2.4ZM18 17H6V4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5Z"/></svg>')


def play_button(extra=""):
    """The Google Play button: a real link once the app is live, a "coming soon" badge before."""
    if PLAY_LIVE:
        return (f'<a class="btn btn-play {extra}" href="{PLAY_URL}" rel="noopener">{PLAY_ICON}'
                f'<span><small>Get it on</small>Google Play</span></a>')
    return (f'<span class="btn btn-play soon {extra}" title="PromptPearl AI is in review at Google Play">{PLAY_ICON}'
            f'<span><small>Coming soon to</small>Google Play</span></span>')


def fill(text):
    return (text.replace("{{SUPPORT}}", SUPPORT).replace("{{COMPANY}}", COMPANY).replace("{{EFFECTIVE}}", EFFECTIVE)
            .replace("{{PLAY_BUTTON}}", play_button()).replace("{{PLAY_BUTTON_LIGHT}}", play_button("light"))
            .replace("{{PLAY_URL}}", PLAY_URL).replace("{{PLAY_LIVE}}", "true" if PLAY_LIVE else "false")
            .replace("{{WEB_APP}}", WEB_APP))


def page(title, body, desc):
    nav = "".join(f'<a href="{href}">{label}</a>' for href, label in NAV)
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} · PromptPearl AI</title><meta name="description" content="{desc}">
<link rel="icon" href="img/favicon.png"><link rel="stylesheet" href="style.css"></head>
<body><header><div class="wrap"><nav><a class="brand" href="index.html"><img src="img/favicon.png" alt="" width="28" height="28">PromptPearl AI</a>{nav}<a class="open-app" href="{WEB_APP}">Open web app</a></nav></div></header>
<main><div class="wrap">
{body}
</div></main>
<footer><div class="wrap">© 2026 {COMPANY} · Virginia, USA · <a href="mailto:{SUPPORT}">{SUPPORT}</a></div></footer>
</body></html>
"""


for src in sorted((ROOT / "src").glob("*.html")):
    text = src.read_text(encoding="utf-8")
    if src.name in FULL_PAGES:
        out = fill(text)
    else:
        m = re.match(r"<!--\s*title:(.*?)\|\s*desc:(.*?)-->\s*", text, re.S)
        out = page(m.group(1).strip(), fill(text[m.end():]), m.group(2).strip())
    (ROOT / src.name).write_text(out, encoding="utf-8")
    print("built", src.name)
