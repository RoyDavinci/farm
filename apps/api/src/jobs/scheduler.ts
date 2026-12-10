import { applyLocationRetention } from '../services/location-retention.service.js';
import { releaseExpiredOffers } from '../services/offer-timeouts.service.js';
import { expireVouchers } from '../services/vouchers.service.js';
import { expireOffers } from '../services/offers.service.js';
import { deliverPartnerWebhooks } from '../services/partner.service.js';
import { expireVoiceCalls } from '../services/voice.service.js';
import { discoveryMaintenance } from '../services/discovery-operations.service.js';
import { stockFreshnessReminders } from '../services/catalogue-policy.service.js';
import { recoverStatusBoosts } from '../services/status-boost.service.js';
import { expireLocalStatuses } from '../services/local-status.service.js';
import { expireShoppingRequests } from '../services/shopping.service.js';
import { plannerReminders } from '../services/planner-wizard.service.js';
import { riskSweep } from '../services/risk.service.js';
import { refreshFulfilment } from '../services/catalogue-products.service.js';
import { dealsSweep } from '../services/deals.service.js';
import { expireGroupBuys } from '../services/group-buy.service.js';
import type { Config } from '../config/index.js';
import type { Database } from '../database/client.js';
import { logger } from '../lib/logger.js';
import { expireReservations } from '../services/booking.service.js';
import { deliverNotifications } from '../services/communications.service.js';
import { recoverFunding } from '../services/funding-recovery.service.js';
import { recoverPayouts } from '../services/payouts.service.js';
import { runCardRefunds } from '../services/card-refunds.service.js';
import { payReminders } from '../services/pay-reminders.service.js';
import { chatMediaCleanup } from '../services/chat-media.service.js';
import { requestReminders } from '../services/deals.service.js';
import { reorderReminders, weeklyShopReports } from '../services/regulars.service.js';
import { shoppingListReminders } from '../services/shopping-lists.service.js';
import { deliverPush } from '../services/push.service.js';
import { expireInspections, releaseReserves } from '../services/protection.service.js';
interface Job {
  name: string;
  every: number;
  run: () => Promise<unknown>;
}

/**
 * Background jobs: reservation expiry, email and push delivery, and auth cleanup.
 * Runs inside the API by default, or alone via `npm run worker` (set RUN_WORKERS=false on the API).
 * Every job is safe to run in several processes at once: work is claimed with row locks.
 */
export function startWorkers(db: Database, c: Config) {
  const jobs: Job[] = [
    { name: 'voice-expiry', every: 60000, run: () => expireVoiceCalls(db) },
    { name: 'discovery-maintenance', every: 60000, run: () => discoveryMaintenance(db) },
    { name: 'stock-freshness', every: 3600000, run: () => stockFreshnessReminders(db) },
    { name: 'planner-reminders', every: 3600000, run: () => plannerReminders(db) },
    { name: 'market-list-reminders', every: 900000, run: () => shoppingListReminders(db) },
    { name: 'pay-reminders', every: 300000, run: () => payReminders(db) },
    { name: 'reorder-reminders', every: 3600000, run: () => reorderReminders(db) },
    { name: 'request-reminders', every: 3600000, run: () => requestReminders(db) },
    { name: 'chat-media-cleanup', every: 6 * 3600000, run: () => chatMediaCleanup(db, c) },
    { name: 'weekly-shop-reports', every: 1800000, run: () => weeklyShopReports(db) },
    { name: 'risk-sweep', every: 3600000, run: () => riskSweep(db) },
    { name: 'seller-fulfilment', every: 3600000, run: () => refreshFulfilment(db) },
    { name: 'deals', every: 600000, run: () => dealsSweep(db) },
    { name: 'group-buy-expiry', every: 300000, run: () => expireGroupBuys(db) },
    { name: 'status-boost-recovery', every: 60000, run: () => recoverStatusBoosts(db) },
    { name: 'local-status-expiry', every: 60000, run: () => expireLocalStatuses(db) },
    { name: 'shopping-expiry', every: 60000, run: () => expireShoppingRequests(db) },
    { name: 'voucher-expiry', every: 3600000, run: () => expireVouchers(db) },
    { name: 'offer-expiry', every: 600000, run: () => expireOffers(db) },
    // Payment Protection: end buyers' checks that ran out (and remind at 1 minute), pay out reserves.
    { name: 'inspection-expiry', every: 15000, run: () => expireInspections(db) },
    { name: 'reserve-release', every: 3600000, run: () => releaseReserves(db) },
    { name: 'rider-offer-timeouts', every: 15000, run: () => releaseExpiredOffers(db) },
    { name: 'location-retention', every: 3600000, run: () => applyLocationRetention(db) },
    { name: 'reservation-expiry', every: 30000, run: () => expireReservations(db) },
    { name: 'email', every: 5000, run: () => deliverNotifications(db, c) },
    { name: 'push', every: 5000, run: () => deliverPush(db, c) },
    { name: 'payout-recovery', every: 60000, run: () => recoverPayouts(db, c) },
    { name: 'card-refunds', every: 60000, run: () => runCardRefunds(db, c) },
    { name: 'partner-webhooks', every: 15000, run: () => deliverPartnerWebhooks(db) },
    { name: 'funding-recovery', every: 60000, run: () => recoverFunding(db, c) },
    {
      name: 'auth-cleanup',
      every: 3600000,
      run: () =>
        db.transaction(async (q) => {
          await q.query("DELETE FROM otp_challenges WHERE expires_at<now()-interval '1 day'");
          await q.query('DELETE FROM consumed_refresh_tokens WHERE expires_at<now()');
          await q.query('DELETE FROM sessions WHERE refresh_expires_at<now()');
        }),
    },
  ];
  const timers = jobs.map((job) => {
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      const started = Date.now();
      try {
        await job.run();
        await db.prisma.workerHeartbeat.upsert({
          where: { name: job.name },
          create: { name: job.name, beat_at: new Date() },
          update: { beat_at: new Date(), last_error: null },
        });
        logger.debug('job completed', { job: job.name, ms: Date.now() - started });
      } catch (err) {
        logger.error('job failed', { job: job.name, err });
        const last_error = String((err as Error)?.message || err).slice(0, 300);
        await db.prisma.workerHeartbeat
          .upsert({
            where: { name: job.name },
            create: { name: job.name, beat_at: new Date(), last_error },
            update: { last_error },
          })
          .catch(() => {});
      } finally {
        running = false;
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), job.every);
    timer.unref();
    return timer;
  });
  return () => timers.forEach(clearInterval);
}
