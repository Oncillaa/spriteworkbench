![SpriteWorkbench — Oncilla Digital Archive, illustrative cover](docs/brand/cover.jpg)

# SpriteWorkbench

**[Open the app online →](https://oncillaa.github.io/apps/spriteworkbench/)** · [Downloads](https://github.com/Oncillaa/spriteworkbench/releases) · [All 15 portable tools](https://github.com/Oncillaa/oncilla-offline-studio/releases/tag/v1.1.0)

[Русский README](README.ru.md) · [MIT license](LICENSE)


**Make an animation from a PNG spritesheet, without opening a game engine.** Choose a local PNG, slice it using pixel dimensions and spacings, order the frames, and preview the loop. The original Aster-08 example is ready on first launch.

![SpriteWorkbench running in desktop Chromium](docs/desktop.png)

<details>
<summary>Android-sized Chromium screenshot (Russian UI)</summary>

<img src="docs/mobile.png" width="390" alt="Russian SpriteWorkbench interface, on an emulated 390 px-wide mobile viewport">

</details>

## Quick start

With Node.js 20+ installed:

```sh
npm start
```

Open [http://127.0.0.1:8789](http://127.0.0.1:8789/). There is nothing to install in the project; the local server binds to loopback only. Alternatively serve the runtime files through any static website, including a GitHub Pages subdirectory.

1. Choose **Open PNG** to read one file, or drop it onto the sheet area. **Load demo** restores the original example.
2. Enter frame **Width** and **Height**, **Left** and **Top** starting offsets, and horizontal/vertical gaps. Select **Apply grid**. Incomplete cells are skipped.
3. Click frames in the order you want, or start with **Select all**. When the sheet has keyboard focus, move with arrows and press Enter to select. Drag thumbnails to reorder or pick a thumbnail and use the movement buttons. Changing the grid clears the sequence.
4. Choose 1–30 FPS. Use **Play**, **Pause** or the previous/next frame controls.
5. Export the selected sequence as **Frame JSON**, the current frame as **Current PNG**, or all selected frames in a **Contact sheet**.

The language button switches between English and Russian. On HTTPS or localhost, a successful first load with service worker support caches the app after installation. You can reopen it offline; source PNGs and frame selections are **not** persisted. Browser support is required for the home-screen/installation option.

## Output

| Download | Contents |
| --- | --- |
| `*.frames.json` | `spriteworkbench.frames.v1`: source dimensions, grid settings, FPS and selected source rectangles in playback order. Coordinates are top-left based; frame IDs start at 0. No user filename or path is embedded. |
| `*.frame-NN.png` | One crop at the original frame size, preserving transparency. Number corresponds to the 1-based frame label visible in the sheet. |
| `*.contact.png` | Selected frames in sequence order, packed row by row with transparent padding only in unused cells. No labels or resizing. |

**Limits:** static PNG only, up to 8 MiB compressed, 4,096 px per side and 4,194,304 decoded pixels. Up to 4,096 grid cells and 256 selected frames. The contact sheet is also limited to 4,096 px per side and 4,194,304 pixels. The tool does not infer layouts from irregular atlases, duplicate frames within a single sequence, or export animated GIFs.

## Privacy and design

PNG file signature, container structure, checksums and dimensions are checked before browser decoding. No account, telemetry, upload, external fonts or third-party scripts. The source and working selection live in the current tab. The only persisted user preference is the language; the optional offline cache stores application assets, never images opened by users. All sample images are original project artwork.

## Development

```sh
npm test                        # dependency-free core tests
python -m pip install playwright
python -m playwright install chromium
python test/browser.py          # tests the app through a real browser
python test/browser.py --screenshots
```

Set `CHROMIUM` to an existing executable to avoid a second browser download. The browser test exercises a local PNG import, grid boundaries, click/keyboard selection, reordering, playback, pixel-level PNG exports, responsive RU/EN, and offline reload at `/apps/spriteworkbench/`. It verifies browser emulation, not a physical Android device.

### Static deployment

Publish **only** these files alongside each other, retaining the relative structure:

```
index.html  style.css  app.mjs  core.mjs  demo.mjs  locale.mjs
manifest.webmanifest  sw.js
assets/icon.svg  assets/install-192.png  assets/install-512.png
```

No build step, backend or account is required. With each runtime deployment, bump the cache version in `sw.js` so clients can switch as a unit after existing sessions close. The service worker is confined to the app directory. You can rebuild the icon PNGs with `node scripts/build-icons.mjs`.

[MIT](LICENSE) © Oncilla Lab contributors.
