<div align="center">

<img src="docs/images/logo.svg" width="80" alt="">

# ASO App

**Track, research and improve your App Store keyword rankings from your own computer.**

[![CI](https://github.com/Sh909/aso-app/actions/workflows/ci.yml/badge.svg)](https://github.com/Sh909/aso-app/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-257de0)](LICENSE)
![Node.js 24+](https://img.shields.io/badge/node-24%2B-257de0)

**English** · [Español](README.es.md)

</div>

ASO App is a free, open-source App Store Optimization (ASO) tool. It has no accounts, hosted server or telemetry: it asks Apple directly and keeps everything in a SQLite file on your machine.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/tracking-dark.png">
  <img src="docs/images/tracking.png" alt="Tracking screen: a table of keywords with their rank and changes, next to a position chart that marks the day the app was renamed">
</picture>

<sub>Screenshots come from <code>npm run demo</code>. The apps, ranks and ratings in them are made up.</sub>

The interface is available in English and Spanish. It follows your browser's language, and you can switch at the bottom of the sidebar.

## Quick start

You need [Node.js](https://nodejs.org) 24 or later.

```bash
git clone https://github.com/Sh909/aso-app.git
cd aso-app
npm install
npm run demo    # sample data at http://localhost:4601, never contacts Apple
npm start       # the real thing at http://localhost:4600
```

Paste an App Store link, add some keywords, and pick the countries to track.

## Features

### Track rankings

Daily iPhone search position for your apps or a competitor's, by keyword and country. See the change over 1, 7 and 30 days, up to 90 days of history, and the current top 10 for each keyword. Export it all to CSV.

### Research keywords

Start from one word and get up to 20 variants, sorted by opportunity. Every difficulty score shows what it is made of.

![Research screen: keywords with opportunity, popularity and difficulty, and the five factors behind one difficulty score](docs/images/research.png)

### Improve your listing

Edit the name, subtitle and keyword field for each language with Apple's real limits. The app shows which keywords you cover, finds wasted space, and suggests what to do next using fixed rules.

![Listing screen: recommendations above an editor for the name, subtitle and keyword field, with a keyword coverage table](docs/images/listing.png)

### Measure each change

It detects changes to the name, subtitle, description, icon, screenshots, price and version, yours or a competitor's. It then compares rankings before the change with those 7, 14 and 28 days later.

![Changes screen: a renamed app, with the position of each keyword before and after the change](docs/images/changes.png)

### Read your reviews

Reviews are fetched daily for the app's country and those of its keywords. See the average by period and version, and what keeps coming up in bad and good reviews.

![Reviews screen: averages by period, a star breakdown, recurring topics in bad and good reviews, and the reviews themselves](docs/images/reviews.png)

### Get alerts

You are told about sustained drops, entering or leaving the top ten, new 1 and 2 star reviews, competitor listing changes, and Apple not responding for two days. On macOS the daily check also shows a notification. Mark competitors with **Competitor's app** so that only their listing changes alert you.

### Ask Claude

An [MCP](https://modelcontextprotocol.io) server lets Claude read your rankings, reviews and recommendations, check a listing against Apple's limits, save drafts and add keywords. It works on the local database: it never contacts Apple or App Store Connect.

```bash
claude mcp add aso-app -- node "$PWD/apps/server/src/mcp.ts"   # run inside the project folder
```

What Claude reads through it, reviews included, is sent to Anthropic like the rest of your conversation.

### Send drafts to App Store Connect

Optional. Create a team key with the **App Manager** role in App Store Connect, under Users and Access → Integrations, and connect it:

```bash
npm run asc:connect -- AuthKey_XXXXXXXXXX.p8 ISSUER_ID   # npm run asc:remove deletes it
```

The key is stored in the macOS Keychain. On other systems, set `ASC_KEY_ID`, `ASC_ISSUER_ID` and `ASC_KEY_FILE`. Under **Improve** you can then fetch your live listing, private keywords included, compare it with your draft, and send the changes to the version you are preparing. You confirm every update, and the app never creates versions or submits them for review.

> [!WARNING]
> Sending to App Store Connect follows Apple's official API specification but has only been tested against a simulated server, not a real account. Check the result in App Store Connect.

## Daily updates

On macOS, schedule the daily check with `launchd`:

```bash
npm run schedule:install   # runs at 9:00, 13:00, 18:00 and 22:00
npm run schedule:remove
```

Each run only fetches what is still missing that day, so it recovers from network errors or a Mac that was off. On other systems, schedule `npm run check` yourself.

## Where the numbers come from

| Number | Source |
|---|---|
| **Rank** | The App Store's internal search. If it fails, the app falls back to the iTunes Search API, labels the result and keeps it out of charts and comparisons, because the two sort differently. |
| **Popularity (≈)** | An estimate based on how soon the App Store autocompletes the keyword. It is **not** Apple's official popularity and has not been calibrated against it. |
| **Difficulty** | Ratings, rating pace, average score, recent updates and keyword use in the names of the top 10 apps. |
| **Opportunity** | High popularity combined with low difficulty. It drops if you are already in the top 3. |

In a test of 90 searches across Spain, the US and Mexico, the top 10 from the internal search matched the App Store website in 87. The iTunes Search API matched in 21.

An app that isn't found is shown as outside the results, never as a made-up rank, and days without a measurement stay as gaps.

More detail, in Spanish: [scores](docs/puntuaciones.md) · [recommendation rules](docs/recomendaciones.md) · [change impact](docs/impacto.md) · [source validation](docs/validacion-fuentes.md)

## Limitations

- The main data source is **not documented by Apple** and may change without notice. Check Apple's terms before any commercial use.
- Requests are capped at 20 per minute per Apple server, so 100 keywords in 3 countries take about 15 minutes.
- It only measures iPhone search, not iPad, Mac or Google Play.
- Rankings that move after a change don't prove the change caused it.
- It never submits anything for review: you do that in App Store Connect.
- Reviews cover up to the 200 most recent per country, plus whatever arrives later. Topics come from word counts, so they are a guide, not a reading.

## Roadmap

- Official popularity from Apple Ads
- Impressions and downloads from App Store Connect

The full [plan](docs/plan.md), in Spanish, also compares 14 open-source ASO projects.

## Development

```bash
npm run dev         # server with reload
npm run dev:web     # interface with reload
npm test
npm run typecheck
```

| Folder | Contents |
|---|---|
| `apps/server` | API, SQLite storage, daily check and MCP server |
| `apps/web` | React interface |
| `packages/core` | Scores and rules, with no network or database access |
| `packages/apple` | One module per Apple data source, plus rate limiting |

Data lives in `data/aso.sqlite`. Set `ASO_DB` to use another file and `PORT` to use another port. See [CONTRIBUTING.md](CONTRIBUTING.md) before sending changes.

## License

[MIT](LICENSE). Third-party notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). This is an independent project, not affiliated with Apple.
