'use strict';

const { getBrowser, newPage, delay } = require('./browser');
const config = require('../config');

/**
 * Scrape public posts from an X (Twitter) profile.
 *
 * Strategy: navigate to the profile timeline and extract tweet cards.
 * X increasingly requires login; this scraper targets the public /with_replies
 * timeline but will return whatever is visible without authentication.
 *
 * @param {string} accountUrl  e.g. "https://x.com/nasa" or "https://twitter.com/nasa"
 * @returns {Promise<Array<{postId:string, content:string, url:string, imageUrl:string|null, publishedAt:number|null}>>}
 */
async function scrapeX(accountUrl) {
  // Normalise to x.com
  const normUrl = accountUrl.replace('twitter.com', 'x.com');

  const browser = await getBrowser();
  const page = await newPage(browser);

  const posts = [];

  try {
    await page.goto(normUrl, { waitUntil: 'networkidle2', timeout: 30000 });
    await delay(config.scrapeDelayMs);

    // Scroll to trigger lazy-load
    await page.evaluate(() => window.scrollBy(0, window.innerHeight));
    await delay(1500);

    const rawPosts = await page.evaluate(() => {
      // Each tweet is inside an <article> element
      const articles = Array.from(document.querySelectorAll('article[data-testid="tweet"]'));

      return articles.map(article => {
        // Tweet text
        const textEl = article.querySelector('[data-testid="tweetText"]');
        const content = textEl ? textEl.innerText.trim() : '';

        // Permalink – the timestamp link
        const timeEl = article.querySelector('time');
        const linkEl = timeEl ? timeEl.closest('a') : null;
        const url = linkEl ? linkEl.href : window.location.href;

        // Post id from URL  /status/<id>
        const postId = url.match(/status\/(\d+)/)?.[1] || url;

        // Image
        const img = article.querySelector('img[src*="pbs.twimg.com/media"]');
        const imageUrl = img ? img.src : null;

        // Published timestamp from <time datetime="…">
        const publishedAt = timeEl
          ? Math.floor(new Date(timeEl.getAttribute('datetime')).getTime() / 1000)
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

module.exports = { scrapeX };
