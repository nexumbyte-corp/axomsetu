import { prisma } from '../config/prisma.js';
import { memoryCache } from './cache.js';
import { getISTDate, getISTDayBounds, getISTDateString } from './dateUtils.js';

/**
 * Safely parses any date string, Date object, or timestamp into a valid Date object.
 * Handles DD-MM-YYYY, DD/MM/YYYY, YYYY-MM-DD, ISO timestamps, and Unix timestamps.
 * @param {Date|string|number} dateVal
 * @returns {Date|null}
 */
export const parseSubscriptionDate = (dateVal) => {
  if (!dateVal) return null;
  if (dateVal instanceof Date) {
    return isNaN(dateVal.getTime()) ? null : dateVal;
  }
  if (typeof dateVal === 'number') {
    const d = new Date(dateVal);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof dateVal === 'string') {
    const trimmed = dateVal.trim();
    if (!trimmed) return null;

    // DD-MM-YYYY or DD/MM/YYYY (with optional time)
    const ddmmyyyy = trimmed.match(/^(\d{2})[-/](\d{2})[-/](\d{4})(?:[ T](\d{2}):(\d{2}):(\d{2}))?/);
    if (ddmmyyyy) {
      const [, day, month, year, h = '00', m = '00', s = '00'] = ddmmyyyy;
      const d = new Date(`${year}-${month}-${day}T${h}:${m}:${s}+05:30`);
      return isNaN(d.getTime()) ? null : d;
    }

    // YYYY-MM-DD or YYYY/MM/DD (with optional time)
    const yyyymmdd = trimmed.match(/^(\d{4})[-/](\d{2})[-/](\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2}))?/);
    if (yyyymmdd) {
      const [, year, month, day, h = '00', m = '00', s = '00'] = yyyymmdd;
      const d = new Date(`${year}-${month}-${day}T${h}:${m}:${s}+05:30`);
      return isNaN(d.getTime()) ? null : d;
    }

    const standardParsed = new Date(trimmed);
    if (!isNaN(standardParsed.getTime())) return standardParsed;
  }

  return null;
};

/**
 * Returns formatted YYYY-MM-DD string in IST timezone for any date input.
 * @param {Date|string|number} dateVal
 * @returns {string|null}
 */
export const getSubscriptionDateStringIST = (dateVal) => {
  if (!dateVal) return null;
  if (typeof dateVal === 'string') {
    const trimmed = dateVal.trim();
    // DD-MM-YYYY -> YYYY-MM-DD
    const ddmmyyyy = trimmed.match(/^(\d{2})[-/](\d{2})[-/](\d{4})/);
    if (ddmmyyyy) {
      const [, day, month, year] = ddmmyyyy;
      return `${year}-${month}-${day}`;
    }
    // YYYY-MM-DD
    const yyyymmdd = trimmed.match(/^(\d{4})[-/](\d{2})[-/](\d{2})/);
    if (yyyymmdd) {
      const [, year, month, day] = yyyymmdd;
      return `${year}-${month}-${day}`;
    }
  }

  const parsed = parseSubscriptionDate(dateVal);
  if (!parsed) return null;
  return getISTDateString(parsed);
};

/**
 * Formats any date input into Indian standard DD-MM-YYYY format for consistent display.
 * @param {Date|string|number} dateVal
 * @param {string} [fallback='—']
 * @returns {string}
 */
export const formatSubscriptionDateDDMMYYYY = (dateVal, fallback = '—') => {
  const istStr = getSubscriptionDateStringIST(dateVal);
  if (!istStr) return fallback;
  const [y, m, d] = istStr.split('-');
  return `${d}-${m}-${y}`;
};

/**
 * Checks whether a subscription expiry date has passed relative to currentDate.
 * 
 * Business Rules:
 * 1. If currentDate > expiryDate (calendar day in IST): EXPIRED (returns true).
 * 2. If expiryDate is today (currentDate === expiryDate): ACTIVE until end of day (returns false).
 * 3. If expiryDate is in the future (currentDate < expiryDate): ACTIVE (returns false).
 * 4. If no endDate (lifetime / unrestricted): ACTIVE (returns false).
 * 
 * @param {Date|string|number} endDate - Subscription expiry date
 * @param {Date|string|number} [currentDate] - Date to compare against (defaults to now)
 * @returns {boolean} True if strictly expired, false if currently active
 */
export const isSubscriptionExpired = (endDate, currentDate = new Date()) => {
  if (!endDate) return false;

  const expiryStr = getSubscriptionDateStringIST(endDate);
  const currentStr = getSubscriptionDateStringIST(currentDate);

  if (!expiryStr || !currentStr) return false;

  // Strict calendar day comparison in IST:
  // If current date is strictly after expiry date: expired!
  return currentStr > expiryStr;
};

/**
 * Resolves effective subscription status:
 * If suspended or cancelled, preserves that status.
 * If expired according to expiry rules, returns 'EXPIRED'.
 * Otherwise returns current status (or 'ACTIVE').
 * 
 * @param {string} currentStatus
 * @param {Date|string|number} endDate
 * @param {Date|string|number} [currentDate]
 * @returns {'ACTIVE'|'EXPIRED'|'SUSPENDED'|'CANCELLED'}
 */
export const getEffectiveSubscriptionStatus = (currentStatus, endDate, currentDate = new Date()) => {
  if (currentStatus === 'SUSPENDED' || currentStatus === 'CANCELLED') {
    return currentStatus;
  }
  if (isSubscriptionExpired(endDate, currentDate)) {
    return 'EXPIRED';
  }
  return currentStatus || 'ACTIVE';
};

/**
 * Centralized fixed-day subscription end date calculator.
 * Rules:
 * - 1 Month = strictly 30 days (N months = N * 30 days)
 * - 1 Year = strictly 365 days (N years = N * 365 days)
 * - 1 Day = strictly 1 day (N days = N * 1 days)
 * 
 * @param {Date|string} startDate - Subscription start date
 * @param {string} durationUnit - 'MONTH' | 'YEAR' | 'DAY'
 * @param {number} durationValue - Duration multiplier
 * @returns {Date} Calculated end date
 */
export const calculateSubscriptionEndDate = (startDate, durationUnit = 'MONTH', durationValue = 1) => {
  const start = startDate ? new Date(startDate) : new Date();
  const end = new Date(start.getTime());
  const val = Math.max(1, parseInt(durationValue, 10) || 1);
  const unitUpper = String(durationUnit || 'MONTH').toUpperCase();

  let daysToAdd = val * 30; // Default: 1 month = 30 days

  if (unitUpper === 'YEAR') {
    daysToAdd = val * 365;
  } else if (unitUpper === 'DAY') {
    daysToAdd = val;
  } else if (unitUpper === 'MONTH') {
    daysToAdd = val * 30;
  }

  end.setDate(end.getDate() + daysToAdd);
  return end;
};

/**
 * Calculate remaining days for a subscription until its end date.
 * If expired, returns 0.
 * If expiring today, returns 0 (expires at end of day).
 * 
 * @param {Date|string|number} endDate
 * @param {Date|string|number} [currentDate]
 * @returns {number}
 */
export const calculateRemainingSubscriptionDays = (endDate, currentDate = new Date()) => {
  if (!endDate) return 0;
  if (isSubscriptionExpired(endDate, currentDate)) return 0;

  const expiryStr = getSubscriptionDateStringIST(endDate);
  const currentStr = getSubscriptionDateStringIST(currentDate);
  if (!expiryStr || !currentStr) return 0;

  const currentMid = new Date(`${currentStr}T00:00:00.000+05:30`);
  const expiryMid = new Date(`${expiryStr}T00:00:00.000+05:30`);
  const diffMs = expiryMid.getTime() - currentMid.getTime();
  const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
};

/**
 * Automatically synchronize expired subscriptions across all schools in the database.
 * Changes status to 'EXPIRED' for any subscription with status 'ACTIVE' whose expiry date
 * is strictly before today in IST (i.e. endDate < startOfTodayIST).
 * 
 * @param {Date|string|number} [asOfDate] Optional comparison date (defaults to current instant)
 * @param {object} [client] Prisma client or transaction instance
 * @returns {Promise<number>} Number of subscriptions updated to EXPIRED
 */
export const syncExpiredSubscriptions = async (asOfDate = new Date(), client = prisma) => {
  try {
    const { startOfDay } = getISTDayBounds(asOfDate);

    // Any subscription with status: 'ACTIVE' and endDate < startOfDay (in IST)
    // has an expiry date strictly earlier than today's calendar date.
    const updateResult = await client.schoolSubscription.updateMany({
      where: {
        status: 'ACTIVE',
        endDate: {
          not: null,
          lt: startOfDay,
        },
      },
      data: {
        status: 'EXPIRED',
      },
    });

    if (updateResult.count > 0) {
      console.log(`[Subscription Expiry Sync]: Auto-expired ${updateResult.count} overdue school subscriptions.`);
      memoryCache.delPattern('subscription:');
      memoryCache.delPattern('school:');
      memoryCache.delPattern('admin:dashboard');
    }

    return updateResult.count;
  } catch (error) {
    console.error('[Subscription Expiry Sync Error]: Failed to sync expired subscriptions:', error.message);
    return 0;
  }
};

export default {
  parseSubscriptionDate,
  getSubscriptionDateStringIST,
  formatSubscriptionDateDDMMYYYY,
  isSubscriptionExpired,
  getEffectiveSubscriptionStatus,
  calculateSubscriptionEndDate,
  calculateRemainingSubscriptionDays,
  syncExpiredSubscriptions,
};
