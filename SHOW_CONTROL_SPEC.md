# Show Control: Product and Build Specification

Working name: **Show Control** (can change)
Status: nothing is built. This document is the brief for version 1.
Platforms: macOS and Windows, from the first milestone.

Items marked **[Proposed]** are design suggestions the owner has not explicitly confirmed. Follow them unless told otherwise.

---

## 1. Summary

A portable desktop app for running live shows at parties on **one big screen**, controlled from a laptop keyboard. It plays videos, photos, slide decks, HTML files, Canva designs and websites, with separately controlled background music.

It is used now and then, by one operator, in front of guests. **Reliability matters more than anything else.** If a feature and stability conflict, choose stability.

### Principles

1. **Local first.** Anything that matters plays from local files. Internet is optional.
2. **The audience never sees the machinery.** No menus, cursor, error messages, loading spinners or desktop. When something fails, the big screen shows black or the last good frame, and the error appears only on the laptop.
3. **Nothing is lost.** After a crash or forced quit, the show returns to where it was.
4. **Warn before the party, not during it.** Problems are found by a check beforehand.
5. **Be honest about limits.** If an item can't be fully restored or needs internet, label it.

### Not in version 1

Music-reactive visuals, phone remote, multiple audience screens, live streaming, cloud accounts, and collaboration.

---

## 2. Terms

| Term | Meaning |
|---|---|
| Project | One event, with all its items, music and settings |
| Item | One entry in the show: a video, photo, slideshow, deck, Canva design or website |
| Operator window | The laptop screen: controls and presenter view |
| Output window | The big screen: content only |
| Live | What the audience sees now |
| Preview | What the operator is looking at privately |

---

## 3. Main workflow

1. Create or open a project.
2. Drag in media, arrange items, add notes and choose music.
3. Run **Check show** and fix anything that isn't green.
4. Rehearse, on the real screen if possible.
5. Export the project as one file, for backup or to move it to another computer.
6. At the event: open the project, choose the big screen, check, and start.

---

## 4. Projects

- Each event is a separate project. The home screen lists recent projects.
- Adding a file **copies** it into the project, so moving or deleting the original can't break the show.
- Edits save automatically. Support undo and redo while editing.
- Projects can be duplicated.

### Single-file export and import

- Extension: `.showpack` **[Proposed]**
- Contains everything needed offline: videos, photos, music, HTML and its assets, offline Canva copies, thumbnails, notes, settings and order.
- Websites and online Canva items export as links only, and are clearly labelled.
- Never export cookies, passwords or sign-in sessions.
- Must work on both systems: exported on Mac, opened on Windows, and the reverse.
- Import verifies every file and reports anything missing or damaged.
- Ask whether to include the current show position. Default: no.

**Implementation:** ZIP64 container, with already-compressed media stored without recompression. Include a versioned `manifest.json` with relative paths, sizes and SHA-256 hashes. Stream files to and from disk; never load a whole project into memory. Export to a temporary file, verify, then rename. On import, reject absolute paths and path traversal, and check free disk space first. File names must handle Arabic and be safe on both systems.

If a project is opened from a USB or network drive, offer to **copy it to this computer first**, as the recommended choice.

---

## 5. Item types

Every item has a title, private notes, a status tag, a transition, a volume, and an end behaviour: hold the last frame, go to black, loop, or go to the next item. Default: hold.

### 5.1 Video
- Play, pause, seek, loop, and fit or fill.
- Laptop shows elapsed and remaining time, with a clear warning for the last 10 seconds.
- On import, inspect every video. If it isn't a safe format, offer to convert it to MP4 (H.264, 8-bit 4:2:0 video with AAC audio) and keep the original outside the live path.
- Conversion runs in the background with progress and cancel, and never during a live show.

### 5.2 Photo and photo slideshow
- One photo, or an ordered set with manual or timed advance.
- Respect photo rotation data. Convert HEIC and other unsupported formats on import.

### 5.3 PDF and image decks
- One page per slide, crisp at the output resolution.
- Full presenter view, with notes editable in the app.
- Pre-render the neighbouring slides so changes are instant.

### 5.4 HTML decks and files
See sections 7 and 8.
- Accept a single `.html` file or a folder with assets.
- Detect external resources such as fonts, scripts and images, and mark the item as online-dependent if it needs them.

### 5.5 Canva
See section 9.

### 5.6 Website
- Always tagged **Online only**.
- An optional local fallback image or video can be attached.

### 5.7 Background music
- Runs separately from items, as a playlist with loop, order, fades and its own volume.
- Continues across item changes.
- **Ducking:** lowers automatically while an item with sound plays, then returns smoothly. Adjustable, and can be turned off for each item.
- Even out loudness between files: measure at import, apply gain at playback, and prevent clipping.
- Controls: music volume, item volume, master volume and mute.
- Websites don't always allow exact volume control. Offer mute, plus best-effort volume.

---

## 6. Status tags

| Tag | Meaning |
|---|---|
| 🟢 Offline ready | A local copy exists and passed its test |
| 🟡 Online only | Needs internet |
| 🔵 Copy may be old | The user marked the online design as changed since the offline copy was saved |
| 🔴 Problem | Missing, damaged or won't play |

HTML items also show:

| Tag | Meaning |
|---|---|
| Presenter ready | Passed all ShowDeck tests (section 8) |
| Basic mode | Plays, but without full presenter view |
| Exact resume | Restore was tested and works |
| May restart | State can't be guaranteed after the app is closed |

Always pair colour with text or an icon.

---

## 7. Presenter view

The operator window **is** the presenter view. The output shows only the content.

### Layout
- **Large:** the live view, showing what the audience really sees
- **Beside it:** the next slide or item
- **Notes:** adjustable text size, correct Arabic and mixed-direction text
- **Slide strip:** thumbnails of all slides in the current deck, with the live one highlighted
- **Item list:** the whole show with status tags
- **Always visible:** clock, show timer, item timer, music state and volumes, output connection status, and a clear LIVE, PAUSED or BLACK indicator

### Browse and jump
- **Click a thumbnail once:** preview that slide and its notes on the laptop only. The audience sees no change.
- **Enter or "Go live":** the output jumps straight to it.
- **Type a slide number, then Enter:** jump directly.
- **Backspace:** return to the position before the last jump.
- Private preview must look clearly different from live.

### Support by type

| Content | Current | Next | Notes | Jump |
|---|---|---|---|---|
| PDF or images | Yes | Yes | Yes | Yes |
| HTML, Presenter ready | Yes | Yes | Yes | Yes |
| HTML, Basic mode | Yes | Usually no | Typed in the app | Usually no |
| Canva online | Canva's own window | Canva's own window | Canva's own window | Canva's own controls |
| Video | Yes | Next item | Yes | Seek |

### Interact mode [Proposed]
Some HTML decks contain games or buttons. An **Interact** toggle sends the operator's clicks and typing from the live view on the laptop to the page on the output. While it is on, show a strong visual indicator and suspend single-key shortcuts. The panic shortcut must still work through a modified key combination.

---

## 8. HTML conversion: "ShowDeck"

Existing HTML decks won't know about this app. A button copies a ready prompt that the user pastes into any AI, together with the HTML file, to make it compatible.

### Flow
1. The user adds an HTML file. The app tests for `window.ShowDeck`.
2. If it is absent, mark the item **Basic mode** and show **Copy prompt**.
3. The user gets a converted file from an AI and drops it onto the same item.
4. The app keeps the original as a backup and tests the new file.
5. On a pass, mark it **Presenter ready**. On a failure, show plain-language reasons and **Copy fix prompt**. The user can always go back to the original.

### Interface, version 1

```ts
interface ShowDeckV1 {
  version: 1;
  ready: boolean;
  slides: { title: string; notes: string }[];
  getCurrent(): number;                    // zero-based
  goTo(index: number): void | Promise<void>;
  next(): void | Promise<void>;
  prev(): void | Promise<void>;
  getState(): unknown;                     // JSON-safe
  setState(state: unknown): void | Promise<void>;
}
// window.ShowDeck: ShowDeckV1
// Events on window: "showdeck:ready", "showdeck:change"
// URL parameter: showdeck=preview
```

The UI shows slide numbers from 1. The interface counts from 0.

### Prompt copied by the "Copy prompt" button

```text
Modify the attached HTML slide deck so my show app can control it.
Keep the design, content, language, animations and existing controls
unchanged. It must still work normally in a browser.

Add a global object, window.ShowDeck, with:
- version: 1
- ready: false until setup is finished, then true
- slides: an array with one { title, notes } per slide, in order.
  Use existing speaker notes. If there are none, use "".
- getCurrent(): the current slide number, starting from 0
- goTo(n): jump directly to slide n and display it correctly
- next() and prev(): same as the deck's own controls, including
  step-by-step reveals
- getState(): everything needed to resume, as JSON-safe data: slide,
  reveal step, scores, answers, timers, media position
- setState(state): restore exactly that state, even in a freshly
  opened copy of the file

goTo, next, prev and setState may return a Promise. If they do, it must
resolve when the slide is fully displayed.

Rules:
- After any slide, step or state change, by any method, run:
  window.dispatchEvent(new CustomEvent("showdeck:change"))
- When setup is finished, set window.ShowDeck.ready = true and run:
  window.dispatchEvent(new CustomEvent("showdeck:ready"))
- If the URL contains showdeck=preview, mute all sound and don't
  autoplay, start timers, save data or contact a server.
- Never show speaker notes on the slides.
- If the page has no slides, treat each main section as one.
- Embed online fonts, scripts and images if you can. List any you can't.
- Don't remove or shorten any content.

Return the complete HTML file, not a partial one. Then list anything
that can't be fully restored.
```

This prompt is a draft. Test it on several real decks and improve it before release. Store it as a versioned text file, not inside UI code.

### Automatic test
Run in a hidden, muted window with a time limit for each step:

1. `ShowDeck` appears and becomes ready.
2. All members exist, and `slides` isn't empty.
3. `goTo` reaches every slide, `getCurrent` agrees, and the screenshot isn't blank. Save these as thumbnails.
4. `next` and `prev` work and fire `showdeck:change`.
5. `getState` survives JSON conversion.
6. Change position, save the state, **destroy the page**, open a fresh copy, call `setState`, then compare state and screenshot.
7. Preview mode makes no sound and no network requests.
8. Record any external resources and page errors.

Passing steps 1 to 5 and 7 gives **Presenter ready**. Step 6 gives **Exact resume**. The test can't prove that every game or score is restored, so also show any limits and tell the user to rehearse.

### Fix prompt
Generated from the results: state each failed check, expected and actual behaviour, the slide number and any page error, then repeat the interface rules and ask for the complete corrected file.

### Basic mode
Recover what is possible: URL and hash, scroll position, local storage, form fields and media position. Detect common slide frameworks such as reveal.js and use their own controls where reliable. **[Proposed]**

### Pages in the background
Keep HTML pages loaded when the operator switches items, muted and with media paused, so returning loses nothing. If memory limits require unloading, unload **Exact resume** decks first, after saving their state. Never silently unload a **May restart** page that has been used.

---

## 9. Canva

### Offline (recommended)
- An offline copy is attached by dropping an exported file onto the Canva item. The app doesn't download it by itself.
- **MP4** for animated designs. **PDF or PNG** for still slides the operator clicks through.
- Canva can export a PDF with notes included. Try to separate slides from notes and import the notes. **The layout of that PDF is unverified, so this needs a real sample.** If extraction isn't reliable, let the user add a slides-only PDF and paste the notes.
- The user can press **I changed this design**, which sets the blue tag until a new copy is added.

### Online
- Canva's presenter view opens an audience window and a presenter window. Send the audience window to the output and keep the presenter window on the laptop.
- **This is a risk.** Canva controls these pages and can change them. Prototype it early, keep the code isolated, and don't depend on fragile page selectors.
- Some sign-in providers block embedded browsers. Test which sign-in methods work, and don't bypass provider restrictions.
- If the internet drops, offer the offline copy with one key. Open the same slide if its number is known, otherwise show the slide strip. Never switch to an untested copy.

---

## 10. Saving and resuming

### What is saved
Project, item, slide and reveal step, video position, play state, HTML state, music track and position, all volumes, panic state, the return position, timers and the chosen display.

### When
- Immediately on every item, slide, playback or volume change (group rapid volume changes).
- **Every second** while video or music plays.
- HTML state on `showdeck:change`, plus a periodic check for timers and games.

This saves a small record only, never the media.

### How
- Write to a temporary file, flush to disk, then rename. Keep several earlier versions.
- Validate on load. If the newest is damaged, use the previous one.
- Store on the laptop's internal disk in the app's data folder, not on the USB drive.
- Saving must never block playback.

### After an unexpected exit
- On next launch, the output opens **black, silent and paused**.
- The laptop shows what was live and offers **Resume** (Enter) or **Start elsewhere**.
- Video resumes within about one second of its last position.

### If only the output page crashes
Recover automatically without restarting the app: cover with black, reload, restore and continue. If the same item crashes twice within a minute, stop on black and tell the operator.

---

## 11. Panic key

One key hides everything instantly. Set for each project:

1. **Black and silent** (default)
2. Black, music continues
3. Logo, silent
4. Logo, with music

- Pressing it again returns to the exact position. Video pauses while hidden.
- It must respond within 100 ms, even if the current page is frozen. The cover must therefore be independent of the content page.
- Its assets are loaded at startup.

---

## 12. Check show and show lock

**Check show** tests:

- Every file exists, matches its hash, and opens
- Videos decode at the start, middle and end
- HTML decks load; ShowDeck decks pass their test
- Links respond, if online
- Offline copies exist and aren't marked old
- The output display is connected, with its resolution shown
- Sound output, with a test sound
- Free disk space, power connected, and project not running from USB
- A reminder to turn on Do Not Disturb

The result is a plain list with a fix button where possible.

**Show lock:** Start Show stays locked until there are no red or yellow results. Blue is a warning. The operator can override after seeing exactly what is wrong. If the project changes, the check becomes out of date.

During a show, lock editing, deleting and reordering behind a deliberate unlock.

---

## 13. Output

- Borderless full screen on the selected display, always on top, with the cursor hidden.
- Remember the display. If it is unplugged, keep the show state and **never move the output onto the laptop screen**. When it returns, restore it automatically.
- Prevent display and system sleep while a show is active.
- With one display, offer a windowed rehearsal mode.
- Transitions: cut, fade, and fade through black. Item sound fades with the picture.
- Load the next item in advance. Don't transition until it is ready; keep the current one on screen.
- Handle different resolutions, scaling and aspect ratios.

---

## 14. Keyboard

| Key | Action |
|---|---|
| Space | Go to the next item |
| Right / Left | Next / previous slide or step |
| P | Play or pause |
| B | Panic on or off |
| Enter | Send the preview live, or confirm a slide number |
| 0–9 | Type a slide number |
| Backspace | Return to before the last jump |
| M | Play or pause music |
| - / = | Music volume down / up |
| F1 | Shortcut list |

- Use **physical key positions** (`event.code`), so shortcuts work when the keyboard is set to Arabic.
- Right on the last slide doesn't leave the item. The app shows "End of deck. Space for next item."
- Ignore held keys and accidental double presses for Space.
- Don't trigger shortcuts while typing in a text field.
- Shortcuts must work whichever app window has focus.
- Escape must never close the output. Quitting during a show needs confirmation.
- Shortcuts can be changed. **[Proposed]**

---

## 15. Portability

"Portable" means **no installer and no setup wizard: double-click and it runs.**

- **Windows:** one portable `.exe`. Also produce an unpacked folder version, which starts faster.
- **Mac:** one `.app`, delivered in a zip. Support Apple Silicon and Intel.
- No administrator rights, no background services, and no separate downloads. Bundle everything, including the media tools.
- No forced updates, and no network access needed to start.
- An unsigned app triggers a security warning on first launch on each computer, and some managed computers may block it. Include a short first-run guide for both systems. Signing and notarization are optional later and cost money.
- For a USB drive used on both systems, recommend exFAT.

---

## 16. Technical direction

Recommended: **Electron with TypeScript**, because the app must display HTML, Canva and websites the same way on both systems. Use a current stable version and pin it.

### Structure
- **Main process:** the single source of truth for show state, windows, files, saving, recovery and shortcuts
- **Operator window:** UI only; sends commands and displays state
- **Output window:** local player, separate web content views, and an independent cover layer for panic and crashes
- **Audio:** its own hidden page, so music survives if an item crashes
- **Workers:** hashing, conversion, thumbnails, import and export

Model the show as an explicit state machine, tested without any UI.

### Notes
- Serve local media through a custom protocol that supports **range requests**; video seeking depends on it.
- Wait for media to be truly seekable before restoring a position.
- `window.ShowDeck` lives in the page's own JavaScript world. An isolated preload script can't read it directly. Call it through a small audited bridge from the main process.
- Check the licences of bundled ffmpeg builds and video codecs before distributing the app to others.

### Security
HTML files and imported projects are untrusted:
- No Node access; context isolation and sandbox on
- No access to files outside the item's own folder
- Separate storage for each item
- Camera, microphone, location, downloads and pop-ups denied by default, except pop-ups the Canva feature needs
- Validate every internal message

### Logs
Keep local rotating logs, with an **Export diagnostics** button. No tracking. Don't log notes, page content or sign-in data.

---

## 17. Interface

- Dark theme, high contrast and large controls, readable in a dark room.
- Live, preview and panic states must be unmistakable.
- English interface for version 1 **[Proposed]**, with text kept in language files so Arabic can be added.
- Arabic must work everywhere content appears: titles, notes and file names.
- Errors use plain language and say what to do next.

---

## 18. Build order

Finish and test each milestone on **both** systems before moving on.

**0. Prove the risky parts.** Small throwaway tests:
- ShowDeck prompt on real HTML decks
- Canva's audience window on the output
- Canva PDF with notes
- Panic cover over a frozen page
- Portable builds launching on clean Mac and Windows machines

Report the results before continuing. If something fails, propose a fallback.

**1. Reliable core.** Projects, video, photos, music, output window, keyboard, panic, saving and resuming, crash recovery.

**2. Slides.** PDF and image decks, presenter view, slide strip, jump and return.

**3. HTML.** Basic mode, ShowDeck, prompt buttons, automatic test, Interact mode.

**4. Canva and websites.** Offline copies, tags, online presenter view, fallback.

**5. Party ready.** Check show, show lock, export and import, conversion, loudness, portable builds, first-run guide.

**Later:** sound effect keys (not plain numbers, which are used for slide jumps), countdowns, quick on-screen text, event templates, Arabic interface, and a synchronised backup laptop.

---

## 19. Acceptance tests

Version 1 is ready only when all of these pass on Mac and Windows:

1. Force-quit during a video, reopen and resume: within about 1 second of the last position.
2. Force-quit on slide 7 of a PDF and of a ShowDeck deck: both return to slide 7.
3. Force-quit 50 times at random moments: no damaged project, and state always loads.
4. Damage the newest saved state: the previous one loads.
5. Crash the output page: black cover, automatic recovery, and music continues.
6. Load a page stuck in an endless loop: panic still responds within 100 ms.
7. Unplug and reconnect the display during a video: the show returns, and nothing appears on the laptop by mistake.
8. Disconnect the internet: every green item still plays.
9. Export on Mac and import on Windows, then the reverse, with Arabic file names and a file over 4 GB.
10. Import a truncated or altered project: a clear error, and nothing existing is changed.
11. Browse 20 slides privately: the output doesn't change once.
12. Use every shortcut with the keyboard set to Arabic.
13. Run a 4-hour mixed show: no crash, and no steady memory growth.
14. Delete the original media after adding it: the project still plays.
15. Launch on a clean computer with no developer tools and no administrator rights.

Automate what can be automated. List the rest as a manual checklist. **Don't report a platform as tested unless it ran on that platform.**

---

## 20. Needed from the owner

- Two or three real HTML decks, including one with a game or scores
- One Canva PDF exported with notes, and one Canva presentation link
- The Mac model and macOS version, and the Windows version
- The big screen's resolution and connection type
- An app name and a logo for the panic screen
- Whether the app will be shared with others, which affects signing and licences

Missing answers shouldn't block the core. Use sample files and note the assumption.

---

## 21. Instructions for Claude Code

1. Read this whole document first, then give a short plan for milestone 0 and list any contradictions you find.
2. Don't build every feature at once. Stop after each milestone for the owner to try it.
3. Don't add features that aren't listed. Suggest them instead.
4. Write tests for the state machine, saving, and import and export alongside the code.
5. Keep a `DECISIONS.md` for technical choices and a `KNOWN_LIMITS.md` in plain language.
6. Explain results to the owner in simple terms, with exact steps to run each build.
7. Before every party, the owner should do a full rehearsal on the real laptop and screen and keep a plain video player as backup. Say so in the user guide.
