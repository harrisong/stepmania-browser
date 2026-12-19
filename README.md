StepMania (Browser Port)
========================

A WebAssembly/WebGL port of [StepMania 5.1](https://github.com/stepmania/stepmania)
that runs in the browser via Emscripten. Forked from upstream `5_1-new` and
extended with browser-specific arch backends.

[Play it in the browser](https://harrisong.github.io/stepmania-browser/) ·
[Upstream project](https://github.com/stepmania/stepmania)

## What's different in this fork

This fork adds an Emscripten target on top of the upstream build, plus the arch
plumbing needed to run the engine in a single-threaded WebAssembly environment.

* **New arch backends.** `RageSoundDriver_SDL` (Web Audio via SDL2),
  `InputHandler_SDL` (HTML5 keyboard/mouse), `LowLevelWindow_SDL` (WebGL 2
  context), `ArchHooks_Emscripten`, `Threads_Null` (single-threaded stubs),
  and a `GameLoop_Emscripten` driven by `emscripten_set_main_loop`.
* **Single-threaded pipeline workarounds.** Emscripten builds without
  `-pthread`, so `RageThread::Create` returns stubs. The audio decode chain
  is pumped inline instead: `RageSoundDriver` exposes `DecodePlayingSounds()`,
  called from the SDL/Null driver `Update()` paths under `__EMSCRIPTEN__`,
  and `RageSoundReader_ThreadedBuffer::Read` fills synchronously when the
  buffering thread can't run. Without this, song position never advances and
  no notes appear.
* **GLES2/WebGL backend fixes.** Several rendering paths were tightened to
  satisfy WebGL's stricter validation than desktop GL.
* **CMake wiring.** `CMakeLists.emscripten.txt` selects the browser-friendly
  options (no FFmpeg, no MP3, OGG/Vorbis, WebGL 2, IDBFS) and preloads
  `Themes/`, `Songs/`, `NoteSkins/`, etc. into the `.data` virtual filesystem.
* **Regenerated font atlases.** The bundled font PNGs were re-encoded to a
  format the WebGL texture loader accepts.

Emscripten is the only supported build target in this fork.

## Building for the browser

Requires the [Emscripten SDK](https://emscripten.org/docs/getting_started/downloads.html).
Tested with `emcc 5.0.7`.

```bash
# Activate emsdk (path will differ on your machine)
source /path/to/emsdk/emsdk_env.sh

# Release build (used by the Pages deploy: -O3 -flto --closure 1)
mkdir -p build-web-release
cd build-web-release
emcmake cmake .. -DCMAKE_BUILD_TYPE=Release -C ../CMakeLists.emscripten.txt
emmake make -j$(nproc)
```

The build emits `stepmania.{js,wasm,data}` at the repo root. To serve them:

```bash
cp stepmania.{js,wasm,data} web/
cd web && python3 -m http.server 8080
# Then open http://localhost:8080/
```

A debug build (`-DCMAKE_BUILD_TYPE=Debug`) is significantly larger (~77 MB
wasm vs ~5.9 MB release) but easier to debug.

## Deployment

`.github/workflows/pages.yml` runs the release build on every push to
`5_1-new` and deploys the result to GitHub Pages. To enable hosting on a
fork, go to **Settings → Pages → Source: GitHub Actions**.

## Browser support

Requires WebGL 2 and Web Audio. Tested in recent Chromium-based browsers.
The `ScriptProcessorNode` deprecation warning in the console is expected —
that's how Emscripten's SDL2 audio backend currently dispatches the audio
callback.

### Playing on mobile

The game scales to the available viewport in portrait or landscape, keeping its
16:9 aspect ratio. Touch controls appear automatically on touch devices; use the
**Touch** button to show or hide them manually.

* Use **Start** to enter menus/select a song and **Back** to return.
* The four pads follow the chart order: **left, down, up, right**. Press multiple
  pads together for jumps, and keep a finger down for hold notes.
* Rotate to landscape for a wider game view. **Fullscreen**, where supported,
  includes both the game and the touch controls.
* Tap a control after loading to enable audio. Keyboard controls also work.
* Open **Songs** to select an audio file your browser can decode, including MP3 or WAV.
* For YouTube, paste a video link, open the video, then choose **Share video tab**
  and enable tab audio. Play the track and choose **Finish and import**. The browser
  records in real time, estimates BPM, and generates a StepMania chart at the
  selected difficulty. There is no companion server. Tab audio capture requires
  HTTPS or localhost and browser support (typically desktop Chromium). On phones
  without tab sharing, use the file picker.

The Pages deployment includes all HTML, CSS, and JavaScript from `web/` alongside
the generated runtime files.

### Browser UI checks

```bash
cd web
npm ci
npx playwright install chromium
npm test
```

These checks cover responsive sizing, multi-touch holds/jumps, interrupted input,
keyboard compatibility, and fullscreen. They stub the engine's keyboard listener;
serve a built game as described above to verify actual gameplay and audio.

---

## Resources

* Website: https://www.stepmania.com/
* IRC: irc.freenode.net/#stepmania-devs
* Lua for SM5: https://quietly-turning.github.io/Lua-For-SM5/
* Lua API Documentation can be found in the Docs folder.

## Licensing Terms

In short- you can do anything you like with the game (including sell products made with it), provided you *do not*:

1. Sell the game *with the included songs*
2. Claim to have created the engine yourself or remove the credits
3. Not provide source code for any build which differs from any official release which includes MP3 support.

(It's not required, but we would also appreciate it if you link back to http://www.stepmania.com/)

For specific information/legalese:

* All of our source code is under the [MIT license](http://opensource.org/licenses/MIT).
* Any songs that are included within this repository are under the [<abbr title="Creative Commons Non-Commercial">CC-NC</abbr> license](https://creativecommons.org/).
* The [MAD library](http://www.underbit.com/products/mad/) and [FFmpeg codecs](https://www.ffmpeg.org/) when built with our code use the [GPL license](http://www.gnu.org).
