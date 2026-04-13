'use strict';

const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const config = require('../config');

puppeteer.use(StealthPlugin());

/**
 * Launch a stealth Puppeteer browser.
 * The browser is shared across scraper calls within the same process and
 * closed when `closeBrowser()` is called.
 */
let _browser = null;

async function getBrowser() {
  if (_browser) return _browser;

  _browser = await puppeteer.launch({
    headless: config.headless,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-blink-features=AutomationControlled',
      '--disable-infobars',
      '--window-size=1280,800',
      ...config.puppeteerArgs,
    ],
    ignoreDefaultArgs: ['--enable-automation'],
  });

  _browser.on('disconnected', () => {
    _browser = null;
  });

  return _browser;
}

async function closeBrowser() {
  if (_browser) {
    await _browser.close();
    _browser = null;
  }
}

/**
 * Open a new incognito-style page with a realistic user-agent and viewport.
 *
 * @param {import('puppeteer').Browser} browser
 * @returns {Promise<import('puppeteer').Page>}
 */
async function newPage(browser) {
  const page = await browser.newPage();

  await page.setViewport({ width: 1280, height: 800 });

  // Realistic desktop UA
  await page.setUserAgent(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ' +
    'AppleWebKit/537.36 (KHTML, like Gecko) ' +
    'Chrome/124.0.0.0 Safari/537.36'
  );

  // Set accept-language so sites respond in a predictable language
  await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });

  // Hide WebDriver flag at the JavaScript level
  await page.evaluateOnNewDocument(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
  });

  return page;
}

/**
 * Simple delay helper.
 * @param {number} ms
 */
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

module.exports = { getBrowser, closeBrowser, newPage, delay };
