"""First-person controls through Chromium HTTP, real GPU uniforms and CDP touch."""
from base64 import b64decode
import math
import os
from pathlib import Path

from browser_smoke import ROOT, QuietHandler, Thread, ThreadingHTTPServer, expect, partial, sync_playwright
from flight_pr12 import CLOCK, advance, eye

OUTPUT = Path(os.environ.get("LOCOMOTION_CAPTURE_DIR", "locomotion-pr16-captures"))


def room(page, name="eye"):
    return page.locator("#roomView").evaluate("""(canvas, name) => {
        const gl = canvas.getContext('webgl'), program = gl.getParameter(gl.CURRENT_PROGRAM);
        return Array.from(gl.getUniform(program, gl.getUniformLocation(program, name)));
    }""", name)


def capture(page, name):
    cdp = page.context.new_cdp_session(page)
    try:
        data = cdp.send("Page.captureScreenshot", {"format": "png", "fromSurface": False})
        raw = b64decode(data["data"])
        (OUTPUT / f"{name}.png").write_bytes(raw)
        return raw
    finally:
        cdp.detach()


def boot(browser, url, *, mobile=False, blocked=False):
    page = browser.new_page(viewport={"width": 390, "height": 844} if mobile else {"width": 960, "height": 650},
                            is_mobile=mobile, has_touch=mobile, reduced_motion="reduce", service_workers="block")
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script(CLOCK)
    if blocked:
        page.add_init_script("""const context = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function(kind, ...rest) {
                return kind.includes('webgl') ? null : context.call(this, kind, ...rest);
            };""")
    page.goto(url)
    expect(page.locator("#marieOpen")).to_be_enabled(timeout=30_000)
    advance(page)
    return page, errors


def hold(page, *keys, frames=6, ms=100):
    for key in keys:
        page.keyboard.down(key)
    advance(page, frames, ms)
    for key in reversed(keys):
        page.keyboard.up(key)
    advance(page)


def drag(page, dx, dy):
    page.mouse.move(540, 260)
    page.mouse.down()
    page.mouse.move(540 + dx, 260 + dy)
    page.mouse.up()
    advance(page)


def reset_to_origin(page):
    page.locator("#walkToggle").click()
    page.keyboard.press("r")
    advance(page)
    assert room(page) == [0, 0, 0]


def desktop(browser, url):
    page, errors = boot(browser, url)
    mode = page.locator("#viewMode")
    expect(mode).to_have_text("FIRST PERSON")
    front = capture(page, "01-front")
    before, attitude, ship = room(page), room(page, "basis"), eye(page)
    hold(page, "w")
    ahead = room(page)
    assert ahead[2] > before[2] + 1 and ahead[:2] == before[:2]
    assert room(page, "basis") == attitude and eye(page) == ship
    hold(page, "ArrowRight", frames=10)
    assert room(page)[0] > 2 and room(page)[2] == ahead[2]
    assert room(page, "basis") == attitude and eye(page) == ship
    assert capture(page, "02-starboard-matching-heading") != front
    before = room(page)
    drag(page, -145, 135)
    assert room(page) == before and room(page, "basis") != attitude
    assert eye(page) == ship
    page.keyboard.press("r")
    advance(page)
    assert room(page) == before and room(page, "basis") == attitude

    reset_to_origin(page)
    hold(page, "w")
    straight_distance = math.hypot(*room(page))
    reset_to_origin(page)
    hold(page, "w", "d")
    assert abs(math.hypot(*room(page)) - straight_distance) < .01
    reset_to_origin(page)
    hold(page, "w", frames=3, ms=200)
    assert abs(math.hypot(*room(page)) - straight_distance) < .01
    reset_to_origin(page)
    hold(page, "Shift", "w")
    assert room(page)[2] > straight_distance + .45

    # 90° pitch and past the pole preserve the horizontal heading.
    reset_to_origin(page)
    drag(page, 0, 474)
    hold(page, "w")
    assert room(page)[2] > 1 and room(page)[1] == 0
    reset_to_origin(page)
    drag(page, 0, 580)
    hold(page, "w")
    assert room(page)[2] > 1 and room(page)[1] == 0
    for rotations, direction in [(2, -1), (4, 1)]:
        reset_to_origin(page)
        for _ in range(rotations):
            drag(page, -474, 0)
        hold(page, "ArrowUp")
        assert room(page)[2]*direction > 1 and abs(room(page)[0]) < .02

    reset_to_origin(page)
    page.keyboard.press("f")
    advance(page)
    expect(mode).to_have_text("SEATED")
    seated = room(page)
    hold(page, "w")
    assert room(page) == seated
    capture(page, "03-captains-seat")
    page.keyboard.press("f")
    advance(page)
    expect(mode).to_have_text("FIRST PERSON")
    assert room(page) == [0, 0, 0]
    hold(page, "w", frames=18)
    assert 2.3 < room(page)[2] < 2.62
    hold(page, "d", "w", frames=18)
    assert room(page)[0] > 1.25  # slides off the console instead of sticking
    reset_to_origin(page)
    hold(page, "s", frames=29)
    assert room(page)[2] < -5.7
    capture(page, "04-aft-lounge")
    current = room(page)
    page.keyboard.press("c")
    hold(page, "w")
    expect(mode).to_have_text("OBSERVE")
    page.keyboard.press("Escape")
    advance(page)
    assert room(page) == current

    # Suppressing a held key when opening a modal survives closing the modal.
    page.keyboard.down("w")
    advance(page, 2)
    page.click("#marieOpen")
    advance(page)
    current = room(page)
    page.keyboard.press("w", delay=10)
    page.keyboard.press("Escape")
    advance(page, 8)
    assert room(page) == current
    page.keyboard.up("w")
    page.keyboard.down("d")
    advance(page, 2)
    page.evaluate("""Object.defineProperty(document, 'hidden', {configurable:true,value:true});
        document.dispatchEvent(new Event('visibilitychange'))""")
    current = room(page)
    advance(page, 5)
    page.evaluate("delete document.hidden; document.dispatchEvent(new Event('visibilitychange'))")
    advance(page)
    assert room(page) == current
    page.keyboard.up("d")

    page.keyboard.press("p")
    advance(page)
    expect(mode).to_have_text("PILOT")
    body, ship = room(page), eye(page)
    hold(page, "i")
    assert room(page) == body and eye(page)[2] > ship[2]
    capture(page, "07-pilot")
    page.keyboard.press("Escape")
    advance(page)
    assert room(page) == current

    page.select_option("#destinationSelect", "1")
    page.click("#travel")
    expect(page.locator("#modeLabel")).to_have_text("WARP DRIVE")
    hold(page, "w", frames=6)
    advance(page, 1, 4000)
    expect(mode).to_have_text("FIRST PERSON")
    assert room(page) == [0, 0, 0]
    hold(page, "w")
    assert room(page)[2] > .8

    reset_to_origin(page)
    for _ in range(4):
        x, _, z, _ = room(page, "actorPose")
        px, _, pz = room(page)
        if math.hypot(x-px, z-pz) <= .9:
            break
        page.keyboard.press("r")
        bearing = math.degrees(math.atan2(x-px, z-pz))
        drag(page, -bearing/.19, 0)
        hold(page, "w", frames=5)
    expect(page.locator("#bridgeAction")).to_have_text("마리에게 말 걸기")
    capture(page, "05-near-marie")
    page.keyboard.press("f")
    expect(page.locator("#marieDialog")).to_be_visible()
    page.keyboard.press("Escape")

    # A desktop user can opt into pointer lock and leave it without a stuck key.
    reset_to_origin(page)
    page.click("#help")
    page.locator("#lookLock").check()
    page.click("#closeHelp")
    page.mouse.click(540, 260)
    expect(page.locator("#lookStatus")).to_have_text("마우스 잠김 · Esc로 해제")
    assert page.evaluate("document.pointerLockElement?.id") == "view"
    # Headless CDP coordinates do not supply relative OS mouse motion while locked.
    # The browser owns acquisition/release; inject the relative event at the DOM boundary.
    page.evaluate("""document.dispatchEvent(new MouseEvent('mousemove',
        {movementX: 52, movementY: -17}))""")
    advance(page)
    assert room(page) == [0, 0, 0] and room(page, "basis") != attitude
    page.keyboard.down("w")
    advance(page, 2)
    page.keyboard.press("Escape")
    expect(page.locator("#lookStatus")).to_contain_text("클릭해 마우스를 잠급니다")
    assert page.evaluate("document.pointerLockElement === null")
    current = room(page)
    advance(page, 5)
    assert room(page) == current
    page.keyboard.up("w")
    assert not errors, errors
    page.context.close()


def mobile(browser, url):
    for width, height in [(390, 844), (844, 390), (320, 568)]:
        page, errors = boot(browser, url, mobile=True)
        touch = page.context.new_cdp_session(page)
        page.set_viewport_size({"width": width, "height": height})
        page.evaluate("""() => {
            window.touchEvents = [];
            for (const kind of ['pointerdown', 'pointermove', 'pointercancel']) {
                document.addEventListener(kind, event => {
                    if (event.isTrusted && event.pointerType === 'touch') {
                        touchEvents.push([kind, event.target.id, event.target.dataset.key,
                            event.pointerId, event.clientX, event.clientY]);
                    }
                }, true);
            }
        }""")
        advance(page)
        start = room(page)
        button = page.locator('[data-key="w"]')
        expect(button).to_be_enabled()
        bounds = button.bounding_box()
        assert bounds["width"] >= 44 and bounds["height"] >= 44, bounds
        forward = {"x": bounds["x"] + bounds["width"]/2, "y": bounds["y"] + bounds["height"]/2, "id": 11}
        view_point = page.evaluate("""() => {
            const view = document.querySelector('#view');
            // Mobile hit adjustment can retarget a near miss to a nearby control.
            const x = innerWidth*.77;
            for (let y = Math.min(230, innerHeight*.46); y < innerHeight - 100; y += 6) {
                if ([-26, 0, 26].every(dx => [-26, 0, 26].every(dy =>
                    document.elementFromPoint(x + dx, y + dy) === view))) return [x,y];
            }
            return null;
        }""")
        assert view_point is not None
        look = {"x": view_point[0], "y": view_point[1], "id": 22}
        rotation, ship = room(page, "basis"), eye(page)
        touch.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [forward]})
        advance(page, 3)
        assert room(page)[2] > start[2] + .45 and room(page, "basis") == rotation
        touch.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        page.wait_for_timeout(120)

        # Begin a real two-finger gesture. At each new move, wait long enough
        # for Chromium's compositor to deliver a coalesced pointer event.
        touch.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [forward, look]})
        page.wait_for_timeout(100)
        for offset in (15, 30, 45, 60):
            touch.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [forward, {**look, "x": look["x"]-offset}]})
            page.wait_for_timeout(65)
        events = page.evaluate("touchEvents")
        assert any(kind == "pointermove" and target == "view" for kind, target, *_ in events), (width, height, events)
        advance(page, 4)
        assert room(page)[2] > start[2] + 1, (width, height, start, room(page))
        assert room(page, "basis") != rotation, (width, height, "view did not rotate")
        assert eye(page) == ship, (width, height, "ship position changed")
        capture(page, f"06-mobile-multitouch-{width}x{height}")
        touch.send("Input.dispatchTouchEvent", {"type": "touchCancel", "touchPoints": []})
        page.wait_for_timeout(450)
        current = room(page)
        advance(page, 6)
        assert room(page) == current, (width, height, "movement continued after touchcancel")
        touch.detach()
        assert not errors, errors
        page.context.close()


def fallback(browser, url):
    page, errors = boot(browser, url, mobile=True, blocked=True)
    expect(page.locator("#renderMode")).to_have_text("RENDER / CANVAS 360°")
    expect(page.locator("#walkCapability")).to_contain_text("걸을 수 없습니다")
    for button in page.locator(".touchpad button:not(.walk-only)").all():
        expect(button).to_be_disabled()
    heading = page.locator("#heading").inner_text()
    hold(page, "w", "d")
    assert page.locator("#heading").inner_text() == heading
    assert not errors, errors
    page.context.close()


def main():
    OUTPUT.mkdir(exist_ok=True, parents=True)
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=ROOT.parent)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}/{ROOT.name}/"
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN"),
                                       args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"])
            desktop(browser, url)
            print("PASS desktop pose, collision, seat, modes, pointer lock and warp", flush=True)
            mobile(browser, url)
            print("PASS mobile multitouch in portrait and landscape plus cancellation", flush=True)
            fallback(browser, url)
            print("PASS Canvas movement availability", flush=True)
            browser.close()
        server.shutdown()


if __name__ == "__main__":
    main()
