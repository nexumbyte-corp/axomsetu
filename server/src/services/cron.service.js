import { backupService } from './backup.service.js';
import { syncExpiredSubscriptions } from '../utils/subscriptionUtils.js';

let cronInterval = null;
let subscriptionSyncInterval = null;

/**
 * Initialize automated in-app background scheduler for daily database backups and subscription expiry.
 * Runs recurring backups every 24 hours and syncs expired subscriptions automatically inside the running Node process.
 */
export const initCronScheduler = () => {
  if (cronInterval) return;

  const TWENTY_FOUR_HOURS = 24 * 60 * 60 * 1000;
  const ONE_HOUR = 60 * 60 * 1000;

  console.log('[Cron Scheduler]: Automated daily database backup and subscription expiry scheduler initialized.');

  // Run subscription expiry sync immediately on boot
  syncExpiredSubscriptions().catch((err) => {
    console.error('[Cron Scheduler Error]: Initial subscription expiry sync failed:', err.message);
  });

  // Schedule recurring hourly subscription expiry checks
  subscriptionSyncInterval = setInterval(async () => {
    try {
      await syncExpiredSubscriptions();
    } catch (err) {
      console.error('[Cron Scheduler Error]: Scheduled subscription expiry sync failed:', err.message);
    }
  }, ONE_HOUR);

  // Schedule recurring 24-hour backup cycle
  cronInterval = setInterval(async () => {
    try {
      console.log('[Cron Scheduler]: Triggering scheduled automated daily backup...');
      const result = await backupService.runDatabaseBackup();
      console.log(`[Cron Scheduler]: Scheduled backup completed successfully (${result.sizeMb}). File: ${result.fileName}`);
    } catch (err) {
      console.error('[Cron Scheduler Error]: Scheduled daily backup failed:', err.message);
    }
  }, TWENTY_FOUR_HOURS);
};

export const stopCronScheduler = () => {
  if (cronInterval) {
    clearInterval(cronInterval);
    cronInterval = null;
  }
  if (subscriptionSyncInterval) {
    clearInterval(subscriptionSyncInterval);
    subscriptionSyncInterval = null;
  }
  console.log('[Cron Scheduler]: Scheduler stopped cleanly.');
};
