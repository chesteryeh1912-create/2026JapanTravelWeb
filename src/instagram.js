const crypto = require('crypto');

/**
 * 驗證 Meta Webhook 的 X-Hub-Signature-256 請求簽章
 */
function verifyMetaSignature(rawBody, signatureHeader) {
  const appSecret = process.env.META_APP_SECRET;
  if (!appSecret || appSecret === 'your_meta_app_secret_here') {
    return { valid: true, skipped: true, reason: 'META_APP_SECRET 尚未設定，已略過簽章比對（僅建議於本機開發模式）' };
  }

  if (!signatureHeader || !rawBody) {
    return { valid: false, skipped: false, reason: '缺少 X-Hub-Signature-256 標頭或原始請求內容' };
  }

  const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const sigBuf = Buffer.from(signatureHeader);
  const expBuf = Buffer.from(expected);

  if (sigBuf.length !== expBuf.length) {
    return { valid: false, skipped: false, reason: '簽章長度不符' };
  }

  const valid = crypto.timingSafeEqual(sigBuf, expBuf);
  return { valid, skipped: false, reason: valid ? 'OK' : 'HMAC-SHA256 簽章驗證失敗' };
}

/**
 * 從 Meta Instagram Messaging Webhook Payload 萃取 ig_reel / ig_post / share / video 等附件或貼文連結
 */
function extractInstagramItems(payload) {
  const extracted = [];
  const entries = Array.isArray(payload?.entry) ? payload.entry : [];

  for (const entry of entries) {
    const messagingList = Array.isArray(entry?.messaging) ? entry.messaging : [];
    for (const event of messagingList) {
      // 忽略自己發出的 echo 訊息
      if (event?.message?.is_echo) continue;

      const senderId = event?.sender?.id || '';
      const message = event?.message;
      if (!message) continue;

      const textCaption = message.text || '';
      const attachments = Array.isArray(message.attachments) ? message.attachments : [];

      for (const att of attachments) {
        const type = att?.type || 'unknown';
        const url = att?.payload?.url || att?.payload?.reel_video_id || '';
        const title = att?.payload?.title || textCaption || '';
        const supportedTypes = ['ig_reel', 'ig_post', 'share', 'media_share', 'video', 'fallback', 'template'];

        if (supportedTypes.includes(type) || url) {
          extracted.push({
            senderId,
            attachmentType: type,
            reelUrl: url,
            caption: title
          });
        }
      }

      // 若使用者直接貼上 Instagram Reels/Post 連結文字，或純文字旅遊靈感
      if (attachments.length === 0 && textCaption) {
        const urlMatch = textCaption.match(/https?:\/\/(?:www\.)?instagram\.com\/(?:reel|reels|p|tv)\/[^\s]+/i);
        if (urlMatch) {
          extracted.push({
            senderId,
            attachmentType: 'text_link',
            reelUrl: urlMatch[0],
            caption: textCaption.replace(urlMatch[0], '').trim()
          });
        }
      }
    }

    // 相容部分 Meta Test Webhook 或 changes 格式
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const ch of changes) {
      if (ch?.field === 'messages' && ch?.value) {
        const v = ch.value;
        if (v?.message?.is_echo) continue;
        const senderId = v?.sender?.id || '';
        const text = v?.message?.text || '';
        const atts = Array.isArray(v?.message?.attachments) ? v.message.attachments : [];
        for (const att of atts) {
          extracted.push({
            senderId,
            attachmentType: att?.type || 'ig_reel',
            reelUrl: att?.payload?.url || '',
            caption: att?.payload?.title || text
          });
        }
        if (atts.length === 0 && text) {
          const urlMatch = text.match(/https?:\/\/(?:www\.)?instagram\.com\/(?:reel|reels|p|tv)\/[^\s]+/i);
          if (urlMatch) {
            extracted.push({
              senderId,
              attachmentType: 'text_link',
              reelUrl: urlMatch[0],
              caption: text.replace(urlMatch[0], '').trim()
            });
          }
        }
      }
    }
  }

  return extracted;
}

/**
 * 判斷 Token 類型：
 * - EAA... 開頭為 Facebook Graph API（綁定粉專 / Messenger API for Instagram），端點為 graph.facebook.com
 * - IG... 開頭為新版 Instagram Login API，端點為 graph.instagram.com
 */
function getGraphApiBase(token) {
  return String(token || '').trim().startsWith('EAA')
    ? 'https://graph.facebook.com/v21.0'
    : 'https://graph.instagram.com/v21.0';
}

let cachedUnifiedContext = null;

/**
 * 解析 Meta Unified Login（Business Integration System User EAA... Token）或粉專 Page Token：
 * 優先順序：
 * 1. 環境變數 IG_ACCOUNT_ID 或手動傳入的 manualIgId
 * 2. 透過 debug_token 的 granular_scopes[].target_ids 自動偵測已授權的 IG 商業帳號 ID
 * 3. 透過 /me/accounts 找出綁定 IG 的粉專與 Page Token
 */
async function resolveFacebookPageContext(token, manualIgId = '') {
  const base = 'https://graph.facebook.com/v21.0';
  const explicitId = String(manualIgId || process.env.IG_ACCOUNT_ID || '').trim();

  if (!manualIgId && cachedUnifiedContext && cachedUnifiedContext.sourceToken === token) {
    return cachedUnifiedContext;
  }

  // 1. 若已有明確 IG_ACCOUNT_ID（Unified Login 最穩定的做法）
  if (explicitId) {
    let igUsername = process.env.IG_ACCOUNT_HANDLE || explicitId;
    try {
      const infoRes = await fetch(
        `${base}/${encodeURIComponent(explicitId)}?fields=id,username,name&access_token=${encodeURIComponent(token)}`
      );
      const infoData = await infoRes.json().catch(() => ({}));
      if (infoRes.ok && (infoData.username || infoData.name)) {
        igUsername = infoData.username ? `@${infoData.username}` : infoData.name;
      }
    } catch {}

    const resolved = {
      ok: true,
      sourceToken: token,
      tokenType: 'unified_login_explicit_ig_id',
      targetId: explicitId,
      replyToken: token,
      displayLabel: igUsername
    };
    cachedUnifiedContext = resolved;
    return resolved;
  }

  // 2. 透過 debug_token 自動從 granular_scopes.target_ids 找 Unified Login 授權的 IG 帳號 ID
  try {
    const dbgRes = await fetch(
      `${base}/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(token)}`
    );
    const dbgData = await dbgRes.json().catch(() => ({}));
    const scopes = Array.isArray(dbgData?.data?.granular_scopes) ? dbgData.data.granular_scopes : [];

    // 優先取 instagram_business_manage_messages / instagram_manage_messages / instagram_business_basic 的 target_ids
    const preferredScope =
      scopes.find((s) => /instagram.*message/i.test(s.scope) && Array.isArray(s.target_ids) && s.target_ids.length > 0) ||
      scopes.find((s) => /instagram/i.test(s.scope) && Array.isArray(s.target_ids) && s.target_ids.length > 0) ||
      scopes.find((s) => Array.isArray(s.target_ids) && s.target_ids.length > 0);

    if (preferredScope && preferredScope.target_ids[0]) {
      const igId = String(preferredScope.target_ids[0]);
      let igUsername = process.env.IG_ACCOUNT_HANDLE || igId;
      try {
        const infoRes = await fetch(
          `${base}/${encodeURIComponent(igId)}?fields=id,username,name&access_token=${encodeURIComponent(token)}`
        );
        const infoData = await infoRes.json().catch(() => ({}));
        if (infoRes.ok && (infoData.username || infoData.name)) {
          igUsername = infoData.username ? `@${infoData.username}` : infoData.name;
        }
      } catch {}

      const resolved = {
        ok: true,
        sourceToken: token,
        tokenType: 'unified_login_system_user',
        targetId: igId,
        replyToken: token,
        displayLabel: `${igUsername}（Unified Login）`,
        detectedScope: preferredScope.scope
      };
      cachedUnifiedContext = resolved;
      return resolved;
    }
  } catch {}

  // 3. 嘗試 /me/accounts（傳統粉專 User Token）
  const accRes = await fetch(
    `${base}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&access_token=${encodeURIComponent(token)}`
  );
  const accData = await accRes.json().catch(() => ({}));
  if (accRes.ok && Array.isArray(accData?.data) && accData.data.length > 0) {
    const pages = accData.data;
    const matched = pages.find((p) => p.instagram_business_account) || pages[0];
    const resolved = {
      ok: true,
      sourceToken: token,
      tokenType: 'user_token_resolved_to_page',
      targetId: matched.id,
      replyToken: matched.access_token || token,
      displayLabel: matched.instagram_business_account?.username
        ? `@${matched.instagram_business_account.username}（粉專：${matched.name}）`
        : matched.name
    };
    cachedUnifiedContext = resolved;
    return resolved;
  }

  // 4. 最後嘗試 /me（Page Token）
  const meRes = await fetch(`${base}/me?fields=id,name&access_token=${encodeURIComponent(token)}`);
  const meData = await meRes.json().catch(() => ({}));
  if (meRes.ok && meData?.id) {
    const resolved = {
      ok: true,
      sourceToken: token,
      tokenType: 'page_token',
      targetId: meData.id,
      replyToken: token,
      displayLabel: meData.name || meData.id
    };
    cachedUnifiedContext = resolved;
    return resolved;
  }

  return {
    ok: false,
    step: 'resolve_ig_id',
    error: '無法自動取得 IG 帳號 ID，請在下方輸入框填入 Meta「2. 產生存取權杖」顯示的 Instagram 編號（數字 ID），或在 Render 新增環境變數 IG_ACCOUNT_ID。'
  };
}

/**
 * 呼叫 Meta Graph API 啟用此 Instagram 專業帳號的 messages Webhook 訂閱（/subscribed_apps）
 */
async function subscribeInstagramAccountWebhook(manualIgId = '') {
  const token = (process.env.IG_ACCESS_TOKEN || '').trim();
  if (!token || token === 'your_instagram_professional_access_token_here') {
    return { ok: false, error: '尚未設定 IG_ACCESS_TOKEN，請先於 Render Environment 填入後再試' };
  }

  const isFacebookToken = token.startsWith('EAA');
  const base = getGraphApiBase(token);

  try {
    if (isFacebookToken) {
      cachedUnifiedContext = null;
      const ctx = await resolveFacebookPageContext(token, manualIgId);
      if (!ctx.ok) return ctx;

      const subRes = await fetch(
        `${base}/${encodeURIComponent(ctx.targetId)}/subscribed_apps?subscribed_fields=messages&access_token=${encodeURIComponent(ctx.replyToken)}`,
        { method: 'POST' }
      );
      const subData = await subRes.json().catch(() => ({}));

      if (!subRes.ok) {
        return {
          ok: false,
          step: 'fb_subscribe_apps',
          tokenType: ctx.tokenType,
          igAccountId: ctx.targetId,
          username: ctx.displayLabel,
          status: subRes.status,
          error: subData?.error?.message || `訂閱 Webhook 失敗 (HTTP ${subRes.status})`,
          raw: subData
        };
      }

      return {
        ok: true,
        mode: 'unified_login_graph_facebook',
        tokenType: ctx.tokenType,
        igAccountId: ctx.targetId,
        username: ctx.displayLabel,
        result: subData
      };
    }

    // IG... Token 走 graph.instagram.com
    const meRes = await fetch(
      `${base}/me?fields=id,user_id,username&access_token=${encodeURIComponent(token)}`
    );
    const meData = await meRes.json().catch(() => ({}));
    if (!meRes.ok) {
      return {
        ok: false,
        step: 'ig_fetch_me',
        status: meRes.status,
        error: meData?.error?.message || `查詢 IG 帳號失敗 (HTTP ${meRes.status})`,
        raw: meData
      };
    }

    const igAccountId = manualIgId || meData.user_id || meData.id;
    const username = meData.username ? `@${meData.username}` : igAccountId;

    const subRes = await fetch(
      `${base}/${encodeURIComponent(igAccountId)}/subscribed_apps?subscribed_fields=messages&access_token=${encodeURIComponent(token)}`,
      { method: 'POST' }
    );
    const subData = await subRes.json().catch(() => ({}));

    if (!subRes.ok) {
      return {
        ok: false,
        step: 'ig_subscribe_apps',
        igAccountId,
        username,
        status: subRes.status,
        error: subData?.error?.message || `訂閱 Webhook 失敗 (HTTP ${subRes.status})`,
        raw: subData
      };
    }

    return {
      ok: true,
      mode: 'instagram_login_igaa',
      igAccountId,
      username,
      result: subData
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/**
 * 透過 Meta Graph API v21.0 自動回覆 Instagram 私訊通知使用者（支援 Unified Login EAA... 與 IG... Token）
 */
async function sendInstagramReply(recipientId, text) {
  const token = (process.env.IG_ACCESS_TOKEN || '').trim();
  if (!recipientId || !token || token === 'your_instagram_professional_access_token_here') {
    return {
      sent: false,
      simulated: true,
      message: text,
      note: 'IG_ACCESS_TOKEN 未設定，已記錄模擬回覆訊息'
    };
  }

  const base = getGraphApiBase(token);
  let replyToken = token;
  let endpoint = `${base}/me/messages`;

  if (token.startsWith('EAA')) {
    const ctx = await resolveFacebookPageContext(token);
    if (ctx.ok && ctx.targetId) {
      replyToken = ctx.replyToken || token;
      endpoint = `${base}/${encodeURIComponent(ctx.targetId)}/messages`;
    }
  }

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${replyToken}`
      },
      body: JSON.stringify({
        recipient: { id: recipientId },
        message: { text }
      })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        sent: false,
        simulated: false,
        status: response.status,
        error: data?.error?.message || `HTTP ${response.status}`,
        message: text
      };
    }

    return {
      sent: true,
      simulated: false,
      messageId: data?.message_id || '',
      message: text
    };
  } catch (err) {
    return {
      sent: false,
      simulated: false,
      error: err.message,
      message: text
    };
  }
}

module.exports = {
  verifyMetaSignature,
  extractInstagramItems,
  sendInstagramReply,
  subscribeInstagramAccountWebhook
};
