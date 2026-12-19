const argon2 = require('argon2');
const { getEnv } = require('../config/env');
const { ApiError } = require('../utils/ApiError');
const User = require('../models/User');
const Otp = require('../models/Otp');
const { issueCode, consumeCode } = require('./otp.service');
const { issueRefresh, rotateRefresh, revokeToken, revokeAll, listSessions, revokeSession } = require('./token.service');
const referral = require('./referral.service');

const GENERIC_LOGIN = 'Invalid email or password.';
const GENERIC_RESET = 'If an account exists for that email, a reset code has been sent.';

function argonOptions() {
  const test = getEnv().NODE_ENV === 'test';
  return {
    type: argon2.argon2id,
    memoryCost: test ? 8192 : 19456,
    timeCost: test ? 2 : 3,
    parallelism: 1,
  };
}

async function hashPassword(password) {
  return argon2.hash(password, argonOptions());
}

async function verifyPassword(hash, password) {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

async function attachCounterCustomer(user) {
  const billing = require('./billing.service');
  await billing.rememberAppCustomer(user, { fillEmptyAddress: true });
}

async function detachCounterCustomer(userId) {
  const billing = require('./billing.service');
  await billing.detachAppCustomer(userId);
}

function publicUser(user) {
  return {
    id: String(user._id),
    fullName: user.fullName,
    name: user.fullName,
    email: user.email,
    phone: user.phone,
    avatarUrl: user.avatarUrl || '',
    isEmailVerified: user.isEmailVerified,
    isBlocked: Boolean(user.isBlocked),
    referralCode: user.referralCode || '',
    walletBalance: Math.round(Number(user.walletBalance) || 0),
    createdAt: user.createdAt || null,
    joinedDate: user.createdAt
      ? new Date(user.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
      : '',
  };
}

async function register({ fullName, email, phone, password, referralCode }) {
  const existing = await User.findOne({ $or: [{ email }, { phone }], deletedAt: null });
  if (existing?.isEmailVerified) {
    throw new ApiError(409, 'ACCOUNT_EXISTS', 'An account with that email or phone already exists.');
  }

  let pendingReferralCode = '';
  if (referralCode) {
    const program = referral.presentProgram(await referral.getProgram());
    if (!program.enabled) {
      throw new ApiError(400, 'REFERRAL_PAUSED', 'Referral rewards are paused right now.');
    }
    const referrer = await referral.findActiveReferrer(referralCode);
    if (!referrer) {
      throw new ApiError(400, 'INVALID_REFERRAL', 'Invalid referral code. Please check and try again.');
    }
    pendingReferralCode = referrer.referralCode;
  }

  // Unverified leftovers from a failed/abandoned signup — replace and resend OTP
  if (existing && !existing.isEmailVerified) {
    const emailTakenByOther = existing.email !== email
      ? await User.findOne({ email, deletedAt: null, _id: { $ne: existing._id } })
      : null;
    const phoneTakenByOther = existing.phone !== phone
      ? await User.findOne({ phone, deletedAt: null, _id: { $ne: existing._id } })
      : null;
    if (emailTakenByOther?.isEmailVerified || phoneTakenByOther?.isEmailVerified) {
      throw new ApiError(409, 'ACCOUNT_EXISTS', 'An account with that email or phone already exists.');
    }
    if (emailTakenByOther && !emailTakenByOther.isEmailVerified) {
      await User.deleteOne({ _id: emailTakenByOther._id, isEmailVerified: false });
      await Otp.deleteMany({ email: emailTakenByOther.email, purpose: 'registration' });
    }
    if (phoneTakenByOther && !phoneTakenByOther.isEmailVerified) {
      await User.deleteOne({ _id: phoneTakenByOther._id, isEmailVerified: false });
      await Otp.deleteMany({ email: phoneTakenByOther.email, purpose: 'registration' });
    }

    existing.fullName = fullName;
    existing.email = email;
    existing.phone = phone;
    existing.passwordHash = await hashPassword(password);
    existing.pendingReferralCode = pendingReferralCode;
    await existing.save();
    await attachCounterCustomer(existing);
    try {
      await issueCode(email, 'registration', { userId: String(existing._id) });
    } catch (error) {
      await detachCounterCustomer(existing._id);
      await User.deleteOne({ _id: existing._id, isEmailVerified: false });
      await Otp.deleteMany({ email, purpose: 'registration' });
      throw error;
    }
    return { message: 'Verification code sent.' };
  }

  let user = null;
  for (let attempt = 0; attempt < 3 && !user; attempt += 1) {
    try {
      user = await User.create({
        fullName,
        email,
        phone,
        passwordHash: await hashPassword(password),
        isEmailVerified: false,
        referralCode: await referral.generateUniqueReferralCode(fullName),
        pendingReferralCode,
      });
    } catch (error) {
      const key = Object.keys(error?.keyPattern || {})[0];
      if (error?.code === 11000 && key === 'referralCode') continue;
      if (error?.code === 11000) {
        throw new ApiError(409, 'ACCOUNT_EXISTS', 'An account with that email or phone already exists.');
      }
      throw error;
    }
  }
  if (!user) throw new ApiError(500, 'REFERRAL_CODE', 'Could not create a referral code. Please try again.');
  await attachCounterCustomer(user);
  try {
    await issueCode(email, 'registration', { userId: String(user._id) });
  } catch (error) {
    await detachCounterCustomer(user._id);
    await User.deleteOne({ _id: user._id, isEmailVerified: false });
    await Otp.deleteMany({ email, purpose: 'registration' });
    throw error;
  }
  return { message: 'Verification code sent.' };
}

async function verifyRegistration({ email, code, referralCode }, meta) {
  await consumeCode(email, 'registration', code);
  const user = await User.findOne({ email, deletedAt: null });
  if (!user) throw new ApiError(400, 'OTP_INVALID', 'The code is invalid or has expired.');
  user.isEmailVerified = true;
  user.lastLoginAt = new Date();
  await user.save();
  await attachCounterCustomer(user);
  await referral.ensureReferralCode(user);
  await referral.grantSignupBonus(user, referralCode);
  try {
    const { openWallet } = require('./tryon/usage.service');
    await openWallet(user);
  } catch {
    // The account is already verified. The wallet is created again on the first try-on.
  }
  const tokens = await issueRefresh({
    subjectId: user._id,
    subjectType: 'user',
    email: user.email,
    audience: 'app',
    ...meta,
  });
  return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, user: publicUser(user) };
}

async function resend({ email, purpose }) {
  const allowed = purpose === 'forgot-password' ? 'forgot-password' : 'registration';
  const user = await User.findOne({ email, deletedAt: null });
  const generic = allowed === 'forgot-password'
    ? GENERIC_RESET
    : 'If the account is waiting for verification, a new code has been sent.';
  if (!user) return { message: generic };
  if (allowed === 'registration' && user.isEmailVerified) return { message: generic };
  if (user.isBlocked) return { message: generic };
  await issueCode(email, allowed);
  return { message: generic };
}

async function login({ email, password }, meta) {
  const user = await User.findOne({ email, deletedAt: null }).select('+passwordHash');
  if (!user) throw new ApiError(401, 'INVALID_CREDENTIALS', GENERIC_LOGIN);
  const ok = await verifyPassword(user.passwordHash, password);
  if (!ok) throw new ApiError(401, 'INVALID_CREDENTIALS', GENERIC_LOGIN);
  if (!user.isEmailVerified) throw new ApiError(403, 'EMAIL_NOT_VERIFIED', 'Verify your email before signing in.');
  if (user.isBlocked) throw new ApiError(403, 'ACCOUNT_BLOCKED', user.blockedReason || 'This account is blocked.');
  user.lastLoginAt = new Date();
  await referral.ensureReferralCode(user);
  await referral.grantSignupBonus(user);
  await user.save();
  const tokens = await issueRefresh({
    subjectId: user._id,
    subjectType: 'user',
    email: user.email,
    audience: 'app',
    ...meta,
  });
  return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, user: publicUser(user) };
}

async function refresh(rawToken, meta) {
  const rotated = await rotateRefresh(rawToken, { subjectType: 'user', audience: 'app', ...meta });
  await referral.ensureReferralCode(rotated.user);
  return {
    accessToken: rotated.accessToken,
    refreshToken: rotated.refreshToken,
    user: publicUser(rotated.user),
  };
}

async function logout(rawToken) {
  await revokeToken(rawToken);
}

async function logoutAll(userId) {
  await revokeAll(userId, 'user');
}

async function sessions(userId) {
  return listSessions(userId, 'user');
}

async function revokeOwnSession(userId, sessionId) {
  return revokeSession(sessionId, { subjectId: userId, subjectType: 'user' });
}

async function forgotPassword({ email }) {
  const user = await User.findOne({ email, deletedAt: null, isEmailVerified: true, isBlocked: false });
  if (user) await issueCode(email, 'forgot-password');
  return { message: GENERIC_RESET };
}

async function resetPassword({ email, code, newPassword }) {
  await consumeCode(email, 'forgot-password', code);
  const user = await User.findOne({ email, deletedAt: null }).select('+passwordHash');
  if (!user) throw new ApiError(400, 'OTP_INVALID', 'The code is invalid or has expired.');
  user.passwordHash = await hashPassword(newPassword);
  await user.save();
  await revokeAll(user._id, 'user');
  return { message: 'Password updated. Please sign in.' };
}

module.exports = {
  hashPassword,
  verifyPassword,
  publicUser,
  register,
  verifyRegistration,
  resend,
  login,
  refresh,
  logout,
  logoutAll,
  sessions,
  revokeOwnSession,
  forgotPassword,
  resetPassword,
};
