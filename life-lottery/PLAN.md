# Life Lottery: build plan

Goal: take the working web version to an iPhone app without rewriting the game.

## Where it stands (phase 0, done)

| File | What it is | Ports to the app? |
|---|---|---|
| `engine.js` | All game rules: day rollover, tickets, streaks, freezes, sweep, pity timer, tiers, rewards, graduation, wish jar. No DOM, storage or network; time and randomness are injected. | Yes, unchanged |
| `clips.js` | Clip selection (`pickClip`, 15 to 30 s `clipWindow`), YouTube link parsing, YouTube Data API source, local-file source (IndexedDB). | Pure parts unchanged; IndexedDB swaps for the app's file store |
| `app.js` | Web shell: rendering, localStorage, claude.ai sync, clip player, drawer. | No, rebuilt as React Native screens |
| `index.html` | Markup and styles. | Design tokens carry over |
| `test/engine.test.mjs` | 18 rule tests. Run `node --test life-lottery/test/`. | Yes, run in CI for both |

Rules that are easy to break, and are covered by tests:
- A day ends at 4:00 AM. Shield blocks (Bedtime, No dating apps) credit last night until noon.
- Streak day: 3 blocks including 1 Mind and 1 Body or Shield. Credit is sticky; undo never takes it back.
- Every 5 streak days: +1 freeze and +1 ticket. Freezes are spent automatically on missed days. In the morning, last night stays open until noon, so a freeze is not spent early.
- Pity: after 5 Quick Hits in a row, the next pull draws only from the bigger tiers.
- Rewards switch to the cozy vault from 7 PM to 4 AM. Clips play on Quick Hit and Double Drop at any hour, unless "Pause clips after 7 PM" is on.

## Phase 1: web version in daily use (now)

1. Host the `life-lottery/` folder on https (the same host as the personal site works). YouTube playback needs a real web origin; it fails on `file://` and inside claude.ai.
2. Create a YouTube Data API key in Google Cloud, restricted to that site's address, and paste it into Clips. Each refresh runs 2 searches (about 200 of 10,000 free daily quota units).
3. Live with it for 2 to 3 weeks. Tune odds, dollar scale, vault lists and search terms. Note what you skip, heart and hide: that is the brief for the app.

## Phase 2: iPhone app (Expo + React Native)

**Stack**
- Expo (managed), TypeScript, Expo Router. Android comes almost free.
- `engine.js` and the pure half of `clips.js` move into `packages/core`, typed, shared by web and app.
- Storage: one JSON document in `expo-sqlite` (kv) or MMKV, the same shape as today's export. Import a web backup on first launch.
- Video: `react-native-youtube-iframe` for YouTube windows (start/end, muted autoplay, unmute on tap); `expo-video` for local files picked with `expo-image-picker` or the Files app.
- Haptics: `expo-haptics` on tear (light), on stamp (medium, heavy for Jackpot).
- Ticket animation: Reanimated; the feed and stamp timing copy the web version (900 ms feed, 280 ms slam).

**Notifications** (`expo-notifications`, all local, no server)
- 7:00 PM: "Cozy vault is on."
- 10:15 PM: one Shield nudge (Bedtime, No dating apps), only if neither is torn.
- 8:30 AM: "Claim last night: 2 tickets waiting," only if Shield blocks are open for yesterday.
- Each one can be turned off in Settings.

**Later in phase 2**
- Home-screen widget (WidgetKit via `expo-apple-targets`): tickets in hand, streak, today's stubs.
- Live Activity during a deep-work block, if Study block becomes timed.

**Screens**: Today (dispenser + stubs, one scroll), Wish Jar, Clips, Edit (blocks, vaults, odds), Graduated, Settings (notifications, backup, account).

## Phase 3: accounts, sync, Claude, feeds (needs a small backend)

One backend for sync, Claude calls and clip feeds: Supabase (auth + Postgres + edge functions) or a single small server.

- **Sync**: the state document per user, last-writer-wins on `savedAt`, the same as the claude.ai version today.
- **Claude graduation suggestions**: the app calls the backend, the backend calls the Claude API. The API key never ships in the app. Reuse `gradPrompt()` from the engine.
- **Clip feeds**: a scheduled job refreshes a per-user pool so the phone never holds a YouTube key.

| Source | How | Status |
|---|---|---|
| YouTube | Data API v3 search + official player | Built (web, client-side); moves to the backend |
| Reddit | Official API, OAuth app; video from posts in subreddits you choose | Possible; needs Reddit API approval and terms review |
| TikTok | Official embed (oEmbed) for links you save; no API returns other people's videos | Saved links only |
| Instagram | Official oEmbed for links you save (needs a Meta app token) | Saved links only |

Scraping TikTok or Instagram feeds breaks their terms and gets keys and accounts banned. The app stays on official APIs.

## App Store notes

- Reward clips stay non-explicit: SafeSearch is on for every YouTube search, and Hide removes a clip for good. Expect a 12+ or 17+ age rating for user-chosen video.
- Third-party video only plays through each platform's official player, with attribution.
- Wish Jar money is a personal ledger, not real money or gambling: there is no purchase, no cash-out and no loss state. Say so in the review notes, because "lottery" draws review attention.

## Open decisions

1. Keep the name "Life Lottery" in the store listing, or use a softer name to ease App Store review?
2. Paid app, or free with an optional sync subscription? This decides whether phase 3 is needed for launch.
3. Should Shield nudges escalate (a second ping at 10:30 PM) or stay at one?
