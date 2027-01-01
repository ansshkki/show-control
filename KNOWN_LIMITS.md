# Known limits

In plain language, what this version can't do or hasn't been proven to do.

## Not tested yet
- **Mac.** On GitHub's Apple-chip Mac the app starts, and it updates and reopens itself. Nobody has run a show on a Mac yet, and the Intel version has never been started. Try yours before an event. The first time, macOS asks you to allow the app, because it has no paid Apple certificate.
- **A real second screen.** Everything was tested in a window and with a simulated second screen, because this computer had only one. Unplugging and reconnecting a real cable needs a test, including whether anything flashes on the laptop.
- **Canva while signed in.** See below.
- **HEIC photos from a real iPhone.** The converter is included, but there was no sample to test with.
- **Real HTML decks converted by an AI with the prompt.** The prompt was only checked against decks made for testing.
- **A full 4-hour show.** The longest run so far is 25 minutes.
- **A clean computer without developer tools, and a managed work computer.**

## Canva
- When tested, Canva showed its "Just a moment" robot check inside the app and did not continue. The app does not try to get around it. **Plan on offline copies (MP4 or PDF).** You can still try Open Canva: it may let you through after you complete the check yourself.
- Notes can't be read from a Canva PDF, because its layout is unverified. Use **Paste notes for all slides**.
- The app can't tell when a design changes. Press **I changed this design** yourself.

## HTML and websites
- The automatic test can't prove that every game or score survives a restart. Rehearse games.
- In Basic mode there are no thumbnails or jumping, and a restart restores only scroll position, form text, media position and browser storage.
- Volume for HTML and websites is best effort. Mute always works.
- While Interact is on, single-key shortcuts go to the page. Ctrl+Shift+B still hides the screen.
- An ordinary HTML page can't say when it is at its end. The app compares the picture before and after the key. If something on the page is always moving, the arrows stay on that page: press N for the next file.
- Websites that refuse to run in an embedded browser will not work.

## The 4:3 stretch
- It was measured here, but not tried with the real screen and its box.
- Canva online is not stretched. Use an offline copy.
- A website runs inside a frame made by the app. A few sites refuse that in their own code, or may ask you to sign in again.
- Small pictures of HTML decks still show them in 16:9. The large live preview is 4:3.

## PowerPoint
- Adding a file needs PowerPoint or LibreOffice on that computer. Without them, save it as PDF first.
- Animations, transitions, and video or sound inside the file are not kept.
- Notes and titles can't be read from old `.ppt` files or from LibreOffice files.

## Flicker on a second screen
- Flicker was reported when returning from black on a real second screen. It could not be reproduced here, because recordings only see the picture before it reaches the screen. Three likely causes were removed in 1.1, but only a try on that screen can confirm it.

## Video and pictures
- A fade holds the last picture of the old item while the new one appears. The old video does not keep moving during the fade.
- PDF pages are stored as images, so animations and links inside a PDF don't work.
- Phone videos in HDR are converted to normal colour. Very bright scenes can look different.

## Other
- Online items must be accepted once before the show unlocks.
- The app can't switch on Do Not Disturb for you.
- The app is not signed, so each computer shows a warning the first time. Some managed computers block it.
- English only for now. All text is in `src/shared/en.ts` or the screen files, so a second language needs some work.

**Always keep a plain video player with your files on the same laptop as a backup.**
