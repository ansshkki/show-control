# Decisions

Technical choices, and the answers used where the specification left room or contradicted itself.

## Conflicts in the specification
| Conflict | Decision |
|---|---|
| Yellow items lock the show, but websites are always yellow | You accept each online item once. It then stops blocking and keeps its yellow tag. |
| The ShowDeck preview may not use the network, but online decks need it | In tests a page may load its own scripts, styles, fonts, images and media. Every other request is blocked and fails the test. |
| Panic promises the exact position, but ShowDeck had no pause | The page is frozen by the browser engine, which stops timers. `pause()` and `resume()` were also added to the prompt as optional functions. |
| Shortcuts must work everywhere, but Canva and games need the same keys | In Canva's window and in Interact mode only Ctrl+Shift+B is taken by the app. |
| Used "May restart" pages may not be closed quietly, but memory must not grow | At most 4 pages stay open. Unused pages close first, then Exact resume pages with their state saved. If only used "May restart" pages are left, they stay open and the operator is told. |
| One portable `.exe` starts slowly and can't update itself | An installer is built instead. |

## Structure
- **Electron and TypeScript**, with exact versions pinned in `package.json`. esbuild bundles everything, so no packages ship with the app.
- **One reducer** (`src/shared/engine.ts`) holds the live show. It has no UI, disk or timers, so it is tested on its own.
- **The cover is its own page in its own process.** Panic, crash cover and fades use it. If it doesn't answer within 80 ms, the pages beneath are hidden instead, which leaves a black window.
- **Fades between different kinds of content** hold a still of the old picture on the cover and fade it out over the new content.
- **The live view on the laptop** is a live stream of the page guests see. It needs no screen-recording permission. Repeated screenshots are only the backup.
- **PDF pages become images on import** at up to 3840 x 2160. Changing slides is then as quick as showing a photo, and PDF code never runs during a show.
- **Every save is a new file**: written, flushed, renamed and checksummed. Six are kept. A damaged one is skipped.
- **Files are stored under safe generated names.** The original name, Arabic included, is kept as text. This avoids file-name differences between Windows and Mac.
- **Each HTML item has its own address and storage** (`showdeck://<item>/`), so decks can't read each other or the disk.
- **Shows always live on the internal disk.** Opening a `.showpack` copies it there, so a show can't play from a USB drive by accident.
- **The layout has a normal size and its own zoom**, like a code editor. Zooming in stops before anything is cut off. The window never scrolls, but long lists, notes and the slide strip do.
- **Theme:** automatic uses the system theme for preparing and always dark for the show. It can be fixed to light or dark.
- **Loudness** is matched to -16 LUFS, with peaks kept below -1 dB and at most 12 dB of boost.

## Changes the owner asked for in 1.1
- Space steps slides, like the right arrow. **N** goes to the next file. This replaces section 14 of the specification.
- Files can be reordered, added and shown directly during a show. Removing a file is still blocked while one runs. This relaxes section 12.
- One click on a slide can show it at once, if the operator turns that on.
- PowerPoint files are converted through the installed PowerPoint, with macros off, or LibreOffice.
- Music has four ways to play and its own quick menu.

## Changes the owner asked for in 1.2
- The arrows cross into the next or previous file at the ends, in Prepare and during a show. This replaces the rule in section 14 that Right never leaves a file.
- While preparing, decks run live, videos play and slides show at full quality. Decks keep Full HD pictures beside the small ones.
- The laptop's live picture is up to 1920 wide and 60 frames a second.
- A folder adds each of its files. Only an index page makes it one item.

## Later requests
- **B is always plain black and L is the logo.** Pressing one while the other shows switches. The logo fills the screen unless set otherwise. This replaces the four panic modes in section 11.
- **The big screen no longer depends on which screen the operator is on**, so editing and showing work at the same time.
- **The picture areas keep one size** for every kind of file.
- **PowerPoint gives a picture of each slide directly**, and PDF pages are saved as JPEG or PNG instead of WebP, which took most of the time. Slides are as wide as the best screen connected, from 2560 to 3840.
- **Two job queues:** adding files never waits for testing, loudness or conversion.
- **The laptop's stream** asks for a faint redraw after each change, because the browser can lose the last picture of a page that then stands still. It never asks for more pixels than the big screen has, because that makes the browser redraw the real page at another scale.
- **4:3 screens fed through a box that squeezes 16:9:** content is laid out in 4:3 and stretched by the graphics card. Local media and the cover transform their page. HTML and websites sit in a stretched frame, because that is the only way their own layout sees 4:3. For websites, the rule that forbids framing is dropped inside this frame only. The setting belongs to the computer, not to a show. Measured cost: none worth mentioning.
- **Websites are opened ahead of time**, two at once and up to eight, from the moment a show is opened. They keep running silently so they stay current, and one that waited unseen for 20 minutes is opened afresh. A website counts as ready when its text and layout are there, not when its last picture is.
- **Updates come from GitHub releases.** Windows uses electron-updater with its installer. macOS only lets that replace apps with a paid Apple certificate, so on a Mac the app downloads the new copy itself, checks its published SHA-512 and its seal, and a small script swaps the two after the app closes. If that fails, the old copy comes back.
- **The version stays 1.0** until the first release.

## Against flicker
- The cover leaves the screen completely when it has nothing to hide, so the show isn't drawn through it.
- Decks with their own `pause()` are no longer frozen by the browser while the screen is black.
- Graphics-card video overlays are off.

## Changes to the build order
- Video and HEIC conversion came with the core, because phone files need them from the first day.

## Before sharing the app with others
- The bundled ffmpeg is a GPL build with x264 and x265. Its licence is included in `licenses`. Sharing the app publicly means following the GPL, and H.264, HEVC and AAC may need patent licences in some countries. Private use is not affected.
- Signing is not set up. It costs money and is optional.
