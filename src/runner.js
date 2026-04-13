'use strict';

const {
  listFeeds,
  touchFeed,
  insertPost,
  getFeedById,
  listSubscriptions,
  getUnsentPosts,
  markPostsSent,
  getDueDigestSubscriptions,
} = require('./database');
const { scrape } = require('./scrapers');
const { closeBrowser } = require('./scrapers/browser');
const { sendImmediatePost, sendDigest } = require('./mailer');

/**
 * Scrape all registered feeds and store new posts.
 * Returns a map of feedId → number of new posts found.
 *
 * @returns {Promise<Map<number,number>>}
 */
async function scrapeAllFeeds() {
  const feeds = listFeeds();
  const newPostCounts = new Map();

  for (const feed of feeds) {
    try {
      console.log(`[scrape] ${feed.platform} ${feed.account_name} …`);
      const rawPosts = await scrape(feed.platform, feed.account_url);
      let count = 0;
      for (const rp of rawPosts) {
        const rowId = insertPost({
          feedId:      feed.id,
          postId:      rp.postId,
          content:     rp.content,
          url:         rp.url,
          imageUrl:    rp.imageUrl,
          publishedAt: rp.publishedAt,
        });
        if (rowId !== null) count++;
      }
      touchFeed(feed.id);
      newPostCounts.set(feed.id, count);
      console.log(`[scrape] ✓ ${count} new post(s) from ${feed.account_name}`);
    } catch (err) {
      console.error(`[scrape] ✗ ${feed.account_name}: ${err.message}`);
      newPostCounts.set(feed.id, 0);
    }
  }

  await closeBrowser();
  return newPostCounts;
}

/**
 * Deliver immediate-mode notifications for all new posts.
 *
 * For every subscription with delivery_type = 'immediate', find unsent posts
 * and send one email per post.
 *
 * @param {object} [overrideTransport]  Injected transport for testing.
 */
async function deliverImmediateNotifications(overrideTransport) {
  const subscriptions = listSubscriptions();
  const immediate = subscriptions.filter(s => s.delivery_type === 'immediate');

  for (const sub of immediate) {
    const feed = getFeedById(sub.feed_id);
    const unsent = getUnsentPosts(sub.id);

    for (const post of unsent) {
      try {
        await sendImmediatePost({ to: sub.email, post, feed }, overrideTransport);
        markPostsSent(sub.id, [post.id]);
        console.log(`[mail] immediate → ${sub.email} (${feed.account_name})`);
      } catch (err) {
        console.error(`[mail] ✗ ${sub.email}: ${err.message}`);
      }
    }
  }
}

/**
 * Send digest emails for all due digest subscriptions.
 *
 * @param {object} [overrideTransport]
 */
async function deliverDigests(overrideTransport) {
  const due = getDueDigestSubscriptions();

  for (const sub of due) {
    const feed = getFeedById(sub.feed_id);
    const unsent = getUnsentPosts(sub.id);

    if (!unsent.length) {
      // Nothing new – still update last_sent to avoid checking again too soon
      markPostsSent(sub.id, []);
      continue;
    }

    try {
      await sendDigest(
        { to: sub.email, posts: unsent, feed, frequency: sub.digest_frequency },
        overrideTransport
      );
      markPostsSent(sub.id, unsent.map(p => p.id));
      console.log(`[mail] digest → ${sub.email} (${unsent.length} posts, ${feed.account_name})`);
    } catch (err) {
      console.error(`[mail] ✗ digest ${sub.email}: ${err.message}`);
    }
  }
}

/**
 * Full run: scrape + deliver.
 * @param {object} [overrideTransport]
 */
async function runAll(overrideTransport) {
  console.log('[run] Scraping feeds …');
  await scrapeAllFeeds();
  console.log('[run] Delivering immediate notifications …');
  await deliverImmediateNotifications(overrideTransport);
  console.log('[run] Delivering digest emails …');
  await deliverDigests(overrideTransport);
  console.log('[run] Done.');
}

module.exports = {
  scrapeAllFeeds,
  deliverImmediateNotifications,
  deliverDigests,
  runAll,
};
