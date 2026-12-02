const { GoogleGenAI } = require('@google/genai');
const { normalizeCity, normalizeCategory, normalizeBestTime, getCityCenter } = require('./store');

const DEFAULT_MODEL_CHAIN = (
  process.env.GEMINI_MODELS || 'gemini-3.8-flash,gemini-3.7-flash,gemini-3.5-flash,gemini-3.5-flash-lite'
)
  .split(',')
  .map((m) => m.trim())
  .filter(Boolean);

function getModelChain() {
  return DEFAULT_MODEL_CHAIN.length > 0
    ? DEFAULT_MODEL_CHAIN
    : ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite'];
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function classifyGeminiError(err) {
  const status = err?.status || err?.code || err?.error?.code;
  const msg = String(err?.message || err?.error?.message || '');
  const upper = msg.toUpperCase();

  if (status === 429 || upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429') || upper.includes('QUOTA')) {
    return 'RATE_LIMIT_429';
  }
  if (status === 503 || upper.includes('UNAVAILABLE') || upper.includes('503') || upper.includes('OVERLOADED')) {
    return 'UNAVAILABLE_503';
  }
  if (status === 404 || upper.includes('NOT_FOUND') || upper.includes('NOT FOUND') || upper.includes('404')) {
    return 'MODEL_NOT_FOUND_404';
  }
  return 'OTHER_ERROR';
}

function buildSpotPrompt({ reelUrl, caption, userText }) {
  const inputSummary = [
    reelUrl ? `Instagram 連結：${reelUrl}` : '',
    caption ? `貼文/Reels 標題與文字說明：${caption}` : '',
    userText ? `使用者補充筆記：${userText}` : ''
  ]
    .filter(Boolean)
    .join('\n');

  return `你是「ReelsTrip AI（旅拾手帖）」的日本旅遊私人策劃師，專精於將 Instagram Reels 或旅遊筆記拆解成「高對比精品旅遊小卡」。

請根據以下輸入內容，拆解出 1 至 4 張精準的「景點小卡」JSON 陣列（格式為 { "spots": [ ... ] }）。
請注意以下規範：
1. 絕對不可直接把原始貼文全文塞進小卡充數，必須重新整理成結構化、清晰易讀的繁體中文攻略。
2. city 欄位請盡量歸類為本次 12 天行程涵蓋城市之一（"東京"、"越後湯澤"、"札幌"、"函館"、"青森"），若明顯屬於其他日本城市再填寫真實城市名。
3. category 只能是以下四選一："必訪景點"、"美食咖啡"、"購物逛街"、"夜景體驗"。
4. bestTime 只能是以下四選一："上午"、"下午"、"傍晚"、"晚上"。
5. duration 為建議停留小時數（數字，如 1、1.5、2、2.5）。
6. tips 為 2 到 3 條具體實用的「Reels 攻略重點」（避坑、拍照時段、必點菜色、預約提醒等）。
7. 務必填寫合理的日本精確經緯度 lat 與 lng（浮點數）。

每個 spot 物件的 JSON 結構必須包含：
{
  "title": "景點或餐廳名稱",
  "city": "東京 | 越後湯澤 | 札幌 | 函館 | 青森",
  "area": "城市・區域（例如 東京・淺草）",
  "address": "完整日文或中文地址",
  "category": "必訪景點 | 美食咖啡 | 購物逛街 | 夜景體驗",
  "duration": 1.5,
  "bestTime": "上午 | 下午 | 傍晚 | 晚上",
  "openHours": "營業時間與公休提醒",
  "transitTip": "最近車站出口與步行分鐘數",
  "tips": ["Reels 攻略重點 1", "Reels 攻略重點 2"],
  "note": "一句話精煉總結此景點亮點",
  "lat": 35.7148,
  "lng": 139.7967
}

以下是待解析的內容：
${inputSummary || '日本冬日旅遊精選景點'}`;
}

/**
 * 離線 / 示範模式下的智慧規則拆解器：
 * 當尚未設定 GEMINI_API_KEY 時，仍能依據貼文關鍵字或 URL 提供高品質結構化小卡，確保使用者可完整體驗端到端流程。
 */
function buildHeuristicDemoSpots({ reelUrl = '', caption = '', userText = '' }) {
  const combined = `${reelUrl} ${caption} ${userText}`;
  const catalog = [
    {
      match: /金森|紅磚|倉庫|kanemori/i,
      spot: {
        title: '金森紅磚倉庫群 & 港邊聖誕樹',
        city: '函館',
        area: '北海道・函館港灣',
        address: '北海道函館市末廣町 14-12',
        category: '購物逛街',
        duration: 1.5,
        bestTime: '下午',
        openHours: '09:30–19:00（夜間點燈至 22:00）',
        transitTip: '函館市電「十字街站」下車步行 5 分鐘',
        tips: [
          'Reels 攻略：傍晚藍調時刻拍港邊倒影與紅磚倉庫最出片，館內必買 Pastry Snaffle’s 起司蛋糕',
          '室內有暖氣且連通多棟倉庫，下大雪時非常適合當作避寒逛街備案'
        ],
        note: '明治紅磚歷史建築群，融合海港雪景與函館伴手禮精選',
        lat: 41.7662,
        lng: 140.7166
      }
    },
    {
      match: /小丑漢堡|幸運小丑|lucky\s*pierrot/i,
      spot: {
        title: '幸運小丑漢堡 碼頭末廣店',
        city: '函館',
        area: '北海道・函館港灣',
        address: '北海道函館市末廣町 14-17',
        category: '美食咖啡',
        duration: 1.0,
        bestTime: '傍晚',
        openHours: '10:00–22:00',
        transitTip: '金森紅磚倉庫旁步行 2 分鐘即達',
        tips: [
          'Reels 攻略：首推人氣 No.1 中華雞腿堡（チャイニーズチキンバーガー）搭配起司肉醬薯條',
          '點餐採現點現做，避開 12:00 與 18:00 尖峰可省下 20 分鐘排隊時間'
        ],
        note: '函館限定靈魂美食，金森倉庫散步必配超人氣中華雞腿堡',
        lat: 41.7667,
        lng: 140.7161
      }
    },
    {
      match: /銀座|ginza|木村屋|伊東屋|six/i,
      spot: {
        title: 'GINZA SIX & 銀座冬日精品散步',
        city: '東京',
        area: '東京・銀座',
        address: '東京都中央區銀座 6-10-1',
        category: '購物逛街',
        duration: 2.0,
        bestTime: '下午',
        openHours: '10:30–20:30（餐廳至 23:00）',
        transitTip: '東京 Metro「銀座站」A3 出口步行 2 分鐘',
        tips: [
          'Reels 攻略：6 樓蔦屋書店與頂樓花園免費開放，B2 必搶限量伴手禮與清酒甜點',
          '週末下午銀座中央通開放步行者天國，逛街拍照動線最舒適'
        ],
        note: '銀座旗艦藝術百貨，集結蔦屋書店、精品與東京限定甜點',
        lat: 35.6696,
        lng: 139.7640
      }
    },
    {
      match: /表參道|原宿|明治神宮|omotesando/i,
      spot: {
        title: '表參道香檳金櫸木燈海 & 精品咖啡巡禮',
        city: '東京',
        area: '東京・表參道',
        address: '東京都澀谷區神宮前 4 丁目～表參道',
        category: '夜景體驗',
        duration: 1.5,
        bestTime: '傍晚',
        openHours: '點燈 日落–22:00（商店多至 20:00）',
        transitTip: '東京 Metro「表參道站」A2 出口即達',
        tips: [
          'Reels 攻略：原宿站往表參道之丘方向的天橋是經典燈海俯拍點，建議 17:00 點燈瞬間卡位',
          '沿途巷弄藏著 Koffee Mameya 等頂級職人咖啡，建議先預約品飲'
        ],
        note: '東京最具代表性的冬季香檳金林蔭燈飾與設計選物街區',
        lat: 35.6652,
        lng: 139.7124
      }
    },
    {
      match: /小樽|otaru|運河/i,
      spot: {
        title: '小樽運河雪景 & 堺町通甜點老街',
        city: '札幌',
        area: '北海道・小樽（札幌近郊）',
        address: '北海道小樽市港町 5',
        category: '必訪景點',
        duration: 3.0,
        bestTime: '下午',
        openHours: '全日開放（商店約 09:00–18:00，運河煤氣燈 16:00 點亮）',
        transitTip: 'JR 札幌站搭乘快速 Airport 約 33 分鐘至「小樽站」，步行 10 分鐘',
        tips: [
          'Reels 攻略：16:00 藍調時刻到淺草橋拍積雪倉庫與煤氣燈倒影最具氛圍',
          '堺町通必逛 LeTAO 本店二樓品嚐雙層起司蛋糕，以及北菓樓夢不思議泡芙'
        ],
        note: '從札幌出發半日可達的浪漫雪國運河與玻璃工藝老街',
        lat: 43.1994,
        lng: 141.0017
      }
    },
    {
      match: /gala|滑雪|湯澤|石打丸山|越後/i,
      spot: {
        title: 'GALA 湯澤雪場 & 雪國展望台',
        city: '越後湯澤',
        area: '新潟・越後湯澤',
        address: '新潟縣南魚沼郡湯澤町大字湯澤字茅平 1039-2',
        category: '必訪景點',
        duration: 3.0,
        bestTime: '上午',
        openHours: '08:00–16:30（冬季雪季期間）',
        transitTip: '越後湯澤站搭乘免費接駁巴士 5 分鐘，或上越新幹線直達 GALA 湯澤站',
        tips: [
          'Reels 攻略：不滑雪也能買觀光纜車票上山敲「愛之鐘」展望台，拍滿山粉雪全景',
          '裝備租借建議前一天線上預約 QR Code，現場領取省下 40 分鐘排隊'
        ],
        note: '新幹線直結的超便利粉雪度假勝地，初學者與純賞雪皆宜',
        lat: 36.9508,
        lng: 138.7995
      }
    },
    {
      match: /睡魔|蘋果|a-factory|青森/i,
      spot: {
        title: '青森睡魔之家 WA RASSE & A-FACTORY',
        city: '青森',
        area: '青森・海灣區',
        address: '青森縣青森市安方 1-1-1',
        category: '必訪景點',
        duration: 2.0,
        bestTime: '下午',
        openHours: '09:00–18:00（A-FACTORY 至 20:00）',
        transitTip: 'JR「青森站」東口步行 2 分鐘即達海灣區',
        tips: [
          'Reels 攻略：館內展出真實大型睡魔花燈，冬季也能近距離感受東北祭典震撼力',
          '隔壁 A-FACTORY 必喝現榨不同品種蘋果汁與蘋果西打試飲機，買伴手禮一站搞定'
        ],
        note: 'JR 青森站旁必訪文化地標與蘋果工坊，冬日室內避雪絕佳動線',
        lat: 40.8295,
        lng: 140.7357
      }
    },
    {
      match: /二條市場|札幌|螃蟹|海鮮|成吉思汗|達摩/i,
      spot: {
        title: '札幌二條市場 どんぶり茶屋海鮮丼',
        city: '札幌',
        area: '北海道・札幌市中心',
        address: '北海道札幌市中央區南 3 條東 1 丁目',
        category: '美食咖啡',
        duration: 1.5,
        bestTime: '上午',
        openHours: '07:30–17:00（L.O. 16:30）',
        transitTip: '地鐵「大通站」34 號出口步行 5 分鐘',
        tips: [
          'Reels 攻略：必點海膽、鮭魚卵與帝王蟹三色丼，08:30 前到店免排長隊',
          '市場外圍攤位可現場試吃哈密瓜與烤帆立貝，逛完步行即可接續狸小路商店街'
        ],
        note: '札幌百年在地魚市場，早晨現切北海道頂級海味首選',
        lat: 43.0581,
        lng: 141.3596
      }
    }
  ];

  const matched = catalog.filter((entry) => entry.match.test(combined)).map((entry) => entry.spot);
  if (matched.length > 0) {
    return matched;
  }

  const detectedCity = normalizeCity(combined, combined, combined);
  const center = getCityCenter(detectedCity);
  const cleanSnippet = (caption || userText || '精選冬日旅遊景點').replace(/https?:\/\/\S+/g, '').trim();
  const title = cleanSnippet ? cleanSnippet.slice(0, 24) : `${detectedCity}精選冬日必訪地標`;

  return [
    {
      title,
      city: detectedCity,
      area: `${detectedCity}・核心市區`,
      address: `${detectedCity}市中心（建議使用地圖「🔍 定位座標」精準校準）`,
      category: normalizeCategory(combined),
      duration: 1.5,
      bestTime: normalizeBestTime(combined),
      openHours: '10:00–20:00（冬季請留意年末年初公休日）',
      transitTip: `從 ${detectedCity}主要 JR／地鐵站搭乘市區大眾運輸約 10–15 分鐘`,
      tips: [
        cleanSnippet ? `Reels 攻略摘錄：${cleanSnippet.slice(0, 72)}` : 'Reels 攻略：建議避開中午尖峰時段造訪，拍照更從容',
        '冬日戶外溫差較大，建議搭配周邊步行 10 分鐘內的咖啡廳作為暖身備案'
      ],
      note: `從連結／筆記快速整理的 ${detectedCity} 精選行程卡片`,
      lat: Number((center.lat + (Math.random() - 0.5) * 0.012).toFixed(5)),
      lng: Number((center.lng + (Math.random() - 0.5) * 0.012).toFixed(5))
    }
  ];
}

/**
 * 呼叫 Gemini API 解析景點小卡，包含嚴格的錯誤分類與備援模型切換：
 * - 429 RESOURCE_EXHAUSTED：立即停止當前模型重試並切換下一個備援模型（不浪費配額）
 * - 503 UNAVAILABLE：單一模型最多指數退避重試 3 次，仍失敗才切換備援模型
 * - 404 MODEL_NOT_FOUND：立即切換下一個備援模型
 */
async function analyzeSpotsWithGemini({ reelUrl = '', caption = '', userText = '', forceDemoFallback = false }) {
  const apiKey = process.env.GEMINI_API_KEY;
  const models = getModelChain();
  const attemptLog = [];

  if (!apiKey || apiKey === 'your_gemini_api_key_here' || forceDemoFallback) {
    const demoSpots = buildHeuristicDemoSpots({ reelUrl, caption, userText });
    return {
      ok: true,
      spots: demoSpots,
      modelUsed: 'demo-local-extractor（未設定 GEMINI_API_KEY）',
      attemptLog: [{ model: 'demo-local-extractor', status: 'ok', note: '使用本地智慧規則解析' }]
    };
  }

  const trimmedKey = apiKey.trim();
  const useVertexAi = String(process.env.GOOGLE_GENAI_USE_VERTEXAI || '').toLowerCase() === 'true';

  const ai = new GoogleGenAI(
    useVertexAi ? { apiKey: trimmedKey, vertexai: true } : { apiKey: trimmedKey }
  );
  const prompt = buildSpotPrompt({ reelUrl, caption, userText });

  for (const model of models) {
    const maxRetriesFor503 = 3;
    let attempt = 0;

    while (attempt <= maxRetriesFor503) {
      attempt += 1;
      try {
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            temperature: 0.35
          }
        });

        const text = response?.text || '';
        const parsed = JSON.parse(text);
        const rawList = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.spots)
            ? parsed.spots
            : parsed?.title
              ? [parsed]
              : [];

        if (rawList.length === 0) {
          throw new Error('Gemini returned empty spots array');
        }

        const normalizedSpots = rawList.map((s) => {
          const city = normalizeCity(s.city, s.area, s.address);
          const center = getCityCenter(city);
          return {
            title: String(s.title || '精選景點').trim(),
            city,
            area: String(s.area || `${city}・市區`).trim(),
            address: String(s.address || `${city}市區`).trim(),
            category: normalizeCategory(s.category),
            duration: Number(s.duration) > 0 && Number(s.duration) <= 8 ? Number(s.duration) : 1.5,
            bestTime: normalizeBestTime(s.bestTime),
            openHours: String(s.openHours || '請依現場公告為主').trim(),
            transitTip: String(s.transitTip || '搭乘地鐵或步行前往').trim(),
            tips: Array.isArray(s.tips) && s.tips.length > 0
              ? s.tips.map((t) => String(t).trim()).filter(Boolean).slice(0, 4)
              : ['建議提前查詢冬季開放時間與預約規定'],
            note: String(s.note || '精選旅遊攻略亮點').trim(),
            lat: Number.isFinite(Number(s.lat)) ? Number(s.lat) : center.lat,
            lng: Number.isFinite(Number(s.lng)) ? Number(s.lng) : center.lng
          };
        });

        attemptLog.push({ model, attempt, status: 'success' });
        return {
          ok: true,
          spots: normalizedSpots,
          modelUsed: model,
          attemptLog
        };
      } catch (err) {
        const errType = classifyGeminiError(err);
        attemptLog.push({
          model,
          attempt,
          status: 'error',
          errType,
          message: err?.message || String(err)
        });

        if (errType === 'RATE_LIMIT_429') {
          // 遇到 429 RESOURCE_EXHAUSTED 立即停止重試並切換下一個備援模型
          console.warn(`[Gemini] ${model} hit 429 RESOURCE_EXHAUSTED — immediately switching to next fallback model.`);
          break;
        }

        if (errType === 'MODEL_NOT_FOUND_404') {
          console.warn(`[Gemini] ${model} returned 404 Not Found — switching to next fallback model.`);
          break;
        }

        if (errType === 'UNAVAILABLE_503' && attempt <= maxRetriesFor503) {
          const delayMs = 800 * Math.pow(2, attempt - 1);
          console.warn(`[Gemini] ${model} returned 503 UNAVAILABLE — retry ${attempt}/${maxRetriesFor503} in ${delayMs}ms.`);
          await sleep(delayMs);
          continue;
        }

        // 其他錯誤或 503 已重試達上限，切換下一個備援模型
        break;
      }
    }
  }

  return {
    ok: false,
    spots: [],
    modelUsed: null,
    attemptLog,
    error: '所有 Gemini 模型目前皆不可用或達配額上限，已保留為「待辨認」小卡以便稍後一鍵解析。'
  };
}

module.exports = {
  getModelChain,
  classifyGeminiError,
  analyzeSpotsWithGemini,
  buildHeuristicDemoSpots
};
