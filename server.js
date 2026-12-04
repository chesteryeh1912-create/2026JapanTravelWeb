require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');

const {
  createUuid,
  loadState,
  saveState,
  ensureHydrated,
  syncCloudNow,
  getStorageMode,
  getCloudSyncStatus,
  getCityCenter,
  addPendingSpot,
  replacePendingWithSpots,
  markPendingError,
  recordWebhookLog
} = require('./src/store');
const { getModelChain, analyzeSpotsWithGemini, askConciergeWithGemini, analyzeImageWithGemini, parseHotelBookingWithGemini } = require('./src/gemini');
const {
  getPushStatus,
  savePushSubscription,
  removePushSubscription,
  sendPushNotification,
  notifySpotsAnalyzed
} = require('./src/push');
const {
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
} = require('./src/auth');
const {
  verifyMetaSignature,
  extractInstagramItems,
  sendInstagramReply,
  subscribeInstagramAccountWebhook
} = require('./src/instagram');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// 保留 rawBody 以驗證 Meta Webhook 的 X-Hub-Signature-256
app.use(
  express.json({
    limit: '12mb',
    verify: (req, res, buf) => {
      req.rawBody = buf;
    }
  })
);

// 智慧偵測內建音樂檔頭（支援使用者替換為任意真實 MP3/M4A，亦相容內建合成冬日音軌）
app.get('/music/:filename', (req, res, next) => {
  const safeName = path.basename(req.params.filename);
  const filePath = path.join(__dirname, 'public', 'music', safeName);
  if (!fs.existsSync(filePath)) return next();

  try {
    const fd = fs.openSync(filePath, 'r');
    const header = Buffer.alloc(12);
    fs.readSync(fd, header, 0, 12, 0);
    fs.closeSync(fd);

    if (header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WAVE') {
      res.setHeader('Content-Type', 'audio/wav');
    } else if (/\.m4a$/i.test(safeName)) {
      res.setHeader('Content-Type', 'audio/mp4');
    } else if (/\.ogg$/i.test(safeName)) {
      res.setHeader('Content-Type', 'audio/ogg');
    } else {
      res.setHeader('Content-Type', 'audio/mpeg');
    }
    res.setHeader('Accept-Ranges', 'bytes');
    return res.sendFile(filePath);
  } catch (err) {
    return next(err);
  }
});

// 靜態檔案服務（前端 SPA 與背景音樂盒音軌）
app.use(express.static(path.join(__dirname, 'public')));

// 確保 API 請求前已完成雲端永久資料載入（避免 Render 重啟後遺失行程）
app.use('/api', async (req, res, next) => {
  try {
    await ensureHydrated();
    ensureAuthInitialized();
  } catch (err) {
    console.error('[Server] ensureHydrated warning:', err.message);
  }
  next();
});

// ---------------------------------------------------------------------------
// Authentication & Account Management APIs
// ---------------------------------------------------------------------------

app.get('/api/auth/me', (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) {
    return res.json({ ok: true, authenticated: false, user: null });
  }
  return res.json({ ok: true, authenticated: true, user: sanitizeUserPublic(user) });
});

app.post('/api/auth/login', (req, res) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  if (!username || !password) {
    return res.status(400).json({ ok: false, error: '請輸入帳號與密碼' });
  }

  const user = authenticateCredentials(username, password);
  if (!user) {
    return res.status(401).json({ ok: false, error: '帳號或密碼錯誤，請重新確認' });
  }

  setSessionCookie(req, res, user);
  return res.json({ ok: true, user: sanitizeUserPublic(user) });
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(res);
  return res.json({ ok: true });
});

// Traveler personal packing checklist endpoint (isolated per account; never edits itinerary)
app.post('/api/traveler/checklist', requireAuth, (req, res) => {
  try {
    const checklist = updateTravelerChecklist(req.user.id, req.body?.checklist);
    return res.json({ ok: true, checklist });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

// Admin-only traveler & password management
app.get('/api/admin/users', requireAdmin, (req, res) => {
  return res.json({ ok: true, users: listAllUsersSanitized() });
});

app.post('/api/admin/users', requireAdmin, async (req, res) => {
  try {
    const saved = upsertTravelerAccount(req.body || {});
    await syncCloudNow();
    return res.json({ ok: true, user: saved, users: listAllUsersSanitized() });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/admin/users/:id', requireAdmin, async (req, res) => {
  try {
    deleteTravelerAccount(req.params.id, req.user.id);
    await syncCloudNow();
    return res.json({ ok: true, users: listAllUsersSanitized() });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/admin/password', requireAdmin, async (req, res) => {
  try {
    const updatedAdmin = updateAdminCredentials(req.body || {});
    setSessionCookie(req, res, updatedAdmin);
    await syncCloudNow();
    return res.json({ ok: true, user: sanitizeUserPublic(updatedAdmin), users: listAllUsersSanitized() });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

// Admin Announcements & Targeted Push to Selected Users
app.post('/api/admin/announcements', requireAdmin, async (req, res) => {
  try {
    const title = String(req.body?.title || '').trim();
    const message = String(req.body?.message || '').trim();
    const level = ['info', 'important', 'urgent'].includes(req.body?.level) ? req.body.level : 'important';
    const sendPush = req.body?.sendPush !== false;
    const rawScope = String(req.body?.targetScope || 'travelers');
    const targetScope = ['all', 'travelers', 'selected'].includes(rawScope) ? rawScope : 'travelers';
    const targetUserIds = Array.isArray(req.body?.targetUserIds) ? req.body.targetUserIds.map(String).filter(Boolean) : [];

    if (!title && !message) {
      return res.status(400).json({ ok: false, error: '請輸入公告標題或內容' });
    }
    if (targetScope === 'selected' && targetUserIds.length === 0) {
      return res.status(400).json({ ok: false, error: '請至少勾選 1 位要接收公告的使用者' });
    }

    const allUsers = listAllUsersSanitized();
    const targetLabel =
      targetScope === 'all'
        ? '全部成員'
        : targetScope === 'travelers'
          ? '全部旅行者'
          : targetUserIds
              .map((uid) => allUsers.find((u) => u.id === uid)?.displayName || uid)
              .join('、');

    const state = loadState();
    const item = {
      id: createUuid('ann'),
      title: title || '行程最新公告',
      message: message || title,
      level,
      targetScope,
      targetUserIds: targetScope === 'selected' ? targetUserIds : [],
      targetLabel,
      authorName: req.user.displayName || '管理者',
      createdAt: new Date().toISOString()
    };

    state.announcements = [item, ...(Array.isArray(state.announcements) ? state.announcements : [])].slice(0, 20);
    saveState(state);
    await syncCloudNow();

    let pushResult = { ok: true, sent: 0 };
    if (sendPush) {
      const icon = level === 'urgent' ? '🚨' : level === 'important' ? '📢' : '📌';
      pushResult = await sendPushNotification({
        title: `${icon} ${item.title}`,
        body: item.message,
        url: '/?tab=planner',
        tag: `reelstrip-ann-${item.id}`,
        targetRole: targetScope === 'all' ? 'all' : 'traveler',
        targetUserIds: targetScope === 'selected' ? targetUserIds : null
      });
    }

    return res.json({
      ok: true,
      announcement: item,
      pushResult,
      state: sanitizeStateForClient(loadState(), req.user)
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.delete('/api/admin/announcements/:id', requireAdmin, async (req, res) => {
  try {
    const state = loadState();
    state.announcements = (state.announcements || []).filter((a) => a.id !== req.params.id);
    saveState(state);
    await syncCloudNow();
    return res.json({ ok: true, state: sanitizeStateForClient(loadState(), req.user) });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/admin/notify-itinerary-update', requireAdmin, async (req, res) => {
  try {
    const title = String(req.body?.title || '🗓️ 行程已更新！').trim();
    const message = String(req.body?.message || '管理者已更新最新日本行程安排，點此開啟旅拾手帖查看最新時間軸！').trim();
    const alsoPostAnnouncement = Boolean(req.body?.alsoPostAnnouncement);

    if (alsoPostAnnouncement) {
      const state = loadState();
      state.announcements = [
        {
          id: createUuid('ann'),
          title,
          message,
          level: 'info',
          authorName: req.user.displayName || '管理者',
          createdAt: new Date().toISOString()
        },
        ...(state.announcements || [])
      ].slice(0, 20);
      saveState(state);
      await syncCloudNow();
    }

    const pushResult = await sendPushNotification({
      title,
      body: message,
      url: '/?tab=planner',
      tag: `reelstrip-itinerary-${Date.now()}`,
      targetRole: 'traveler'
    });

    return res.json({
      ok: true,
      pushResult,
      state: sanitizeStateForClient(loadState(), req.user)
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

function sanitizeStateForClient(state, sessionUser = null) {
  if (!state) return {};
  const { pushConfig, pushSubscriptions, authConfig, ...publicState } = state;
  const isAdmin = sessionUser?.role === 'admin';
  const currentUser = sanitizeUserPublic(sessionUser);

  if (!isAdmin) {
    // Filter announcements so traveler ONLY sees announcements intended for everyone, travelers, or explicitly including them
    const visibleAnnouncements = (Array.isArray(publicState.announcements) ? publicState.announcements : []).filter((a) => {
      const scope = a.targetScope || 'travelers';
      if (scope === 'all' || scope === 'travelers') return true;
      if (scope === 'selected' && Array.isArray(a.targetUserIds)) {
        return a.targetUserIds.includes(currentUser?.id);
      }
      return false;
    });

    // Traveler view: read-only itinerary + own personal profile & own personal checklist; no webhook logs or pending admin queue
    return {
      version: publicState.version,
      isSeedState: publicState.isSeedState,
      updatedAt: publicState.updatedAt,
      items: (publicState.items || []).filter((i) => i.status !== 'pending'),
      days: publicState.days || [],
      tripMeta: publicState.tripMeta || {},
      checklist: Array.isArray(currentUser?.personalChecklist) && currentUser.personalChecklist.length > 0
        ? currentUser.personalChecklist
        : publicState.checklist || [],
      expenses: publicState.expenses || [],
      announcements: visibleAnnouncements,
      recentWebhooks: [],
      currentUser,
      meta: {
        ...buildSystemMeta(),
        pushSubscriberCount: Array.isArray(pushSubscriptions) ? pushSubscriptions.length : 0,
        travelerSubscriberCount: Array.isArray(pushSubscriptions) ? pushSubscriptions.filter((s) => s.role === 'traveler').length : 0
      }
    };
  }

  return {
    ...publicState,
    announcements: Array.isArray(publicState.announcements) ? publicState.announcements : [],
    currentUser,
    meta: {
      ...buildSystemMeta(),
      pushSubscriberCount: Array.isArray(pushSubscriptions) ? pushSubscriptions.length : 0,
      travelerSubscriberCount: Array.isArray(pushSubscriptions) ? pushSubscriptions.filter((s) => s.role === 'traveler').length : 0
    }
  };
}

function requireAuth(req, res, next) {
  const user = getAuthenticatedUser(req);
  if (!user) {
    return res.status(401).json({ ok: false, requireLogin: true, error: '請先登入帳號密碼後再瀏覽行程' });
  }
  req.user = user;
  return next();
}

function requireAdmin(req, res, next) {
  const user = getAuthenticatedUser(req);
  if (!user) {
    return res.status(401).json({ ok: false, requireLogin: true, error: '請先登入帳號密碼' });
  }
  if (user.role !== 'admin') {
    return res.status(403).json({ ok: false, error: '目前為旅行者唯讀模式，僅限管理者修改行程' });
  }
  req.user = user;
  return next();
}

function buildSystemMeta() {
  const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'your_gemini_api_key_here');
  const hasMetaSecret = Boolean(process.env.META_APP_SECRET && process.env.META_APP_SECRET !== 'your_meta_app_secret_here');
  const hasIgToken = Boolean(process.env.IG_ACCESS_TOKEN && process.env.IG_ACCESS_TOKEN !== 'your_instagram_professional_access_token_here');

  return {
    igHandle: process.env.IG_ACCOUNT_HANDLE || '@2026_jp_',
    hasGeminiKey,
    hasMetaSecret,
    hasIgToken,
    storageMode: getStorageMode(),
    cloudSyncStatus: getCloudSyncStatus(),
    webhookPath: '/api/webhooks/instagram',
    modelChain: getModelChain(),
    retryPolicy: {
      on429: '立即停止當前模型重試並切換下一個備援模型',
      on503: '暫時忙碌時單一模型最多指數退避重試 3 次',
      onFail: '永久保留為「待辨認的 Reel」小卡並私訊通知使用者，絕不漏單'
    }
  };
}

async function processIncomingInstagramItem(item, options = {}) {
  const { simulateRateLimit = false } = options;

  // Step 1: 立即先存為「待辨認的 Reel」小卡，確保絕不漏單
  const pendingSpot = addPendingSpot({
    reelUrl: item.reelUrl,
    caption: item.caption,
    source: 'Instagram 小飛機自動匯入',
    senderId: item.senderId
  });

  if (simulateRateLimit) {
    const errMsg = '模擬 429 RESOURCE_EXHAUSTED（配額上限）且備援模型皆忙碌：已安全保留為「待辨認的 Reel」小卡，絕不漏單。';
    markPendingError(pendingSpot.id, errMsg);
    const replyText = '✈️ ReelsTrip AI 已收到您的 Reels！目前 AI 配額繁忙，已先為您安全收進「待辨認小卡」，稍後可至網頁一鍵點擊「現在分析攻略」。';
    const replyResult = await sendInstagramReply(item.senderId, replyText);

    recordWebhookLog({
      senderId: item.senderId || 'ig_simulated_user',
      attachmentType: item.attachmentType || 'ig_reel',
      reelUrl: item.reelUrl,
      status: 'pending_saved',
      spotsCreated: 1,
      modelUsed: 'rate-limit-protected',
      replyMessage: replyResult.message,
      error: errMsg
    });
    return { ok: false, pendingSpot, replyResult };
  }

  // Step 2: 呼叫 Gemini 解析（含 429 立即切備援 / 503 最多重試 3 次）
  const analysis = await analyzeSpotsWithGemini({
    reelUrl: item.reelUrl,
    caption: item.caption
  });

  if (analysis.ok && analysis.spots.length > 0) {
    const createdSpots = replacePendingWithSpots(pendingSpot.id, analysis.spots);
    const summaryNames = createdSpots.map((s) => `【${s.title}】（${s.city}）`).join('、');
    const replyText = `✨ ReelsTrip AI 已解析完成！新增 ${createdSpots.length} 張景點小卡：${summaryNames}，已同步至您的旅拾手帖，歡迎安排進 12 天行程！`;
    const replyResult = await sendInstagramReply(item.senderId, replyText);

    // 同步發送 Web Push 通知至所有已訂閱的 iPhone / 瀏覽器
    const pushResult = await notifySpotsAnalyzed(createdSpots, 'IG 小飛機自動解析');

    recordWebhookLog({
      senderId: item.senderId || 'ig_user',
      attachmentType: item.attachmentType || 'ig_reel',
      reelUrl: item.reelUrl,
      status: 'analyzed',
      spotsCreated: createdSpots.length,
      modelUsed: analysis.modelUsed,
      replyMessage: replyResult.message,
      pushSent: pushResult.sent || 0
    });

    return { ok: true, spots: createdSpots, modelUsed: analysis.modelUsed, replyResult, pushResult };
  }

  // Step 3: 若全部模型失敗，保留為「待辨認」小卡並回覆 IG 通知
  const errorReason = analysis.error || 'Gemini 暫時無法解析此則 Reels';
  markPendingError(pendingSpot.id, errorReason);
  const replyText = '✈️ 已收到您的 Reels！目前 AI 暫時忙碌，已先替您安全保存為「待辨認小卡」，進入旅拾手帖點擊「現在分析攻略」即可補跑解析。';
  const replyResult = await sendInstagramReply(item.senderId, replyText);

  recordWebhookLog({
    senderId: item.senderId || 'ig_user',
    attachmentType: item.attachmentType || 'ig_reel',
    reelUrl: item.reelUrl,
    status: 'pending_saved',
    spotsCreated: 1,
    modelUsed: 'fallback-queued',
    replyMessage: replyResult.message,
    error: errorReason
  });

  return { ok: false, pendingSpot, error: errorReason, replyResult };
}

// ---------------------------------------------------------------------------
// Meta Instagram Webhook Endpoints
// ---------------------------------------------------------------------------

app.get('/api/webhooks/instagram', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const expectedToken = process.env.META_VERIFY_TOKEN || 'reelstrip_verify_token_2026';

  if (mode === 'subscribe' && token === expectedToken) {
    console.log('[Webhook] Meta Instagram subscription verified.');
    return res.status(200).send(challenge);
  }
  console.warn('[Webhook] Verification failed:', { mode, tokenProvided: Boolean(token) });
  return res.sendStatus(403);
});

app.post('/api/webhooks/instagram', (req, res) => {
  console.log('[Webhook] POST /api/webhooks/instagram received:', {
    object: req.body?.object,
    entries: Array.isArray(req.body?.entry) ? req.body.entry.length : 0,
    hasSignature: Boolean(req.get('X-Hub-Signature-256'))
  });

  const sigCheck = verifyMetaSignature(req.rawBody, req.get('X-Hub-Signature-256'));
  if (!sigCheck.valid) {
    console.warn('[Webhook] Invalid X-Hub-Signature-256:', sigCheck.reason);
    return res.status(403).json({ ok: false, error: sigCheck.reason });
  }

  // 立即回傳 200 OK 避免 Meta 超時重送
  res.status(200).send('EVENT_RECEIVED');

  // 非同步解析所有 ig_reel / ig_post / share 附件
  const items = extractInstagramItems(req.body);
  console.log('[Webhook] Extracted items count:', items.length);
  if (items.length === 0) {
    console.log('[Webhook] Raw payload (no reel/post attachment matched):', JSON.stringify(req.body).slice(0, 600));
    return;
  }

  setImmediate(async () => {
    for (const item of items) {
      try {
        await processIncomingInstagramItem(item);
      } catch (err) {
        console.error('[Webhook] Async processing error:', err);
      }
    }
  });
});

// 一鍵呼叫 Meta Graph API 啟用 IG 專業帳號的 messages Webhook 訂閱（subscribed_apps）
app.post('/api/webhooks/instagram/subscribe-account', requireAdmin, async (req, res) => {
  const manualIgId = String(req.body?.igAccountId || '').trim();
  const result = await subscribeInstagramAccountWebhook(manualIgId);
  console.log('[Webhook] subscribe-account result:', JSON.stringify(result));
  return res.status(result.ok ? 200 : 400).json(result);
});

// 模擬 IG 小飛機 Webhook 測試端點（方便前端一鍵驗證端到端流程）
app.post('/api/webhooks/instagram/simulate', requireAdmin, async (req, res) => {
  try {
    const {
      mode = 'analyze',
      reelUrl = 'https://www.instagram.com/reel/WinterJapanDemo2026/',
      caption = '東京表參道冬季香檳金點燈攻略！從原宿天橋拍全景超美，順路喝職人手沖咖啡',
      senderId = 'ig_traveler_demo'
    } = req.body || {};

    const result = await processIncomingInstagramItem(
      {
        senderId,
        attachmentType: 'ig_reel',
        reelUrl,
        caption
      },
      { simulateRateLimit: mode === 'rate_limit' }
    );

    const state = loadState();
    return res.json({
      ok: true,
      mode,
      result,
      state: sanitizeStateForClient(state, req.user)
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// ---------------------------------------------------------------------------
// State & Spot Analysis APIs
// ---------------------------------------------------------------------------

app.get('/api/state', requireAuth, (req, res) => {
  const state = loadState();
  res.json(sanitizeStateForClient(state, req.user));
});

app.post('/api/state', requireAdmin, async (req, res) => {
  try {
    const current = loadState();
    const payload = req.body || {};
    const nextState = saveState({
      ...current,
      items: Array.isArray(payload.items) ? payload.items : current.items,
      days: Array.isArray(payload.days) ? payload.days : current.days,
      tripMeta: payload.tripMeta && typeof payload.tripMeta === 'object' ? payload.tripMeta : current.tripMeta,
      checklist: Array.isArray(payload.checklist) ? payload.checklist : current.checklist,
      expenses: Array.isArray(payload.expenses) ? payload.expenses : current.expenses,
      recentWebhooks: Array.isArray(payload.recentWebhooks) ? payload.recentWebhooks : current.recentWebhooks
    });

    await syncCloudNow();

    res.json({
      ok: true,
      ...sanitizeStateForClient(nextState, req.user)
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/spots/analyze-pending/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const state = loadState();
    const pendingItem = state.items.find((i) => i.id === id);

    if (!pendingItem) {
      return res.status(404).json({ ok: false, error: '找不到指定的待辨認小卡' });
    }

    const analysis = await analyzeSpotsWithGemini({
      reelUrl: pendingItem.reelUrl,
      caption: pendingItem.rawCaption || pendingItem.title,
      userText: req.body?.extraHint || ''
    });

    if (!analysis.ok || analysis.spots.length === 0) {
      markPendingError(id, analysis.error || '解析失敗，請稍後重試');
      const updated = loadState();
      return res.status(503).json({
        ok: false,
        error: analysis.error || '解析失敗',
        attemptLog: analysis.attemptLog,
        state: sanitizeStateForClient(updated, req.user)
      });
    }

    const createdSpots = replacePendingWithSpots(id, analysis.spots);
    const pushResult = await notifySpotsAnalyzed(createdSpots, '待辨認小卡補跑解析');
    const updated = loadState();
    return res.json({
      ok: true,
      spots: createdSpots,
      modelUsed: analysis.modelUsed,
      pushResult,
      state: sanitizeStateForClient(updated, req.user)
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/spots/import', requireAdmin, async (req, res) => {
  try {
    const rawInput = String(req.body?.input || '').trim();
    if (!rawInput) {
      return res.status(400).json({ ok: false, error: '請輸入 Instagram Reels 連結或旅遊文字提示' });
    }

    const urlMatch = rawInput.match(/https?:\/\/[^\s]+/i);
    const reelUrl = urlMatch ? urlMatch[0] : '';
    const textPart = rawInput.replace(reelUrl, '').trim();

    // 先暫存保護再解析
    const pending = addPendingSpot({
      reelUrl,
      caption: textPart || rawInput,
      source: reelUrl.includes('instagram.com') ? 'Instagram 連結手動匯入' : '靈感筆記 AI 拆解'
    });

    const analysis = await analyzeSpotsWithGemini({
      reelUrl,
      caption: textPart,
      userText: rawInput
    });

    if (!analysis.ok || analysis.spots.length === 0) {
      markPendingError(pending.id, analysis.error || 'AI 暫時無法解析，已保存為待辨認小卡');
      const state = loadState();
      return res.status(200).json({
        ok: false,
        savedAsPending: true,
        error: analysis.error,
        state: sanitizeStateForClient(state, req.user)
      });
    }

    const spots = replacePendingWithSpots(pending.id, analysis.spots);
    const pushResult = await notifySpotsAnalyzed(spots, '靈感箱 AI 拆解');
    const state = loadState();
    return res.json({
      ok: true,
      spots,
      modelUsed: analysis.modelUsed,
      pushResult,
      state: sanitizeStateForClient(state, req.user)
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Web Push Notifications (iOS 16.4+ PWA & Desktop Push via VAPID)
// ---------------------------------------------------------------------------

app.get('/api/push/public-key', requireAuth, (req, res) => {
  try {
    return res.json(getPushStatus());
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/push/subscribe', requireAuth, async (req, res) => {
  try {
    const subscription = req.body?.subscription || req.body;
    const count = savePushSubscription(subscription, req.get('user-agent') || '', req.user);
    await syncCloudNow();
    return res.json({ ok: true, subscriberCount: count });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/push/unsubscribe', requireAuth, async (req, res) => {
  try {
    const endpoint = String(req.body?.endpoint || '').trim();
    const count = removePushSubscription(endpoint);
    await syncCloudNow();
    return res.json({ ok: true, subscriberCount: count });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/push/test', requireAuth, async (req, res) => {
  const isAdminUser = req.user.role === 'admin';
  const result = await sendPushNotification({
    title: '✨ 旅拾手帖推播測試成功！',
    body: isAdminUser
      ? '您已綁定管理者推播：靈感箱有新 IG Reels 解析完成會通知您。'
      : '您已綁定旅伴推播：管理者發布行程更新或重要公告時會第一時間通知您！',
    url: isAdminUser ? '/?tab=inbox' : '/?tab=planner',
    tag: `reelstrip-test-${Date.now()}`,
    targetUserId: req.user.id
  });
  return res.status(result.ok ? 200 : 500).json(result);
});

// ---------------------------------------------------------------------------
// AI Travel Concierge, Live Weather & Exchange Rate APIs
// ---------------------------------------------------------------------------

// Admin AI Hotel Booking Screenshot / Text Import (+ optional auto-insert Check-in into Day Timeline)
app.post('/api/admin/hotels/import-ai', requireAdmin, async (req, res) => {
  try {
    const { imageBase64 = '', mimeType = 'image/jpeg', rawText = '', addToTimeline = true } = req.body || {};
    const parsed = await parseHotelBookingWithGemini({ imageBase64, mimeType, rawText });
    if (!parsed.ok || !Array.isArray(parsed.hotels) || parsed.hotels.length === 0) {
      return res.status(400).json({ ok: false, error: parsed.error || '未能解析出住宿訂單' });
    }

    const state = loadState();
    const currentHotels = Array.isArray(state.tripMeta?.hotels) ? [...state.tripMeta.hotels] : [];
    const importedHotels = [];

    for (const h of parsed.hotels) {
      const hotelRecord = {
        id: createUuid('htl'),
        ...h
      };

      // Replace placeholder hotel with matching date/city, otherwise append
      const placeholderIdx = currentHotels.findIndex(
        (ex) =>
          (/點擊編輯/.test(ex.name || '') &&
            ((hotelRecord.checkInDate && ex.checkInDate === hotelRecord.checkInDate) ||
              (hotelRecord.city && (ex.city || '').includes(hotelRecord.city))))
      );

      if (placeholderIdx >= 0) {
        hotelRecord.id = currentHotels[placeholderIdx].id;
        currentHotels[placeholderIdx] = hotelRecord;
      } else {
        currentHotels.push(hotelRecord);
      }
      importedHotels.push(hotelRecord);

      // Optionally insert a Hotel Check-in spot into the matching Day's timeline!
      if (addToTimeline && hotelRecord.checkInDate) {
        const targetDay = (state.days || []).find((d) => d.date === hotelRecord.checkInDate);
        if (targetDay) {
          const alreadyExists = (targetDay.spots || []).some(
            (sp) => sp.hotelId === hotelRecord.id || (sp.title && sp.title.includes(hotelRecord.name))
          );
          if (!alreadyExists) {
            const center = getCityCenter(hotelRecord.city || targetDay.city);
            let lat = center.lat;
            let lng = center.lng;
            // Best-effort quick Nominatim geocode for accurate map pin
            try {
              const q = `${hotelRecord.name} ${hotelRecord.address || hotelRecord.city || ''} Japan`;
              const geoRes = await fetch(
                `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`,
                { headers: { 'User-Agent': 'ReelsTripAI/1.0' }, signal: AbortSignal.timeout(4000) }
              );
              if (geoRes.ok) {
                const list = await geoRes.json();
                if (Array.isArray(list) && list[0]) {
                  lat = Number(list[0].lat) || lat;
                  lng = Number(list[0].lon) || lng;
                }
              }
            } catch {}

            const checkInSpot = {
              id: createUuid('hotelspot'),
              hotelId: hotelRecord.id,
              status: 'scheduled',
              scheduledDayId: targetDay.id,
              title: `🏨 入住：${hotelRecord.name}`,
              city: targetDay.city,
              area: `${targetDay.city}・住宿飯店`,
              address: hotelRecord.address || targetDay.city,
              category: '必訪景點',
              duration: 0.5,
              bestTime: '下午',
              openHours: `入住 ${hotelRecord.checkIn || '15:00'} ／ 退房 ${hotelRecord.checkOut || '11:00'}`,
              transitTip: hotelRecord.phone ? `飯店電話：${hotelRecord.phone}` : '辦理入住與寄放行李',
              tips: [
                hotelRecord.roomType ? `房型：${hotelRecord.roomType}` : '出示護照與訂房編號辦理 Check-in',
                hotelRecord.note || '如需提早抵達可先至櫃檯免費寄放行李'
              ].filter(Boolean),
              note: `${hotelRecord.dates}${hotelRecord.roomType ? ` · ${hotelRecord.roomType}` : ''}`,
              bookingRef: hotelRecord.bookingRef || '',
              userMemo: hotelRecord.phone ? `📞 ${hotelRecord.phone}${hotelRecord.note ? ` · ${hotelRecord.note}` : ''}` : hotelRecord.note || '',
              lat,
              lng,
              customStartTime: hotelRecord.checkIn && /^\d{1,2}:\d{2}$/.test(hotelRecord.checkIn) ? hotelRecord.checkIn : '15:00',
              source: 'AI 住宿訂單匯入',
              reelUrl: '',
              createdAt: new Date().toISOString()
            };
            targetDay.spots.push(checkInSpot);
            state.items.unshift({ ...checkInSpot });
          }
        }
      }
    }

    // Keep hotels sorted chronologically by checkInDate
    currentHotels.sort((a, b) => String(a.checkInDate || '9999').localeCompare(String(b.checkInDate || '9999')));
    state.tripMeta.hotels = currentHotels;
    saveState(state);
    await syncCloudNow();

    return res.json({
      ok: true,
      hotels: importedHotels,
      modelUsed: parsed.modelUsed,
      state: sanitizeStateForClient(loadState(), req.user)
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/concierge/vision', requireAuth, async (req, res) => {
  try {
    const { imageBase64 = '', mimeType = 'image/jpeg', mode = 'menu', question = '', activeDayId = '' } = req.body || {};
    if (!imageBase64) {
      return res.status(400).json({ ok: false, error: '請先拍攝或選擇照片' });
    }
    const state = loadState();
    const activeDay = state.days.find((d) => d.id === activeDayId) || state.days[0];
    const result = await analyzeImageWithGemini({
      imageBase64,
      mimeType,
      mode,
      question,
      city: activeDay?.city || '日本'
    });
    return res.status(result.ok ? 200 : 503).json(result);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/concierge/chat', requireAuth, async (req, res) => {
  try {
    const question = String(req.body?.question || '').trim();
    const activeDayId = String(req.body?.activeDayId || '').trim();
    const history = Array.isArray(req.body?.history) ? req.body.history : [];
    if (!question) {
      return res.status(400).json({ ok: false, error: '請輸入想詢問私人導遊的問題' });
    }

    const state = loadState();
    const activeDay = state.days.find((d) => d.id === activeDayId) || state.days[0] || null;
    const result = await askConciergeWithGemini({
      question,
      activeDay,
      days: state.days,
      items: state.items,
      history
    });

    if (!result.ok) {
      return res.status(503).json({ ok: false, error: result.error || '導遊暫時無法回應' });
    }
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

const WEATHER_CITIES = [
  { city: '東京', lat: 35.6812, lng: 139.7671, winterAvg: '3°C – 11°C', sunset: '16:32' },
  { city: '越後湯澤', lat: 36.9355, lng: 138.8098, winterAvg: '-3°C – 3°C', sunset: '16:33' },
  { city: '札幌', lat: 43.0687, lng: 141.3508, winterAvg: '-6°C – 0°C', sunset: '16:04' },
  { city: '函館', lat: 41.7737, lng: 140.7264, winterAvg: '-4°C – 2°C', sunset: '16:11' },
  { city: '青森', lat: 40.8286, lng: 140.7347, winterAvg: '-3°C – 2°C', sunset: '16:15' }
];
let weatherCache = { fetchedAt: 0, data: null };

function describeWeatherCode(code) {
  const c = Number(code);
  if (c === 0) return { label: '晴朗', icon: '☀️' };
  if ([1, 2].includes(c)) return { label: '多雲時晴', icon: '⛅' };
  if (c === 3) return { label: '陰天', icon: '☁️' };
  if ([45, 48].includes(c)) return { label: '起霧', icon: '🌫️' };
  if ([51, 53, 55, 61, 63, 65, 80, 81, 82].includes(c)) return { label: '降雨', icon: '🌧️' };
  if ([71, 73, 75, 77, 85, 86].includes(c)) return { label: '降雪', icon: '❄️' };
  if ([95, 96, 99].includes(c)) return { label: '雷雨', icon: '⛈️' };
  return { label: '多雲', icon: '🌤️' };
}

app.get('/api/weather', requireAuth, async (req, res) => {
  const now = Date.now();
  if (weatherCache.data && now - weatherCache.fetchedAt < 30 * 60 * 1000) {
    return res.json({ ok: true, cached: true, cities: weatherCache.data });
  }

  try {
    const results = await Promise.all(
      WEATHER_CITIES.map(async (item) => {
        try {
          const url = `https://api.open-meteo.com/v1/forecast?latitude=${item.lat}&longitude=${item.lng}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&timezone=Asia%2FTokyo&forecast_days=3`;
          const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const d = await r.json();
          const curCode = describeWeatherCode(d.current?.weather_code);
          const daily = (d.daily?.time || []).map((date, idx) => ({
            date,
            max: d.daily?.temperature_2m_max?.[idx],
            min: d.daily?.temperature_2m_min?.[idx],
            precip: d.daily?.precipitation_probability_max?.[idx] ?? 0,
            ...describeWeatherCode(d.daily?.weather_code?.[idx])
          }));
          return {
            ...item,
            live: true,
            currentTemp: d.current?.temperature_2m,
            apparentTemp: d.current?.apparent_temperature,
            windSpeed: d.current?.wind_speed_10m,
            condition: curCode.label,
            icon: curCode.icon,
            daily
          };
        } catch {
          return {
            ...item,
            live: false,
            currentTemp: null,
            condition: '冬日氣候參考',
            icon: /東京/.test(item.city) ? '⛅' : '❄️',
            daily: []
          };
        }
      })
    );
    weatherCache = { fetchedAt: now, data: results };
    return res.json({ ok: true, cached: false, cities: results });
  } catch (err) {
    return res.json({ ok: true, cached: false, cities: WEATHER_CITIES.map((c) => ({ ...c, live: false, icon: '❄️', condition: '冬日氣候參考', daily: [] })) });
  }
});

let rateCache = { fetchedAt: 0, rate: 0.215, source: '預設參考匯率' };
app.get('/api/exchange-rate', requireAuth, async (req, res) => {
  const now = Date.now();
  if (now - rateCache.fetchedAt < 6 * 60 * 60 * 1000 && rateCache.fetchedAt > 0) {
    return res.json({ ok: true, ...rateCache, cached: true });
  }
  try {
    const r = await fetch('https://open.er-api.com/v6/latest/JPY', { signal: AbortSignal.timeout(5000) });
    if (r.ok) {
      const data = await r.json();
      const twd = Number(data?.rates?.TWD);
      if (Number.isFinite(twd) && twd > 0.1 && twd < 0.5) {
        rateCache = { fetchedAt: now, rate: Number(twd.toFixed(4)), source: '即時匯率 (open.er-api)' };
        return res.json({ ok: true, ...rateCache, cached: false });
      }
    }
  } catch {
    // Fallback to default reference rate
  }
  return res.json({ ok: true, ...rateCache, cached: false });
});

// ---------------------------------------------------------------------------
// OpenStreetMap Nominatim Geocoding Proxy
// ---------------------------------------------------------------------------

app.get('/api/geocode', requireAuth, async (req, res) => {
  const q = String(req.query.q || '').trim();
  const city = String(req.query.city || '').trim();
  if (!q) {
    return res.status(400).json({ ok: false, error: '缺少搜尋關鍵字 q' });
  }

  const queryText = city && !q.includes(city) ? `${q} ${city} Japan` : `${q} Japan`;
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=3&accept-language=zh-TW,ja,en&q=${encodeURIComponent(queryText)}`;

  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'ReelsTripAI/1.0 (Winter Japan Travel Planner)'
      },
      signal: AbortSignal.timeout(7000)
    });

    if (!response.ok) {
      return res.status(502).json({ ok: false, error: `Nominatim 回應異常 (${response.status})` });
    }

    const list = await response.json();
    if (!Array.isArray(list) || list.length === 0) {
      return res.json({ ok: false, error: '查無精確地標，請嘗試輸入更完整的日文或中文店名/地址' });
    }

    const best = list[0];
    return res.json({
      ok: true,
      lat: Number(best.lat),
      lng: Number(best.lon),
      displayName: best.display_name,
      candidates: list.map((c) => ({
        lat: Number(c.lat),
        lng: Number(c.lon),
        displayName: c.display_name
      }))
    });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: `定位服務連線失敗（${err.message}），將使用城市中心預估座標`
    });
  }
});

// ---------------------------------------------------------------------------
// Built-in Winter Background Music Track Listing
// ---------------------------------------------------------------------------

app.get('/api/music', requireAuth, (req, res) => {
  const musicDir = path.join(__dirname, 'public', 'music');
  const titles = {
    'song1.mp3': '雪國初航 · Winter Nocturne',
    'song2.mp3': '札幌星夜 · Champagne Snow',
    'song3.mp3': '函館港灣 · Warm Hearth'
  };

  const tracks = [];
  if (fs.existsSync(musicDir)) {
    const files = fs.readdirSync(musicDir).filter((f) => /\.(mp3|m4a|wav|ogg)$/i.test(f)).sort();
    for (const file of files) {
      tracks.push({
        id: file,
        title: titles[file] || file.replace(/\.[^.]+$/, ''),
        url: `/music/${encodeURIComponent(file)}`,
        source: '內建冬日曲目'
      });
    }
  }

  res.json({ ok: true, tracks });
});

app.get('/health', (req, res) => {
  res.json({ ok: true, service: 'ReelsTrip AI', time: new Date().toISOString() });
});

// SPA Fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, async () => {
  await ensureHydrated();
  ensureAuthInitialized();
  console.log(`\n✨ ReelsTrip AI（旅拾手帖）已啟動：http://localhost:${PORT}`);
  console.log(`   Storage Mode: ${getStorageMode()}`);
  console.log(`   Webhook Endpoint: http://localhost:${PORT}/api/webhooks/instagram`);
  console.log(`   Model Chain: ${getModelChain().join(' → ')}\n`);
});
