# Show Control

**[Download the newest version](../../releases/latest)**

| Computer | File |
|---|---|
| Windows | `Show-Control-…-Windows.exe` |
| Mac with an Apple chip (M1 or newer) | `Show-Control-…-Mac-arm64.dmg` |
| Mac with an Intel chip | `Show-Control-…-Mac-x64.dmg` |

**Windows:** double-click the file. If you see "Windows protected your PC", click **More info**, then **Run anyway**.

**Mac:** open the file and drag Show Control to Applications. If macOS says it can't check the app, click **Done**, open **System Settings → Privacy & Security**, scroll down and click **Open Anyway**.

The other files in a release are used by the app to update itself.

Runs live shows on one big screen from a laptop: video, photos, slides, HTML decks, Canva designs, websites and background music.

- [User guide](docs/USER_GUIDE.md)
- [First start on a new computer](docs/FIRST_RUN.txt)
- [Known limits](KNOWN_LIMITS.md)
- [Test results](docs/TEST_RESULTS.md) and [manual checklist](docs/MANUAL_TESTS.md)
- [Technical decisions](DECISIONS.md)

## For developers
Needs Node.js 22.

| Command | What it does |
|---|---|
| `npm ci` | Installs everything |
| `npm start` | Builds and opens the app |
| `npm test` | Tests the engine, saving, export, import and conversion |
| `npm run e2e` | Runs the real app through the acceptance tests |
| `npm run dist:win` | Makes the Windows installer in `release` |
| `npm run dist:mac` | Makes the Mac app. Must run on a Mac |
| `npm run release` | Publishes a new version for Windows and Mac. Add a number to choose it: `npm run release 1.2.0` |

`npm run release` checks the code, raises the version, and uploads it. `.github/workflows/release.yml` then builds both versions on GitHub's computers, tries the update on each, and publishes them together. Installed apps find it within the hour.
