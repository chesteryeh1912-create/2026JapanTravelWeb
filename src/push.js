const webpush = require('web-push');
const { loadState, saveState } = require('./store');

let configuredPublicKey = '';

function getOrCreateVapidConfig() {
  const envPub = String(process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = String(process.env.VAPID_SUBJECT || 'mailto:reelstrip-ai@example.com').trim();

  if (envPub && envPriv) {
    if (configuredPublicKey !== envPub) {
      webpush.setVapidDetails(subject, envPub, envPriv);
      configuredPublicKey = envPub;
    }
    return { publicKey: envPub, privateKey: envPriv, subject, fromEnv: true };
  }

  const state = loadState();
  let keys = state.pushConfig?.vapidKeys;
  if (!keys || !keys.publicKey || !keys.privateKey) {
    keys = webpush.generateVAPIDKeys();
    state.pushConfig = {
      ...(state.pushConfig || {}),
      vapidKeys: keys
    };
    saveState(state, { keepSeedFlag: state.isSeedState });
  }

  if (configuredPublicKey !== keys.publicKey) {
    webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey);
    configuredPublicKey = keys.publicKey;
  }

  return { publicKey: keys.publicKey, privateKey: keys.privateKey, subject, fromEnv: false };
}

function resolveSubscriptionRole(sub, state) {
  if (!sub) return 'unknown';
  const users = Array.isArray(state?.authConfig?.users) ? state.authConfig.users : [];
  if (sub.userId) {
    const matchedById = users.find((u) => u.id === sub.userId);
    if (matchedById && (matchedById.role === 'admin' || matchedById.role === 'traveler')) {
      return matchedById.role;
    }
  }
  if (sub.username) {
    const matchedByName = users.find((u) => u.username === sub.username);
    if (matchedByName && (matchedByName.role === 'admin' || matchedByName.role === 'traveler')) {
      return matchedByName.role;
    }
  }
  if (sub.role === 'admin' || sub.role === 'traveler') {
    return sub.role;
  }
  return 'unknown';
}

function getPushStatus() {
  const cfg = getOrCreateVapidConfig();
  const state = loadState();
  const subs = Array.isArray(state.pushSubscriptions) ? state.pushSubscriptions : [];
  let adminCount = 0;
  let travelerCount = 0;
  const subscribedUserIds = new Set();
  for (const s of subs) {
    const role = resolveSubscriptionRole(s, state);
    if (role === 'admin') adminCount += 1;
    else if (role === 'traveler') travelerCount += 1;
    if (s.userId) subscribedUserIds.add(s.userId);
  }
  return {
    ok: true,
    publicKey: cfg.publicKey,
    fromEnv: cfg.fromEnv,
    subscriberCount: subs.length,
    adminSubscriberCount: adminCount,
    travelerSubscriberCount: travelerCount,
    subscribedUserIds: Array.from(subscribedUserIds)
  };
}

function savePushSubscription(subscription, userAgent = '', userMeta = null) {
  if (!subscription || !subscription.endpoint || !subscription.keys?.p256dh || !subscription.keys?.auth) {
    throw new Error('無效的推播訂閱物件（缺少 endpoint 或 keys）');
  }
  const state = loadState();
  const subs = Array.isArray(state.pushSubscriptions) ? state.pushSubscriptions : [];
  const existingIdx = subs.findIndex((s) => s.endpoint === subscription.endpoint);
  const explicitRole = userMeta?.role === 'admin' ? 'admin' : userMeta?.role === 'traveler' ? 'traveler' : 'unknown';
  const record = {
    endpoint: subscription.endpoint,
    expirationTime: subscription.expirationTime || null,
    keys: {
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth
    },
    userId: userMeta?.id || '',
    username: userMeta?.username || '',
    role: explicitRole,
    userAgent: String(userAgent || '').slice(0, 160),
    updatedAt: new Date().toISOString()
  };

  if (existingIdx >= 0) subs[existingIdx] = record;
  else subs.unshift(record);

  state.pushSubscriptions = subs.slice(0, 40);
  saveState(state);
  return state.pushSubscriptions.length;
}

function removePushSubscription(endpoint) {
  if (!endpoint) return 0;
  const state = loadState();
  const subs = Array.isArray(state.pushSubscriptions) ? state.pushSubscriptions : [];
  state.pushSubscriptions = subs.filter((s) => s.endpoint !== endpoint);
  saveState(state);
  return state.pushSubscriptions.length;
}

/**
 * 發送 Web Push 通知，支援依角色或使用者精準分流：
 * - targetRole: 'admin' | 'traveler' | 'all'
 * - targetUserId: 若指定則僅推播給該位使用者的裝置（例如測試推播）
 */
async function sendPushNotification({
  title,
  body,
  url = '/?tab=planner',
  tag = 'reelstrip-update',
  targetRole = 'all',
  targetUserId = '',
  targetUserIds = null
}) {
  try {
    getOrCreateVapidConfig();
    const state = loadState();
    const allSubs = Array.isArray(state.pushSubscriptions) ? state.pushSubscriptions : [];

    const users = Array.isArray(state?.authConfig?.users) ? state.authConfig.users : [];
    const targetUsernameSet = new Set(
      Array.isArray(targetUserIds)
        ? targetUserIds
            .map((uid) => users.find((u) => u.id === uid)?.username)
            .filter(Boolean)
        : []
    );

    const subs = allSubs.filter((s) => {
      const liveRole = resolveSubscriptionRole(s, state);
      if (Array.isArray(targetUserIds) && targetUserIds.length > 0) {
        return (s.userId && targetUserIds.includes(s.userId)) || (s.username && targetUsernameSet.has(s.username));
      }
      if (targetUserId) {
        const targetUser = users.find((u) => u.id === targetUserId);
        return s.userId === targetUserId || (targetUser?.username && s.username === targetUser.username);
      }
      if (targetRole === 'admin') {
        // Strict: ONLY verified admin devices receive admin-only notifications!
        return liveRole === 'admin';
      }
      if (targetRole === 'traveler') {
        return liveRole === 'traveler';
      }
      return liveRole === 'admin' || liveRole === 'traveler';
    });

    if (subs.length === 0) {
      return { ok: true, sent: 0, failed: 0, removed: 0, note: '目前沒有符合條件的已訂閱裝置' };
    }

    const payload = JSON.stringify({ title, body, url, tag });
    const expiredEndpoints = [];
    let sent = 0;
    let failed = 0;

    await Promise.all(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              expirationTime: sub.expirationTime || null,
              keys: sub.keys
            },
            payload,
            { TTL: 86400 }
          );
          sent += 1;
        } catch (err) {
          failed += 1;
          const code = err?.statusCode || err?.status;
          if (code === 404 || code === 410) {
            expiredEndpoints.push(sub.endpoint);
          } else {
            console.warn('[Push] Failed to deliver notification:', code, err?.message);
          }
        }
      })
    );

    if (expiredEndpoints.length > 0) {
      const latest = loadState();
      latest.pushSubscriptions = (latest.pushSubscriptions || []).filter((s) => !expiredEndpoints.includes(s.endpoint));
      saveState(latest);
    }

    return { ok: true, sent, failed, removed: expiredEndpoints.length };
  } catch (err) {
    console.error('[Push] sendPushNotification error:', err?.message);
    return { ok: false, sent: 0, failed: 0, removed: 0, error: err?.message };
  }
}

// 靈感箱新增景點只通知管理者，絕不打擾旅行者！
async function notifySpotsAnalyzed(createdSpots = [], sourceLabel = 'AI 解析完成') {
  if (!Array.isArray(createdSpots) || createdSpots.length === 0) return { ok: true, sent: 0 };
  const names = createdSpots
    .slice(0, 3)
    .map((s) => `【${s.title}】(${s.city || '日本'})`)
    .join('、');
  const more = createdSpots.length > 3 ? ` 等 ${createdSpots.length} 處` : '';
  return sendPushNotification({
    title: `🗂️ 靈感箱新景點已解析（+${createdSpots.length}）`,
    body: `${names}${more} — ${sourceLabel}，點此進靈感箱排入行程。`,
    url: '/?tab=inbox',
    tag: `reelstrip-inbox-${Date.now()}`,
    targetRole: 'admin'
  });
}

module.exports = {
  getOrCreateVapidConfig,
  getPushStatus,
  savePushSubscription,
  removePushSubscription,
  sendPushNotification,
  notifySpotsAnalyzed
};
