# Second Look

A free, open-source chess game review that runs entirely in the browser.
Paste a PGN and Stockfish 17.1 (WebAssembly, single-threaded "lite" NNUE build)
analyses every position, then each move is labelled from brilliant to blunder,
with per-player accuracy, an evaluation bar and graph, and the engine's best
line after every mistake.

Beyond the review: an analysis board with live engine lines, play against
Stockfish at eight levels and then review the game, online games against
people with clocks and ratings, puzzles by theme
with your own rating (from the public-domain Lichess database) and from your own
mistakes, patterns across your games, a searchable library and statistics, short
coach notes on key moves, and an estimated "played like" rating.

## Use it on the web
The site is the repository itself: Vercel (or GitHub Pages) serves `index.html` from the root of `main`,
so a laptop or phone browser can use it with nothing to install. Importing by username works there too,
because the browser reads the public Chess.com and Lichess APIs directly. Everything except online play
runs in your browser.

## Online play
`server/` is a small Node game server (`ws` and chess.js). It pairs players by time control or by a
six-digit code, checks every move, keeps the clocks, handles draw offers, resigning, aborting and
rematches, and rates games with Elo. Players are identified by an id and a secret token kept on the
device; a "device code" carries them to another device. Finished games and ratings are stored in
Supabase (tables `players` and `online_games`, readable only with the secret key); without
`SUPABASE_URL` and `SUPABASE_SECRET_KEY` the server keeps them in memory. `render.yaml` deploys it to
Render; `GET /api/health` answers for health checks and keep-awake pings. `cd server && npm test` plays a
few games against a local copy, and against a stand-in for Supabase. `supabase/migrations/` holds the tables for
sync, friends, ratings per speed and games that survive a restart; the server turns each on once it exists. The app's default server is set in `app/online.js`, and Settings can
point it at another one.

## Files
- `index.html`, `app.js`: the app shell and the board screens
- `styles/`: design tokens and styles; `app/`: router, online connection and the Home, Library, Statistics and Play Online views
- `review.js`: move labels, accuracy, sacrifice detection, annotated PGN (no DOM, runs in Node too)
- `engine.js`: small UCI client for Stockfish (Web Worker in the browser, child process in Node)
- `pipeline.js`: first pass at the chosen depth, then a deeper re-check of every mistake, miss and blunder
- `engine/stockfish.js` + `.wasm`: Stockfish 17.1 lite single-threaded (npm `stockfish@17.1.0`)
- `lib/chess.js`: chess.js 1.4.0 (PGN parsing, move generation)
- `pieces.js`: piece sets drawn for this project, plus `pieces-classic.js`: the Classic set by Colin M. L. Burnett (GPL-2.0-or-later, via chessground)
- `icons.js`: move-label badges on one red (blunder) to blue (brilliant) scale
- `fonts/`: Outfit and Inter (SIL OFL)
- `coach.js`: plain-language notes on key moves, and the accuracy-to-rating estimate
- `library.js`: saved games (IndexedDB, newest 3,000), with backup files
- `app/story.js`, `app/insights.js`: where a game turned, and patterns across games; `app/puzzles.js`: puzzles, rating and streak
- `app/sync.js`: optional library sync through the game server; `app/share-card.js`: a review as a picture; `app/report.js`: crash reports
- `sw.js`, `manifest.webmanifest`, `icons/`: the installable, offline website
- `pieces-studio.js`: the default piece set, drawn for this project
- `importer.js`: recent games by username from the Chess.com and Lichess public APIs (the Android app's HTTP bridge, or the browser on the website)
- `updater.js`: the Android app's update banner (GitHub Releases of this repository)
- `settings.js`, `sound.js`: themes, boards, pieces and preferences; move sounds
- `android-play/`: the Google Play build (Gradle, current Android versions, no self-updater)
- `android/`: Android app (WebView shell that serves the app from the APK's assets, fully offline)
- `data/openings.json`: opening names built from lichess-org/chess-openings
- `data/samples.json`: pre-computed reviews of the three sample games

## How moves are labelled
Win chance uses 50 + 50 * (2 / (1 + e^(-0.00368208 * cp)) - 1), with centipawns capped at ±1000 and mates at 0 or 100.
Each move's loss is the mover's win chance before (engine's best) minus after (engine's eval of the resulting position).

| Label | Rule |
|---|---|
| Book | position is in the opening list, and every earlier move was too |
| Forced | the only legal move |
| Brilliant | best or within 2% of best, offers a knight or more for at least 1 point of net material (static exchange), position stays at 45%+ win chance and was not already above 97% (unless it is a mating sacrifice) |
| Great | the engine's best move, the second-best move is 10%+ worse, the position was not already above 97%, and it is not a simple recapture |
| Best | the engine's best move |
| Excellent / Good / Inaccuracy / Mistake / Blunder | loss under 2 / 5 / 10 / 20 / 20 or more |
| Miss | a mistake or blunder right after the opponent's mistake or blunder, while still at 35%+ |

Moves that walk into a forced mate are at least a mistake. Accuracy per move is
103.1668 * e^(-0.04354 * loss) - 3.1669 (+1, capped 0-100); game accuracy blends a
volatility-weighted mean with the harmonic mean.

## Android app
`android/build.sh` builds `dist/SecondLook-<version>.apk` with only a JDK and Python: it compiles
`android/src` against the API 16 stubs jar from Maven Central, dexes with dalvik-dx, writes the binary
manifest and resources.arsc itself (`android/tools/apkbuild.py`), and signs with jarsigner (v1 signature,
targetSdk 29, minSdk 24). The signing keystore is kept outside the repository. The app accepts games
shared as text or opened as .pgn files from other apps. Its HTTP bridge only reaches
`https://api.chess.com/pub/` and `https://lichess.org/api/`, for importing games.

### Updates
Builds made with `UPDATE_REPO=owner/name` check that repository's latest GitHub release each time the app
opens (at most every half hour), and every few hours in the background (`UpdateCheck`, an AlarmManager
receiver), which posts a notification once per new version; tapping it opens a "What's new" sheet. When a newer `SecondLook-<version>.apk` is attached to it, the app shows an "update ready" banner,
downloads the file, checks that it is the same app, newer, and signed with the same key, and then opens
Android's installer, which asks the user to confirm. To publish an update: raise VERSION and VERSION_CODE,
build, and attach the APK to a release tagged `v<version>`.

## Testing in Node
`engine/stockfish.js` runs as a UCI process under Node (`engine/package.json` marks it CommonJS).

## Licence
GPL-3.0-or-later (see LICENSE.txt). Stockfish is GPL-3.0; chess.js is BSD-2-Clause
(lib/chess.js.LICENSE); Outfit and Inter are SIL OFL 1.1 (fonts/); the opening list is CC0.
The pieces, label icons and app icon are original to this project.

## Checks
`node --test tests/unit.test.js` covers the review, story, insights, puzzles and library code; `node tests/e2e.mjs`
drives the whole app in a browser. Both run on every push (`.github/workflows/check.yml`), along with the Android
build, whose test APK and Play bundle can be downloaded from the run. To sign the bundle, set `KEYSTORE`, `KEYPASS`
and `KEY_ALIAS` when running `gradle bundleRelease` in `android-play/`.
