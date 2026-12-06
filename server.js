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
const {
  getModelChain,
  analyzeSpotsWithGemini,
  askConciergeWithGemini,
  analyzeImageWithGemini,
  parseHotelBookingWithGemini,
  parseUniversalBookingWithGemini,
  enrichSpotWithGemini,
  runAssistantCommandWithGemini,
  suggestTransitRouteWithGemini,
  planDetailedTransitRouteWithGemini,
  generateProactiveOptimizationsWithGemini
} = require('./src/gemini');
const {
  findDuplicateSpotGroups,
  applyDeduplication,
  analyzeItineraryHealth
} = require('./src/optimizer');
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
    limit: '35mb',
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
    const message = String(req.body?.message || '管理者已更新最新日本行程安排，點此開啟 JP Travel 查看最新時間軸！').trim();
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
    // 手動在 App 內匯入景點不發推播（避免干擾其他裝置）；僅 IG Webhook 背景自動收件會推播給管理者本人
    const state = loadState();
    return res.json({
      ok: true,
      spots,
      modelUsed: analysis.modelUsed,
      pushResult: { ok: true, sent: 0, skipped: 'manual_import' },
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
    title: '✨ JP Travel 推播測試成功！',
    body: isAdminUser
      ? '您已綁定管理者推播：背景收到新 IG Reels 自動解析完成時會通知您。'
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

async function geocodeBestEffort(query, fallbackLat, fallbackLng) {
  try {
    const geoRes = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`,
      { headers: { 'User-Agent': 'ReelsTripAI/1.0' }, signal: AbortSignal.timeout(4000) }
    );
    if (geoRes.ok) {
      const list = await geoRes.json();
      if (Array.isArray(list) && list[0]) {
        return {
          lat: Number(list[0].lat) || fallbackLat,
          lng: Number(list[0].lon) || fallbackLng
        };
      }
    }
  } catch {}
  return { lat: fallbackLat, lng: fallbackLng };
}

function getBookingMetaStyle(type) {
  const map = {
    hotel: { prefix: '🏨 入住：', areaSuffix: '住宿飯店', category: '必訪景點', source: 'AI 訂單匯入（住宿）', label: '住宿飯店' },
    flight: { prefix: '✈️ 航班：', areaSuffix: '航班行程', category: '必訪景點', source: 'AI 訂單匯入（航班）', label: '航班行程' },
    train: { prefix: '🚄 車票：', areaSuffix: 'JR／新幹線', category: '必訪景點', source: 'AI 訂單匯入（車票）', label: 'JR／車票' },
    luggage: { prefix: '🧳 行李：', areaSuffix: '行李寄送', category: '必訪景點', source: 'AI 訂單匯入（行李寄送）', label: '行李寄送' },
    ticket: { prefix: '🎢 門票：', areaSuffix: '門票預約', category: '必訪景點', source: 'AI 訂單匯入（門票）', label: '樂園／門票' },
    restaurant: { prefix: '🍽️ 訂位：', areaSuffix: '餐廳訂位', category: '美食咖啡', source: 'AI 訂單匯入（餐廳訂位）', label: '餐廳訂位' },
    activity: { prefix: '🎿 活動：', areaSuffix: '體驗預約', category: '必訪景點', source: 'AI 訂單匯入（活動預約）', label: '活動預約' }
  };
  return map[type] || map.activity;
}

// Universal AI Travel Booking Screenshot / Text Import (Hotels, Flights, JR/Trains, Luggage, Tickets, Restaurants, Activities)
async function handleUniversalBookingImport(req, res) {
  try {
    const {
      imageBase64 = '',
      mimeType = 'image/jpeg',
      rawText = '',
      files = [],
      bookingTypeHint = 'auto',
      addToTimeline = true
    } = req.body || {};

    const parsed = await parseUniversalBookingWithGemini({ imageBase64, mimeType, rawText, files, bookingTypeHint });
    if (!parsed.ok || !Array.isArray(parsed.bookings) || parsed.bookings.length === 0) {
      return res.status(400).json({ ok: false, error: parsed.error || '未能解析出訂單或票券內容' });
    }

    const state = loadState();
    const currentHotels = Array.isArray(state.tripMeta?.hotels) ? [...state.tripMeta.hotels] : [];
    const currentFlights = Array.isArray(state.tripMeta?.flights) ? [...state.tripMeta.flights] : [];
    const currentPasses = Array.isArray(state.tripMeta?.passes) ? [...state.tripMeta.passes] : [];
    const importedHotels = [];
    const importedBookings = [];

    for (const b of parsed.bookings) {
      const style = getBookingMetaStyle(b.bookingType);
      const recordId = createUuid(b.bookingType === 'hotel' ? 'htl' : 'bkg');

      // 1) Sync into Trip Vault (Hotels / Flights / Passes)
      if (b.bookingType === 'hotel') {
        const hotelRecord = {
          id: recordId,
          city: b.city,
          checkInDate: b.date,
          checkOutDate: b.endDate,
          dates: b.dates,
          name: b.title,
          address: b.address,
          phone: b.phone,
          bookingRef: b.bookingRef,
          roomType: b.subInfo,
          checkIn: b.startTime || '15:00',
          checkOut: b.endTime || '11:00',
          platform: b.platform,
          note: b.note
        };
        currentHotels.push(hotelRecord);
        importedHotels.push(hotelRecord);
      } else if (b.bookingType === 'flight') {
        const dir = b.direction || (/2027-01/.test(b.date) ? '回程' : '去程');
        const flightRecord = {
          id: recordId,
          direction: dir,
          date: b.date || (dir === '回程' ? '2027-01-02' : '2026-12-22'),
          code: b.bookingRef || b.title,
          route: b.route || b.title,
          time: b.endTime ? `${b.startTime} → ${b.endTime}` : b.startTime || '待確認',
          note: [b.subInfo, b.platform, b.note].filter(Boolean).join(' · ')
        };
        const placeholderIdx = currentFlights.findIndex(
          (f) => f.direction === dir && /待填寫/.test(f.code || '')
        );
        if (placeholderIdx >= 0) {
          flightRecord.id = currentFlights[placeholderIdx].id;
          currentFlights[placeholderIdx] = flightRecord;
        } else {
          currentFlights.push(flightRecord);
        }
      } else if (['train', 'luggage', 'ticket'].includes(b.bookingType)) {
        const passName = `${style.prefix.replace('：', '')} ${b.title}`;
        const detailParts = [
          b.date ? `${b.date}${b.startTime ? ` ${b.startTime}` : ''}${b.endTime ? `–${b.endTime}` : ''}` : '',
          b.route || '',
          b.subInfo || '',
          b.bookingRef ? `編號：${b.bookingRef}` : '',
          b.note || ''
        ].filter(Boolean);
        currentPasses.unshift({
          id: recordId,
          bookingType: b.bookingType,
          name: passName,
          detail: detailParts.join(' · ') || b.address || '已匯入票券／憑證'
        });
      }

      // 2) Create enriched Spot card (inserted into matching Day timeline AND saved in Inbox!)
      const center = getCityCenter(b.city);
      let lat = Number.isFinite(Number(b.lat)) ? Number(b.lat) : center.lat;
      let lng = Number.isFinite(Number(b.lng)) ? Number(b.lng) : center.lng;
      const isDefaultCenter = Math.abs(lat - center.lat) < 0.0005 && Math.abs(lng - center.lng) < 0.0005;
      if (isDefaultCenter && (b.address || b.title)) {
        const geo = await geocodeBestEffort(`${b.title} ${b.address || b.city || ''} Japan`, lat, lng);
        lat = geo.lat;
        lng = geo.lng;
      }

      const startHour = Number((b.startTime || '12:00').split(':')[0]) || 12;
      const bestTime = startHour < 12 ? '上午' : startHour < 16 ? '下午' : startHour < 19 ? '傍晚' : '晚上';
      const targetDay = addToTimeline && b.date ? (state.days || []).find((d) => d.date === b.date) : null;

      const cleanTitle = b.title.startsWith(style.prefix.slice(0, 2)) ? b.title : `${style.prefix}${b.title}`;
      const combinedTips = [
        ...(Array.isArray(b.tips) ? b.tips : []),
        b.subInfo ? `預訂細節：${b.subInfo}` : '',
        b.route ? `路線／航段：${b.route}` : ''
      ]
        .filter(Boolean)
        .slice(0, 4);

      const spotCard = {
        id: createUuid('bkgspot'),
        bookingId: recordId,
        bookingType: b.bookingType,
        status: targetDay ? 'scheduled' : 'want',
        ...(targetDay ? { scheduledDayId: targetDay.id } : {}),
        title: cleanTitle,
        city: targetDay ? targetDay.city : b.city,
        area: `${targetDay ? targetDay.city : b.city}・${style.areaSuffix}`,
        address: b.address || b.route || b.city,
        category: style.category,
        duration: b.duration,
        bestTime,
        openHours:
          b.openHours ||
          (b.bookingType === 'hotel'
            ? `入住 ${b.startTime || '15:00'} ／ 退房 ${b.endTime || '11:00'}`
            : b.startTime
              ? `預約時段 ${b.startTime}${b.endTime ? `–${b.endTime}` : ''}`
              : '依預訂憑證時間'),
        transitTip: b.transitTip || (b.phone ? `聯絡電話：${b.phone}` : b.route || '請依訂單憑證時間提前報到'),
        tips: combinedTips.length > 0 ? combinedTips : ['請提前備妥訂單編號或 QR Code 截圖以利快速報到'],
        trivia: b.trivia || '',
        note: [b.dates !== b.date ? b.dates : '', b.subInfo, b.platform, b.note].filter(Boolean).join(' · ') || style.label,
        estimatedCostJpy: b.estimatedCostJpy || 0,
        bookingRef: b.bookingRef || '',
        userMemo: [b.phone ? `📞 ${b.phone}` : '', b.note].filter(Boolean).join(' · '),
        lat,
        lng,
        customStartTime: targetDay && b.startTime ? b.startTime : '',
        source: style.source,
        reelUrl: '',
        createdAt: new Date().toISOString()
      };

      if (targetDay) {
        const alreadyExists = (targetDay.spots || []).some(
          (sp) => sp.bookingId === recordId || (sp.title === cleanTitle && sp.bookingRef && sp.bookingRef === spotCard.bookingRef)
        );
        if (!alreadyExists) {
          // Insert chronologically by customStartTime if possible
          const toMin = (t) => {
            if (!t || !t.includes(':')) return 9999;
            const [hh, mm] = t.split(':').map(Number);
            return (hh || 0) * 60 + (mm || 0);
          };
          const newMin = toMin(spotCard.customStartTime);
          let insertIdx = targetDay.spots.length;
          if (newMin < 9999) {
            const idx = targetDay.spots.findIndex((sp) => toMin(sp.customStartTime) > newMin);
            if (idx >= 0) insertIdx = idx;
          }
          targetDay.spots.splice(insertIdx, 0, spotCard);
          state.items.unshift({ ...spotCard });
        }
      } else {
        state.items.unshift({ ...spotCard });
      }

      importedBookings.push({ ...b, typeLabel: style.label, scheduledDayNum: targetDay ? targetDay.dayNum : null });
    }

    currentHotels.sort((a, b) => String(a.checkInDate || '9999').localeCompare(String(b.checkInDate || '9999')));
    state.tripMeta.hotels = currentHotels;
    state.tripMeta.flights = currentFlights;
    state.tripMeta.passes = currentPasses;
    saveState(state);
    await syncCloudNow();

    return res.json({
      ok: true,
      bookings: importedBookings,
      hotels: importedHotels,
      modelUsed: parsed.modelUsed,
      state: sanitizeStateForClient(loadState(), req.user)
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
}

app.post('/api/admin/bookings/import-ai', requireAdmin, handleUniversalBookingImport);
app.post('/api/admin/hotels/import-ai', requireAdmin, handleUniversalBookingImport);

// Admin AI Spot Enrichment (Auto-search tips, transit, hours, address & fun trivia/local story for manually inserted or existing spots!)
app.post('/api/admin/spots/enrich', requireAdmin, async (req, res) => {
  try {
    const { spotId = '', title = '', city = '東京', address = '', date = '', customStartTime = '', note = '', category = '' } = req.body || {};
    if (!String(title || '').trim()) {
      return res.status(400).json({ ok: false, error: '請提供景點或活動名稱' });
    }

    const result = await enrichSpotWithGemini({ title, city, address, date, customStartTime, note, category });
    if (!result.ok || !result.enriched) {
      return res.status(503).json({ ok: false, error: result.error || 'AI 補全暫時不可用' });
    }

    const enriched = { ...result.enriched };
    // Best-effort Nominatim coordinate refinement when address was discovered
    const center = getCityCenter(city);
    const looksGeneric = Math.abs((enriched.lat || 0) - center.lat) < 0.0005 && Math.abs((enriched.lng || 0) - center.lng) < 0.0005;
    if (looksGeneric) {
      const geo = await geocodeBestEffort(`${title} ${enriched.address || city} Japan`, enriched.lat, enriched.lng);
      enriched.lat = geo.lat;
      enriched.lng = geo.lng;
    }

    // If spotId is provided, update existing spot in both Inbox (items) and Day Timeline & sync cloud immediately!
    if (spotId) {
      const state = loadState();
      const applyEnrich = (sp) => {
        if (!sp) return;
        if (enriched.area) sp.area = enriched.area;
        if (enriched.address && (!sp.address || sp.address === sp.city || sp.address.includes('詳見地圖'))) {
          sp.address = enriched.address;
        }
        if (enriched.category) sp.category = enriched.category;
        if (enriched.openHours) sp.openHours = enriched.openHours;
        if (enriched.transitTip) sp.transitTip = enriched.transitTip;
        if (enriched.note) sp.note = enriched.note;
        if (Array.isArray(enriched.tips) && enriched.tips.length > 0) sp.tips = enriched.tips;
        if (enriched.trivia) sp.trivia = enriched.trivia;
        if (Number.isFinite(Number(enriched.lat)) && Number.isFinite(Number(enriched.lng))) {
          sp.lat = Number(enriched.lat);
          sp.lng = Number(enriched.lng);
        }
      };
      applyEnrich(state.items.find((i) => i.id === spotId));
      state.days.forEach((d) => applyEnrich(d.spots.find((s) => s.id === spotId)));
      saveState(state);
      await syncCloudNow();

      return res.json({
        ok: true,
        enriched,
        modelUsed: result.modelUsed,
        state: sanitizeStateForClient(loadState(), req.user)
      });
    }

    return res.json({
      ok: true,
      enriched,
      modelUsed: result.modelUsed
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

// ---------------------------------------------------------------------------
// Admin AI Executive Assistant (Natural Language -> Live Itinerary Mutations + 1-Tap Undo!)
// ---------------------------------------------------------------------------
const assistantUndoStore = new Map();

function formatNightsLabelServer(ci, co, fallback = '') {
  if (ci && co) {
    const d1 = Date.parse(`${ci}T00:00:00Z`);
    const d2 = Date.parse(`${co}T00:00:00Z`);
    const s1 = ci.slice(5).replace('-', '/');
    const s2 = co.slice(5).replace('-', '/');
    if (Number.isFinite(d1) && Number.isFinite(d2) && d2 > d1) {
      return `${s1}–${s2}（${Math.round((d2 - d1) / 86400000)} 晚）`;
    }
    return `${s1}–${s2}`;
  }
  return fallback || '待確認日期';
}

function haversineKmServer(aLat, aLng, bLat, bLng) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function findSpotInState(state, spotId, spotTitle) {
  if (spotId) {
    const byId = (state.items || []).find((i) => i.id === spotId);
    if (byId) return byId;
  }
  const q = String(spotTitle || '').trim().toLowerCase();
  if (!q) return null;
  return (
    (state.items || []).find((i) => String(i.title || '').toLowerCase() === q) ||
    (state.items || []).find((i) => String(i.title || '').toLowerCase().includes(q)) ||
    null
  );
}

async function executeAssistantActions(state, actions = []) {
  const logs = [];
  const toMin = (t) => {
    if (!t || !String(t).includes(':')) return 9999;
    const [hh, mm] = String(t).split(':').map(Number);
    return (hh || 0) * 60 + (mm || 0);
  };

  for (const act of actions) {
    if (!act || typeof act !== 'object') continue;
    const type = String(act.type || '').trim();

    if (type === 'set_day_settings') {
      const day = (state.days || []).find((d) => d.id === act.dayId || d.date === act.date);
      if (!day) continue;
      const changes = [];
      if (typeof act.noHotel === 'boolean') {
        day.noHotel = act.noHotel;
        changes.push(act.noHotel ? '取消當日住宿顯示' : '恢復當日住宿顯示');
        if (act.noHotel) {
          // Also remove any hotel check-in spot scheduled on that day
          const beforeLen = (day.spots || []).length;
          const removedIds = new Set();
          day.spots = (day.spots || []).filter((sp) => {
            const isHotelSpot = sp.bookingType === 'hotel' || sp.hotelId || /^🏨\s*入住/.test(sp.title || '');
            if (isHotelSpot) removedIds.add(sp.id);
            return !isHotelSpot;
          });
          if (day.spots.length !== beforeLen) {
            state.items = (state.items || []).filter((i) => !removedIds.has(i.id));
            changes.push('並移除當日飯店入住站點');
          }
        }
      }
      if (act.startTime && /^\d{1,2}:\d{2}$/.test(act.startTime)) {
        day.startTime = act.startTime.padStart(5, '0');
        changes.push(`出發改為 ${day.startTime}`);
      }
      if (act.endTime && /^\d{1,2}:\d{2}$/.test(act.endTime)) {
        day.endTime = act.endTime.padStart(5, '0');
        changes.push(`上限改為 ${day.endTime}`);
      }
      if (act.city && String(act.city).trim()) {
        day.city = String(act.city).trim();
        changes.push(`城市改為 ${day.city}`);
      }
      if (act.subLabel && String(act.subLabel).trim()) {
        day.subLabel = String(act.subLabel).trim();
        day.label = `Day ${day.dayNum} · ${day.shortDate} ${day.subLabel}`;
        changes.push(`標題改為 ${day.subLabel}`);
      }
      if (changes.length > 0) logs.push(`Day ${day.dayNum}（${day.shortDate}）：${changes.join('、')}`);
    } else if (type === 'remove_hotel') {
      const hotels = Array.isArray(state.tripMeta?.hotels) ? [...state.tripMeta.hotels] : [];
      const nextHotels = [];
      let affected = 0;
      for (const h of hotels) {
        const idMatch = act.hotelId && h.id === act.hotelId;
        const nameMatch = act.matchName && String(h.name || '').toLowerCase().includes(String(act.matchName).toLowerCase());
        const cityMatch = act.matchCity && String(h.city || '').includes(String(act.matchCity));
        if (idMatch || nameMatch || (!act.matchDate && cityMatch)) {
          affected += 1;
          logs.push(`已移除住宿「${h.name}」`);
          continue;
        }
        if (act.matchDate) {
          const md = String(act.matchDate).trim();
          if (h.checkInDate === md) {
            affected += 1;
            logs.push(`已移除 ${md} 入住的「${h.name}」`);
            continue;
          }
          if (h.checkInDate && h.checkOutDate && md >= h.checkInDate && md < h.checkOutDate) {
            // Trim checkOutDate to matchDate so that night no longer has a hotel!
            h.checkOutDate = md;
            h.dates = formatNightsLabelServer(h.checkInDate, h.checkOutDate, h.dates);
            affected += 1;
            logs.push(`已將「${h.name}」退房日調整為 ${md}（${h.dates}）`);
          }
        }
        nextHotels.push(h);
      }
      state.tripMeta.hotels = nextHotels;
      if (affected === 0 && act.matchDate) {
        const d = (state.days || []).find((x) => x.date === act.matchDate);
        if (d) d.noHotel = true;
      }
    } else if (type === 'upsert_hotel') {
      const hotels = Array.isArray(state.tripMeta?.hotels) ? [...state.tripMeta.hotels] : [];
      const idx = hotels.findIndex(
        (h) =>
          (act.hotelId && h.id === act.hotelId) ||
          (act.matchName && String(h.name || '').toLowerCase().includes(String(act.matchName).toLowerCase())) ||
          (act.name && String(h.name || '').toLowerCase() === String(act.name).toLowerCase())
      );
      if (idx >= 0) {
        const cur = hotels[idx];
        const next = {
          ...cur,
          ...(act.name ? { name: String(act.name).trim() } : {}),
          ...(act.city ? { city: String(act.city).trim() } : {}),
          ...(act.checkInDate ? { checkInDate: String(act.checkInDate).trim() } : {}),
          ...(act.checkOutDate ? { checkOutDate: String(act.checkOutDate).trim() } : {}),
          ...(act.address !== undefined ? { address: String(act.address).trim() } : {}),
          ...(act.phone !== undefined ? { phone: String(act.phone).trim() } : {}),
          ...(act.bookingRef !== undefined ? { bookingRef: String(act.bookingRef).trim() } : {}),
          ...(act.roomType !== undefined ? { roomType: String(act.roomType).trim() } : {}),
          ...(act.checkIn ? { checkIn: String(act.checkIn).trim() } : {}),
          ...(act.checkOut ? { checkOut: String(act.checkOut).trim() } : {}),
          ...(act.platform !== undefined ? { platform: String(act.platform).trim() } : {}),
          ...(act.note !== undefined ? { note: String(act.note).trim() } : {})
        };
        next.dates = formatNightsLabelServer(next.checkInDate, next.checkOutDate, next.dates);
        hotels[idx] = next;
        logs.push(`已更新住宿「${next.name}」（${next.dates}）`);
      } else if (act.name) {
        const ci = String(act.checkInDate || '').trim();
        const co = String(act.checkOutDate || '').trim();
        const created = {
          id: createUuid('htl'),
          city: String(act.city || '東京').trim(),
          checkInDate: ci,
          checkOutDate: co,
          dates: formatNightsLabelServer(ci, co, '待確認日期'),
          name: String(act.name).trim(),
          address: String(act.address || '').trim(),
          phone: String(act.phone || '').trim(),
          bookingRef: String(act.bookingRef || '').trim(),
          roomType: String(act.roomType || '').trim(),
          checkIn: String(act.checkIn || '15:00').trim(),
          checkOut: String(act.checkOut || '11:00').trim(),
          platform: String(act.platform || '').trim(),
          note: String(act.note || '').trim()
        };
        hotels.push(created);
        logs.push(`已新增住宿「${created.name}」（${created.dates}）`);
      }
      hotels.sort((a, b) => String(a.checkInDate || '9999').localeCompare(String(b.checkInDate || '9999')));
      state.tripMeta.hotels = hotels;
    } else if (type === 'add_spot' && act.title) {
      const targetDay = act.dayId ? (state.days || []).find((d) => d.id === act.dayId || d.date === act.dayId) : null;
      const city = String(act.city || targetDay?.city || '東京').trim();
      const center = getCityCenter(city);
      let lat = Number.isFinite(Number(act.lat)) ? Number(act.lat) : center.lat;
      let lng = Number.isFinite(Number(act.lng)) ? Number(act.lng) : center.lng;
      if (Math.abs(lat - center.lat) < 0.0005 && Math.abs(lng - center.lng) < 0.0005) {
        const geo = await geocodeBestEffort(`${act.title} ${act.address || city} Japan`, lat, lng);
        lat = geo.lat;
        lng = geo.lng;
      }
      const cTime = act.customStartTime && /^\d{1,2}:\d{2}$/.test(act.customStartTime) ? act.customStartTime.padStart(5, '0') : '';
      const newSpot = {
        id: createUuid('aispot'),
        status: targetDay ? 'scheduled' : 'want',
        ...(targetDay ? { scheduledDayId: targetDay.id } : {}),
        title: String(act.title).trim(),
        city,
        area: String(act.area || `${city}・市區`).trim(),
        address: String(act.address || city).trim(),
        category: act.category || '必訪景點',
        duration: Number(act.duration) > 0 ? Number(act.duration) : 1.5,
        bestTime: cTime ? (toMin(cTime) < 720 ? '上午' : toMin(cTime) < 990 ? '下午' : toMin(cTime) < 1140 ? '傍晚' : '晚上') : '下午',
        openHours: String(act.openHours || '請依現場或官網公告為主').trim(),
        transitTip: String(act.transitTip || '建議搭乘大眾運輸或步行前往').trim(),
        tips: Array.isArray(act.tips) && act.tips.length > 0 ? act.tips.map(String) : ['由 AI 助理加入行程'],
        trivia: String(act.trivia || '').trim(),
        note: String(act.note || 'AI 行程助理精選推薦').trim(),
        estimatedCostJpy: Math.max(0, Math.round(Number(act.estimatedCostJpy) || 0)),
        bookingRef: String(act.bookingRef || '').trim(),
        userMemo: String(act.userMemo || '').trim(),
        lat,
        lng,
        customStartTime: cTime,
        source: 'AI 行程助理新增',
        reelUrl: '',
        createdAt: new Date().toISOString()
      };
      if (targetDay) {
        const newMin = toMin(cTime);
        let insertIdx = targetDay.spots.length;
        if (newMin < 9999) {
          const idx = targetDay.spots.findIndex((sp) => toMin(sp.customStartTime) > newMin);
          if (idx >= 0) insertIdx = idx;
        }
        targetDay.spots.splice(insertIdx, 0, newSpot);
        logs.push(`已新增「${newSpot.title}」至 Day ${targetDay.dayNum}${cTime ? ` ${cTime}` : ''}`);
      } else {
        logs.push(`已新增「${newSpot.title}」至靈感箱`);
      }
      state.items.unshift({ ...newSpot });
    } else if (type === 'move_spot') {
      const spot = findSpotInState(state, act.spotId, act.spotTitle);
      const targetDay = (state.days || []).find((d) => d.id === act.targetDayId || d.date === act.targetDayId);
      if (!spot || !targetDay) continue;
      (state.days || []).forEach((d) => {
        d.spots = (d.spots || []).filter((s) => s.id !== spot.id);
      });
      if (act.customStartTime && /^\d{1,2}:\d{2}$/.test(act.customStartTime)) {
        spot.customStartTime = act.customStartTime.padStart(5, '0');
      }
      spot.status = 'scheduled';
      spot.scheduledDayId = targetDay.id;
      const copy = { ...spot };
      const newMin = toMin(copy.customStartTime);
      let insertIdx = targetDay.spots.length;
      if (newMin < 9999) {
        const idx = targetDay.spots.findIndex((sp) => toMin(sp.customStartTime) > newMin);
        if (idx >= 0) insertIdx = idx;
      }
      targetDay.spots.splice(insertIdx, 0, copy);
      logs.push(`已將「${spot.title}」移至 Day ${targetDay.dayNum}${copy.customStartTime ? ` ${copy.customStartTime}` : ''}`);
    } else if (type === 'update_spot' && act.patch && typeof act.patch === 'object') {
      const spot = findSpotInState(state, act.spotId, act.spotTitle);
      if (!spot) continue;
      const allowed = ['title', 'duration', 'customStartTime', 'address', 'transitTip', 'openHours', 'estimatedCostJpy', 'bookingRef', 'userMemo', 'note', 'tips', 'trivia', 'visited', 'transitFromPrev'];
      const applyPatch = (obj) => {
        if (!obj) return;
        for (const k of allowed) {
          if (act.patch[k] !== undefined && act.patch[k] !== null) {
            obj[k] = act.patch[k];
          }
        }
      };
      applyPatch(spot);
      (state.days || []).forEach((d) => applyPatch((d.spots || []).find((s) => s.id === spot.id)));
      logs.push(`已更新景點「${spot.title}」的資訊`);
    } else if (type === 'unschedule_spot') {
      const spot = findSpotInState(state, act.spotId, act.spotTitle);
      if (!spot) continue;
      (state.days || []).forEach((d) => {
        d.spots = (d.spots || []).filter((s) => s.id !== spot.id);
      });
      spot.status = 'want';
      delete spot.scheduledDayId;
      spot.customStartTime = '';
      logs.push(`已將「${spot.title}」移回靈感箱`);
    } else if (type === 'delete_spot') {
      const spot = findSpotInState(state, act.spotId, act.spotTitle);
      if (!spot) continue;
      state.items = (state.items || []).filter((i) => i.id !== spot.id);
      (state.days || []).forEach((d) => {
        d.spots = (d.spots || []).filter((s) => s.id !== spot.id);
      });
      logs.push(`已刪除「${spot.title}」`);
    } else if (type === 'update_flight') {
      const flights = Array.isArray(state.tripMeta?.flights) ? [...state.tripMeta.flights] : [];
      const dir = act.direction === '回程' ? '回程' : '去程';
      const idx = flights.findIndex((f) => f.direction === dir);
      const base = idx >= 0 ? flights[idx] : { id: createUuid('flt'), direction: dir, date: '', code: '', route: '', time: '', note: '' };
      const updated = {
        ...base,
        ...(act.date ? { date: String(act.date).trim() } : {}),
        ...(act.code ? { code: String(act.code).trim() } : {}),
        ...(act.route ? { route: String(act.route).trim() } : {}),
        ...(act.time ? { time: String(act.time).trim() } : {}),
        ...(act.note !== undefined ? { note: String(act.note).trim() } : {})
      };
      if (idx >= 0) flights[idx] = updated;
      else flights.push(updated);
      state.tripMeta.flights = flights;
      logs.push(`已更新${dir}航班：${updated.code}（${updated.time}）`);
    } else if (type === 'add_pass' && act.name) {
      state.tripMeta.passes = [
        { id: createUuid('pass'), name: String(act.name).trim(), detail: String(act.detail || '').trim() },
        ...(state.tripMeta.passes || [])
      ];
      logs.push(`已新增票券「${act.name}」`);
    } else if (type === 'remove_pass' && act.matchName) {
      const q = String(act.matchName).toLowerCase();
      const before = (state.tripMeta.passes || []).length;
      state.tripMeta.passes = (state.tripMeta.passes || []).filter((p) => !String(p.name || '').toLowerCase().includes(q));
      if (state.tripMeta.passes.length !== before) logs.push(`已移除票券「${act.matchName}」`);
    } else if (type === 'add_expense' && act.title && Number(act.amountJpy) > 0) {
      state.expenses = [
        {
          id: createUuid('exp'),
          dayId: act.dayId || 'day-1',
          category: act.category || '餐飲',
          title: String(act.title).trim(),
          amountJpy: Math.round(Number(act.amountJpy)),
          createdAt: new Date().toISOString()
        },
        ...(state.expenses || [])
      ];
      logs.push(`已記帳：${act.title} ¥${Math.round(Number(act.amountJpy)).toLocaleString('zh-TW')}`);
    } else if (type === 'add_checklist' && act.text) {
      state.checklist = [
        { id: createUuid('chk'), category: act.category || '隨身備品', text: String(act.text).trim(), checked: false },
        ...(state.checklist || [])
      ];
      logs.push(`已新增打包清單：「${act.text}」`);
    } else if (type === 'remove_checklist' && act.matchText) {
      const q = String(act.matchText).toLowerCase();
      const before = (state.checklist || []).length;
      state.checklist = (state.checklist || []).filter((c) => !String(c.text || '').toLowerCase().includes(q));
      if (state.checklist.length !== before) logs.push(`已移除打包項目「${act.matchText}」`);
    } else if (type === 'optimize_day_route') {
      const day = (state.days || []).find((d) => d.id === act.dayId);
      if (day && Array.isArray(day.spots) && day.spots.length > 2) {
        const locked = day.spots.filter((s) => Boolean(s.customStartTime)).sort((a, b) => toMin(a.customStartTime) - toMin(b.customStartTime));
        const free = day.spots.filter((s) => !s.customStartTime);
        const orderedFree = [];
        let curLat = day.lat;
        let curLng = day.lng;
        const pool = [...free];
        while (pool.length > 0) {
          let bestIdx = 0;
          let bestD = Infinity;
          pool.forEach((s, i) => {
            const d = haversineKmServer(curLat, curLng, Number(s.lat) || day.lat, Number(s.lng) || day.lng);
            if (d < bestD) {
              bestD = d;
              bestIdx = i;
            }
          });
          const [picked] = pool.splice(bestIdx, 1);
          orderedFree.push(picked);
          curLat = Number(picked.lat) || curLat;
          curLng = Number(picked.lng) || curLng;
        }
        day.spots = [...locked, ...orderedFree];
        logs.push(`已將 Day ${day.dayNum} 景點順路最佳化重排`);
      }
    } else if (type === 'update_trip_meta') {
      if (act.title) state.tripMeta.title = String(act.title).trim();
      if (act.subtitle) state.tripMeta.subtitle = String(act.subtitle).trim();
      if (act.travelers) state.tripMeta.travelers = String(act.travelers).trim();
      if (Number(act.currencyRate) > 0) state.tripMeta.currencyRate = Number(act.currencyRate);
      logs.push('已更新旅程基本資訊');
    } else if (type === 'set_transit') {
      const allowedModes = ['same_venue', 'walk', 'subway', 'shinkansen', 'taxi', 'bus', 'flight', 'none'];
      const modeLabels = {
        same_venue: '同場館／航廈內',
        walk: '步行',
        subway: '地鐵／電車',
        shinkansen: 'JR／新幹線',
        taxi: '計程車／包車',
        bus: '巴士／接駁車',
        flight: '飛機',
        none: '無需通勤'
      };
      const targetDay = act.dayId ? (state.days || []).find((d) => d.id === act.dayId || d.date === act.dayId) : null;
      let targetSpot = null;
      if (targetDay) {
        targetSpot =
          (act.spotId && (targetDay.spots || []).find((s) => s.id === act.spotId)) ||
          (act.spotTitle &&
            (targetDay.spots || []).find((s) => String(s.title || '').toLowerCase().includes(String(act.spotTitle).toLowerCase()))) ||
          null;
      }
      if (!targetSpot) {
        targetSpot = findSpotInState(state, act.spotId, act.spotTitle);
      }
      if (!targetSpot) continue;

      const applyTransit = (obj) => {
        if (!obj) return;
        if (act.resetAuto) {
          delete obj.transitFromPrev;
          return;
        }
        const cur = obj.transitFromPrev && typeof obj.transitFromPrev === 'object' ? obj.transitFromPrev : {};
        const nextMode = allowedModes.includes(act.mode) ? act.mode : cur.mode || 'subway';
        const nextMins =
          nextMode === 'none'
            ? 0
            : Number.isFinite(Number(act.minutes)) && Number(act.minutes) >= 0
              ? Math.round(Number(act.minutes))
              : Number.isFinite(Number(cur.minutes))
                ? cur.minutes
                : 10;
        obj.transitFromPrev = {
          mode: nextMode,
          minutes: nextMins,
          route: act.route !== undefined ? String(act.route || '').trim() : cur.route || ''
        };
      };

      applyTransit(targetSpot);
      applyTransit((state.items || []).find((i) => i.id === targetSpot.id));
      (state.days || []).forEach((d) => applyTransit((d.spots || []).find((s) => s.id === targetSpot.id)));

      if (act.resetAuto) {
        logs.push(`已將前往「${targetSpot.title}」的通勤恢復為自動估算`);
      } else {
        const tf = targetSpot.transitFromPrev;
        logs.push(
          `前往「${targetSpot.title}」交通已改為：${modeLabels[tf.mode] || tf.mode} ${tf.minutes} 分鐘${tf.route ? `（${tf.route}）` : ''}`
        );
      }
    } else if (type === 'deduplicate_spots') {
      const dedupRes = applyDeduplication(state, Array.isArray(act.groupIds) ? act.groupIds : null);
      if (dedupRes.removedCount > 0) {
        logs.push(...dedupRes.logs);
      }
    }
  }

  return logs;
}

function createUndoSnapshot(state) {
  const undoId = createUuid('undo');
  assistantUndoStore.set(undoId, {
    items: JSON.parse(JSON.stringify(state.items || [])),
    days: JSON.parse(JSON.stringify(state.days || [])),
    tripMeta: JSON.parse(JSON.stringify(state.tripMeta || {})),
    checklist: JSON.parse(JSON.stringify(state.checklist || [])),
    expenses: JSON.parse(JSON.stringify(state.expenses || []))
  });
  if (assistantUndoStore.size > 20) {
    const oldestKey = assistantUndoStore.keys().next().value;
    assistantUndoStore.delete(oldestKey);
  }
  return undoId;
}

app.post('/api/admin/assistant/command', requireAdmin, async (req, res) => {
  try {
    const message = String(req.body?.message || '').trim();
    const history = Array.isArray(req.body?.history) ? req.body.history : [];
    const activeDayId = String(req.body?.activeDayId || 'day-1');
    if (!message) {
      return res.status(400).json({ ok: false, error: '請輸入想請 AI 助理執行的指令' });
    }

    const state = loadState();
    const aiRes = await runAssistantCommandWithGemini({ message, history, state, activeDayId });
    if (!aiRes.ok) {
      return res.status(503).json({ ok: false, error: aiRes.error || 'AI 助理暫時忙碌' });
    }

    let executedLogs = [];
    let undoId = '';
    if (Array.isArray(aiRes.actions) && aiRes.actions.length > 0) {
      // Save pre-mutation snapshot for 1-tap Undo!
      undoId = createUuid('undo');
      assistantUndoStore.set(undoId, {
        items: JSON.parse(JSON.stringify(state.items || [])),
        days: JSON.parse(JSON.stringify(state.days || [])),
        tripMeta: JSON.parse(JSON.stringify(state.tripMeta || {})),
        checklist: JSON.parse(JSON.stringify(state.checklist || [])),
        expenses: JSON.parse(JSON.stringify(state.expenses || []))
      });
      if (assistantUndoStore.size > 20) {
        const oldestKey = assistantUndoStore.keys().next().value;
        assistantUndoStore.delete(oldestKey);
      }

      executedLogs = await executeAssistantActions(state, aiRes.actions);
      if (executedLogs.length > 0) {
        saveState(state);
        await syncCloudNow();
      } else {
        assistantUndoStore.delete(undoId);
        undoId = '';
      }
    }

    return res.json({
      ok: true,
      reply: aiRes.reply,
      executedLogs,
      undoId,
      modelUsed: aiRes.modelUsed,
      state: sanitizeStateForClient(loadState(), req.user)
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/admin/assistant/undo', requireAdmin, async (req, res) => {
  try {
    const undoId = String(req.body?.undoId || '').trim();
    const snap = assistantUndoStore.get(undoId);
    if (!snap) {
      return res.status(404).json({ ok: false, error: '找不到可復原的紀錄（可能已過期或已復原）' });
    }
    const state = loadState();
    state.items = snap.items;
    state.days = snap.days;
    state.tripMeta = snap.tripMeta;
    state.checklist = snap.checklist;
    state.expenses = snap.expenses;
    assistantUndoStore.delete(undoId);
    saveState(state);
    await syncCloudNow();

    return res.json({
      ok: true,
      state: sanitizeStateForClient(loadState(), req.user)
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// Proactive Itinerary Health Scanner (Instant 0ms deterministic scan: duplicates, backtracking, sunset, wrong-city, gaps)
app.get('/api/admin/optimize/health', requireAdmin, (req, res) => {
  try {
    const state = loadState();
    const report = analyzeItineraryHealth(state);
    return res.json({ ok: true, report });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// Smart Lossless Spot Deduplication (Preview or Execute with 1-Tap Undo)
app.post('/api/admin/deduplicate', requireAdmin, async (req, res) => {
  try {
    const preview = Boolean(req.body?.preview);
    const groupIds = Array.isArray(req.body?.groupIds) ? req.body.groupIds : null;
    const state = loadState();

    if (preview) {
      const groups = findDuplicateSpotGroups(state);
      return res.json({
        ok: true,
        duplicateGroups: groups,
        totalRemovable: groups.reduce((acc, g) => acc + g.remove.length, 0)
      });
    }

    const undoId = createUndoSnapshot(state);
    const result = applyDeduplication(state, groupIds);
    if (result.removedCount === 0) {
      assistantUndoStore.delete(undoId);
      return res.json({
        ok: true,
        removedCount: 0,
        mergedGroups: 0,
        logs: [],
        undoId: '',
        report: analyzeItineraryHealth(state),
        state: sanitizeStateForClient(state, req.user)
      });
    }

    saveState(state);
    await syncCloudNow();
    const fresh = loadState();
    return res.json({
      ok: true,
      removedCount: result.removedCount,
      mergedGroups: result.mergedGroups,
      logs: result.logs,
      undoId,
      report: analyzeItineraryHealth(fresh),
      state: sanitizeStateForClient(fresh, req.user)
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// Deep Proactive AI + Deterministic Itinerary Optimization Recommendations
app.post('/api/admin/optimize/recommend', requireAdmin, async (req, res) => {
  try {
    const state = loadState();
    const report = analyzeItineraryHealth(state);
    const aiRes = await generateProactiveOptimizationsWithGemini({ state, healthReport: report });
    return res.json({
      ok: true,
      report,
      aiSummary: aiRes.summary || '',
      aiRecommendations: aiRes.aiRecommendations || [],
      modelUsed: aiRes.modelUsed || 'rule-engine'
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// One-Tap Execute Any Optimization Recommendation Action(s) with 1-Tap Undo
app.post('/api/admin/optimize/apply', requireAdmin, async (req, res) => {
  try {
    const actions = Array.isArray(req.body?.actions) ? req.body.actions : [];
    if (actions.length === 0) {
      return res.status(400).json({ ok: false, error: '沒有可執行的優化動作' });
    }

    const state = loadState();
    const undoId = createUndoSnapshot(state);
    const executedLogs = await executeAssistantActions(state, actions);

    if (executedLogs.length === 0) {
      assistantUndoStore.delete(undoId);
      return res.json({
        ok: true,
        executedLogs: [],
        undoId: '',
        report: analyzeItineraryHealth(state),
        state: sanitizeStateForClient(state, req.user)
      });
    }

    saveState(state);
    await syncCloudNow();
    const fresh = loadState();
    return res.json({
      ok: true,
      executedLogs,
      undoId,
      report: analyzeItineraryHealth(fresh),
      state: sanitizeStateForClient(fresh, req.user)
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// In-App Google Maps + Step-by-Step Transit Route Planner (Zero Redirect Required! Available to Admin & Travelers)
app.post('/api/transit/plan', requireAuth, async (req, res) => {
  try {
    const {
      origin = '',
      destination = '',
      mode = 'transit',
      departureDate = '',
      departureTime = '',
      city = ''
    } = req.body || {};
    const result = await planDetailedTransitRouteWithGemini({
      origin,
      destination,
      mode,
      departureDate,
      departureTime,
      city
    });
    if (!result.ok) {
      return res.status(400).json(result);
    }
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/admin/transit/suggest', requireAdmin, async (req, res) => {
  try {
    const { fromSpot = {}, toSpot = {}, mode = 'subway', city = '東京' } = req.body || {};
    const result = await suggestTransitRouteWithGemini({ fromSpot, toSpot, mode, city });
    if (!result.ok) {
      return res.status(503).json({ ok: false, error: result.error || '無法估算路線' });
    }
    return res.json(result);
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
