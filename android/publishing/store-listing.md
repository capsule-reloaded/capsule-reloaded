# Google Play listing

Prepared on 2 December 2026 for the first closed test (release 1.0.0), updated on 3 December 2026 for 1.0.1. The texts and files, for later edits: this
file is the source, sent with the Android Publisher API (edits.listings) by `7-update-play-listing.ps1`, so that
Play says what the app does. Same set-up as Boom Buds (`Boom-Buds/android/publishing/store-listing.md`).

| Field | Value |
| --- | --- |
| App name | Capsule Reloaded |
| Default language | English (United States) |
| App or game | Game, category Puzzle |
| Free or paid | Free (no ads, no purchases) |
| Form factor | Android TV (opt in under Setup > Advanced settings > Form factors) |
| Package | `com.github.capsulereloaded` |
| Privacy policy | https://capsule-reloaded.github.io/privacy.html |
| Website | https://capsule-reloaded.github.io/ |
| Contact email | the account's support address, as for the other apps |

## Short description (80 characters at most)

The 2008 capsule puzzle game, back on your TV. Up to four players, online too.

## Full description

Line up four of a colour and get rid of the bugs.

Capsule Reloaded brings Capsule SE, the capsule-dropping puzzle game of 2008, to your TV. Capsules fall into a field of red, yellow and blue bugs: turn them, slide them, and set them down so that four of a colour line up. Clear every bug to finish the level.

THE WHOLE GAME
All 25 levels, NORMAL and TIME CHALLENGE, the Flasher and Bomber special capsules, best scores and best times, the interlude and the ending. The same pictures, sounds, music and rules as the original, in seven languages: English, Finnish, Swedish, German, French, Spanish and Italian.

UP TO FOUR PLAYERS
Two, three or four fields side by side on one TV, played in rounds. Clear three or more bugs with one capsule and teasing capsules land in another player's field. Each player can start at a different level, which makes a fair match between a parent and a child, or everyone can get the same bugs and capsules, so that only skill counts. Short of players? Add bots, from Easy to Hardest.

PLAY ONLINE
Play with friends on other TVs, computers or phones: share a room code, or find the games on your home network. Made to stay smooth even on slow connections.

DAILY CHALLENGE
Every day, the same level with the same bugs and capsules for everyone in the world. Beat your best time and keep your streak going.

MADE FOR THE TV
Play with the TV remote, Bluetooth gamepads (one per player) or a keyboard. A remote and one gamepad are enough for two players. New menus are made for the remote, and the 2008 game with its own menus is one button away. Sixty frames a second, the original's sharp picture, and its mistakes fixed: smooth falling parts, an exact clock, proper translations. No accounts, no ads, no in-app purchases.

Capsule Reloaded is a fan project, not affiliated with Jani Immonen. It is made for people who own a copy of the original game, so that they can keep playing it on today's computers, phones and TVs.

## Release notes

`app/src/main/play/release-notes/en-US/default.txt` (Gradle Play Publisher sends it with each release).

## Graphics

| Play Console field | File | Size |
| --- | --- | --- |
| App icon | `store-assets/icon-512.png` | 512 x 512 |
| Feature graphic | `store-assets/feature-graphic-1024x500.png` | 1024 x 500 |
| Android TV banner | `store-assets/tv-banner-1280x720.png` | 1280 x 720 |
| Android TV screenshots | `screenshots/1-home.png` ... `4-daily-challenge.png` | 1920 x 1080 |

The icon, banner and feature graphic are drawn from `tools/brand` (`app-icon.svg`, `tv-banner.svg`), the same
artwork as the launcher icon and banner (`tools/make-app-icons.ts`): `node android/tools/generate-store-graphics.ts`.
The screenshots: see android/README.md, Google Play.
