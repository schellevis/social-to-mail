'use strict';

/**
 * Tests for the runner module.
 * Mocks out the scrapers and mailer so only the orchestration logic is tested.
 */

jest.mock('../src/scrapers', () => ({
  scrape: jest.fn(),
}));

jest.mock('../src/scrapers/browser', () => ({
  closeBrowser: jest.fn(),
}));

jest.mock('../src/mailer', () => ({
  sendImmediatePost: jest.fn(),
  sendDigest: jest.fn(),
}));

const { scrape } = require('../src/scrapers');
const { sendImmediatePost, sendDigest } = require('../src/mailer');
const db = require('../src/database');
const { scrapeAllFeeds, deliverImmediateNotifications, deliverDigests } = require('../src/runner');

// Suppress experimental SQLite warning
const originalEmit = process.emit.bind(process);
process.emit = function (name, data) {
  if (name === 'warning' && data && data.name === 'ExperimentalWarning' &&
      data.message && data.message.includes('SQLite')) return false;
  return originalEmit(name, data);
};

beforeEach(() => {
  db.closeDb();
  db.getDb(':memory:');
  jest.clearAllMocks();
});

afterEach(() => {
  db.closeDb();
});

describe('scrapeAllFeeds', () => {
  test('calls scrape for each registered feed', async () => {
    db.upsertFeed({ platform: 'x', accountUrl: 'https://x.com/nasa', accountName: 'NASA' });
    db.upsertFeed({ platform: 'instagram', accountUrl: 'https://instagram.com/nasa', accountName: 'NASA IG' });

    scrape.mockResolvedValue([]);

    const counts = await scrapeAllFeeds();
    expect(scrape).toHaveBeenCalledTimes(2);
    expect(counts.size).toBe(2);
  });

  test('counts new posts correctly', async () => {
    const feed = db.upsertFeed({ platform: 'x', accountUrl: 'https://x.com/nasa', accountName: 'NASA' });

    scrape.mockResolvedValue([
      { postId: '1', content: 'Post 1', url: 'https://x.com/nasa/status/1' },
      { postId: '2', content: 'Post 2', url: 'https://x.com/nasa/status/2' },
    ]);

    const counts = await scrapeAllFeeds();
    expect(counts.get(feed.id)).toBe(2);
  });

  test('does not count duplicate posts', async () => {
    const feed = db.upsertFeed({ platform: 'x', accountUrl: 'https://x.com/nasa', accountName: 'NASA' });

    scrape.mockResolvedValue([
      { postId: '1', content: 'Post 1', url: 'https://x.com/nasa/status/1' },
    ]);

    await scrapeAllFeeds();
    const counts = await scrapeAllFeeds(); // second run – same post
    expect(counts.get(feed.id)).toBe(0);
  });

  test('handles scrape errors gracefully', async () => {
    db.upsertFeed({ platform: 'x', accountUrl: 'https://x.com/error', accountName: 'Error' });
    scrape.mockRejectedValue(new Error('Network error'));

    const counts = await scrapeAllFeeds();
    expect(counts.size).toBe(1);
  });
});

describe('deliverImmediateNotifications', () => {
  test('sends email for each unsent post in immediate subscriptions', async () => {
    const feed = db.upsertFeed({ platform: 'x', accountUrl: 'https://x.com/nasa', accountName: 'NASA' });
    const subscriber = db.upsertSubscriber('alice@example.com');
    const sub = db.upsertSubscription({ subscriberId: subscriber.id, feedId: feed.id, deliveryType: 'immediate' });

    db.insertPost({ feedId: feed.id, postId: 'p1', content: 'Post 1', url: 'u1' });
    db.insertPost({ feedId: feed.id, postId: 'p2', content: 'Post 2', url: 'u2' });

    sendImmediatePost.mockResolvedValue();
    await deliverImmediateNotifications('mock-transport');

    expect(sendImmediatePost).toHaveBeenCalledTimes(2);
    // After delivery, unsent should be empty
    expect(db.getUnsentPosts(sub.id)).toHaveLength(0);
  });

  test('does not send for digest subscriptions', async () => {
    const feed = db.upsertFeed({ platform: 'x', accountUrl: 'https://x.com/nasa', accountName: 'NASA' });
    const subscriber = db.upsertSubscriber('bob@example.com');
    db.upsertSubscription({ subscriberId: subscriber.id, feedId: feed.id, deliveryType: 'digest' });

    db.insertPost({ feedId: feed.id, postId: 'p1', content: 'Post 1', url: 'u1' });

    sendImmediatePost.mockResolvedValue();
    await deliverImmediateNotifications('mock-transport');

    expect(sendImmediatePost).not.toHaveBeenCalled();
  });
});

describe('deliverDigests', () => {
  test('sends digest for due subscriptions with unsent posts', async () => {
    const feed = db.upsertFeed({ platform: 'x', accountUrl: 'https://x.com/nasa', accountName: 'NASA' });
    const subscriber = db.upsertSubscriber('charlie@example.com');
    const sub = db.upsertSubscription({ subscriberId: subscriber.id, feedId: feed.id, deliveryType: 'digest', digestFrequency: 'daily' });

    db.insertPost({ feedId: feed.id, postId: 'p1', content: 'Post 1', url: 'u1' });

    sendDigest.mockResolvedValue();
    await deliverDigests('mock-transport');

    expect(sendDigest).toHaveBeenCalledTimes(1);
    expect(db.getUnsentPosts(sub.id)).toHaveLength(0);
  });
});
