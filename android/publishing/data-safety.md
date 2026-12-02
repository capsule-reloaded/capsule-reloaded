# Data safety and app content

Answers for Play Console's App content pages, and the facts behind them, set up as for Boom Buds
(`Boom-Buds/android/publishing/data-safety.md`). Revisit them if the game ever adds accounts, analytics, ads,
online scores or network play.

## What the app does with data

| | |
| --- | --- |
| Accounts | none |
| Ads, analytics, crash reporting, purchases | none (no SDKs at all: Java and a WebView) |
| Permissions | `INTERNET` only, kept from Boom Buds for later online features; the game makes no network request in the app (it is served from the app's own files) |
| Stored on the device | language, volumes, controls, game settings, best scores and best times with the names typed into them (WebView storage, the original's `Settings.dat` format); no Android backup (`allowBackup=false`, `data_extraction_rules.xml`) |
| Network | none: no network play, no online scores; on the website only, a check for a newer version of the site itself |
| The developer | receives nothing |

## Data safety form

The same answers as Boom Buds:

- **Does your app collect or share any of the required user data types?** No. Nothing leaves the device and
  there are no SDKs.
- **Account creation:** none.

## Other declarations

| Declaration | Answer |
| --- | --- |
| Privacy policy | https://capsule-reloaded.github.io/privacy.html |
| Ads | No |
| Advertising ID | No |
| App access | All functionality available without special access |
| Content rating (IARC) | Draft, category Puzzle (or "All other app types" if Puzzle is not offered): no violence (capsules clear cartoon bugs, which vanish; no characters hurt, no blood), no fear, no sexuality, no bad language, no drugs, no gambling; users do not interact (no chat, no sharing, no location); no purchases. Expected: ESRB Everyone, PEGI 3, USK 0, ClassInd L, ACB G |
| Target audience | 13-15, 16-17, 18+, as Boom Buds (see below) |
| News, government, financial, health | No |

## Where Capsule's answers differ from Boom Buds'

- **No user interaction.** Boom Buds answered "users interact" (lobby chat in network games); Capsule has no
  network play and no chat: answer No.
- **Violence.** Boom Buds declared fantasy violence (bombs against human-like characters, seen from a distance);
  Capsule has none in the questionnaire's sense: capsules clear cartoon bugs, which vanish with a small
  particle effect. No flatulence or crude humour either.
- **Target audience.** Boom Buds left out under-13s because of the chat. Capsule has no chat, so it could also
  include younger age groups; that brings Google Play's Families policy (teacher-approved requirements, a
  stricter review). Kept as Boom Buds (13 and over) for the first release; a decision for Erwin.
