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
    saveState(state);
    console.log('[Push] Generated temporary VAPID keys. Tip: set VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY in Render env vars to keep iPhone subscriptions across redeploys.');
  }

  if (configuredPublicKey !== keys.publicKey) {
    webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey);
    configuredPublicKey = keys.publicKey;
  }

  return { publicKey: keys.publicKey, privateKey: keys.privateKey, subject, fromEnv: false };
}

function getPushStatus() {
  const cfg = getOrCreateVapidConfig();
  const state = loadState();
  const subs = Array.isArray(state.pushSubscriptions) ? state.pushSubscriptions : [];
  return {
    ok: true,
    publicKey: cfg.publicKey,
    fromEnv: cfg.fromEnv,
    subscriberCount: subs.length
  };
}

function savePushSubscription(subscription, userAgent = '') {
  if (!subscription || !subscription.endpoint || !subscription.keys?.p256dh || !subscription.keys?.auth) {
    throw new Error('無效的推播訂閱物件（缺少 endpoint 或 keys）');
  }
  const state = loadState();
  const subs = Array.isArray(state.pushSubscriptions) ? state.pushSubscriptions : [];
  const existingIdx = subs.findIndex((s) => s.endpoint === subscription.endpoint);
  const record = {
    endpoint: subscription.endpoint,
    expirationTime: subscription.expirationTime || null,
    keys: {
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth
    },
    userAgent: String(userAgent || '').slice(0, 160),
    updatedAt: new Date().toISOString()
  };

  if (existingIdx >= 0) subs[existingIdx] = record;
  else subs.unshift(record);

  state.pushSubscriptions = subs.slice(0, 30);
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

async function sendPushNotification({ title, body, url = '/?tab=inbox', tag = 'reelstrip-new-spot' }) {
  try {
    getOrCreateVapidConfig();
    const state = loadState();
    const subs = Array.isArray(state.pushSubscriptions) ? state.pushSubscriptions : [];
    if (subs.length === 0) {
      return { ok: true, sent: 0, failed: 0, removed: 0, note: '尚無已訂閱推播的裝置' };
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

async function notifySpotsAnalyzed(createdSpots = [], sourceLabel = 'AI 解析完成') {
  if (!Array.isArray(createdSpots) || createdSpots.length === 0) return { ok: true, sent: 0 };
  const names = createdSpots
    .slice(0, 3)
    .map((s) => `【${s.title}】(${s.city || '日本'})`)
    .join('、');
  const more = createdSpots.length > 3 ? ` 等 ${createdSpots.length} 處` : '';
  return sendPushNotification({
    title: `✨ 新行程攻略已就緒（+${createdSpots.length} 站）`,
    body: `${names}${more} — ${sourceLabel}，點此開啟旅拾手帖排入行程！`,
    url: '/?tab=inbox',
    tag: `reelstrip-spot-${Date.now()}`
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
