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

/**
 * 呼叫 Meta Graph API 啟用此 Instagram 專業帳號（或所綁定粉專）的 messages Webhook 訂閱（/subscribed_apps）
 */
async function subscribeInstagramAccountWebhook() {
  const token = (process.env.IG_ACCESS_TOKEN || '').trim();
  if (!token || token === 'your_instagram_professional_access_token_here') {
    return { ok: false, error: '尚未設定 IG_ACCESS_TOKEN，請先於 Render Environment 填入後再試' };
  }

  const isFacebookToken = token.startsWith('EAA');
  const base = getGraphApiBase(token);

  try {
    if (isFacebookToken) {
      // EAA... Token 走 graph.facebook.com
      const meRes = await fetch(
        `${base}/me?fields=id,name,instagram_business_account{id,username}&access_token=${encodeURIComponent(token)}`
      );
      const meData = await meRes.json().catch(() => ({}));
      if (!meRes.ok) {
        return {
          ok: false,
          step: 'fb_fetch_me',
          status: meRes.status,
          error: meData?.error?.message || `查詢粉專／IG 帳號失敗 (HTTP ${meRes.status})`,
          raw: meData
        };
      }

      let targetId = meData.id;
      let targetToken = token;
      let displayLabel = meData.instagram_business_account?.username
        ? `@${meData.instagram_business_account.username}（粉專：${meData.name}）`
        : meData.name || meData.id;

      // 若填入的是 User Token 而非 Page Token，嘗試從 /me/accounts 找出綁定 IG 的粉專
      if (!meData.instagram_business_account) {
        const accRes = await fetch(
          `${base}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&access_token=${encodeURIComponent(token)}`
        );
        const accData = await accRes.json().catch(() => ({}));
        const pages = Array.isArray(accData?.data) ? accData.data : [];
        const matchedPage = pages.find((p) => p.instagram_business_account) || pages[0];
        if (matchedPage && matchedPage.access_token) {
          targetId = matchedPage.id;
          targetToken = matchedPage.access_token;
          displayLabel = matchedPage.instagram_business_account?.username
            ? `@${matchedPage.instagram_business_account.username}（粉專：${matchedPage.name}）`
            : matchedPage.name;
        }
      }

      const subRes = await fetch(
        `${base}/${encodeURIComponent(targetId)}/subscribed_apps?subscribed_fields=messages&access_token=${encodeURIComponent(targetToken)}`,
        { method: 'POST' }
      );
      const subData = await subRes.json().catch(() => ({}));

      if (!subRes.ok) {
        return {
          ok: false,
          step: 'fb_subscribe_apps',
          igAccountId: targetId,
          username: displayLabel,
          status: subRes.status,
          error: subData?.error?.message || `粉專訂閱 Webhook 失敗 (HTTP ${subRes.status})`,
          raw: subData
        };
      }

      return {
        ok: true,
        mode: 'facebook_graph_eaa',
        igAccountId: targetId,
        username: displayLabel,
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

    const igAccountId = meData.user_id || meData.id;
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
 * 透過 Meta Graph API v21.0 自動回覆 Instagram 私訊通知使用者（自動相容 EAA... 與 IG... Token）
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

  try {
    const response = await fetch(`${base}/me/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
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
