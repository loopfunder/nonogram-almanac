"""Interaction checks against only the paths included in the static Pages artifact."""
import argparse
import copy
import json
import re
import runpy
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
driver = runpy.run_path(str(root / "tools/static-book-browser.py"))
site = driver["SITE"]
fake_presence = """
export async function join(project, opts) {
  window.joins = (window.joins || 0) + 1;
  opts.onChange({enabled:true,count:2,selfKey:'self',visitors:[
    {key:'self',x:0,y:0,slot:'n001'}, {key:'peer',x:3.4,y:.5,slot:'n004',handle:'reader'}
  ]});
  return {active:true};
}
export function move(point) { window.point = point; }
export function leave() { window.leaves = (window.leaves || 0) + 1; }
"""
api = "https://loopfunder.com/api/desk"
module = "https://loopfunder.com/js/world-presence.js"


def check(p, width, executable):
    browser = driver["launch"](p, executable)
    try:
        page = browser.new_page(viewport={"width": width, "height": 900}, reduced_motion="reduce")
        errors, blocked, reads = [], [], []
        index = {"version": 1, "pictures": []}
        for i in range(1, 4):
            piece = json.loads((root / f"pictures/n{i:03}.json").read_text())
            index["pictures"].append({**piece, "size": len(piece["rows"]), "author": "almanac",
                                     "preview": "thumbs/" + piece["id"] + ".svg",
                                     "filled": sum(row.count("#") for row in piece["rows"]), "line_logic": True})
        index["openSlots"] = [json.loads((root / f"desk/items/n{i:03}.json").read_text()) for i in range(4, 34)]
        seq = 245
        state = None
        accepted = False
        offline = False
        full_outage = False
        indexes = []
        missing = []
        history = [
            {"item_id": "n004", "title": "Harbour buoy", "handle": "msanchezgrice",
             "accepted_at": "2026-12-01T21:13:43Z", "removed_at": None},
            {"item_id": "n004", "title": "Early buoy", "handle": "~pilot-builder",
             "accepted_at": "2026-12-01T17:56:35Z", "removed_at": "2026-12-01T18:02:57Z"},
        ]
        def intercept(route):
            url = route.request.url
            if route.request.method != "GET":
                blocked.append(url)
                return route.abort()
            if url == module:
                if full_outage:
                    return route.abort()
                return route.fulfill(body=fake_presence, content_type="text/javascript", headers={"Access-Control-Allow-Origin": "*"})
            if url.startswith(api + "?"):
                params = parse_qs(urlparse(url).query)
                assert params["project"] == ["nonogram-almanac"]
                action = params["action"][0]
                reads.append((action, params.get("since")))
                if action == "timeline":
                    if full_outage:
                        return route.abort()
                    data = {"project": "nonogram-almanac", "items": history, "truncated": False}
                elif action == "board":
                    if offline or full_outage:
                        return route.abort()
                    data = {"project": {"slug": "nonogram-almanac", "state": "open"},
                            "items": [{**item, "state": "open"} for item in index["openSlots"]]}
                elif action == "activity":
                    if offline:
                        return route.abort()
                    row = {"item_id": "n004", "title": "Harbour buoy", "handle": "msanchezgrice"}
                    at = "2026-12-01T21:13:43Z"
                    data = {"cursor": str(seq), "now": at,
                            "live": [{**row, "since": at, "state": state}] if state else [],
                            "events": [{**row, "seq": seq, "at": at, "kind": "accepted"}] if accepted else []}
                else:
                    blocked.append(url)
                    return route.abort()
                return route.fulfill(json=data, headers={"Access-Control-Allow-Origin": "*"})
            if url == site + "test/phone-layout.html":
                return route.fulfill(path=root / "test/phone-layout.html", content_type="text/html")
            if url == site + "pictures/index.json":
                indexes.append(url)
                return route.fulfill(json=index)
            if not url.startswith(site):
                blocked.append(url)
            return driver["serve_asset"](route)

        page.route("**/*", intercept)
        page.on("response", lambda response: missing.append(response.url) if response.url.startswith(site) and response.status >= 400 else None)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.clock.install()
        page.goto(site)
        slot = page.locator('#slot-list [data-plate="n004"]')
        summary = slot.locator("summary").first
        expect(summary).to_contain_text("starter")
        expect(summary).to_contain_text("8 min")
        assert page.evaluate("window.joins || 0") == 0
        expect(slot).to_have_attribute("data-state", "open")
        for item in index["openSlots"]:
            card = page.locator('#slot-list [data-plate="' + item["item_id"] + '"]')
            assert card.locator("a").get_attribute("href") == "https://loopfunder.com/help-build/nonogram-almanac?claim=" + item["item_id"]
            assert card.locator("img").get_attribute("src") == item["detail"]["preview"]
        page.evaluate("Promise.all([...document.images].map(i => { i.loading='eager'; return i.decode(); }))")
        assert not re.search(r"[!]|\b(token|sokoban|prizes?|money|model)\b", page.locator("body").text_content(), re.I)
        summary.focus()
        page.keyboard.press("Enter")
        expect(slot.get_by_role("link", name="Claim this spot")).to_have_attribute("href", "https://loopfunder.com/help-build/nonogram-almanac?claim=n004")
        expect(slot).to_contain_text("How it works")
        for tier, minutes in [("standard", "20 min"), ("showcase", "40 min")]:
            page.locator("#slot-filter").select_option(tier)
            expect(page.locator("#slot-list > li")).to_have_count(10)
            expect(page.locator("#slot-list summary").first).to_contain_text(minutes)
        page.locator("#slot-filter").select_option("")
        page.get_by_role("button", name="Visitor markers").click()
        expect(slot.locator(".visitor")).to_have_count(1)
        expect(page.locator("#people-count")).to_have_text("2 people here")
        summary.focus()
        page.clock.run_for(230)
        page.wait_for_function("window.point?.slot === 'n004'")
        assert page.evaluate("window.point.x === 3.5 && window.point.y === .5")
        page.get_by_role("button", name="Visitor markers").click()
        expect(slot.locator(".visitor")).to_have_count(0)
        assert page.evaluate("window.leaves") == 1

        def poll():
            page.clock.fast_forward(15100)
            page.wait_for_timeout(80)

        page.evaluate("""() => {
          window.announcements = 0;
          for (const id of ['catalog-status','slot-count','activity-announce']) {
            new MutationObserver(() => window.announcements++).observe(
              document.getElementById(id), {childList:true, characterData:true, subtree:true});
          }
        }""")
        poll()
        assert page.evaluate("window.announcements") == 0, "Unchanged poll rewrote a live region"
        for state in ["claimed", "submitted", "checked", "agreeing"]:
            seq += 1
            poll()
            expect(slot).to_have_attribute("data-state", state)
            expect(summary).to_contain_text("msanchezgrice")
            expect(slot.get_by_role("link", name="Claim this spot")).to_have_count(0)
            if state != "claimed":
                expect(slot).to_have_css("animation-name", "none")
        assert any(cursor for action, cursor in reads if action == "activity")
        state = None
        poll()
        expect(slot).to_have_attribute("data-state", "open")
        accepted = True
        seq += 1
        poll()
        expect(slot).to_have_attribute("data-state", "accepted")
        assert page.locator('#picture-list [data-plate="n004"]').count() == 0
        offline = True
        picture = {**copy.deepcopy(index["pictures"][0]), "id": "n004", "title": "Published buoy", "author": "msanchezgrice"}
        index["pictures"].append(picture)
        index["openSlots"] = index["openSlots"][1:]
        poll()
        landed = page.locator('#picture-list [data-plate="n004"]')
        expect(landed).to_contain_text("Placed by msanchezgrice")
        expect(landed).to_have_class(re.compile('arriving'))
        expect(page.locator("#activity-list")).to_contain_text("Published buoy")
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
        live = page.locator("#picture-list").inner_text()
        # A timeline can arrive after the player mounts. Hold its real fetch until
        # the loading state has been observed so keyboard checks cannot race it.
        page.evaluate("""() => {
          const fetchNow = window.fetch.bind(window);
          window.fetch = async (...args) => {
            const response = await fetchNow(...args);
            if (new URL(args[0], location.href).searchParams.get('action') === 'timeline') {
              await new Promise(resolve => { window.releaseTimeline = resolve; });
            }
            return response;
          };
        }""")
        page.locator("#replay-link").click()
        expect(page.locator("#replay-play")).to_have_text("Play")
        expect(page.locator("#picture-list > li")).to_have_count(0)
        scrub = page.locator("#replay-step")
        expect(scrub).to_be_disabled()
        page.wait_for_function("typeof window.releaseTimeline === 'function'")
        page.evaluate("window.releaseTimeline()")
        expect(scrub).to_be_enabled()
        expect(scrub).to_have_value("0")
        scrub.focus()
        for _ in range(4):
            page.keyboard.press("ArrowRight")
        expect(page.locator(".historical-plate")).to_contain_text("Early buoy")
        page.keyboard.press("ArrowRight")
        expect(page.locator(".historical-plate")).to_have_count(0)
        expect(page.locator("#replay-caption")).to_contain_text("2026-12-01")
        for speed in ["4", "16", "1"]:
            page.locator("#replay-speed").select_option(speed)
        page.keyboard.press("Tab")
        page.locator("#replay-play").click()
        expect(page.locator("#replay-play")).to_have_text("Pause")
        page.clock.run_for(300)
        expect(page.locator("#replay-play")).to_have_text("Play again")
        assert page.locator("#picture-list").inner_text() == live
        page.locator("#back-live").click()
        expect(page.locator("#replay-link")).to_be_focused()
        assert "replay=" not in page.url
        page.locator("#replay-link").click()
        expect(scrub).to_be_enabled()
        assert sum(action == "timeline" for action, _ in reads) == 1
        page.locator("#back-live").click()
        landed.locator(".open").click()
        expect(page.locator("#picture-title")).to_have_text("Published buoy")
        page.locator('.cell').first.focus()
        page.keyboard.press("f")
        expect(page.locator('.cell').first).to_have_attribute("data-mark", "1")
        page.goto(site + "?replay=1")
        expect(page.locator("#replay-step")).to_be_enabled()
        expect(page.locator("#picture-list > li")).to_have_count(0)
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
        # The normal-motion entry runs on its own and pauses immediately on request.
        page.emulate_media(reduced_motion="no-preference")
        page.locator("#back-live").click()
        page.locator("#replay-link").click()
        expect(page.locator("#replay-play")).to_have_text("Pause")
        page.locator("#replay-play").click()
        position = scrub.input_value()
        page.clock.fast_forward(45000)
        assert scrub.input_value() == position
        page.locator("#back-live").click()
        page.emulate_media(reduced_motion="reduce")
        expect(page.locator("#people-toggle")).to_have_attribute("aria-pressed", "false")
        full_outage = True
        page.goto(site + "?replay=1")
        expect(scrub).to_have_attribute("max", "4")
        scrub.focus()
        page.keyboard.press("End")
        expect(page.locator("#picture-list > li")).to_have_count(4)
        expect(page.locator("#replay-caption")).to_contain_text("Partial history")
        page.locator("#back-live").click()
        page.locator("#people-toggle").click()
        expect(page.locator("#picture-list > li")).to_have_count(4)
        assert page.locator(".visitor").count() == 0
        if width == 375:
            page.goto(site + "test/phone-layout.html")
            expect(page.locator("#result")).to_have_text("PASS", timeout=10000)
        assert not blocked and not errors and not missing, (blocked, errors, missing)
        page.close()
        print(f"{width}px: claim, tiers, lifecycle, offline landing, replay, puzzle, motion and fake presence passed")
    finally:
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--browser")
    args = parser.parse_args()
    with sync_playwright() as p:
        for width in [375, 1440]:
            check(p, width, args.browser)
