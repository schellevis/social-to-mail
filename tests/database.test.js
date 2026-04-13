'use strict';

/**
 * Tests for the database layer.
 * Uses an in-memory SQLite database so no files are created on disk.
 */

const { closeDb, getDb,
  upsertFeed, listFeeds, getFeedById, touchFeed,
  insertPost, getUnsentPosts, markPostsSent,
  upsertSubscriber, listSubscribers,
  upsertSubscription, listSubscriptions, getDueDigestSubscriptions,
} = require('../src/database');

// Suppress the experimental SQLite warning in test output
const originalEmit = process.emit.bind(process);
process.emit = function (name, data) {
  if (name === 'warning' && data && data.name === 'ExperimentalWarning' &&
      data.message && data.message.includes('SQLite')) return false;
  return originalEmit(name, data);
};

beforeEach(() => {
  closeDb();
  // Redirect to in-memory database
  getDb(':memory:');
});

afterEach(() => {
  closeDb();
});

// ─── Feed tests ───────────────────────────────────────────────────────────────

describe('upsertFeed', () => {
  test('inserts a new feed and returns it', () => {
    const feed = upsertFeed({
      platform: 'x',
      accountUrl: 'https://x.com/nasa',
      accountName: 'NASA',
    });
    expect(feed.id).toBeGreaterThan(0);
    expect(feed.platform).toBe('x');
    expect(feed.account_name).toBe('NASA');
  });

  test('does not duplicate on same URL', () => {
    upsertFeed({ platform: 'x', accountUrl: 'https://x.com/nasa', accountName: 'NASA' });
    upsertFeed({ platform: 'x', accountUrl: 'https://x.com/nasa', accountName: 'NASA Updated' });
    const feeds = listFeeds();
    expect(feeds).toHaveLength(1);
    expect(feeds[0].account_name).toBe('NASA Updated');
  });

  test('listFeeds returns all feeds', () => {
    upsertFeed({ platform: 'facebook', accountUrl: 'https://facebook.com/nasa', accountName: 'NASA FB' });
    upsertFeed({ platform: 'instagram', accountUrl: 'https://instagram.com/nasa', accountName: 'NASA IG' });
    expect(listFeeds()).toHaveLength(2);
  });

  test('getFeedById returns correct feed', () => {
    const inserted = upsertFeed({ platform: 'x', accountUrl: 'https://x.com/nasa', accountName: 'NASA' });
    const fetched = getFeedById(inserted.id);
    expect(fetched.account_url).toBe('https://x.com/nasa');
  });

  test('getFeedById returns undefined for unknown id', () => {
    expect(getFeedById(9999)).toBeUndefined();
  });

  test('touchFeed updates last_checked', () => {
    const feed = upsertFeed({ platform: 'x', accountUrl: 'https://x.com/nasa', accountName: 'NASA' });
    expect(getFeedById(feed.id).last_checked).toBeNull();
    touchFeed(feed.id);
    expect(getFeedById(feed.id).last_checked).toBeGreaterThan(0);
  });
});

// ─── Post tests ───────────────────────────────────────────────────────────────

describe('insertPost', () => {
  let feedId;
  beforeEach(() => {
    const feed = upsertFeed({ platform: 'x', accountUrl: 'https://x.com/test', accountName: 'Test' });
    feedId = feed.id;
  });

  test('inserts a new post and returns its row id', () => {
    const rowId = insertPost({
      feedId,
      postId: 'post-1',
      content: 'Hello world',
      url: 'https://x.com/test/status/1',
    });
    expect(rowId).toBeGreaterThan(0);
  });

  test('returns null for duplicate post', () => {
    insertPost({ feedId, postId: 'post-1', content: 'Hello', url: 'https://x.com/test/status/1' });
    const dup = insertPost({ feedId, postId: 'post-1', content: 'Hello again', url: 'https://x.com/test/status/1' });
    expect(dup).toBeNull();
  });
});

// ─── Subscriber tests ─────────────────────────────────────────────────────────

describe('upsertSubscriber', () => {
  test('creates subscriber', () => {
    const sub = upsertSubscriber('alice@example.com');
    expect(sub.id).toBeGreaterThan(0);
    expect(sub.email).toBe('alice@example.com');
  });

  test('returns same subscriber on second call', () => {
    const a = upsertSubscriber('alice@example.com');
    const b = upsertSubscriber('alice@example.com');
    expect(a.id).toBe(b.id);
  });

  test('listSubscribers returns all', () => {
    upsertSubscriber('alice@example.com');
    upsertSubscriber('bob@example.com');
    expect(listSubscribers()).toHaveLength(2);
  });
});

// ─── Subscription tests ───────────────────────────────────────────────────────

describe('upsertSubscription', () => {
  let feedId, subscriberId;
  beforeEach(() => {
    const feed = upsertFeed({ platform: 'x', accountUrl: 'https://x.com/test', accountName: 'Test' });
    feedId = feed.id;
    const sub = upsertSubscriber('alice@example.com');
    subscriberId = sub.id;
  });

  test('creates subscription with defaults', () => {
    const s = upsertSubscription({ subscriberId, feedId });
    expect(s.delivery_type).toBe('digest');
    expect(s.digest_frequency).toBe('daily');
  });

  test('updates existing subscription', () => {
    upsertSubscription({ subscriberId, feedId });
    const updated = upsertSubscription({ subscriberId, feedId, deliveryType: 'immediate', digestFrequency: 'weekly' });
    expect(updated.delivery_type).toBe('immediate');
  });

  test('listSubscriptions returns joined data', () => {
    upsertSubscription({ subscriberId, feedId });
    const list = listSubscriptions();
    expect(list).toHaveLength(1);
    expect(list[0].email).toBe('alice@example.com');
    expect(list[0].platform).toBe('x');
  });
});

// ─── Unsent post / digest scheduling tests ───────────────────────────────────

describe('getUnsentPosts / markPostsSent', () => {
  let feedId, subId;
  beforeEach(() => {
    const feed = upsertFeed({ platform: 'x', accountUrl: 'https://x.com/test', accountName: 'Test' });
    feedId = feed.id;
    const subscriber = upsertSubscriber('bob@example.com');
    const sub = upsertSubscription({ subscriberId: subscriber.id, feedId });
    subId = sub.id;
  });

  test('returns new posts as unsent', () => {
    insertPost({ feedId, postId: 'p1', content: 'Post 1', url: 'https://x.com/p/1' });
    insertPost({ feedId, postId: 'p2', content: 'Post 2', url: 'https://x.com/p/2' });
    const unsent = getUnsentPosts(subId);
    expect(unsent).toHaveLength(2);
  });

  test('marks posts sent and removes from unsent', () => {
    insertPost({ feedId, postId: 'p1', content: 'Post 1', url: 'https://x.com/p/1' });
    const unsent = getUnsentPosts(subId);
    markPostsSent(subId, [unsent[0].id]);
    expect(getUnsentPosts(subId)).toHaveLength(0);
  });

  test('getDueDigestSubscriptions returns subscription with null last_sent', () => {
    const due = getDueDigestSubscriptions();
    expect(due.length).toBeGreaterThan(0);
  });

  test('getDueDigestSubscriptions excludes recently-sent subscription', () => {
    // Manually set last_sent to now
    getDb().prepare('UPDATE subscriptions SET last_sent = strftime(\'%s\',\'now\') WHERE id = ?').run(subId);
    const due = getDueDigestSubscriptions();
    const found = due.find(d => d.id === subId);
    expect(found).toBeUndefined();
  });
});
