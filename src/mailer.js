'use strict';

const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const Handlebars = require('handlebars');
const config = require('./config');

// ─── Template compilation ────────────────────────────────────────────────────

const TEMPLATES_DIR = path.join(__dirname, 'templates');

function _loadTemplate(name) {
  const src = fs.readFileSync(path.join(TEMPLATES_DIR, `${name}.hbs`), 'utf8');
  return Handlebars.compile(src);
}

const _templates = {};
function getTemplate(name) {
  if (!_templates[name]) _templates[name] = _loadTemplate(name);
  return _templates[name];
}

// ─── Transport ───────────────────────────────────────────────────────────────

let _transport = null;

/**
 * Return a cached nodemailer transport, or allow injection for testing.
 * @param {object} [overrideTransport]
 */
function getTransport(overrideTransport) {
  if (overrideTransport) {
    _transport = overrideTransport;
    return _transport;
  }
  if (_transport) return _transport;

  const { host, port, secure, user, pass } = config.smtp;
  _transport = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: user ? { user, pass } : undefined,
  });

  return _transport;
}

/** Reset cached transport (for tests). */
function resetTransport() {
  _transport = null;
}

// ─── Send helpers ─────────────────────────────────────────────────────────────

/**
 * Send an "immediate" single-post notification.
 *
 * @param {{ to: string, post: object, feed: object }} opts
 * @param {object} [overrideTransport]
 */
async function sendImmediatePost({ to, post, feed }, overrideTransport) {
  const html = getTemplate('immediate')({
    platform:    feed.platform,
    accountName: feed.account_name,
    content:     post.content,
    url:         post.url,
    imageUrl:    post.image_url,
  });

  await getTransport(overrideTransport).sendMail({
    from:    config.smtp.from,
    to,
    subject: `New post from ${feed.account_name} on ${feed.platform}`,
    html,
  });
}

/**
 * Send a digest email with multiple posts.
 *
 * @param {{ to: string, posts: Array, feed: object, frequency: string }} opts
 * @param {object} [overrideTransport]
 */
async function sendDigest({ to, posts, feed, frequency }, overrideTransport) {
  if (!posts.length) return;

  const digestDate = new Date().toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  });

  const templatePosts = posts.map(p => ({
    platform:    feed.platform,
    accountName: feed.account_name,
    content:     p.content,
    url:         p.url,
    imageUrl:    p.image_url,
  }));

  const html = getTemplate('digest')({
    digestTitle:  `${feed.account_name} digest`,
    postCount:    posts.length,
    moreThanOne:  posts.length > 1,
    digestDate,
    posts:        templatePosts,
  });

  await getTransport(overrideTransport).sendMail({
    from:    config.smtp.from,
    to,
    subject: `[${frequency}] ${feed.account_name} digest (${posts.length} new post${posts.length > 1 ? 's' : ''})`,
    html,
  });
}

module.exports = { sendImmediatePost, sendDigest, getTransport, resetTransport };
