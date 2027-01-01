# Test results

## First published version, 1.0.0, 1 January 2027
On GitHub's computers: 47 unit tests, the finished app starting, and a full update on Windows and on an Apple-chip Mac (found, fetched, **Restart to update**, opened again). The full app test run was not repeated for this version.

## Version 1.0, build of 1 January 2027, evening
New: the 4:3 stretch and websites opened ahead of time. A circle in a photo, video, HTML page, website and logo was measured on the picture sent out: 1.33 times too wide with the stretch on, and round without it. A website that needs 4 seconds to answer showed in 0.3 seconds. The rehearsal window is now 16:9 and stretched as well, and open pages follow when the picture moves to a screen of another shape: 38 of 39 shape checks passed. The one that failed (the window returning to 16:9 after being resized by hand) was then fixed and checked only on an empty window, not in the app. The full test run was done before this last change. Not tried with the real screen and its box.

## Version 1.0, build of 1 January 2027
The logo can be a looping video. 211 automated checks passed on the packaged app, 10 of them new, for the moving logo: looping, starting over, resizing, converting and export. The `html`, `match` and `extras` sets were not repeated on this package; `html` passed in development.

## Version 1.0, build of 31 December 2026
Windows 11, one screen. All 247 automated app checks passed on the packaged app, and 36 more cover the engine and files. New: the laptop's picture compared with the real one after 22 changes, websites included; showing files while editing; black and logo; fixed picture sizes; files listed at once. A 47 MB PowerPoint file with 12 slides took 4 to 5 seconds to add, and a 12-page PDF went from 8.4 to 2.7 seconds. Not tried on a real second screen.

Earlier builds below were numbered up to 1.3 before the owner asked to stay on 1.0.

## Version 1.3.0, 31 December 2026
The packaged app passed 188 automated checks out of sight, 35 of them for right-click menus and music. The real system menu was opened and photographed, but the automatic checks answer it themselves, so choosing an entry by hand still needs a try. The `extras` set, which records the real screen, was not repeated, because the computer was in use.

## Version 1.2.0, 30 December 2026
Windows 11, one screen. The packaged app passed 174 automated checks, and 36 more cover the engine and files. New checks: dragging files and photos, adding and removing photos, timed photos, arrows crossing between files, folders, sharp previews and live decks while preparing. The laptop's live picture measured 60 frames a second at 1920 wide on a real animated deck. A 2-minute mixed run passed. Dropping real files from Windows onto a photo group was only simulated.

## Version 1.1.0, 30 December 2026
Windows 11, one screen. The final packaged app passed 141 automated checks, and 36 more cover the engine, saving, conversion and PowerPoint reading. New checks: real screen recordings of going black and back, the live stream, the slide strip, direct jumps, reordering and adding during a show, the four music modes, zoom, and a real PowerPoint file. A 4-minute mixed run and 20 forced quits passed on the build just before the last small fix.

**Not confirmed:** the flicker reported on a real second screen. It never appeared in recordings here, so the fix needs a try on that screen. LibreOffice conversion was not run, because it isn't installed here.

The table below is from version 1.0.0.


Version 1.0.0, 23 December 2026. **Windows 11 only, on one laptop with one screen.** The big screen was a window, or a simulated second screen for test 7. Nothing here has run on a Mac.

| # | Acceptance test | Windows | Mac |
|---|---|---|---|
| 1 | Force-quit during a video, resume within about 1 second | Pass | Not run |
| 2 | Force-quit on a PDF slide and a ShowDeck slide, return to the same slide | Pass, score kept too | Not run |
| 3 | 50 forced quits at random moments | Pass, 50 of 50 | Not run |
| 4 | Damaged newest save falls back to the one before | Pass | Not run |
| 5 | Crashed output page: cover, recovery, music continues | Pass | Not run |
| 6 | Page in an endless loop: panic within 100 ms | Pass, about 20 ms, and the window was really black | Not run |
| 7 | Unplug and reconnect the display | Pass with a simulated screen. **Real cable not tested** | Not run |
| 8 | No internet: green items still play | Partly. A dead website kept the last picture and offered its copy. **Not run with the network fully off** | Not run |
| 9 | Move a show between systems, Arabic names, over 4 GB | Windows to Windows passes, 4.1 GB included. **Windows to Mac not run** | Not run |
| 10 | Truncated or altered show file is refused, nothing changes | Pass | Not run |
| 11 | Browse 20 slides privately, output unchanged | Pass | Not run |
| 12 | Every shortcut with an Arabic keyboard | Most keys pass with simulated Arabic input. **Real layout not tested** | Not run |
| 13 | 4-hour mixed show | **25 minutes only:** 238 item changes, nothing stuck, no memory growth | Not run |
| 14 | Delete the originals, the show still plays | Pass | Not run |
| 15 | Clean computer, no administrator rights | **Not run** | Not run |

The final packaged app passed 108 automated checks, plus the 50 forced quits. Another 32 checks cover the engine, saving, export and conversion. The endurance run used the build just before the last small fix, which only changed how accepted online items unlock the show.
