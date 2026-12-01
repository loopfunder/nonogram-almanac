"""Headless Chromium and an isolated, Pages-shaped static origin for local QA."""
import mimetypes
from pathlib import Path
from urllib.parse import urlparse, unquote

ROOT = Path(__file__).resolve().parents[1]
PREFIX = "/nonogram-almanac/"
SITE = "https://almanac.invalid" + PREFIX

def launch(p, executable=None):
    options = {"headless": True}
    if executable:
        options["executable_path"] = executable
    # This mode also works on hosts without a multiprocess browser service.
    options["args"] = ["--single-process", "--in-process-gpu", "--disable-gpu"]
    return p.chromium.launch(**options)


def serve_asset(route):
    url = urlparse(route.request.url)
    if url.netloc != "almanac.invalid" or not url.path.startswith(PREFIX):
        route.abort()
        return
    name = unquote(url.path[len(PREFIX):]) or "index.html"
    path = (ROOT / name).resolve()
    allowed = name in {"index.html", "LICENSE", "LICENSE-PICTURES", "NOTICE"} or (
        Path(name).parts[0] in {"src", "pictures", "thumbs", "shots"}
        and path.parent in {ROOT / folder for folder in ("src", "pictures", "thumbs", "shots")}
        and path.suffix in {".js", ".css", ".jpg", ".svg", ".json", ".webm"}
    )
    if not allowed or not path.is_relative_to(ROOT) or not path.is_file():
        route.fulfill(status=404, body="")
        return
    route.fulfill(path=path, content_type=mimetypes.guess_type(name)[0] or "application/octet-stream")
