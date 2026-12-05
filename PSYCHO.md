# Psycho

Psycho is a top-down action game that runs in the browser
(psycho.danceparty.games), with original maps, menus, characters and a 3D view.

## Source

- The engine is a fork of an open source 1997 game engine released under
  GPL-2.0 (see `LICENSE`). Upstream: RWS-Studios/POSTAL-SourceCode at commit
  `adb5a30`. The GPL requires keeping the copyright notices in source file
  headers; everything players see is Psycho's own name and branding.

## Branding

- The window title, menus, dialogs, editor and logs say Psycho (`APP_NAME`
  and `MAIN_MENU_TITLE` in `CompileOptions.h`, strings in `localize.cpp`).
- `web/brand/` holds Psycho's own title cards (`title/rating.bmp`,
  `title/logo2.bmp`, `title/psycho.bmp`, made by `tools/forge/titles.py`) and
  `credits/credits.txt`. The browser build embeds it at `/psycho-brand/`, and
  the resource manager (`RResMgr::GetInstance`, `g_szResOverrideDir`) loads a
  file from there before the loaded game data's copy, so any data pack shows
  Psycho's titles and credits. Natively, set `PSYCHO_BRAND_DIR=web/brand`.
- Level titles and briefings read from data packs (`Title` and `Text` in
  realm ini files) go through `PsychoRename()` (`WishPiX/Prefs/prefs.cpp`),
  which swaps the original game's name for "Psycho".
- Voice lines that say the original game's name play other lines
  (`SampleMaster.h`).
- Internal names that only the engine and data packs see are unchanged:
  `POSTAL.INI`, the `PostalPlus` settings folder, `postal_plus_realms.ini`,
  the `POSTAL_2015` build target and the `postal-*` pack names in Spaces.
  Renaming them would orphan saved settings and games.

## Game data

Psycho plays only its own original data, generated from code in
`tools/forge/` (see its README): fonts, title screens, menus, a neighborhood
map (Maple Court), 3D characters and weapons, effects and enemy AI.
`make forge && python3 tools/forge/build.py --out data` builds it. Sounds,
music and more levels are still to come.

- The `Dockerfile` builds it in its `forge` stage and serves it as
  `data/psycho-original.tar.gz` with `data/manifest.json`; the page unpacks
  it into browser storage. A new pack version clears the old files first.
- Nothing from the original 1997 game is loaded at `/`. Never commit
  third-party game data here.

## Editions

The start card lets players pick one of three editions:

- **Psycho** (`/next/`): the native three.js game in `game/`, our own code.
- **Postal Ported** (`/`): this engine (the classic C++ code, ported to the
  browser) with Psycho's own data (above). Internally the page still calls
  this edition `psycho`, and its in-game title cards still say Psycho.
- **Postal** (`/postal/`): this same page and engine playing the original
  game's own data pack, which is not ours to share, so it is for the site's
  admin only. nginx asks `server/postal-gate.mjs` about every `/postal/`
  request (`auth_request`), and the gate asks danceparty.games' `/auth/admin`
  with the hub's shared session cookie (`dpg_session`, domain-wide since the
  hub's `COOKIE_DOMAIN`). Admins (the hub's `ADMIN_USERNAMES`) get in, and an
  admin's answer is cached for a minute; signed-out visitors go to the hub's
  `/login` and come back afterwards; other members get "admin only". If the
  hub can't be reached, `/postal/` stays shut. Setting: `DPG_ORIGIN` (the hub,
  e.g. `https://danceparty.games`). `PSYCHO_USER` /
  `PSYCHO_PASSWORD` add a password in front as well (both are then needed);
  with neither sign-in set, `/postal/` is refused and the picker greys the
  edition out (`/editions.json`). At start,
  `web/entrypoint.d/20-psycho-data.sh` and `30-psycho-hd.sh` fetch the private
  pack and its AI level art from `PSYCHO_DATA_URL` into
  `/usr/share/nginx/postal-data/`, outside the public web root.
- The page tells the engine `PSYCHO_EDITION=postal`, which turns off Psycho's
  title cards (`/psycho-brand/`) and renaming (`PsychoRename`). Voice lines
  are still remapped at compile time. Each edition keeps its own browser
  storage (`/game` + `/home/web_user` vs `/game-postal` + `/home/postal`, and
  the `psycho-saves` / `psycho-saves-postal` save databases).

## Building

Native (Linux, needs `libsdl2-dev`):

    make            # -> bin/psycho-x86_64

Browser (needs the Emscripten SDK on PATH):

    make EMSCRIPTEN=1    # -> bin-web/psycho.html, .js, .wasm

Serve `bin-web/` over HTTP and open `psycho.html`. The `Dockerfile` does the
same build and serves it with nginx; that is how psycho.danceparty.games is deployed
(Coolify on the DigitalOcean droplet).

## How the browser port works

- Built with `-sASYNCIFY`. `rspPresentFrame()` (Bdisp.cpp) calls
  `emscripten_sleep()` once per frame to hand control back to the browser, and
  `rspGetMilliseconds()` (Btime.cpp) yields if the engine has gone 30 ms
  without one, which covers the busy-wait loops in fades and sound waits.
- Display: the engine always draws 480 lines; its width follows the
  "Screen shape" setting on the page (Auto matches the screen, so 16:9 is
  852x480 and 21:9 is 1120x480, showing more of each level). The page sets
  `Module.psychoGameWidth` before `main()`, and `SetupVideo()` (main.cpp)
  uses it as `wideScreenWidth`, the engine's own widescreen support.
- Scaling: the page sets `Module.psychoRenderScale` and `Module.psychoFilter`,
  which `rspPresentFrame()` (Bdisp.cpp) applies every frame. Sharp (default)
  upscales by a whole number with nearest neighbour on the GPU, then the
  browser shrinks it slightly to fit ("sharp bilinear"). Pixelated keeps hard
  edges; Smooth is plain bilinear. `rspGetMouse()` reports game pixels.
- The game fills the browser window; Fullscreen and Display are buttons in
  the top right corner. Display settings are saved in localStorage.
- `web/shell.html` is the page. It mounts IDBFS at `/game` (game data) and
  `/home/web_user` (settings and saved games), asks for the game folder once,
  copies it into browser storage, then runs `main()` from `/game`.
- `psycho-defaults.ini` is embedded at `/defaults/POSTAL.INI` and copied into `/game` if the
  player's folder has none.

## HD level art

Display > Level art switches between the 8-bit art and "HD" (the default
when the art is available).

- Psycho's own levels: `tools/forge/scene.py` renders each level as a lit 3D
  scene at 2x (see tools/forge/README.md). The forge writes the full-colour
  render to `data/hd/` (`<hood>.webp`, `<hood>.idx.gz`, `manifest.json`), and
  the Dockerfile serves it next to the data pack. The engine's own 8-bit
  background is the same render reduced to the palette, so the two match.
- The Postal edition's pack uses AI-upscaled art instead, built as below.

- `tools/ai-art/build_hd_pack.py` composites each level's background with its
  static layers (buildings, trees, cars: the `.say` sprites), upscales it 4x
  with Real-ESRGAN (`realesr-general-x4v3`) and scales it to 2x. The result is
  `postal-hd.tar`: one `.webp`, one `.idx.gz` (the composite's palette
  indices) per level, and `manifest.json`.
- It is made from the game data, so it is private like the data pack: it sits
  next to it in Spaces (`psycho-data/postal-hd.tar`) and
  `web/entrypoint.d/30-psycho-hd.sh` unpacks it into `data/hd/` at container
  start. Never commit it.
- In game, `CCamera::Snap()` reports which part of which level is on screen and
  `rspPresentFrame()` hands that, the frame and the palette to
  `Module.psychoHDFrame` (`web/psycho-hd.js`). That draws the frame with WebGL2
  into `#hdcanvas` over the game canvas, and shows the upscaled art wherever a
  pixel and its neighbours still match the level's static art. Characters,
  effects, blood, the HUD and menus keep their original pixels. Palette fades
  are applied to the new art too.

## HD text

Display > Text switches between "HD" (default) and "Original". HD redraws
the game's own font glyphs at screen resolution, so menus, messages, the score
bar and cutscene text stay sharp at any window size. It needs no extra data.

- `RPrint::DrawText()` calls `rspWebTextGlyph()` (`RSPiX/Src/GREEN/BLiT/WebText.cpp`)
  for every glyph it draws, recording the buffer, rectangle, colour and the
  exact pixels set. The 8-bit `rspBlit()`, `rspBlitT()` and `rspBlitA()` copy
  those records along with the pixels (GUI items are drawn into their own
  buffers first), and opaque blits and `rspRect()` drop the ones they cover.
- At present, `rspWebTextFrame()` keeps the glyphs in the screen buffer whose
  pixels are still visible (newest first, so drop shadows under letters count
  only their uncovered pixels) and passes them to `Module.psychoTextFrame`.
  For each glyph it also sends the largest size of that character in its font,
  if shrinking that gives the drawn glyph, else the drawn glyph itself.
- `web/psycho-hd.js` turns each master into a smooth field (upscaled 2x and
  blurred), fills the original glyph pixels in from their surroundings, and
  draws the glyphs from the field's outline in their palette colour, so fades
  still apply.

## HD characters

Display > Characters switches between "HD" (default) and "Original". The
people (player, enemies, bystanders) and what they carry are real 3D models
that the engine renders in software at 480 lines; HD renders them a second
time at 3x (`WEBCHAR_K` in `webchars.h`) from the same meshes, lighting and
fog. No extra data is needed, and gameplay is unchanged: the normal render
still happens and nothing reads the HD one.

- `CScene::Render3D()` (scene.cpp) snapshots the screen area a sprite can
  touch, does the normal render, then `RenderWebHD()` renders it again with a
  copy of the pipeline whose screen transform is scaled 3x in x and y (depth
  unchanged, so fog and shading match) and copies the result into the HD
  layer (`webchars.cpp`).
- `webchars.cpp` records, per screen pixel, what was under the characters and
  what they left there. At present (`WebCharsFrame()`, called from
  `rspPresentFrame()`), a pixel keeps its HD character only if it still holds
  that value, so anything drawn later (a building or tree in front, blood,
  explosions, the HUD) wins. The page gets the frame with valid character
  pixels replaced by what was under them, plus the HD layer
  (`Module.psychoCharFrame`, texture unit 7).
- `web/psycho-hd.js` draws the level from that frame (so AI level art
  continues under the characters) and then the HD characters over it, with
  smooth edges in Sharp and Smooth scaling and hard ones in Pixelated.
- Corpses that the engine paints into the level background stay original.

## 3D view

Display > View switches between 2D (default) and 3D; Display > 3D camera
picks Classic (looks north like the original, tilted at the level's own view
angle), Chase (behind the player) or First person (from the player's eyes,
with the player's own model hidden). It is Phase 1 of a full 3D version: the
engine still runs the whole game, so gameplay, AI and hit boxes are unchanged.

- The game's people, weapons and items are already 3D models that the engine
  flattens to pixels each frame. `web3d.cpp` records every model
  `CScene::Render3D()` draws: its RSop points, RMesh triangles and RTexture
  colours (static game data, read straight out of wasm memory), its full
  transform scaled to realm units (4.5 x the hood's 3D scale), and the realm
  position of its thing. Bodies the engine paints into the background
  (`DeadRender3D()`) are kept in a separate list for the rest of the level.
- `psycho3d_level()` gives the page the background image and a grid of the
  attribute map's heights (every 4 pixels). `web/psycho-3d.js` builds a
  terrain from it, with walls where heights change, and paints each vertex
  with the art pixel the original camera saw there (`y2d = sin * z - cos * y`).
  The AI-upscaled art is used in the Postal edition. Faces the 1997
  view could not see are filled in (phase 3): ground hidden behind a building
  takes the ground just north of it, mirrored; north-facing walls repeat the
  block's south front (found per cell by walking south to where the height
  drops); east and west walls continue that front round the corner.
- Psycho's own maps carry a shape plan: `tools/forge` writes
  `<hood>.3d.json` (buildings, trees, hedges, fences, cars, lamps) next to
  the level art. When it is there, the 3D view gives trees a trunk and a
  round crown and houses a pitched roof (flat-roofed shops stay flat),
  textured from the same art. Lamp posts are built in 3D too, and the forge
  also writes `<hood>.3d.ground`, the art without the trees and lamps, so
  they aren't painted flat on the ground under the 3D shapes. Chase and
  first person get a sky. Levels without a plan use the height map only,
  so any level still works.
- three.js (`web/three.module.min.js`, r170, MIT) draws it into `#canvas3d`,
  placed over the part of the screen where the level is shown, so the HUD
  stays 2D. A sun casts soft shadows from buildings and people. Palette fades
  dim the canvas.
- Mouse aim: the page casts the cursor into the 3D scene at the player's
  height and passes the realm point to `psycho3d_set_aim()`; `GetLocalInput()`
  (input.cpp) aims there instead of mapping the 2D cursor.
- Recording only runs while the 3D view is on (`psycho3d_enable()`).
- Speed (phase 4): the drawing resolution drops (to half at most) while
  frames arrive slower than about 40 a second and recovers when there is
  room. Phones and tablets get 1024 shadow maps, no antialiasing and at most
  1.5x pixel density. The Classic camera frames what the engine's own camera
  frames, so it stays inside the level like the 2D view.
- Effects (phase 2): every 2D sprite the scene draws that belongs to a thing
  (fire, explosions, smoke, sparks, muzzle flashes; not level layers or the
  blob shadows) is recorded with a plain 8-bit copy of its image (and alpha
  mask), cached per level, and drawn as a billboard at its thing's realm
  position. `CBulletFest::Fire()` reports each shot's start and hit point,
  drawn as a short tracer. Up to 8 point lights follow explosions, gunshots,
  rockets and fire (one per neighbourhood), nearest the player first.
- Chase camera keeps its own heading: with the mouse it turns only while the
  cursor is held towards the left or right edge; with the keyboard it swings
  in behind the player.
- The frame data goes to the page as a table of 32-bit values
  (`Module.psycho3DFrameRaw`), since EM_ASM takes at most 16 arguments.

Later: real shapes for trees and poles (the level data only gives them a
height) and walls for indoor levels whose height map is flat.

## Controls and saves in the browser

- Mouse: aims at the cursor by default (UseNewMouse defaults to 1 on the web).
  Classic steering (UseNewMouse = 0) uses pointer lock: input.cpp turns on SDL
  relative mode and ignores motion until the lock has been active for 200 ms,
  so the player can't spin before the first click.
- Gamepads: browsers only reveal a pad after a button press, so
  `rspUpdateJoy()` (Bjoy.cpp) opens newly connected controllers while polling.
- `web/psycho-extras.js` is linked with `--post-js`, so it shares scope with the
  Emscripten runtime. It adds Saves and Controls buttons to `#hud`:
  - Controls edits `/game/POSTAL.INI` ([Keys], [Mouse], [Joystick], [Input])
    and calls `psycho_reload_input()` to apply it to the running game.
  - Saves (F8 quick save, F9 quick load, six slots) snapshot the whole wasm
    memory between two frames, while the engine sleeps in `emscripten_sleep()`,
    together with the stack pointer, `Asyncify.currData`, open FS streams and
    the game clock. Restoring writes them back, then `psycho_after_restore()`
    restarts SDL's clock, reopens audio and clears held keys. Snapshots go to
    IndexedDB (`psycho-saves`), gzip-compressed (about 16 MB each).
  - A snapshot only loads in the same build (SHA-256 of psycho.wasm) and the
    same game width, and only if the SDL window objects sit at the same
    addresses (`psycho_snapshot_key()`); otherwise the page says why.
  - Opening either panel pauses the game by holding the engine's wake-up.
  - Autosave: the `auto` slot is written every 15 s of play, when the tab is
    hidden, and before a Ctrl/Cmd+R reload (a best-effort uncompressed save also
    runs on `pagehide`). On page load a compatible autosave starts the game and
    is restored once SDL's window and audio exist, so a refresh resumes play.
    Each autosave copies memory synchronously (about 60 ms for 128 MB).
  - Start-up must allocate identically every session (the SDL window pointer
    is checked), so `rspWebYieldIfStale()` doesn't yield before the first frame.

## Online co-op

Up to 4 players play a level together over the internet, all against its
hostiles. "Play co-op" on the start screen (or Co-op in the game's top bar)
opens a room and shows an invite link (`/?room=CODE`); friends open it and
press Join game, and the host presses Start. No sign-in is needed.

- The engine's own network game does the work: every browser runs the same
  simulation in lockstep and only inputs are exchanged (`NetClient.cpp`,
  `NetServer.cpp`, `netmsgr.cpp`), with the engine's co-op mode (players on the
  same side, respawning). Wasm floats are deterministic, so browsers agree.
- Transport: browsers can't open sockets, so `ProtoWeb.cpp` replaces
  `ProtoBSDIP.cpp` in the web build with a small virtual network. Each browser
  in a room is host `10.77.0.<slot>` (the room's creator is slot 1 and runs the
  game server); stream sockets act like TCP (SYN/SYNACK/DATA/FIN/RST) and
  datagram sockets like UDP. Packets go through one WebSocket per browser.
- Relay: `server/relay.mjs` (plain Node, no dependencies) runs in the same
  container, started by `web/entrypoint.d/40-psycho-relay.sh`; nginx proxies
  `/net/<ROOM>` to it on port 8081. It only forwards packets between members
  of a room and passes small JSON notes between pages. When the host leaves,
  the room closes.
- Lobby: the original network dialogs need screens Psycho doesn't have, so
  `WebCoop_Lobby()` (`WebCoop.cpp`) runs the same client/server handshake
  while the page (`web/psycho-coop.js`) shows the room. The page asks the
  engine to host or join through `Module.psychoCoop`; `GameCore()` (game.cpp)
  picks that up while the main menu is showing.
- Levels: the forge writes a `[RealmCoopNet<n>]` section for each map in
  `postal_plus_realms.ini`; each player warps in at the map's start point.
- Speed: one game frame per 33 ms at most, with up to 4 frames for packets to
  arrive (`frameMs` and `lag` in `psycho-coop.js`; testable through
  localStorage `psycho-coop-frame` / `psycho-coop-lag`). Everyone runs at the
  speed of the slowest browser, so a hidden tab (throttled timers) slows the
  whole game.
- Sync check: at each frame `CNetClient::CanDoFrame()` reports the game's
  random state to the page; every 64 frames pages compare it and warn the
  players if their games have drifted apart.
- Saves, loads and autosave are off during a co-op game, and an invite link
  never resumes an autosave.

## Status

1. Native Linux/SDL2 build: compiles and links.
2. Emscripten build: compiles, links and starts. Not yet played against real
   game data, so expect fixes in audio, input and timing.
3. Data loading page: done (folder picker + IndexedDB persistence).

## Native 3D edition (`/next/`)

A browser-native rewrite in JavaScript and three.js lives in `game/` and is
served at https://psycho.danceparty.games/next/. Content is exported from the
forge sources by `tools/forge/webgame.py` during the Docker build. See
`game/README.md`. The classic WebAssembly game stays at `/` until the new
edition matches it.
