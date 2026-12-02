require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');

const {
  loadState,
  saveState,
  addPendingSpot,
  replacePendingWithSpots,
  markPendingError,
  recordWebhookLog
} = require('./src/store');
const { getModelChain, analyzeSpotsWithGemini } = require('./src/gemini');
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
    limit: '5mb',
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

function buildSystemMeta() {
  const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'your_gemini_api_key_here');
  const hasMetaSecret = Boolean(process.env.META_APP_SECRET && process.env.META_APP_SECRET !== 'your_meta_app_secret_here');
  const hasIgToken = Boolean(process.env.IG_ACCESS_TOKEN && process.env.IG_ACCESS_TOKEN !== 'your_instagram_professional_access_token_here');

  return {
    igHandle: process.env.IG_ACCOUNT_HANDLE || '@2026_jp_',
    hasGeminiKey,
    hasMetaSecret,
    hasIgToken,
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

    recordWebhookLog({
      senderId: item.senderId || 'ig_user',
      attachmentType: item.attachmentType || 'ig_reel',
      reelUrl: item.reelUrl,
      status: 'analyzed',
      spotsCreated: createdSpots.length,
      modelUsed: analysis.modelUsed,
      replyMessage: replyResult.message
    });

    return { ok: true, spots: createdSpots, modelUsed: analysis.modelUsed, replyResult };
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
app.post('/api/webhooks/instagram/subscribe-account', async (req, res) => {
  const manualIgId = String(req.body?.igAccountId || '').trim();
  const result = await subscribeInstagramAccountWebhook(manualIgId);
  console.log('[Webhook] subscribe-account result:', JSON.stringify(result));
  return res.status(result.ok ? 200 : 400).json(result);
});

// 模擬 IG 小飛機 Webhook 測試端點（方便前端一鍵驗證端到端流程）
app.post('/api/webhooks/instagram/simulate', async (req, res) => {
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
      state: { ...state, meta: buildSystemMeta() }
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// ---------------------------------------------------------------------------
// State & Spot Analysis APIs
// ---------------------------------------------------------------------------

app.get('/api/state', (req, res) => {
  const state = loadState();
  res.json({
    ...state,
    meta: buildSystemMeta()
  });
});

app.post('/api/state', (req, res) => {
  try {
    const current = loadState();
    const payload = req.body || {};
    const nextState = saveState({
      ...current,
      items: Array.isArray(payload.items) ? payload.items : current.items,
      days: Array.isArray(payload.days) ? payload.days : current.days,
      recentWebhooks: Array.isArray(payload.recentWebhooks) ? payload.recentWebhooks : current.recentWebhooks
    });

    res.json({
      ok: true,
      ...nextState,
      meta: buildSystemMeta()
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/spots/analyze-pending/:id', async (req, res) => {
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
        state: { ...updated, meta: buildSystemMeta() }
      });
    }

    const createdSpots = replacePendingWithSpots(id, analysis.spots);
    const updated = loadState();
    return res.json({
      ok: true,
      spots: createdSpots,
      modelUsed: analysis.modelUsed,
      state: { ...updated, meta: buildSystemMeta() }
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/spots/import', async (req, res) => {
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
        state: { ...state, meta: buildSystemMeta() }
      });
    }

    const spots = replacePendingWithSpots(pending.id, analysis.spots);
    const state = loadState();
    return res.json({
      ok: true,
      spots,
      modelUsed: analysis.modelUsed,
      state: { ...state, meta: buildSystemMeta() }
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// ---------------------------------------------------------------------------
// OpenStreetMap Nominatim Geocoding Proxy
// ---------------------------------------------------------------------------

app.get('/api/geocode', async (req, res) => {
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

app.get('/api/music', (req, res) => {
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

app.listen(PORT, () => {
  loadState();
  console.log(`\n✨ ReelsTrip AI（旅拾手帖）已啟動：http://localhost:${PORT}`);
  console.log(`   Webhook Endpoint: http://localhost:${PORT}/api/webhooks/instagram`);
  console.log(`   Model Chain: ${getModelChain().join(' → ')}\n`);
});
