#!/usr/bin/env node
'use strict';

require('dotenv').config();
const yargs = require('yargs/yargs');
const { hideBin } = require('yargs/helpers');

const db = require('./database');
const { runAll, scrapeAllFeeds, deliverImmediateNotifications, deliverDigests } = require('./runner');

yargs(hideBin(process.argv))
  .scriptName('social-to-mail')
  .usage('$0 <command> [options]')

  // ── feeds ──────────────────────────────────────────────────────────────────
  .command(
    'feed:add',
    'Add a social media feed to follow',
    yargs => yargs
      .option('platform', {
        alias: 'p',
        choices: ['facebook', 'instagram', 'x'],
        demandOption: true,
        describe: 'Social media platform',
      })
      .option('url', {
        alias: 'u',
        type: 'string',
        demandOption: true,
        describe: 'Public profile URL (e.g. https://x.com/nasa)',
      })
      .option('name', {
        alias: 'n',
        type: 'string',
        demandOption: true,
        describe: 'Human-readable account name',
      }),
    ({ platform, url, name }) => {
      const feed = db.upsertFeed({ platform, accountUrl: url, accountName: name });
      console.log(`✓ Feed saved (id=${feed.id}): [${feed.platform}] ${feed.account_name}`);
    }
  )

  .command(
    'feed:list',
    'List all registered feeds',
    () => {},
    () => {
      const feeds = db.listFeeds();
      if (!feeds.length) { console.log('No feeds registered yet.'); return; }
      console.log('ID  Platform    Account name          URL');
      console.log('─'.repeat(72));
      for (const f of feeds) {
        console.log(`${String(f.id).padEnd(4)}${f.platform.padEnd(12)}${f.account_name.padEnd(22)}${f.account_url}`);
      }
    }
  )

  // ── subscribers ────────────────────────────────────────────────────────────
  .command(
    'subscriber:add',
    'Add an e-mail subscriber',
    yargs => yargs
      .option('email', {
        alias: 'e',
        type: 'string',
        demandOption: true,
        describe: 'E-mail address',
      }),
    ({ email }) => {
      const sub = db.upsertSubscriber(email);
      console.log(`✓ Subscriber saved (id=${sub.id}): ${sub.email}`);
    }
  )

  .command(
    'subscriber:list',
    'List all subscribers',
    () => {},
    () => {
      const subs = db.listSubscribers();
      if (!subs.length) { console.log('No subscribers yet.'); return; }
      console.log('ID  E-mail');
      console.log('─'.repeat(50));
      for (const s of subs) {
        console.log(`${String(s.id).padEnd(4)}${s.email}`);
      }
    }
  )

  // ── subscriptions ──────────────────────────────────────────────────────────
  .command(
    'subscription:add',
    'Subscribe an e-mail address to a feed',
    yargs => yargs
      .option('email', {
        alias: 'e',
        type: 'string',
        demandOption: true,
        describe: 'Subscriber e-mail address (will be created if needed)',
      })
      .option('feed-id', {
        alias: 'f',
        type: 'number',
        demandOption: true,
        describe: 'Feed ID (see feed:list)',
      })
      .option('delivery', {
        alias: 'd',
        choices: ['immediate', 'digest'],
        default: 'digest',
        describe: 'Delivery type',
      })
      .option('frequency', {
        alias: 'q',
        choices: ['hourly', 'daily', 'weekly'],
        default: 'daily',
        describe: 'Digest frequency (only relevant when delivery=digest)',
      }),
    ({ email, feedId, delivery, frequency }) => {
      const subscriber = db.upsertSubscriber(email);
      const feed = db.getFeedById(feedId);
      if (!feed) {
        console.error(`✗ No feed found with id=${feedId}. Run feed:list to see available feeds.`);
        process.exit(1);
      }
      const sub = db.upsertSubscription({
        subscriberId: subscriber.id,
        feedId: feed.id,
        deliveryType: delivery,
        digestFrequency: frequency,
      });
      console.log(
        `✓ Subscription saved (id=${sub.id}): ${email} → [${feed.platform}] ${feed.account_name} (${delivery}${delivery === 'digest' ? ', ' + frequency : ''})`
      );
    }
  )

  .command(
    'subscription:list',
    'List all subscriptions',
    () => {},
    () => {
      const subs = db.listSubscriptions();
      if (!subs.length) { console.log('No subscriptions yet.'); return; }
      console.log('ID  E-mail                        Feed                    Delivery   Frequency');
      console.log('─'.repeat(85));
      for (const s of subs) {
        const row = [
          String(s.id).padEnd(4),
          s.email.padEnd(30),
          `[${s.platform}] ${s.account_name}`.padEnd(24),
          s.delivery_type.padEnd(11),
          s.delivery_type === 'digest' ? s.digest_frequency : '—',
        ];
        console.log(row.join(''));
      }
    }
  )

  // ── run commands ───────────────────────────────────────────────────────────
  .command(
    'scrape',
    'Scrape all feeds now (no mail)',
    () => {},
    async () => {
      await scrapeAllFeeds();
      process.exit(0);
    }
  )

  .command(
    'send',
    'Send all due notifications / digests now (no scrape)',
    () => {},
    async () => {
      await deliverImmediateNotifications();
      await deliverDigests();
      process.exit(0);
    }
  )

  .command(
    'run',
    'Scrape all feeds and send all due notifications',
    () => {},
    async () => {
      await runAll();
      process.exit(0);
    }
  )

  .demandCommand(1, 'Please specify a command.')
  .strict()
  .help()
  .argv;
