"""Headless development browser for the packaged Almanac. No listening server."""
import argparse
import json
import runpy
import subprocess
from tempfile import TemporaryDirectory
from pathlib import Path
from urllib.request import urlopen

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
static = runpy.run_path(str(ROOT / "tools/static-book-browser.py"))
SITE = static["SITE"]
PAGES = "https://loopfunder.github.io/nonogram-almanac/"
TIMELINE = "https://loopfunder.com/api/desk?action=timeline&project=nonogram-almanac"


def capture(executable, offline, published):
    assets = {}
    if published:
        with urlopen(PAGES + "pictures/index.json", timeout=10) as response:
            edition = json.load(response)
        assets[SITE + "pictures/index.json"] = ("application/json", json.dumps(edition))
        for picture in edition["pictures"]:
            asset = "thumbs/" + picture["id"] + ".svg"
            with urlopen(PAGES + asset, timeout=10) as response:
                assets[SITE + asset] = ("image/svg+xml", response.read())
    elif not (ROOT / "pictures/index.json").is_file():
        raise SystemExit("Prepare the local Pages index first, or use --published.")
    history = None
    if not offline:
        try:
            with urlopen(TIMELINE, timeout=6) as response:
                history = json.load(response)
        except (OSError, ValueError):
            pass
    shot_dir = ROOT / "shots"
    shot_dir.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=shot_dir, prefix=".replay-") as staging, sync_playwright() as p:
        output = Path(staging)
        browser = static["launch"](p, executable)
        try:
            page = browser.new_page(viewport={"width": 1280, "height": 800}, reduced_motion="reduce")
            def serve(route):
                asset = assets.get(route.request.url)
                if asset:
                    return route.fulfill(content_type=asset[0], body=asset[1])
                return static["serve_asset"](route)
            page.route("**/*", serve)
            if history is not None:
                page.route(TIMELINE, lambda route: route.fulfill(json=history, headers={"Access-Control-Allow-Origin": "*"}))
            page.goto(SITE)
            # Keep the partial studies: a preview must never reveal a puzzle's answer.
            page.locator("#replay-link").click()
            page.wait_for_function("document.querySelector('#replay-step').max !== '0' && !document.querySelector('#replay-step').disabled")
            # Frame the actual shelf as a contact sheet for the exported clip.
            page.add_style_tag(content="""
              .hero, .colophon, footer, #workshop, #replay-controls .activity-bar,
              .card-actions, .card-meta, .card-stats, .imprint, #catalog-status { display:none }
              .masthead { min-height:52px }
              .shelf-heading { border:0; padding-top:.5rem }
              .shelf-heading .kicker { display:none }
              .shelf-heading h2 { font-size:2.4rem }
              .activity-panel { margin:.5rem 0; padding:.45rem .8rem }
              #picture-list { grid-template-columns:repeat(6,minmax(0,1fr)); gap:.6rem; margin-top:.6rem }
              .print-well { padding:.3rem }
              .plate-image { width:98px; height:98px }
              .caption { padding:.4rem .55rem }
              .card h3, .historical-plate h3 { font-size:1.2rem }
              .caption .byline { font-size:.72rem }
            """)
            page.evaluate("window.scrollTo(0,0)")
            page.evaluate("document.querySelectorAll('img').forEach(img => img.loading = 'eager')")
            page.evaluate("Promise.all([...document.images].map(i => i.decode().catch(() => {})))")
            scrub = page.locator("#replay-step")
            steps = int(scrub.get_attribute("max"))
            # Sample the actual scrubber at 24 fps, with a short opening and closing hold.
            frame_count = max(1, round(24 * min(40, steps * 0.25)))
            command = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "image2pipe",
                       "-framerate", "24", "-vcodec", "png", "-i", "pipe:0", "-an",
                       "-c:v", "libvpx-vp9", "-pix_fmt", "yuv420p", "-crf", "32", "-b:v", "0",
                       str(output / "replay.webm")]
            with subprocess.Popen(command, stdin=subprocess.PIPE) as encoder:
                previous = -1
                for frame in range(-12, frame_count + 25):
                    position = max(0, min(steps, frame * steps // frame_count))
                    if position != previous:
                        scrub.evaluate("(el, n) => { el.value = n; el.dispatchEvent(new Event('input')); }", position)
                        page.evaluate("Promise.all([...document.querySelectorAll('#picture-list img')].map(i => {i.loading='eager'; return i.decode();} ))")
                        image = page.screenshot(type="png")
                        previous = position
                    encoder.stdin.write(image)
                encoder.stdin.close()
                if encoder.wait():
                    raise RuntimeError("Video encoder failed")
            page.screenshot(path=output / "replay.jpg", quality=88)
            for name in ("replay.webm", "replay.jpg"):
                (output / name).replace(shot_dir / name.replace("replay", "almanac-history"))
            print(f"Rendered {steps} replay steps to shots/almanac-history.webm and shots/almanac-history.jpg")
        finally:
            browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--browser", help="Path to an existing Chromium headless executable")
    parser.add_argument("--offline", action="store_true", help="Render published order without reading the timeline")
    parser.add_argument("--published", action="store_true", help="Use the public Pages index and published thumbnails")
    args = parser.parse_args()
    if args.offline and args.published:
        parser.error("Use --offline with the local edition.")
    capture(args.browser, args.offline, args.published)
