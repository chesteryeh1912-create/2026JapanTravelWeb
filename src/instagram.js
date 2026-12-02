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
 * 從 Meta Instagram Messaging Webhook Payload 萃取 ig_reel / ig_post / share 附件或貼文連結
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
        const type = att?.type || '';
        if (['ig_reel', 'ig_post', 'share'].includes(type)) {
          const url = att?.payload?.url || att?.payload?.reel_video_id || '';
          const title = att?.payload?.title || textCaption || '';
          extracted.push({
            senderId,
            attachmentType: type,
            reelUrl: url,
            caption: title
          });
        }
      }

      // 若使用者直接貼上 Instagram Reels/Post 連結文字
      if (attachments.length === 0 && textCaption) {
        const urlMatch = textCaption.match(/https?:\/\/(?:www\.)?instagram\.com\/(?:reel|p|tv)\/[^\s]+/i);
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
  }

  return extracted;
}

/**
 * 透過 Meta Graph API v21.0 自動回覆 Instagram 私訊通知使用者
 */
async function sendInstagramReply(recipientId, text) {
  const token = process.env.IG_ACCESS_TOKEN;
  if (!recipientId || !token || token === 'your_instagram_professional_access_token_here') {
    return {
      sent: false,
      simulated: true,
      message: text,
      note: 'IG_ACCESS_TOKEN 未設定，已記錄模擬回覆訊息'
    };
  }

  try {
    const response = await fetch('https://graph.instagram.com/v21.0/me/messages', {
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
  sendInstagramReply
};
