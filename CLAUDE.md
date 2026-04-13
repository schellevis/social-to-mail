# CLAUDE.md

This file gives Claude Code the context it needs to work effectively in this repository.

---

## Project overview

**social-to-mail** is a Node.js daemon/CLI that follows public social media accounts (Facebook, Instagram, X/Twitter) via stealth Puppeteer scraping (no API keys) and delivers new posts to subscribers over SMTP.

---

## Commands

### Install dependencies
```bash
npm install
```

### Run the daemon (scrape + send every 30 minutes)
```bash
npm start
# or
node src/index.js
```

### Run the CLI
```bash
node src/cli.js <command>
# Available commands: feed:add, feed:list, subscriber:add, subscriber:list,
#                     subscription:add, subscription:list, scrape, send, run
node src/cli.js --help
```

### Run tests
```bash
npm test
```

### Lint
```bash
npm run lint
# or
npx eslint src tests
```

### One-off scrape + deliver (no daemon)
```bash
node src/cli.js run
```

---

## Architecture

```
src/
├── index.js         Daemon entry – calls scheduler.start()
├── cli.js           CLI (yargs) – all management commands + one-off run/scrape/send
├── config.js        All env-var config in one place; loaded via dotenv
├── database.js      SQLite layer (node:sqlite built-in); schema + all query helpers
├── mailer.js        nodemailer transport + Handlebars HTML rendering
├── runner.js        Orchestrates: scrapeAllFeeds → deliverImmediateNotifications → deliverDigests
├── scheduler.js     node-cron wrapper; fires runner.runAll() on CRON_SCHEDULE
├── scrapers/
│   ├── index.js     Single dispatch function: scrape(platform, url)
│   ├── browser.js   Shared stealth Puppeteer browser (puppeteer-extra-plugin-stealth)
│   ├── facebook.js  Facebook public page scraper
│   ├── instagram.js Instagram public profile scraper
│   └── twitter.js   X / Twitter public profile scraper
└── templates/
    ├── immediate.hbs  Single-post email (HTML)
    └── digest.hbs     Batched digest email (HTML)

tests/
├── database.test.js  Unit tests for all database helpers (in-memory SQLite)
├── mailer.test.js    Unit tests for email rendering and send logic (mock transport)
└── runner.test.js    Unit tests for orchestration logic (scraper + mailer mocked)
```

---

## Key design decisions

### SQLite via `node:sqlite`
Uses the **built-in** `node:sqlite` module (Node ≥ 22) — no native addon compilation required. The API is synchronous (`DatabaseSync`). There is no `.transaction()` helper; explicit `BEGIN` / `COMMIT` / `ROLLBACK` is used instead:

```js
db.exec('BEGIN');
try { /* prepared statements */ db.exec('COMMIT'); }
catch (err) { db.exec('ROLLBACK'); throw err; }
```

### Deduplication
Posts are deduplicated at scrape time via a `UNIQUE(feed_id, post_id)` index.  
Delivery deduplication is handled via the `sent_posts` join table; `getUnsentPosts(subscriptionId)` returns only posts not yet in `sent_posts` for that subscription.

### Transport injection
`sendImmediatePost` and `sendDigest` accept an optional `overrideTransport` argument so tests can pass a mock without touching module state. Reset between tests with `resetTransport()`.

### Database injection
`getDb(dbPath)` accepts an optional path, defaulting to `config.dbPath`. Tests call `getDb(':memory:')` for a clean in-memory database each run; `closeDb()` resets the singleton so the next test gets a fresh connection.

### Stealth scraping
All Puppeteer usage goes through `src/scrapers/browser.js`:
- `getBrowser()` — lazy-launch singleton with stealth plugin + anti-automation flags
- `newPage(browser)` — creates a page with realistic UA, viewport, and hides `navigator.webdriver`
- `closeBrowser()` — called after each scrape cycle

Each platform scraper must call `newPage()`, do its work, then `page.close()`, and **not** call `closeBrowser()` itself (that is `runner.js`'s job after all feeds are scraped).

---

## Database schema (summary)

| Table | Purpose |
|---|---|
| `feeds` | Registered social accounts (`platform`, `account_url`, `account_name`) |
| `posts` | Scraped posts per feed; deduplicated by `(feed_id, post_id)` |
| `subscribers` | Email addresses |
| `subscriptions` | M:N between subscribers and feeds; holds `delivery_type` and `digest_frequency` |
| `sent_posts` | Records which posts have been delivered per subscription |

---

## Environment variables

All config lives in `src/config.js` and is loaded from `.env` (via dotenv). Copy `.env.example` to `.env` to start.

| Variable | Default | Notes |
|---|---|---|
| `SMTP_HOST` | `localhost` | |
| `SMTP_PORT` | `587` | |
| `SMTP_SECURE` | `false` | `true` = implicit TLS; `false` = STARTTLS |
| `SMTP_USER` | _(empty)_ | Leave empty to skip auth |
| `SMTP_PASS` | _(empty)_ | |
| `SMTP_FROM` | `SMTP_USER` | Full address or `"Name <addr>"` |
| `DB_PATH` | `social-to-mail.db` | Relative to cwd |
| `CRON_SCHEDULE` | `*/30 * * * *` | Standard 5-field cron |
| `SCRAPE_DELAY_MS` | `3000` | Delay between Puppeteer page actions |
| `PUPPETEER_HEADLESS` | `true` | Set `false` to show browser (debug) |
| `PUPPETEER_ARGS` | `[]` | JSON array of extra Chromium args, e.g. proxy |

---

## Code style

- **`'use strict'`** at the top of every file.
- Single quotes for strings (`'...'`), not double quotes.
- Semicolons required.
- Unused variables produce a lint warning; unused *arguments* that are intentionally ignored must be prefixed with `_` (e.g. `_accountUrl`).
- ESLint config: `.eslintrc.json` with `eslint:recommended` + overrides for test globals (`jest: true`) and browser globals in scrapers.
- No TypeScript — plain CommonJS (`require` / `module.exports`), Node ≥ 18 syntax.
- JSDoc comments on all exported functions; use `@param` / `@returns`.
- Keep scraper DOM selectors in `page.evaluate()`; never reference `window` / `document` / `navigator` outside an evaluate callback (they will trigger lint errors otherwise).

---

## Testing conventions

- Test framework: **Jest** (`npm test`).
- Config: `jest.config.json` (points at `tests/**/*.test.js`, 15 s timeout).
- **Always** call `closeDb()` in `beforeEach` / `afterEach` and re-open with `getDb(':memory:')` to isolate tests.
- Mock scrapers and mailer in runner tests using `jest.mock(...)` at the top of the file.
- Mock transport: pass an object with a `sendMail` jest.fn() directly to `sendImmediatePost` / `sendDigest`.
- The `node:sqlite` experimental warning can be suppressed by overriding `process.emit` in the test file (see existing tests for the pattern).

---

## Adding a new platform scraper

1. Create `src/scrapers/<platform>.js` exporting `async function scrape<Platform>(accountUrl)`.
2. The function must return an array of `{ postId, content, url, imageUrl, publishedAt }` objects.
3. Use `getBrowser()` + `newPage(browser)` from `./browser.js`; close the page in a `finally` block.
4. Register the new platform in `src/scrapers/index.js` `switch` statement.
5. Add `'<platform>'` to the `CHECK(platform IN (...))` constraint in `database.js` (`_createSchema`).
6. Add `--platform` choice to `src/cli.js` `feed:add` command.
7. Add tests in `tests/runner.test.js` if needed.

---

## Common pitfalls

- **`node:sqlite` has no `.transaction()` method.** Use explicit `BEGIN` / `COMMIT` / `ROLLBACK` (see `markPostsSent` in `database.js`).
- **Scraper globals.** `window`, `document`, `navigator` are only valid *inside* `page.evaluate()` callbacks. Referencing them in the outer Node.js scope triggers ESLint `no-undef` errors.
- **Browser singleton.** `getBrowser()` caches a single browser instance. Tests that import scraper modules should mock `../src/scrapers` entirely (as done in `runner.test.js`) rather than launching a real browser.
- **`node:sqlite` experimental warning.** Node will emit a process warning on first use. Suppress it in tests by patching `process.emit` (see `database.test.js`).
