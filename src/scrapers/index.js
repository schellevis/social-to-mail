'use strict';

const { scrapeFacebook } = require('./facebook');
const { scrapeInstagram } = require('./instagram');
const { scrapeX } = require('./twitter');

/**
 * Dispatch to the correct platform scraper.
 *
 * @param {string} platform   'facebook' | 'instagram' | 'x'
 * @param {string} accountUrl
 * @returns {Promise<Array>}
 */
async function scrape(platform, accountUrl) {
  switch (platform) {
  case 'facebook':
    return scrapeFacebook(accountUrl);
  case 'instagram':
    return scrapeInstagram(accountUrl);
  case 'x':
    return scrapeX(accountUrl);
  default:
    throw new Error(`Unknown platform: ${platform}`);
  }
}

module.exports = { scrape };
