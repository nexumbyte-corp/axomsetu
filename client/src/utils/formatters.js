/**
 * Standardized currency, number, and date formatters for School SaaS System.
 * Global presentation standard: DD-MM-YYYY (e.g. 21-08-2026)
 */

/**
 * Format monetary values in INR currency (Indian Numbering System: ₹8,45,000).
 * @param {number|string} amount 
 * @returns {string}
 */
export const formatCurrency = (amount) => {
  const num = Number(amount) || 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
    minimumFractionDigits: 0,
  }).format(num);
};

/**
 * Format numbers with standard comma separators (e.g. 1,248).
 * @param {number|string} num 
 * @returns {string}
 */
export const formatNumber = (num) => {
  const val = Number(num) || 0;
  return new Intl.NumberFormat('en-IN').format(val);
};

export const TIMEZONE = 'Asia/Kolkata';

/**
 * Timezone-safe calendar date parser.
 * Handles DD-MM-YYYY, YYYY-MM-DD, ISO timestamps, and Date objects.
 * @param {Date|string|number} value
 * @returns {Date|null}
 */
export const parseDateSafe = (value) => {
  if (!value) return null;
  if (value instanceof Date) {
    return isNaN(value.getTime()) ? null : value;
  }

  const str = String(value).trim();
  if (!str) return null;

  // DD-MM-YYYY format (anchor to midday IST: UTC+05:30 to prevent timezone day-shift)
  const ddmmyyyyMatch = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (ddmmyyyyMatch) {
    const day = String(parseInt(ddmmyyyyMatch[1], 10)).padStart(2, '0');
    const month = String(parseInt(ddmmyyyyMatch[2], 10)).padStart(2, '0');
    const year = ddmmyyyyMatch[3];
    const date = new Date(`${year}-${month}-${day}T12:00:00.000+05:30`);
    return isNaN(date.getTime()) ? null : date;
  }

  // YYYY-MM-DD format (anchor to midday IST: UTC+05:30 to prevent timezone day-shift)
  const yyyymmddMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (yyyymmddMatch) {
    const year = yyyymmddMatch[1];
    const month = String(parseInt(yyyymmddMatch[2], 10)).padStart(2, '0');
    const day = String(parseInt(yyyymmddMatch[3], 10)).padStart(2, '0');
    const date = new Date(`${year}-${month}-${day}T12:00:00.000+05:30`);
    return isNaN(date.getTime()) ? null : date;
  }

  // General ISO timestamp / string
  const parsed = new Date(str);
  return isNaN(parsed.getTime()) ? null : parsed;
};

/**
 * Format dates strictly into global DD-MM-YYYY standard representation (e.g. 21-08-2026) in IST timezone.
 * Safe against UTC day-shift on date-only strings.
 * @param {Date|string|number} date 
 * @param {string} fallback 
 * @returns {string}
 */
export const formatDate = (date, fallback = '—') => {
  if (!date) return fallback;

  if (typeof date === 'string') {
    const str = date.trim();
    // Direct regex match for YYYY-MM-DD date-only strings to avoid any timezone distortion
    const yyyymmddMatch = str.match(/^(\d{4})[-/](\d{2})[-/](\d{2})$/);
    if (yyyymmddMatch) {
      const [, y, m, d] = yyyymmddMatch;
      return `${d}-${m}-${y}`;
    }

    // Direct match for already formatted DD-MM-YYYY
    const ddmmyyyyMatch = str.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
    if (ddmmyyyyMatch) {
      const [, d, m, y] = ddmmyyyyMatch;
      return `${d}-${m}-${y}`;
    }
  }

  const d = parseDateSafe(date);
  if (!d) return fallback;

  try {
    const formatter = new Intl.DateTimeFormat('en-IN', {
      timeZone: TIMEZONE,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
    const parts = formatter.formatToParts(d);
    const map = {};
    parts.forEach((p) => { map[p.type] = p.value; });
    return `${map.day}-${map.month}-${map.year}`;
  } catch {
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}-${month}-${year}`;
  }
};

/**
 * Format date & time into global standard representation in IST timezone (e.g. 21-08-2026, 04:30 PM).
 * @param {Date|string|number} date 
 * @param {string} fallback 
 * @param {boolean} includeSeconds 
 * @returns {string}
 */
export const formatDateTime = (date, fallback = '—', includeSeconds = false) => {
  if (!date) return fallback;
  const d = parseDateSafe(date);
  if (!d) return fallback;

  try {
    const formatter = new Intl.DateTimeFormat('en-IN', {
      timeZone: TIMEZONE,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: includeSeconds ? '2-digit' : undefined,
      hour12: true,
    });
    const parts = formatter.formatToParts(d);
    const map = {};
    parts.forEach((p) => { map[p.type] = p.value; });

    const day = map.day;
    const month = map.month;
    const year = map.year;
    const hour = map.hour || '12';
    const minute = map.minute || '00';
    const second = map.second;
    const dayPeriod = (map.dayPeriod || '').toUpperCase();

    const timeStr = includeSeconds
      ? `${hour}:${minute}:${second} ${dayPeriod}`.trim()
      : `${hour}:${minute} ${dayPeriod}`.trim();

    return `${day}-${month}-${year}, ${timeStr}`;
  } catch {
    const datePart = formatDate(d, fallback);
    if (datePart === fallback) return fallback;
    const hoursRaw = d.getHours();
    const minutes = String(d.getMinutes()).padStart(2, '0');
    const seconds = String(d.getSeconds()).padStart(2, '0');
    const ampm = hoursRaw >= 12 ? 'PM' : 'AM';
    const hours12 = hoursRaw % 12 || 12;
    const hours = String(hours12).padStart(2, '0');
    const timePart = includeSeconds
      ? `${hours}:${minutes}:${seconds} ${ampm}`
      : `${hours}:${minutes} ${ampm}`;
    return `${datePart}, ${timePart}`;
  }
};

/**
 * Format a date value into machine-readable YYYY-MM-DD for internal state or API payloads in IST timezone.
 * @param {Date|string} date 
 * @returns {string}
 */
export const formatDateForInput = (date) => {
  if (!date) return '';
  if (typeof date === 'string') {
    const trimmed = date.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const ddmmyyyy = trimmed.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
    if (ddmmyyyy) {
      return `${ddmmyyyy[3]}-${ddmmyyyy[2]}-${ddmmyyyy[1]}`;
    }
  }
  const d = parseDateSafe(date);
  if (!d) return '';

  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(d);
  } catch {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
};

/**
 * Returns today's date in YYYY-MM-DD format strictly based on Indian Standard Time (IST: Asia/Kolkata).
 * A calendar day is considered 12:00 AM to 11:59 PM IST.
 * Ensures consistent automatic date selection across all transactions (Fee collection, Expenses, Staff advances, Funds, etc.).
 * @returns {string} e.g. "2026-09-28"
 */
export const getISTTodayString = () => {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(new Date());
  } catch {
    return formatDateForInput(new Date());
  }
};

/**
 * Alias for getISTTodayString or formats a given Date to YYYY-MM-DD in IST.
 * @param {Date|string} [date]
 * @returns {string}
 */
export const getISTDateString = (date = new Date()) => {
  return formatDateForInput(date);
};

/**
 * Checks whether a subscription expiry date has passed relative to currentDate in IST.
 * Rules:
 * 1. If currentDate > expiryDate (calendar day in IST): EXPIRED (returns true).
 * 2. If expiryDate is today (currentDate === expiryDate): ACTIVE until end of day (returns false).
 * 3. If expiryDate is in the future (currentDate < expiryDate): ACTIVE (returns false).
 * 4. If no endDate (unrestricted): ACTIVE (returns false).
 * 
 * @param {Date|string} endDate
 * @param {Date|string} [currentDate]
 * @returns {boolean}
 */
export const isSubscriptionExpired = (endDate, currentDate = new Date()) => {
  if (!endDate) return false;
  const expiryDateStr = formatDateForInput(endDate);
  const currentDateStr = formatDateForInput(currentDate);
  if (!expiryDateStr || !currentDateStr) return false;
  return currentDateStr > expiryDateStr;
};

/**
 * Resolves effective subscription status:
 * Preserves SUSPENDED or CANCELLED status.
 * If expired according to expiry rules, returns 'EXPIRED'.
 * Otherwise returns current status (or 'ACTIVE').
 * 
 * @param {string} currentStatus
 * @param {Date|string} endDate
 * @param {Date|string} [currentDate]
 * @returns {string}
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

const BASE_ACADEMIC_MONTHS = [
  { value: 'APRIL', label: 'April', index: 3 },
  { value: 'MAY', label: 'May', index: 4 },
  { value: 'JUNE', label: 'June', index: 5 },
  { value: 'JULY', label: 'July', index: 6 },
  { value: 'AUGUST', label: 'August', index: 7 },
  { value: 'SEPTEMBER', label: 'September', index: 8 },
  { value: 'OCTOBER', label: 'October', index: 9 },
  { value: 'NOVEMBER', label: 'November', index: 10 },
  { value: 'DECEMBER', label: 'December', index: 11 },
  { value: 'JANUARY', label: 'January', index: 0 },
  { value: 'FEBRUARY', label: 'February', index: 1 },
  { value: 'MARCH', label: 'March', index: 2 },
];

/**
 * Get dynamic month options ordered from April to March based on the selected academic year.
 * @param {Object} [selectedYear]
 * @param {boolean} [includeYearInLabel=true]
 * @returns {Array<{value: string, label: string, year: number}>}
 */
export const getAcademicMonthOptions = (selectedYear = null, includeYearInLabel = true) => {
  let startYear = new Date().getFullYear();

  if (selectedYear?.startDate) {
    const d = new Date(selectedYear.startDate);
    if (!isNaN(d.getTime())) {
      startYear = d.getFullYear();
    }
  } else if (selectedYear?.name) {
    const match = String(selectedYear.name).match(/\d{4}/);
    if (match) {
      startYear = parseInt(match[0], 10);
    }
  } else {
    const curMonth = new Date().getMonth();
    if (curMonth < 3) {
      startYear = startYear - 1;
    }
  }

  const endYear = startYear + 1;

  return BASE_ACADEMIC_MONTHS.map((m) => {
    const y = ['JANUARY', 'FEBRUARY', 'MARCH'].includes(m.value) ? endYear : startYear;
    return {
      value: m.value,
      label: includeYearInLabel ? `${m.label} ${y}` : m.label,
      year: y,
    };
  });
};

export default {
  TIMEZONE,
  formatCurrency,
  formatNumber,
  formatDate,
  formatDateTime,
  formatDateForInput,
  getISTTodayString,
  getISTDateString,
  parseDateSafe,
  getAcademicMonthOptions,
  isSubscriptionExpired,
  getEffectiveSubscriptionStatus,
};
