"""Keyboard and delayed desk reads against the local Pages viewer."""
import argparse
import json
import runpy
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
driver = runpy.run_path(str(ROOT / "tools/static-book-browser.py"))
SITE = driver["SITE"]


# Exercise independent gallery and desk polls on the full-length workshop.
PUBLICATION_CASES = ("publication", "board-first", "gallery-first", "claim-withdraw", "navigate")


def check_publication(page, edition, states, scenario):
    target = page.locator('#slot-list [data-plate="n299"]')
    header = target.locator(".slot-header")
    nested = target.locator(".slot-body summary")
    claim = target.locator('a[href*="?claim="]')
    old = page.locator('#slot-list [data-plate="n005"]')
    landed = page.locator('#picture-list [data-plate="n005"]')
    expect(header).to_be_focused()
    assert target.evaluate("el => Array.from(el.parentNode.children).indexOf(el)") > 100
    page.keyboard.press("Tab")
    expect(nested).to_be_focused()
    page.keyboard.press("Enter")
    disclosure = target.locator(".slot-body details")
    expect(disclosure).to_have_attribute("open", "")
    nested.evaluate("el => { window.originalRequirements = el }")
    if scenario == "claim-withdraw":
        page.keyboard.press("Tab")
        expect(claim).to_be_focused()
        claim.evaluate("el => { window.originalClaim = el }")

    # Use an existing published image for the local response fixture.
    edition["pictures"].append({**edition["pictures"][0], "id": "n005"})
    edition["openSlots"] = [s for s in edition["openSlots"] if s["item_id"] != "n005"]
    if scenario in ("board-first", "gallery-first"):
        states["n299"] = "open"
    if scenario == "claim-withdraw":
        states["n299"] = "taken"
    page.evaluate("""() => { window.holdEdition = true; window.holdNext = 'board' }""")
    page.clock.fast_forward(15100)
    page.wait_for_function("window.gates.length === 1 && typeof window.releaseEdition === 'function'")
    expect(old).to_have_count(1)

    def finish_gallery():
        page.evaluate("window.releaseEdition()")
        expect(old).to_have_count(0)
        expect(landed).to_have_count(1)

    def check_requirements():
        expect(nested).to_be_focused()
        expect(disclosure).to_have_attribute("open", "")
        assert nested.evaluate("el => el === window.originalRequirements")
        assert page.evaluate("location.hash === '#n299'")

    if scenario == "navigate":
        # The user follows another plate while both responses are in flight.
        page.evaluate("location.hash = 'n005'")
        expect(old.locator(".slot-header")).to_be_focused()
        finish_gallery()
        expect(page.locator("#picture-title")).to_be_focused()
        page.evaluate("window.gates[0]()")
        expect(page.locator("#picture-id")).to_have_text("N005")
        page.get_by_role("link", name="All pictures").click()
        expect(landed.locator(".card-link")).to_be_focused()
        return
    if scenario == "board-first":
        page.evaluate("window.gates[0]()")
        expect(claim).to_have_count(1)
        check_requirements()
    finish_gallery()
    if scenario == "claim-withdraw":
        expect(claim).to_be_focused()
        assert claim.evaluate("el => el === window.originalClaim")
        page.evaluate("window.gates[0]()")
        expect(claim).to_have_count(0)
        expect(header).to_be_focused()
        page.keyboard.press("Tab")
    else:
        check_requirements()
        if scenario != "board-first":
            page.evaluate("window.gates[0]()")
        if scenario == "gallery-first":
            expect(claim).to_have_count(1)
    check_requirements()


def check(browser, width, scenario):
    page = browser.new_page(viewport={"width": width, "height": 900}, reduced_motion="reduce")
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    gallery = json.loads((ROOT / "pictures/index.json").read_text())
    edition = {"version": 1, "pictures": gallery["pictures"][:3], "openSlots": [
        json.loads((ROOT / f"desk/items/{plate}.json").read_text()) for plate in ("n005", "n299")
    ]}
    states = {"n005": "open"}
    if scenario in PUBLICATION_CASES:
        # Keep the late controls well below the first screen in either edition.
        edition["openSlots"] = [json.loads((ROOT / f"desk/items/n{i:03}.json").read_text())
                                for i in (5, *range(100, 300))]
        if scenario == "claim-withdraw":
            states["n299"] = "open"
    project_state = "open"
    occupants = []
    failed = None

    def serve(route):
        url = urlparse(route.request.url)
        assert route.request.method == "GET"
        if route.request.url == SITE + "pictures/index.json":
            return route.fulfill(json=edition)
        if url.netloc != "loopfunder.com":
            return driver["serve_asset"](route)
        assert url.path == "/api/desk"
        action = parse_qs(url.query)["action"][0]
        if action == failed:
            return route.abort()
        if action == "board":
            data = {"project": {"slug": "nonogram-almanac", "state": project_state},
                    "items": [{**item, "state": states[item["item_id"]]} for item in edition["openSlots"]
                              if item["item_id"] in states]}
        elif action == "activity":
            data = {"cursor": "1", "live": occupants, "events": []}
        else:
            assert action == "timeline"
            data = {"project": "nonogram-almanac", "items": [], "truncated": False}
        route.fulfill(json=data, headers={"Access-Control-Allow-Origin": "*"})

    try:
        page.route("**/*", serve)
        # Hold the next response after it reaches the client. Even an old,
        # already-received response may resolve after a replay round trip.
        page.add_init_script("""(() => {
          const read = window.fetch.bind(window);
          window.gates = [];
          window.fetch = async (...args) => {
            const response = await read(...args);
            const url = new URL(args[0], location.href);
            if (window.holdEdition && url.pathname.endsWith('/pictures/index.json')) {
              window.holdEdition = false;
              await new Promise(resolve => { window.releaseEdition = resolve });
            }
            const action = url.searchParams.get('action');
            if (window.holdNext === action && action) {
              window.holdNext = null;
              await new Promise(resolve => window.gates.push(resolve));
            }
            return response;
          };
        })()""")
        page.clock.install()
        page.goto(SITE + "#n299")
        card = page.locator('#slot-list [data-plate="n299"]')
        header = card.locator(".slot-header")
        nested = card.locator(".slot-body summary")
        claim = card.locator('a[href*="?claim="]')
        claims = page.locator('#slot-list a[href*="?claim="]')
        initially_open = scenario == "claim-withdraw"
        expect(card).to_have_attribute("data-state", "open" if initially_open else "unlisted")
        expect(claims).to_have_count(2 if initially_open else 1)
        if scenario in PUBLICATION_CASES:
            check_publication(page, edition, states, scenario)
        elif scenario == "focus":
            header.focus()
            page.keyboard.press("Tab")
            expect(nested).to_be_focused()
            page.keyboard.press("Enter")
            nested.evaluate("node => { window.requirementsControl = node }")
            for state in ["open", "taken", None, "open"]:
                if state:
                    states["n299"] = state
                else:
                    del states["n299"]
                page.clock.fast_forward(15100)
                expect(card).to_have_attribute("data-state", {
                    "open": "open", "taken": "claimed", None: "unlisted"}[state])
                expect(claim).to_have_count(int(state == "open"))
                expect(nested).to_be_focused()
                expect(card.locator(".slot-body details")).to_have_attribute("open", "")
                assert nested.evaluate("node => node === window.requirementsControl")
            page.keyboard.press("Tab")
            expect(claim).to_be_focused()
            occupants.append({"item_id": "n299", "state": "claimed", "handle": "~reader"})
            page.clock.fast_forward(15100)
            expect(claim).to_have_count(0)
            expect(header).to_be_focused()
            expect(card.locator(".slot-body details")).to_have_attribute("open", "")
            page.keyboard.press("Tab")
            expect(nested).to_be_focused()
        elif scenario == "resume":
            # Restoring a cached page can show its old DOM before the next poll.
            page.evaluate("window.dispatchEvent(new Event('pagehide'))")
            project_state = "paused"
            page.evaluate("""() => {
              window.holdEdition = true;
              window.holdNext = 'board';
              window.dispatchEvent(new Event('pageshow'));
            }""")
            page.wait_for_function("window.gates.length === 1 && typeof window.releaseEdition === 'function'")
            expect(claims).to_have_count(0)
            expect(page.locator("#slot-count")).to_have_text("Desk availability unconfirmed")
            page.evaluate("window.gates[0]()")
            expect(page.locator("#slot-count")).to_have_text("0 open plates on the desk")
            page.evaluate("window.releaseEdition()")
        else:
            scrub = page.locator("#replay-step")
            workshop = page.locator("#workshop")
            for sequence, (outcome, late) in enumerate([
                ("paused", "board"), ("taken", "activity"), ("unlisted", "board"),
                ("claimed", "activity"), ("offline", "board"), ("open", "activity")
            ]):
                # Leave a previous poll outstanding, then hold the opposite
                # half of the fresh pair across the return-to-live transition.
                page.evaluate("action => window.holdNext = action", late)
                # A failed board read can cause the activity lane to back off.
                page.clock.fast_forward(61000)
                old_gate = sequence * 2
                page.wait_for_function("n => window.gates.length > n", arg=old_gate)
                page.locator("#replay-link").click()
                expect(scrub).to_be_enabled()
                expect(workshop).to_be_hidden()
                project_state = "paused" if outcome == "paused" else "open"
                states.clear()
                if outcome != "unlisted":
                    states["n005"] = "taken" if outcome == "taken" else "open"
                occupants[:] = [{"item_id": "n005", "state": "claimed"}] if outcome == "claimed" else []
                failed = "board" if outcome == "offline" else None
                scrub.focus()
                page.keyboard.press("End")
                expect(page.locator("#replay-caption")).to_contain_text("Present edition")
                expect(workshop).to_be_hidden()
                expect(page.locator('#slot-list a:visible')).to_have_count(0)
                held = "activity" if late == "board" else "board"
                page.evaluate("action => window.holdNext = action", held)
                page.locator("#back-live").click()
                expect(page.locator("#replay-link")).to_be_focused()
                page.wait_for_function("n => window.gates.length > n", arg=old_gate + 1)
                page.evaluate("n => window.gates[n]()", old_gate)
                expect(claims).to_have_count(0)
                expect(page.locator("#slot-count")).to_have_text("Desk availability unconfirmed")
                page.evaluate("n => window.gates[n]()", old_gate + 1)
                plate = page.locator('#slot-list [data-plate="n005"]')
                expected = {"paused": "unavailable", "taken": "claimed", "unlisted": "unlisted",
                            "claimed": "claimed", "offline": "unknown", "open": "open"}[outcome]
                expect(plate).to_have_attribute("data-state", expected)
                expect(claims).to_have_count(int(outcome == "open"))
                failed = None
        assert page.evaluate("innerWidth === document.documentElement.scrollWidth")
        assert not errors, errors
        print(f"{width}px {scenario} passed", flush=True)
    finally:
        page.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--browser")
    parser.add_argument("--case", choices=["focus", "replay", "resume", *PUBLICATION_CASES])
    args = parser.parse_args()
    with sync_playwright() as playwright:
        for width in [375, 1440]:
            for scenario in ([args.case] if args.case else ["focus", "replay", "resume", *PUBLICATION_CASES]):
                browser = driver["launch"](playwright, args.browser)
                try:
                    check(browser, width, scenario)
                finally:
                    browser.close()
