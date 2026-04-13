'use strict';

require('dotenv').config();

/**
 * Centralised configuration loaded from environment variables.
 * All defaults are safe for development use.
 */
const config = {
  /** Path to the SQLite database file */
  dbPath: process.env.DB_PATH || 'social-to-mail.db',

  /** SMTP settings for outgoing mail */
  smtp: {
    host: process.env.SMTP_HOST || 'localhost',
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || process.env.SMTP_USER || 'noreply@localhost',
  },

  /**
   * How many seconds to wait between scrape requests to the same platform.
   * Keeps the tool polite and less detectable.
   */
  scrapeDelayMs: parseInt(process.env.SCRAPE_DELAY_MS || '3000', 10),

  /** Puppeteer launch options – extend via PUPPETEER_ARGS (JSON array). */
  puppeteerArgs: (() => {
    try {
      return JSON.parse(process.env.PUPPETEER_ARGS || '[]');
    } catch {
      return [];
    }
  })(),

  /** Run browser in headless mode (default true). */
  headless: process.env.PUPPETEER_HEADLESS !== 'false',
};

module.exports = config;
