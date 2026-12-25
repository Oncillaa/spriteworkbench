"""Browser integration checks with a real PNG and an optional screenshot pass.
Requires Python Playwright and local Chromium. Run from any working directory:
  python test/browser.py --screenshots
  CHROMIUM=/path/to/chromium python test/browser.py
"""
from argparse import ArgumentParser
from binascii import crc32
import json
import os
from pathlib import Path
import struct
import subprocess
from tempfile import TemporaryDirectory
import zlib
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PARSER = ArgumentParser()
PARSER.add_argument("--screenshots", action="store_true")
ARGS = PARSER.parse_args()


def png_chunk(kind, payload):
    return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", crc32(kind + payload))


COLORS = [(45, 122, 214, 255), (190, 83, 91, 255), (38, 156, 117, 255),
          (124, 92, 178, 255), (219, 170, 48, 255), (74, 199, 230, 255)]


def test_image():
    rows = bytearray()
    for y in range(16):
        rows.append(0)
        for x in range(28):
            color = (0, 0, 0, 0)
            col, row = (x - 2) // 8, (y - 2) // 8
            dx, dy = (x - 2) % 8, (y - 2) % 8
            if 0 <= col < 3 and 0 <= row < 2 and 1 <= dx < 5 and 1 <= dy < 5:
                color = COLORS[row * 3 + col]
            rows.extend(color)
    return (b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", struct.pack(">IIBBBBB", 28, 16, 8, 6, 0, 0, 0))
            + png_chunk(b"IDAT", zlib.compress(bytes(rows))) + png_chunk(b"IEND", b""))


def order(page):
    return page.locator("#sequence-strip .frame-thumb").evaluate_all(
        "(buttons) => buttons.map(button => Number(button.dataset.frame))")


def click_cell(page, x, y):
    target = page.locator("#sheet-interactive")
    bounds = target.bounding_box()
    target.click(position={"x": bounds["width"] * x / 28, "y": bounds["height"] * y / 16})


def wait_count(page, count):
    expect(page.locator("#sequence-count")).to_have_text(str(count))


def get_download(page, action_id):
    with page.expect_download() as downloaded:
        page.locator("#" + action_id).click()
    result = downloaded.value
    assert result.failure() is None
    return result.suggested_filename, result.path().read_bytes()


def assert_no_overflow(page):
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")


def collect_errors(page, expected_origin, browser_errors):
    page.on("pageerror", lambda error: browser_errors.append(str(error)))
    page.on("console", lambda msg: browser_errors.append(msg.text) if msg.type == "error" else None)
    def observe_request(req):
        parsed = urlparse(req.url)
        if parsed.scheme in ("http", "https"):
            assert f"{parsed.scheme}://{parsed.netloc}" == expected_origin, req.url
            assert req.method in ("GET", "HEAD"), req.method
    page.on("request", observe_request)


def desktop(browser, url, tmp):
    errors = []
    desk = browser.new_context(viewport={"width": 1440, "height": 1024}, locale="en-US", accept_downloads=True)
    page = desk.new_page()
    collect_errors(page, urlparse(url).scheme + "://" + urlparse(url).netloc, errors)
    page.goto(url)
    wait_count(page, 8)
    expect(page.locator("#source-name")).to_have_text("Aster-08.demo.png")
    assert_no_overflow(page)
    if ARGS.screenshots:
        page.screenshot(path=ROOT / "docs" / "desktop.png", full_page=True, animations="disabled")

    # Actual Open PNG picker with a real, local multi-cell PNG.
    image_file = tmp / "e2e-sheet.png"
    image_file.write_bytes(test_image())
    with page.expect_file_chooser() as picker:
        page.get_by_role("button", name="Open PNG").click()
    picker.value.set_files(image_file)
    expect(page.locator("#source-name")).to_have_text(image_file.name)
    expect(page.locator("#source-size")).to_contain_text("28 × 16 px")
    expect(page.locator("#import-note")).to_have_text("PNG opened locally.")
    wait_count(page, 0)
    grid = {"width": 6, "height": 6, "offsetX": 2, "offsetY": 2, "gapX": 2, "gapY": 2}
    for name, value in grid.items():
        page.locator(f'input[name="{name}"]').fill(str(value))
    page.get_by_role("button", name="Apply grid").click()
    expect(page.locator("#sheet-geometry")).to_have_text("3 × 2 / 6")

    # Edges, padding and actual canvas hit selection.
    click_cell(page, 9.0, 5.0)
    wait_count(page, 0)
    click_cell(page, 5.0, 5.0)
    click_cell(page, 21.0, 13.0)
    assert order(page) == [0, 5]
    page.locator("#sheet-viewport").focus()
    page.keyboard.press("Home")
    page.keyboard.press("ArrowRight")
    page.keyboard.press("Enter")
    assert order(page) == [0, 5, 1]

    # Reordering by keyboard-accessible button and native pointer drag.
    page.get_by_role("button", name="Move current frame earlier").click()
    assert order(page) == [0, 1, 5]
    page.locator('[data-frame="0"]').drag_to(page.locator('[data-frame="5"]'))
    assert order(page) == [1, 5, 0]

    page.locator("#fps").fill("12")
    page.locator("#fps").press("Tab")
    expect(page.locator("#fps")).to_have_value("12")
    page.locator("#next").click()
    start_frame = page.locator("#frame-counter").text_content()
    page.get_by_role("button", name="Play", exact=True).click()
    page.wait_for_function("(s) => document.querySelector('#frame-counter').textContent !== s", arg=start_frame)
    page.get_by_role("button",name="Pause",exact=True).click()
    stopped = page.locator("#frame-counter").text_content()
    page.wait_for_timeout(240)
    assert page.locator("#frame-counter").text_content() == stopped

    # All three download paths; browser-origin pixels are decoded after import.
    page.locator('[data-frame="1"]').click()
    name, raw = get_download(page, "export-json")
    result = json.loads(raw)
    assert name == "e2e-sheet.frames.json"
    assert result["image"] == {"width":28,"height":16}
    assert [r["id"] for r in result["frames"]] == [1, 5, 0]
    assert result["frames"][0] == {"id":1,"x":10,"y":2,"width":6,"height":6}
    assert result["animation"] == {"fps":12,"loop":True}
    assert image_file.name not in raw.decode()
    name, frame = get_download(page, "export-frame")
    assert name == "e2e-sheet.frame-02.png" and struct.unpack(">II", frame[16:24]) == (6, 6)
    name, contact = get_download(page, "export-contact")
    assert name == "e2e-sheet.contact.png" and struct.unpack(">II", contact[16:24]) == (12, 12)

    page.locator('input[name="offsetX"]').fill("4095")
    page.get_by_role("button", name="Apply grid").click()
    expect(page.locator("#grid-note")).to_contain_text("No complete frames fit")
    assert order(page) == [1, 5, 0]

    # Invalid content does not replace the sheet; browser works disconnected once loaded.
    page.locator("#file-input").set_input_files({"name":"fake.png","mimeType":"image/png","buffer":b"Mislabeled input"})
    expect(page.locator("#import-note")).to_have_text("This is not a PNG file.")
    assert order(page) == [1, 5, 0]
    desk.set_offline(True)
    page.locator("#file-input").set_input_files({"name":"saved-frame.png","mimeType":"image/png","buffer":frame})
    expect(page.locator("#source-name")).to_have_text("saved-frame.png")
    get_pixel = "(x, y) => Array.from(document.querySelector('#source-canvas').getContext('2d').getImageData(x,y,1,1).data)"
    # One argument array for Playwright's evaluate API.
    pixel = get_pixel.replace("(x, y) =>", "([x, y]) =>")
    assert page.evaluate(pixel, [0, 0]) == [0, 0, 0, 0]
    assert page.evaluate(pixel, [2, 2]) == list(COLORS[1])
    page.locator("#file-input").set_input_files({"name":"saved-contact.png","mimeType":"image/png","buffer":contact})
    expect(page.locator("#source-name")).to_have_text("saved-contact.png")
    assert page.evaluate(pixel, [2, 2]) == list(COLORS[1])
    assert page.evaluate(pixel, [8, 2]) == list(COLORS[5])
    assert page.evaluate(pixel, [2, 8]) == list(COLORS[0])
    assert page.evaluate(pixel, [8, 8]) == [0, 0, 0, 0]
    # The worker caches only our allowlisted shell and supports a true offline reopen.
    page.wait_for_function("() => Boolean(navigator.serviceWorker.controller)")
    assert page.evaluate("""async () => {
      const scope = (await navigator.serviceWorker.getRegistration()).scope;
      const name = (await caches.keys()).find(x => x.startsWith('spriteworkbench / ' + scope));
      const filenames = (await (await caches.open(name)).keys()).map(r => r.url.slice(scope.length)).sort();
      return JSON.stringify(filenames) === JSON.stringify(
        ['app.mjs','assets/icon.svg','assets/install-192.png','assets/install-512.png','core.mjs',
         'demo.mjs','index.html','locale.mjs','manifest.webmanifest','style.css'].sort()
      );
    }""")
    page.reload()
    wait_count(page,8)
    expect(page.locator("#source-name")).to_have_text("Aster-08.demo.png")
    assert not errors, errors
    desk.close()
    print("PASS desktop: file picker, pixel/grid boundaries, reorder, playback, 3 downloads, rejection, offline import and reopen")


def mobile(browser, url):
    errors = []
    context = browser.new_context(viewport={"width":390,"height":844}, device_scale_factor=1, is_mobile=True,
                                  has_touch=True, locale="ru-RU", reduced_motion="reduce")
    page = context.new_page()
    collect_errors(page, urlparse(url).scheme + "://" + urlparse(url).netloc, errors)
    page.goto(url)
    wait_count(page, 8)
    expect(page.locator("html")).to_have_attribute("lang", "ru")
    expect(page.get_by_role("heading",name="Собери цикл.")).to_be_visible()
    expect(page.get_by_role("button",name="Открыть PNG")).to_be_visible()
    assert_no_overflow(page)
    if ARGS.screenshots:
        page.screenshot(path=ROOT / "docs" / "mobile.png", full_page=True, animations="disabled")
    for width in (320, 360, 390):
        page.set_viewport_size({"width":width,"height":844})
        assert_no_overflow(page)
    page.get_by_role("button",name="Переключить на английский").tap()
    expect(page.locator("html")).to_have_attribute("lang","en")
    page.reload()
    expect(page.get_by_role("heading",name="Build the loop.")).to_be_visible()
    page.get_by_role("button",name="Switch to Russian").tap()
    page.get_by_role("button",name="Очистить").tap()
    wait_count(page,0)
    page.get_by_role("button",name="Выбрать все").tap()
    wait_count(page,8)
    page.get_by_role("button",name="Следующий кадр").tap()
    expect(page.locator("#frame-counter")).to_have_text("02 / 08")
    assert not errors, errors
    context.close()
    print("PASS mobile: 320/360/390px, Russian default, preference persistence, touch controls")


def main():
    with subprocess.Popen(["node","server.mjs"],cwd=ROOT,
                          env={**os.environ,"PORT":"0","BASE_PATH":"/apps/spriteworkbench/"},
                          text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE) as server:
        try:
            url = server.stdout.readline().strip().split(" · ",1)[1]
            with TemporaryDirectory() as tmp, sync_playwright() as pw:
                options = {"executable_path":os.environ["CHROMIUM"]} if os.getenv("CHROMIUM") else {}
                browser = pw.chromium.launch(**options)
                desktop(browser,url,Path(tmp))
                mobile(browser,url)
                browser.close()
        finally:
            server.terminate()


if __name__ == "__main__":
    main()
