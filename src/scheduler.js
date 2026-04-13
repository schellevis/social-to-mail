'use strict';

const cron = require('node-cron');
const { runAll } = require('./runner');

/**
 * Schedule map: determines how often the scrape+deliver cycle runs.
 *
 * If you have hourly digest subscribers the cycle must run at least once per
 * hour; once per day is enough for daily subscribers.  Run every 30 minutes to
 * be safe and let the digest logic decide what to actually send.
 *
 * Override via the CRON_SCHEDULE env var.
 */
const CRON_SCHEDULE = process.env.CRON_SCHEDULE || '*/30 * * * *';

let _task = null;

/**
 * Start the scheduler.
 * @param {object} [overrideTransport]  Injected transport for testing.
 */
function start(overrideTransport) {
  if (_task) return;

  if (!cron.validate(CRON_SCHEDULE)) {
    throw new Error(`Invalid CRON_SCHEDULE: ${CRON_SCHEDULE}`);
  }

  console.log(`[scheduler] Starting – cron: "${CRON_SCHEDULE}"`);

  _task = cron.schedule(CRON_SCHEDULE, async () => {
    console.log(`[scheduler] Tick at ${new Date().toISOString()}`);
    try {
      await runAll(overrideTransport);
    } catch (err) {
      console.error('[scheduler] Error during run:', err);
    }
  });
}

/** Stop the scheduler. */
function stop() {
  if (_task) {
    _task.stop();
    _task = null;
  }
}

module.exports = { start, stop };
