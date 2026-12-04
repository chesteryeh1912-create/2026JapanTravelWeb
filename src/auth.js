const crypto = require('crypto');
const { loadState, saveState, createUuid, createDefaultChecklist } = require('./store');

const COOKIE_NAME = 'reelstrip_session';
const SESSION_TTL_SEC = 60 * 60 * 24 * 30; // 30 days

function hashPassword(plainPassword, existingSalt = '') {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(plainPassword), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(plainPassword, storedHash) {
  if (!plainPassword || !storedHash || !String(storedHash).includes(':')) return false;
  const [salt, keyHex] = String(storedHash).split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(String(plainPassword), salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function getSessionSecret() {
  const envSecret = String(process.env.SESSION_SECRET || '').trim();
  if (envSecret && envSecret.length >= 16) return envSecret;

  const state = loadState();
  if (state.authConfig?.sessionSecret) return state.authConfig.sessionSecret;

  const generated = crypto.randomBytes(32).toString('hex');
  state.authConfig = {
    ...(state.authConfig || {}),
    sessionSecret: generated
  };
  saveState(state, { keepSeedFlag: state.isSeedState });
  return generated;
}

function ensureAuthInitialized() {
  const state = loadState();
  const envAdminUser = String(process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase();
  const envAdminPass = String(process.env.ADMIN_PASSWORD || '').trim();

  let dirty = false;
  if (!state.authConfig || typeof state.authConfig !== 'object') {
    state.authConfig = {};
    dirty = true;
  }

  if (!state.authConfig.sessionSecret) {
    state.authConfig.sessionSecret = crypto.randomBytes(32).toString('hex');
    dirty = true;
  }

  if (!Array.isArray(state.authConfig.users)) {
    state.authConfig.users = [];
    dirty = true;
  }

  let adminUser = state.authConfig.users.find((u) => u.role === 'admin');
  if (!adminUser) {
    const initialPass = envAdminPass || '2026japan';
    adminUser = {
      id: 'usr_admin',
      username: envAdminUser || 'admin',
      displayName: '行程管理者',
      role: 'admin',
      passwordHash: hashPassword(initialPass),
      usingDefaultPassword: !envAdminPass,
      createdAt: new Date().toISOString()
    };
    state.authConfig.users.unshift(adminUser);
    dirty = true;
  } else if (envAdminPass && !verifyPassword(envAdminPass, adminUser.passwordHash)) {
    // Allow Render ADMIN_PASSWORD env var to act as recovery/override if set
    adminUser.username = envAdminUser || adminUser.username;
    adminUser.passwordHash = hashPassword(envAdminPass);
    adminUser.usingDefaultPassword = false;
    dirty = true;
  }

  if (dirty) {
    saveState(state, { keepSeedFlag: state.isSeedState });
  }
  return state.authConfig;
}

function signSessionToken(payloadObj) {
  const secret = getSessionSecret();
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payloadB64, sig] = token.split('.');
  if (!payloadB64 || !sig) return null;
  const secret = getSessionSecret();
  const expectedSig = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed || !parsed.uid || !parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader = '') {
  const out = {};
  String(cookieHeader || '')
    .split(';')
    .forEach((part) => {
      const idx = part.indexOf('=');
      if (idx > 0) {
        const k = part.slice(0, idx).trim();
        const v = part.slice(idx + 1).trim();
        out[k] = decodeURIComponent(v);
      }
    });
  return out;
}

function getAuthenticatedUser(req) {
  const auth = ensureAuthInitialized();
  const cookies = parseCookies(req.headers?.cookie || '');
  const token = cookies[COOKIE_NAME];
  const session = verifySessionToken(token);
  if (!session) return null;

  const user = (auth.users || []).find((u) => u.id === session.uid);
  if (!user) return null;
  if (session.pv && user.passwordVersion && session.pv !== user.passwordVersion) return null;
  return user;
}

function setSessionCookie(req, res, user) {
  const token = signSessionToken({
    uid: user.id,
    role: user.role,
    pv: user.passwordVersion || 1,
    exp: Date.now() + SESSION_TTL_SEC * 1000
  });
  const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
  const attrs = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SEC}`
  ];
  if (isHttps) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function sanitizeUserPublic(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName || user.username,
    role: user.role,
    usingDefaultPassword: Boolean(user.usingDefaultPassword),
    flightSeat: user.flightSeat || '',
    roomInfo: user.roomInfo || '',
    passInfo: user.passInfo || '',
    personalNote: user.personalNote || '',
    personalChecklist: Array.isArray(user.personalChecklist) ? user.personalChecklist : [],
    createdAt: user.createdAt || ''
  };
}

function authenticateCredentials(username, password) {
  const auth = ensureAuthInitialized();
  const cleanUser = String(username || '').trim().toLowerCase();
  const user = (auth.users || []).find((u) => String(u.username || '').toLowerCase() === cleanUser);
  if (!user) return null;
  if (!verifyPassword(password, user.passwordHash)) return null;
  return user;
}

function listAllUsersSanitized() {
  const auth = ensureAuthInitialized();
  return (auth.users || []).map(sanitizeUserPublic);
}

function upsertTravelerAccount({ id, username, password, displayName, role, flightSeat, roomInfo, passInfo, personalNote }) {
  ensureAuthInitialized();
  const state = loadState();
  const users = state.authConfig.users;
  const cleanUsername = String(username || '').trim().toLowerCase();
  const nextRole = role === 'admin' ? 'admin' : 'traveler';

  if (!cleanUsername || !/^[a-z0-9._-]{2,32}$/i.test(cleanUsername)) {
    throw new Error('帳號需為 2～32 字元的英文、數字、點或底線');
  }

  let existing = id ? users.find((u) => u.id === id) : null;
  const duplicate = users.find((u) => u.username.toLowerCase() === cleanUsername && (!existing || u.id !== existing.id));
  if (duplicate) {
    throw new Error(`帳號「${cleanUsername}」已被使用，請換一個帳號`);
  }

  if (existing) {
    // Prevent demoting the last remaining admin so you can never lock yourself out!
    const adminCount = users.filter((u) => u.role === 'admin').length;
    if (existing.role === 'admin' && nextRole !== 'admin' && adminCount <= 1) {
      throw new Error('系統至少必須保留 1 位管理者，請先將另一位帳號設為管理者再降級');
    }

    existing.username = cleanUsername;
    existing.displayName = String(displayName || cleanUsername).trim();
    existing.role = nextRole;
    existing.flightSeat = String(flightSeat || '').trim();
    existing.roomInfo = String(roomInfo || '').trim();
    existing.passInfo = String(passInfo || '').trim();
    existing.personalNote = String(personalNote || '').trim();
    if (password && String(password).trim()) {
      if (String(password).trim().length < 4) throw new Error('密碼長度至少需要 4 個字元');
      existing.passwordHash = hashPassword(String(password).trim());
      existing.usingDefaultPassword = false;
      existing.passwordVersion = (existing.passwordVersion || 1) + 1;
    }

    // Keep push subscription role in sync if this user already subscribed
    if (Array.isArray(state.pushSubscriptions)) {
      state.pushSubscriptions.forEach((sub) => {
        if (sub.userId === existing.id) {
          sub.role = nextRole;
          sub.username = cleanUsername;
        }
      });
    }

    saveState(state);
    return sanitizeUserPublic(existing);
  }

  if (!password || String(password).trim().length < 4) {
    throw new Error('新增帳號時，密碼長度至少需要 4 個字元');
  }

  const newUser = {
    id: createUuid('usr'),
    username: cleanUsername,
    displayName: String(displayName || cleanUsername).trim(),
    role: nextRole,
    passwordHash: hashPassword(String(password).trim()),
    passwordVersion: 1,
    flightSeat: String(flightSeat || '').trim(),
    roomInfo: String(roomInfo || '').trim(),
    passInfo: String(passInfo || '').trim(),
    personalNote: String(personalNote || '').trim(),
    personalChecklist: createDefaultChecklist(),
    createdAt: new Date().toISOString()
  };

  users.push(newUser);
  saveState(state);
  return sanitizeUserPublic(newUser);
}

function deleteTravelerAccount(userId, requesterId = '') {
  ensureAuthInitialized();
  const state = loadState();
  const target = state.authConfig.users.find((u) => u.id === userId);
  if (!target) throw new Error('找不到指定的帳號');
  if (requesterId && target.id === requesterId) {
    throw new Error('無法刪除您目前正在登入的帳號');
  }
  const adminCount = state.authConfig.users.filter((u) => u.role === 'admin').length;
  if (target.role === 'admin' && adminCount <= 1) {
    throw new Error('系統至少必須保留 1 位管理者帳號，無法刪除最後一位管理者');
  }
  state.authConfig.users = state.authConfig.users.filter((u) => u.id !== userId);
  if (Array.isArray(state.pushSubscriptions)) {
    state.pushSubscriptions = state.pushSubscriptions.filter((s) => s.userId !== userId);
  }
  saveState(state);
  return true;
}

function updateAdminCredentials({ newUsername, newPassword, displayName }) {
  ensureAuthInitialized();
  const state = loadState();
  const admin = state.authConfig.users.find((u) => u.role === 'admin');
  if (!admin) throw new Error('找不到管理者帳號');

  if (newUsername && String(newUsername).trim()) {
    const clean = String(newUsername).trim().toLowerCase();
    if (!/^[a-z0-9._-]{2,32}$/i.test(clean)) throw new Error('帳號需為 2～32 字元的英數字');
    const dup = state.authConfig.users.find((u) => u.id !== admin.id && u.username.toLowerCase() === clean);
    if (dup) throw new Error('此帳號與現有旅伴帳號重複');
    admin.username = clean;
  }
  if (displayName && String(displayName).trim()) {
    admin.displayName = String(displayName).trim();
  }
  if (newPassword && String(newPassword).trim()) {
    if (String(newPassword).trim().length < 4) throw new Error('新密碼至少需要 4 個字元');
    admin.passwordHash = hashPassword(String(newPassword).trim());
    admin.usingDefaultPassword = false;
    admin.passwordVersion = (admin.passwordVersion || 1) + 1;
  }
  saveState(state);
  return admin;
}

function updateTravelerChecklist(userId, nextChecklist) {
  ensureAuthInitialized();
  const state = loadState();
  const user = state.authConfig.users.find((u) => u.id === userId);
  if (!user) throw new Error('找不到帳號');
  if (!Array.isArray(nextChecklist)) throw new Error('清單格式錯誤');
  user.personalChecklist = nextChecklist.slice(0, 80).map((c) => ({
    id: String(c.id || createUuid('chk')),
    category: String(c.category || '個人備品').slice(0, 20),
    text: String(c.text || '').slice(0, 160),
    checked: Boolean(c.checked)
  }));
  saveState(state);
  return user.personalChecklist;
}

module.exports = {
  COOKIE_NAME,
  ensureAuthInitialized,
  getAuthenticatedUser,
  setSessionCookie,
  clearSessionCookie,
  sanitizeUserPublic,
  authenticateCredentials,
  listAllUsersSanitized,
  upsertTravelerAccount,
  deleteTravelerAccount,
  updateAdminCredentials,
  updateTravelerChecklist
};
