'use strict';

const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

let _db = null;

/**
 * Return the shared database connection, creating it (and the schema) on first
 * call.  The optional `dbPath` parameter makes it easy to inject an in-memory
 * database in tests.
 *
 * @param {string} [dbPath]
 * @returns {DatabaseSync}
 */
function getDb(dbPath) {
  if (_db) return _db;

  const filePath = dbPath || config.dbPath;
  _db = new DatabaseSync(filePath);

  // Suppress experimental-feature warning in test output
  _db.exec('PRAGMA journal_mode = WAL;');
  _db.exec('PRAGMA foreign_keys = ON;');

  _createSchema(_db);
  return _db;
}

/**
 * Close and forget the current connection.  Mainly used between tests.
 */
function closeDb() {
  if (_db) {
    _db.close();
    _db = null;
  }
}

/** @param {DatabaseSync} db */
function _createSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS feeds (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      platform    TEXT    NOT NULL CHECK(platform IN ('facebook','instagram','x')),
      account_url TEXT    NOT NULL,
      account_name TEXT   NOT NULL,
      last_checked INTEGER,              -- unix timestamp
      created_at  INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_feeds_url ON feeds(account_url);

    CREATE TABLE IF NOT EXISTS posts (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      feed_id      INTEGER NOT NULL REFERENCES feeds(id) ON DELETE CASCADE,
      post_id      TEXT    NOT NULL,     -- platform-native identifier
      content      TEXT,
      url          TEXT,
      image_url    TEXT,
      published_at INTEGER,              -- unix timestamp
      scraped_at   INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_feed_postid
      ON posts(feed_id, post_id);

    CREATE TABLE IF NOT EXISTS subscribers (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      email      TEXT    NOT NULL UNIQUE,
      created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      subscriber_id    INTEGER NOT NULL REFERENCES subscribers(id) ON DELETE CASCADE,
      feed_id          INTEGER NOT NULL REFERENCES feeds(id)       ON DELETE CASCADE,
      delivery_type    TEXT    NOT NULL DEFAULT 'digest'
                         CHECK(delivery_type IN ('immediate','digest')),
      digest_frequency TEXT    NOT NULL DEFAULT 'daily'
                         CHECK(digest_frequency IN ('hourly','daily','weekly')),
      last_sent        INTEGER,          -- unix timestamp
      created_at       INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      UNIQUE(subscriber_id, feed_id)
    );

    CREATE TABLE IF NOT EXISTS sent_posts (
      subscription_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
      post_id         INTEGER NOT NULL REFERENCES posts(id)         ON DELETE CASCADE,
      sent_at         INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      PRIMARY KEY (subscription_id, post_id)
    );
  `);
}

// ─── Feed helpers ────────────────────────────────────────────────────────────

/**
 * Add a new feed or return the existing one for the given URL.
 * @param {{ platform: string, accountUrl: string, accountName: string }} opts
 * @returns {{ id: number, platform: string, account_url: string, account_name: string }}
 */
function upsertFeed({ platform, accountUrl, accountName }) {
  const db = getDb();
  db.prepare(`
    INSERT INTO feeds (platform, account_url, account_name)
    VALUES (?, ?, ?)
    ON CONFLICT(account_url) DO UPDATE SET account_name = excluded.account_name
  `).run(platform, accountUrl, accountName);
  return db.prepare('SELECT * FROM feeds WHERE account_url = ?').get(accountUrl);
}

/**
 * @returns {Array}
 */
function listFeeds() {
  return getDb().prepare('SELECT * FROM feeds ORDER BY id').all();
}

/**
 * @param {number} id
 * @returns {object|undefined}
 */
function getFeedById(id) {
  return getDb().prepare('SELECT * FROM feeds WHERE id = ?').get(id);
}

/**
 * Update `last_checked` for a feed.
 * @param {number} feedId
 */
function touchFeed(feedId) {
  getDb().prepare(`
    UPDATE feeds SET last_checked = strftime('%s','now') WHERE id = ?
  `).run(feedId);
}

// ─── Post helpers ─────────────────────────────────────────────────────────────

/**
 * Insert a post if it does not already exist.  Returns the row id (existing or
 * newly created).
 * @param {{ feedId: number, postId: string, content: string, url: string,
 *           imageUrl?: string, publishedAt?: number }} opts
 * @returns {number|null} database row id, or null when already existed
 */
function insertPost({ feedId, postId, content, url, imageUrl, publishedAt }) {
  const db = getDb();
  const existing = db.prepare(
    'SELECT id FROM posts WHERE feed_id = ? AND post_id = ?'
  ).get(feedId, postId);
  if (existing) return null; // already known – not new

  const result = db.prepare(`
    INSERT INTO posts (feed_id, post_id, content, url, image_url, published_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(feedId, postId, content, url, imageUrl || null, publishedAt || null);
  return result.lastInsertRowid;
}

/**
 * Return unsent posts for a subscription.
 * @param {number} subscriptionId
 * @returns {Array}
 */
function getUnsentPosts(subscriptionId) {
  return getDb().prepare(`
    SELECT p.*
    FROM posts p
    JOIN subscriptions s ON s.feed_id = p.feed_id
    WHERE s.id = ?
      AND NOT EXISTS (
        SELECT 1 FROM sent_posts sp
        WHERE sp.subscription_id = s.id AND sp.post_id = p.id
      )
    ORDER BY p.published_at ASC, p.scraped_at ASC
  `).all(subscriptionId);
}

/**
 * Mark posts as sent for a subscription and update last_sent.
 * @param {number} subscriptionId
 * @param {number[]} postIds
 */
function markPostsSent(subscriptionId, postIds) {
  const db = getDb();
  db.exec('BEGIN');
  try {
    const insert = db.prepare(
      'INSERT OR IGNORE INTO sent_posts (subscription_id, post_id) VALUES (?, ?)'
    );
    for (const pid of postIds) {
      insert.run(subscriptionId, pid);
    }
    db.prepare(
      'UPDATE subscriptions SET last_sent = strftime(\'%s\',\'now\') WHERE id = ?'
    ).run(subscriptionId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// ─── Subscriber helpers ───────────────────────────────────────────────────────

/**
 * @param {string} email
 * @returns {{ id: number, email: string }}
 */
function upsertSubscriber(email) {
  const db = getDb();
  db.prepare(`
    INSERT INTO subscribers (email) VALUES (?)
    ON CONFLICT(email) DO NOTHING
  `).run(email);
  return db.prepare('SELECT * FROM subscribers WHERE email = ?').get(email);
}

/**
 * @returns {Array}
 */
function listSubscribers() {
  return getDb().prepare('SELECT * FROM subscribers ORDER BY id').all();
}

// ─── Subscription helpers ─────────────────────────────────────────────────────

/**
 * Create or update a subscription.
 * @param {{ subscriberId: number, feedId: number, deliveryType?: string,
 *           digestFrequency?: string }} opts
 * @returns {object}
 */
function upsertSubscription({ subscriberId, feedId, deliveryType = 'digest', digestFrequency = 'daily' }) {
  const db = getDb();
  db.prepare(`
    INSERT INTO subscriptions (subscriber_id, feed_id, delivery_type, digest_frequency)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(subscriber_id, feed_id) DO UPDATE SET
      delivery_type    = excluded.delivery_type,
      digest_frequency = excluded.digest_frequency
  `).run(subscriberId, feedId, deliveryType, digestFrequency);
  return db.prepare(`
    SELECT * FROM subscriptions
    WHERE subscriber_id = ? AND feed_id = ?
  `).get(subscriberId, feedId);
}

/**
 * List all subscriptions with joined subscriber email and feed info.
 * @returns {Array}
 */
function listSubscriptions() {
  return getDb().prepare(`
    SELECT
      sub.id,
      sub.delivery_type,
      sub.digest_frequency,
      sub.last_sent,
      sr.email,
      f.platform,
      f.account_name,
      f.account_url,
      sub.feed_id,
      sub.subscriber_id
    FROM subscriptions sub
    JOIN subscribers sr ON sr.id = sub.subscriber_id
    JOIN feeds f         ON f.id  = sub.feed_id
    ORDER BY sub.id
  `).all();
}

/**
 * Return subscriptions that are due for a digest delivery.
 * @returns {Array}
 */
function getDueDigestSubscriptions() {
  const now = Math.floor(Date.now() / 1000);
  return getDb().prepare(`
    SELECT
      sub.*,
      sr.email,
      f.platform,
      f.account_name,
      f.account_url
    FROM subscriptions sub
    JOIN subscribers sr ON sr.id = sub.subscriber_id
    JOIN feeds f         ON f.id  = sub.feed_id
    WHERE sub.delivery_type = 'digest'
      AND (
        sub.last_sent IS NULL
        OR (sub.digest_frequency = 'hourly'  AND sub.last_sent < ? - 3600)
        OR (sub.digest_frequency = 'daily'   AND sub.last_sent < ? - 86400)
        OR (sub.digest_frequency = 'weekly'  AND sub.last_sent < ? - 604800)
      )
  `).all(now, now, now);
}

module.exports = {
  getDb,
  closeDb,
  upsertFeed,
  listFeeds,
  getFeedById,
  touchFeed,
  insertPost,
  getUnsentPosts,
  markPostsSent,
  upsertSubscriber,
  listSubscribers,
  upsertSubscription,
  listSubscriptions,
  getDueDigestSubscriptions,
};
