'use strict';

const { getBrowser, newPage, delay } = require('./browser');
const config = require('../config');

/**
 * Scrape public posts from a Facebook Page.
 *
 * Strategy: navigate to `/<page>/posts` and collect visible post cards.
 * Facebook heavily guards against scraping, so we keep interactions minimal.
 *
 * @param {string} accountUrl  e.g. "https://www.facebook.com/nasa"
 * @returns {Promise<Array<{postId:string, content:string, url:string, imageUrl:string|null, publishedAt:number|null}>>}
 */
async function scrapeFacebook(accountUrl) {
  const browser = await getBrowser();
  const page = await newPage(browser);

  const posts = [];

  try {
    // Navigate to the page's posts feed
    const postsUrl = accountUrl.replace(/\/?$/, '') + '/posts';
    await page.goto(postsUrl, { waitUntil: 'networkidle2', timeout: 30000 });

    // Wait a moment for any lazy-loaded content
    await delay(config.scrapeDelayMs);

    // Dismiss any cookie consent / login prompts that would block scraping
    await _dismissDialogs(page);

    // Scroll once to load a bit more content
    await page.evaluate(() => window.scrollBy(0, window.innerHeight));
    await delay(1500);

    // Extract posts from the DOM.  Facebook's class names are obfuscated but
    // the structure of the data-ad-preview="message" / role="article" pattern
    // is fairly stable for public pages.
    const rawPosts = await page.evaluate(() => {
      const articles = Array.from(
        document.querySelectorAll('[role="article"]')
      );

      return articles.map((article) => {
        // Try to find the post text
        const textEl = article.querySelector('[data-ad-preview="message"]')
          || article.querySelector('[data-ad-comet-preview="message"]')
          || article.querySelector('div[dir="auto"]');
        const content = textEl ? textEl.innerText.trim() : '';

        // Try to find an image
        const img = article.querySelector('img[src*="fbcdn"]');
        const imageUrl = img ? img.src : null;

        // Try to find the permalink
        const linkEl = article.querySelector('a[href*="/posts/"]')
          || article.querySelector('a[href*="permalink"]')
          || article.querySelector('a[href*="story_fbid"]');
        const url = linkEl ? linkEl.href : window.location.href;

        // Use the URL as a stable post identifier
        const postId = url;

        // Try to find time element
        const timeEl = article.querySelector('abbr[data-utime]');
        const publishedAt = timeEl
          ? parseInt(timeEl.getAttribute('data-utime'), 10)
          : null;

        return { postId, content, url, imageUrl, publishedAt };
      }).filter(p => p.content || p.imageUrl);
    });

    posts.push(...rawPosts);
  } finally {
    await page.close();
  }

  return posts;
}

/**
 * Try to dismiss common blocking overlays on Facebook.
 * @param {import('puppeteer').Page} page
 */
async function _dismissDialogs(page) {
  // Cookie consent
  try {
    const cookieBtn = await page.$('[data-testid="cookie-policy-manage-dialog-accept-button"]')
      || await page.$('button[title="Allow all cookies"]');
    if (cookieBtn) await cookieBtn.click();
    await delay(500);
  } catch {
    // ignore
  }

  // Login nag overlay – close button
  try {
    const closeBtn = await page.$('[aria-label="Close"]');
    if (closeBtn) await closeBtn.click();
    await delay(500);
  } catch {
    // ignore
  }
}

module.exports = { scrapeFacebook };
