'use strict';

const { getBrowser, newPage, delay } = require('./browser');
const config = require('../config');

/**
 * Scrape public posts from an Instagram profile.
 *
 * Strategy: navigate to the profile page and extract posts from the grid.
 * Instagram requires no login for public profiles when accessed via a browser
 * with a realistic UA.
 *
 * @param {string} accountUrl  e.g. "https://www.instagram.com/nasa"
 * @returns {Promise<Array<{postId:string, content:string, url:string, imageUrl:string|null, publishedAt:number|null}>>}
 */
async function scrapeInstagram(accountUrl) {
  const browser = await getBrowser();
  const page = await newPage(browser);

  const posts = [];

  try {
    await page.goto(accountUrl, { waitUntil: 'networkidle2', timeout: 30000 });
    await delay(config.scrapeDelayMs);

    // Dismiss cookie consent if present
    try {
      const acceptBtn = await page.$('button._a9--._ap36._a9_1');
      if (acceptBtn) { await acceptBtn.click(); await delay(500); }
    } catch { /* ignore */ }

    // Instagram serves a JSON-in-HTML island that contains post data.
    // Try to parse it first; fall back to DOM extraction.
    const parsedPosts = await _extractFromSharedData(page, accountUrl);
    if (parsedPosts.length) {
      posts.push(...parsedPosts);
    } else {
      const domPosts = await _extractFromDom(page);
      posts.push(...domPosts);
    }
  } finally {
    await page.close();
  }

  return posts;
}

/**
 * Instagram embeds serialised post data in a <script> tag.
 * @param {import('puppeteer').Page} page
 * @param {string} accountUrl
 */
async function _extractFromSharedData(page, accountUrl) {
  try {
    const data = await page.evaluate(() => {
      const scripts = Array.from(document.querySelectorAll('script[type="application/json"]'));
      for (const s of scripts) {
        try {
          const json = JSON.parse(s.textContent);
          // Walk the JSON looking for media nodes
          const str = JSON.stringify(json);
          if (str.includes('edge_owner_to_timeline_media') || str.includes('xdt_api__v1__feed__user_timeline_graphql_connection')) {
            return json;
          }
        } catch { /* skip */ }
      }
      return null;
    });

    if (!data) return [];

    // Flatten all nodes from the JSON tree
    const jsonStr = JSON.stringify(data);
    const mediaMatch = jsonStr.match(/"edges":\s*(\[[\s\S]*?\])/);
    if (!mediaMatch) return [];

    const edges = JSON.parse(mediaMatch[1]);
    return edges.slice(0, 20).map(edge => {
      const node = edge.node || edge;
      const shortcode = node.shortcode || node.code || node.id || '';
      const url = shortcode
        ? `https://www.instagram.com/p/${shortcode}/`
        : accountUrl;
      const imageUrl = node.display_url || node.thumbnail_src || null;
      const content = node.edge_media_to_caption?.edges?.[0]?.node?.text
        || node.caption?.text
        || '';
      const publishedAt = node.taken_at_timestamp || node.taken_at || null;
      return { postId: shortcode || node.id || url, content, url, imageUrl, publishedAt };
    });
  } catch {
    return [];
  }
}

/**
 * DOM fallback – extract post links from the profile grid.
 * @param {import('puppeteer').Page} page
 * @param {string} accountUrl
 */
async function _extractFromDom(page) {
  return page.evaluate(() => {
    const links = Array.from(document.querySelectorAll('a[href*="/p/"]'));
    return links.slice(0, 20).map(a => {
      const url = a.href;
      const postId = url.match(/\/p\/([^/]+)/)?.[1] || url;
      const img = a.querySelector('img');
      const imageUrl = img ? img.src : null;
      const content = img ? (img.alt || '') : '';
      return { postId, content, url, imageUrl, publishedAt: null };
    });
  });
}

module.exports = { scrapeInstagram };
