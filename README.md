# social-to-mail

Follow social media accounts (Facebook, Instagram, X/Twitter) via **stealth Puppeteer scraping** — no API keys required — and deliver new posts to subscribers by e-mail.

> **For contributors / AI assistants:** see [`CLAUDE.md`](CLAUDE.md) for architecture notes, code conventions, and common pitfalls.

---

## Features

| Feature | Details |
|---|---|
| **Platforms** | Facebook pages, Instagram profiles, X (Twitter) profiles |
| **Scraping** | Puppeteer + [puppeteer-extra-plugin-stealth](https://github.com/berstend/puppeteer-extra/tree/master/packages/puppeteer-extra-plugin-stealth) — not detectable as a bot |
| **Storage** | SQLite via the built-in `node:sqlite` module (no extra dependencies) |
| **Delivery** | Immediate (one email per post) **or** Digest (hourly / daily / weekly) |
| **SMTP** | Configurable via environment variables |
| **Scheduling** | Built-in cron scheduler — run `npm start` and leave it running |
| **CLI** | Full command-line interface for managing feeds, subscribers and subscriptions |

---

## Requirements

* **Node.js ≥ 22.5** — required for the built-in `node:sqlite` module
* npm ≥ 9
* A Chromium-compatible environment (Puppeteer downloads one automatically)

---

## Quick start

```bash
# 1. Clone and install
git clone https://github.com/schellevis/social-to-mail.git
cd social-to-mail
npm install

# 2. Configure
cp .env.example .env
# Edit .env with your SMTP credentials

# 3. Add a feed
node src/cli.js feed:add --platform x --url https://x.com/nasa --name NASA

# 4. Add a subscriber
node src/cli.js subscriber:add --email you@example.com

# 5. Subscribe the email to the feed (daily digest)
node src/cli.js subscription:add --email you@example.com --feed-id 1

# 6. Run once (scrape + send)
node src/cli.js run

# 7. Start the daemon (scrapes & sends every 30 minutes)
npm start
```

---

## Environment variables

Copy `.env.example` to `.env` and fill in the values.

| Variable | Default | Description |
|---|---|---|
| `SMTP_HOST` | `localhost` | SMTP server hostname |
| `SMTP_PORT` | `587` | SMTP port |
| `SMTP_SECURE` | `false` | Use TLS (`true`) or STARTTLS (`false`) |
| `SMTP_USER` | _(empty)_ | SMTP username |
| `SMTP_PASS` | _(empty)_ | SMTP password |
| `SMTP_FROM` | `SMTP_USER` | Sender address shown in emails |
| `DB_PATH` | `social-to-mail.db` | Path to the SQLite database file |
| `CRON_SCHEDULE` | `*/30 * * * *` | Cron expression for the scrape+deliver cycle |
| `SCRAPE_DELAY_MS` | `3000` | Milliseconds to wait between page actions |
| `PUPPETEER_HEADLESS` | `true` | Set to `false` to show the browser (debug) |
| `PUPPETEER_ARGS` | `[]` | Extra Puppeteer launch args (JSON array) |

---

## CLI reference

```
node src/cli.js <command> [options]
```

### Feed management

| Command | Description |
|---|---|
| `feed:add -p <platform> -u <url> -n <name>` | Register a new feed |
| `feed:list` | List all registered feeds |

**Platforms:** `facebook`, `instagram`, `x`

### Subscriber management

| Command | Description |
|---|---|
| `subscriber:add -e <email>` | Add a subscriber |
| `subscriber:list` | List all subscribers |

### Subscription management

| Command | Description |
|---|---|
| `subscription:add -e <email> -f <feed-id> [-d <delivery>] [-q <frequency>]` | Subscribe email to a feed |
| `subscription:list` | List all subscriptions |

**Delivery types:** `immediate` (one email per new post), `digest` (batched)
**Digest frequencies:** `hourly`, `daily` *(default)*, `weekly`

### One-off commands

| Command | Description |
|---|---|
| `scrape` | Scrape all feeds now (no mail sent) |
| `send` | Send all due notifications / digests now (no scrape) |
| `run` | Scrape all feeds **and** send due notifications |

---

## Architecture

```
src/
├── cli.js           CLI entry point (yargs)
├── index.js         Daemon entry point (starts scheduler)
├── config.js        Configuration from env vars
├── database.js      SQLite helpers (node:sqlite)
├── mailer.js        nodemailer + Handlebars email templates
├── runner.js        Scrape + delivery orchestration
├── scheduler.js     node-cron daemon
├── scrapers/
│   ├── index.js     Platform dispatcher
│   ├── browser.js   Shared Puppeteer browser (stealth)
│   ├── facebook.js  Facebook page scraper
│   ├── instagram.js Instagram profile scraper
│   └── twitter.js   X / Twitter profile scraper
└── templates/
    ├── immediate.hbs  Single-post email template
    └── digest.hbs     Digest email template

tests/
├── database.test.js
├── mailer.test.js
└── runner.test.js
```

---

## Running tests

```bash
npm test
```

---

## Notes on scraping

Social media platforms actively try to block automated access. This tool uses:

* **Stealth plugin** — hides Puppeteer fingerprints (WebDriver flag, headless detection, etc.)
* **Realistic user-agent & viewport** — mimics a normal desktop browser
* **Configurable delay** (`SCRAPE_DELAY_MS`) between page actions
* **Proxy support** via `PUPPETEER_ARGS` — e.g. route traffic through Tor or a residential proxy

Even so, platforms may temporarily block your IP or require a login. If scraping fails consistently, consider running behind a rotating proxy or increasing the delay.

---

## Contributing

1. Fork the repository and create a feature branch.
2. Run `npm install` and make your changes.
3. Add or update tests in `tests/` — run `npm test` to verify.
4. Run `npm run lint` and fix any issues.
5. Open a pull request with a clear description of the change.

See [`CLAUDE.md`](CLAUDE.md) for architecture details, code style rules, and instructions on adding a new platform scraper.

---

## License

MIT
