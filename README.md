# ReelsTrip AI（旅拾手帖）

IG 小飛機 Reels 自動匯入 × Gemini AI 景點攻略拆解 × 12 天冬日日本智慧排程系統。

## 快速啟動

```bash
npm install
cp .env.example .env
npm start
```

啟動後開啟瀏覽器前往：`http://localhost:3000`

> 若尚未填入 `GEMINI_API_KEY`，系統將自動啟用本地智慧示範解析器，您仍可完整測試 IG 小飛機模擬、待辨認分析、私人導遊推薦、地圖路線與音樂盒等所有功能。

## 環境變數（`.env`）

| 變數 | 說明 |
| --- | --- |
| `PORT` | 伺服器埠號（預設 `3000`，相容 Render / Railway / Cloud Run） |
| `META_VERIFY_TOKEN` | Meta Webhook 訂閱驗證權杖 |
| `META_APP_SECRET` | Meta App Secret（驗證 `X-Hub-Signature-256`） |
| `IG_ACCESS_TOKEN` | Instagram 專業帳號存取權杖（`graph.instagram.com/v21.0/me/messages` 自動回覆） |
| `IG_ACCOUNT_HANDLE` | 顯示於介面的綁定帳號名稱（預設 `@2026_jp_`） |
| `GEMINI_API_KEY` | Google AI Studio API Key（`@google/genai` SDK） |
| `GEMINI_MODELS` | 主要與備援模型順序（預設 `gemini-3.8-flash,gemini-3.7-flash,gemini-3.5-flash,gemini-3.5-flash-lite`） |

## 核心 API 端點

- `GET /api/webhooks/instagram`：Meta Webhook 訂閱驗證
- `POST /api/webhooks/instagram`：接收 `ig_reel` / `ig_post` / `share` 附件、先存 `pending` 卡片、非同步呼叫 Gemini 解析（遇 `429` 立即切換備援模型、`503` 最多重試 3 次）並自動回覆 IG 私訊
- `POST /api/webhooks/instagram/simulate`：前端一鍵模擬 IG 小飛機收件與限流防漏單測試
- `GET /api/state` / `POST /api/state`：讀取與持久化 `data.json`（前端每 8 秒自動輪詢同步）
- `POST /api/spots/analyze-pending/:id`：將「待辨認的 Reel」重新解析並替換為景點小卡
- `POST /api/spots/import`：靈感收集箱連結／文字筆記即時 AI 拆解
- `GET /api/geocode`：OpenStreetMap Nominatim 地理座標定位代理
- `GET /api/music`：讀取 `public/music/` 背景音樂清單（可自行替換 `song1.mp3`、`song2.mp3`、`song3.mp3`）
