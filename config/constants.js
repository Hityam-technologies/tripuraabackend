const ACCESS_TTL = '15m';
const USER_REFRESH_MS = 30 * 24 * 60 * 60 * 1000;
// Admin refresh slides forward on every renewal. Sign-out, password change, or a year without opening the panel ends it.
const ADMIN_REFRESH_MS = 365 * 24 * 60 * 60 * 1000;
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const TRYON_TIMEOUT_MS = 120 * 1000;
const FASHN_MAX_CONCURRENT = 6;
const FASHN_RUN_LIMIT = 50;
const FASHN_RUN_WINDOW_MS = 60 * 1000;
const FASHN_STATUS_LIMIT = 50;
const FASHN_STATUS_WINDOW_MS = 10 * 1000;
const ADMIN_COOKIE = 'admin_refresh';
// Sent with every API call on this site, including the refresh call after a reload.
const ADMIN_COOKIE_PATH = '/api';
const CSRF_HEADER = 'x-requested-with';

module.exports = {
  ACCESS_TTL,
  USER_REFRESH_MS,
  ADMIN_REFRESH_MS,
  OTP_TTL_MS,
  OTP_MAX_ATTEMPTS,
  TRYON_TIMEOUT_MS,
  FASHN_MAX_CONCURRENT,
  FASHN_RUN_LIMIT,
  FASHN_RUN_WINDOW_MS,
  FASHN_STATUS_LIMIT,
  FASHN_STATUS_WINDOW_MS,
  ADMIN_COOKIE,
  ADMIN_COOKIE_PATH,
  CSRF_HEADER,
};
