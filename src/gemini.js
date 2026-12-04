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

function buildConciergeFallbackReply({ question = '', activeDay = null, days = [] }) {
  const q = String(question || '');
  const city = activeDay?.city || '東京';
  const dayLabel = activeDay ? `Day ${activeDay.dayNum}（${activeDay.shortDate} ${activeDay.subLabel}）` : '12 天冬日日本行程';
  const spotNames = (activeDay?.spots || []).map((s, i) => `${i + 1}. ${s.title}（${s.duration}h）`).join('\n');

  if (/健檢|太趕|順路|時間|節奏/.test(q)) {
    const count = activeDay?.spots?.length || 0;
    const totalHours = (activeDay?.spots || []).reduce((acc, s) => acc + (Number(s.duration) || 1.5), 0);
    return [
      `🧭 **${dayLabel} 行程健檢報告**`,
      count === 0
        ? `目前這一天還沒有排入景點！建議先從靈感箱挑 2～3 個「${city}」景點，上午 1 站＋下午 1 站＋傍晚夜景或美食 1 站，節奏最舒服。`
        : `目前共排入 **${count} 站**（純停留約 ${totalHours.toFixed(1)} 小時）：\n${spotNames}\n\n${
            totalHours > 8
              ? '⚠️ **提醒**：冬季日落早（約 16:15–16:35）且雪地步行速度較慢，這天稍微偏滿，建議點「🔄 順路重排」並將非必去點位改列備案。'
              : '✅ **節奏評估**：鬆緊適中！建議保留 30 分鐘咖啡暖身與交通緩衝，並把戶外拍照點排在 15:30 前光線最好。'
          }`
    ].join('\n\n');
  }

  if (/穿|衣|冷|雪|天氣/.test(q)) {
    const snowCity = /越後湯澤|札幌|函館|青森/.test(city);
    return [
      `🧥 **${city} 12 月冬日穿搭建議**`,
      snowCity
        ? `・**氣溫預估**：-6°C ～ 2°C（風雪體感更低），路面易結冰。\n・**洋蔥式三層**：發熱衣 ＋ 刷毛/針織中層 ＋ 防風防水羽絨長外套（進室內暖氣房好脫）。\n・**腳部關鍵**：務必穿防滑防水雪靴或加裝簡易冰爪，搭配厚羊毛襪。\n・**必備小物**：遮耳毛帽、防風手套、圍巾、貼式暖暖包、保濕護唇膏。`
        : `・**氣溫預估**：3°C ～ 11°C，早晚偏冷、乾燥晴朗居多。\n・**建議穿法**：發熱衣 ＋ 毛衣/衛衣 ＋ 輕量防風羽絨或大衣。\n・**傍晚提醒**：去展望台或海邊點燈風大，建議隨身帶圍巾與手套。`
    ].join('\n\n');
  }

  if (/備案|雨|大雪|室內/.test(q)) {
    const backups = {
      '東京': 'GINZA SIX（蔦屋書店＋甜點）、東京車站一番街地下街、澀谷 Scramble Square 室內商場、大宮鐵道博物館',
      '越後湯澤': '越後湯澤站內 CoCoLo 清酒博物館（ぽんしゅ館）、爆彈飯糰、站內清酒溫泉泡湯',
      '札幌': '札幌站 JR Tower / Stellar Place、大通地下步行空間（チ・カ・ホ）、狸小路全遮雨棚商店街、白色戀人公園室內館',
      '函館': '金森紅磚倉庫室內連通館、函館朝市どんぶり橫丁市場、丸井今井百貨、元町復古咖啡館',
      '青森': '睡魔之家 WA RASSE、A-FACTORY 蘋果工坊、青森縣觀光物產館 ASPAM（全都在車站旁步行 2–5 分鐘）'
    };
    return `❄️ **${city} 大雪／惡劣天氣室內備案**\n\n如果遇到暴風雪、纜車停駛或體感太冷，推薦直接轉進以下全室內動線：\n• ${backups[city] || backups['東京']}\n\n💡 小撇步：雪國行程建議每天把「室內逛街／美食」排在下午 14:00 後或備用，天氣一轉晴立刻衝戶外景點！`;
  }

  if (/吃|美食|餐廳|晚餐|宵夜|伴手禮/.test(q)) {
    const foods = {
      '東京': '必吃：壽喜燒、職人手沖咖啡、拉麵名店、銀座甜點；伴手禮：New York Perfect Cheese、Press Butter Sand、東京芭娜娜冬季限定',
      '越後湯澤': '必吃：南魚沼越光米爆彈飯糰、新潟地酒 500 円試飲、へぎそば（海藻蕎麥麵）、越後牛',
      '札幌': '必吃：Suage+ / GARAKU 湯咖哩、達摩成吉思汗烤羊肉、二條市場海鮮丼、雪夜收尾聖代（シメパフェ）；伴手禮：六花亭、北菓樓、LeTAO',
      '函館': '必吃：幸運小丑漢堡中華雞腿堡、函館鹽味拉麵、朝市現釣活烏賊＆海膽丼；伴手禮：Pastry Snaffle’s 輕乳酪蛋糕',
      '青森': '必吃：古川市場自助海鮮丼（のっけ丼）、帆立貝味噌燒、津輕蘋果派；伴手禮：A-FACTORY 蘋果氣泡酒、青森蘋果乾'
    };
    return `🍽️ **${city} 導遊私藏美食與伴手禮**\n\n${foods[city] || foods['東京']}\n\n⏰ 提醒：12/25 聖誕夜與 12/31–01/02 年末年初熱門餐廳極易客滿或公休，建議提前透過 Tabelog / Google Maps 預約或確認冬季特別營業時間。`;
  }

  return [
    `🧭 **ReelsTrip AI 隨身導遊（${dayLabel}）**`,
    `我已掌握您目前的 12 天冬日日本行程（涵蓋東京、越後湯澤、札幌、函館、青森，共 ${days.reduce((a, d) => a + (d.spots?.length || 0), 0)} 個已排景點）。`,
    `您可以直接問我：\n• 「幫我健檢今天行程會不會太趕？」\n• 「${city} 下大雪有什麼室內備案？」\n• 「${city} 晚餐推薦什麼必吃美食與伴手禮？」\n• 「從這一站到下一站怎麼搭車最順？」\n• 「12 月底去 ${city} 要怎麼穿最保暖又不臃腫？」`
  ].join('\n\n');
}

async function askConciergeWithGemini({ question = '', activeDay = null, days = [], items = [], history = [] }) {
  const apiKey = process.env.GEMINI_API_KEY;
  const models = getModelChain();
  const cleanQuestion = String(question || '').trim();

  if (!cleanQuestion) {
    return { ok: false, error: '請輸入想詢問導遊的問題' };
  }

  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    return {
      ok: true,
      reply: buildConciergeFallbackReply({ question: cleanQuestion, activeDay, days }),
      modelUsed: 'local-guide-fallback'
    };
  }

  const trimmedKey = apiKey.trim();
  const useVertexAi = String(process.env.GOOGLE_GENAI_USE_VERTEXAI || '').toLowerCase() === 'true';
  const ai = new GoogleGenAI(
    useVertexAi ? { apiKey: trimmedKey, vertexai: true } : { apiKey: trimmedKey }
  );

  const itineraryDigest = (Array.isArray(days) ? days : [])
    .map((d) => {
      const list = (d.spots || []).map((s, i) => `${i + 1}.${s.title}(${s.duration}h${s.customStartTime ? `@${s.customStartTime}` : ''})`).join(' → ');
      return `D${d.dayNum} ${d.shortDate} ${d.subLabel}(${d.startTime}-${d.endTime}): ${list || '尚無排程'}`;
    })
    .join('\n');

  const wantDigest = (Array.isArray(items) ? items : [])
    .filter((i) => i.status === 'want')
    .slice(0, 12)
    .map((i) => `${i.title}（${i.city}/${i.category}/${i.bestTime}）`)
    .join('、');

  const recentHistory = (Array.isArray(history) ? history : [])
    .slice(-6)
    .map((m) => `${m.role === 'user' ? '旅客' : '導遊'}：${String(m.text || '').slice(0, 300)}`)
    .join('\n');

  const prompt = `你是「ReelsTrip AI（旅拾手帖）」的專屬日本冬日行動助理兼資深私人導遊，口吻親切、俐落、高度實用（適合手機閱讀，善用條列與重點粗體，每次回覆控制在 220～450 字以內，一律使用繁體中文）。

【旅客目前正在檢視的日期】
${activeDay ? `Day ${activeDay.dayNum} · ${activeDay.date}（${activeDay.subLabel}，城市：${activeDay.city}，設定時間 ${activeDay.startTime}–${activeDay.endTime}）` : '整體 12 天行程'}

【完整 12 天行程摘要（2026/12/22–2027/01/02）】
${itineraryDigest || '尚無排程'}

【尚未排入的靈感小卡】
${wantDigest || '無'}

${recentHistory ? `【先前對話脈絡】\n${recentHistory}\n` : ''}
【旅客現在的問題】
${cleanQuestion}

請直接給出具體、可落地的日本旅遊專業建議（包含車站出口、交通方式、冬日日落/防寒/年末年初 12/31–01/02 營業提醒、省時避坑技巧或具體店名）。`;

  for (const model of models) {
    let attempt = 0;
    const maxRetriesFor503 = 2;
    while (attempt <= maxRetriesFor503) {
      attempt += 1;
      try {
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config: { temperature: 0.55 }
        });
        const reply = String(response?.text || '').trim();
        if (reply) {
          return { ok: true, reply, modelUsed: model };
        }
        break;
      } catch (err) {
        const errType = classifyGeminiError(err);
        if (errType === 'RATE_LIMIT_429' || errType === 'MODEL_NOT_FOUND_404') break;
        if (errType === 'UNAVAILABLE_503' && attempt <= maxRetriesFor503) {
          await sleep(700 * attempt);
          continue;
        }
        break;
      }
    }
  }

  return {
    ok: true,
    reply: buildConciergeFallbackReply({ question: cleanQuestion, activeDay, days }),
    modelUsed: 'local-guide-fallback'
  };
}

async function analyzeImageWithGemini({ imageBase64 = '', mimeType = 'image/jpeg', mode = 'menu', question = '', city = '日本' }) {
  const apiKey = process.env.GEMINI_API_KEY;
  const models = getModelChain();
  const cleanBase64 = String(imageBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleanBase64) {
    return { ok: false, error: '請先拍攝或選擇一張照片' };
  }

  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    return {
      ok: true,
      reply: `📷 **本地示範模式（未設定 GEMINI_API_KEY）**\n\n已收到您在「${city}」拍攝的照片！連上 Gemini API 後會自動幫您：\n• 翻譯日文菜單、藥妝成分或車站看板\n• 標出招牌必點與日幣／台幣參考價\n• 提供過敏原提醒與點餐日文句！`,
      japaneseOrderPhrase: 'すみません、おすすめを一つお願いします。',
      modelUsed: 'local-vision-demo'
    };
  }

  const trimmedKey = apiKey.trim();
  const useVertexAi = String(process.env.GOOGLE_GENAI_USE_VERTEXAI || '').toLowerCase() === 'true';
  const ai = new GoogleGenAI(
    useVertexAi ? { apiKey: trimmedKey, vertexai: true } : { apiKey: trimmedKey }
  );

  const modePromptMap = {
    menu: `請幫台灣旅客看懂這張日本餐廳菜單照片（所在城市：${city}）：\n1. 列出主要菜色中文翻譯＋價格（日圓）。\n2. 挑出 2～3 道最值得點的招牌菜與原因。\n3. 特別提醒是否含生食、牛肉、豬肉、酒精或辣度。\n4. 最後附上一句可直接指給店員看或唸出來的實用日文點餐句。`,
    product: `請幫台灣旅客看懂這張日本藥妝／伴手禮／超商商品照片：\n1. 商品名稱與主要功效／口味中文翻譯。\n2. 用法、保存期限或免稅／帶回台灣海關注意事項（如含肉類、液體限制）。\n3. 值不值得買的簡短導遊點評。`,
    sign: `請幫台灣旅客翻譯這張日本車站看板、票券、販賣機或告示牌照片：\n1. 用最白話繁體中文講出重點意思與操作步驟。\n2. 標出月台、時間、票價、出口方向或注意事項。`
  };

  const instruction = `你是「ReelsTrip AI 旅拾手帖」的日本即時相機視覺隨身導遊，請以精煉條列繁體中文回覆（適合手機快速閱讀，控制在 350 字以內）。
${modePromptMap[mode] || modePromptMap.menu}
${question ? `\n旅客額外提問：${question}` : ''}
請回傳純 JSON：{ "reply": "完整的繁體中文條列解析（可用 **粗體** 標記重點）", "japaneseOrderPhrase": "一句最實用的日文原文（給店員看或朗讀用，若無則留空）" }`;

  for (const model of models) {
    let attempt = 0;
    while (attempt <= 2) {
      attempt += 1;
      try {
        const response = await ai.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                { text: instruction },
                { inlineData: { mimeType: mimeType || 'image/jpeg', data: cleanBase64 } }
              ]
            }
          ],
          config: {
            responseMimeType: 'application/json',
            temperature: 0.35
          }
        });

        const rawText = String(response?.text || '').trim();
        let parsed = null;
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = { reply: rawText, japaneseOrderPhrase: '' };
        }
        if (parsed?.reply) {
          return {
            ok: true,
            reply: String(parsed.reply).trim(),
            japaneseOrderPhrase: String(parsed.japaneseOrderPhrase || '').trim(),
            modelUsed: model
          };
        }
        break;
      } catch (err) {
        const errType = classifyGeminiError(err);
        if (errType === 'RATE_LIMIT_429' || errType === 'MODEL_NOT_FOUND_404') break;
        if (errType === 'UNAVAILABLE_503' && attempt <= 2) {
          await sleep(700 * attempt);
          continue;
        }
        break;
      }
    }
  }

  return { ok: false, error: 'AI 視覺解析目前繁忙，請稍後再試一次' };
}

function computeNightsLabel(checkInDate, checkOutDate) {
  if (!checkInDate || !checkOutDate) return '';
  const d1 = Date.parse(`${checkInDate}T00:00:00Z`);
  const d2 = Date.parse(`${checkOutDate}T00:00:00Z`);
  const short1 = checkInDate.slice(5).replace('-', '/');
  const short2 = checkOutDate.slice(5).replace('-', '/');
  if (Number.isFinite(d1) && Number.isFinite(d2) && d2 > d1) {
    const nights = Math.round((d2 - d1) / 86400000);
    return `${short1}–${short2}（${nights} 晚）`;
  }
  return `${short1}–${short2}`;
}

async function parseHotelBookingWithGemini({ imageBase64 = '', mimeType = 'image/jpeg', rawText = '' }) {
  const apiKey = process.env.GEMINI_API_KEY;
  const models = getModelChain();
  const cleanBase64 = String(imageBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  const cleanText = String(rawText || '').trim();

  if (!cleanBase64 && !cleanText) {
    return { ok: false, error: '請上傳住宿訂單截圖或貼上訂房確認文字' };
  }

  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    const detectedCity = normalizeCity(cleanText, cleanText, cleanText);
    const dateMatches = cleanText.match(/20\d{2}[-/]\d{1,2}[-/]\d{1,2}/g) || [];
    const ci = dateMatches[0] ? dateMatches[0].replace(/\//g, '-') : '2026-12-22';
    const co = dateMatches[1] ? dateMatches[1].replace(/\//g, '-') : '2026-12-24';
    return {
      ok: true,
      hotels: [
        {
          city: detectedCity,
          checkInDate: ci,
          checkOutDate: co,
          dates: computeNightsLabel(ci, co),
          name: cleanText ? cleanText.slice(0, 28) : `${detectedCity}精選飯店（示範解析）`,
          address: `${detectedCity}市區（連上 GEMINI_API_KEY 後自動辨識截圖完整地址）`,
          phone: '+81-3-0000-0000',
          bookingRef: 'DEMO-202612',
          roomType: '雙人房（禁菸）',
          checkIn: '15:00',
          checkOut: '11:00',
          platform: '訂房確認單',
          note: '本地示範模式解析結果'
        }
      ],
      modelUsed: 'local-hotel-demo'
    };
  }

  const trimmedKey = apiKey.trim();
  const useVertexAi = String(process.env.GOOGLE_GENAI_USE_VERTEXAI || '').toLowerCase() === 'true';
  const ai = new GoogleGenAI(
    useVertexAi ? { apiKey: trimmedKey, vertexai: true } : { apiKey: trimmedKey }
  );

  const instruction = `你是「ReelsTrip AI 旅拾手帖」的日本旅遊訂單解析專家。
請從使用者提供的住宿訂單截圖（Booking.com、Agoda、Hotels.com、樂天旅遊、Jalan、Airbnb、飯店官網確認信等）或文字內容中，精準萃取出 1 筆或多筆住宿訂單資訊，回傳純 JSON 格式：
{
  "hotels": [
    {
      "city": "東京 | 越後湯澤 | 札幌 | 函館 | 青森（若為其他日本城市填真實城市名）",
      "checkInDate": "YYYY-MM-DD（例如 2026-12-22；若截圖沒寫年份，依 2026/12/22–2027/01/02 冬日日本旅程合理推斷）",
      "checkOutDate": "YYYY-MM-DD（例如 2026-12-24）",
      "name": "完整飯店名稱（可保留日文／英文原名方便司機辨認）",
      "address": "完整飯店地址（日文或英文完整地址優先）",
      "phone": "飯店聯絡電話（含區碼或 +81，無則留空字串）",
      "bookingRef": "訂單編號／預訂號碼／PIN 碼（例如 429108552 / PIN 1234）",
      "roomType": "房型與餐食方案（例如 禁菸標準雙人房・含早餐）",
      "checkIn": "HH:mm（預設 15:00）",
      "checkOut": "HH:mm（預設 11:00）",
      "platform": "Agoda | Booking.com | 樂天 | 官網 | 其他",
      "note": "其他重要備註（例如總金額、免費取消期限、是否已付款、寄放行李或接駁車提醒）"
    }
  ]
}
${cleanText ? `\n使用者貼上的訂單文字：\n${cleanText}` : ''}`;

  const parts = [{ text: instruction }];
  if (cleanBase64) {
    parts.push({ inlineData: { mimeType: mimeType || 'image/jpeg', data: cleanBase64 } });
  }

  for (const model of models) {
    let attempt = 0;
    while (attempt <= 2) {
      attempt += 1;
      try {
        const response = await ai.models.generateContent({
          model,
          contents: [{ role: 'user', parts }],
          config: { responseMimeType: 'application/json', temperature: 0.2 }
        });

        const parsed = JSON.parse(String(response?.text || '{}'));
        const rawList = Array.isArray(parsed?.hotels) ? parsed.hotels : parsed?.name ? [parsed] : [];
        if (rawList.length === 0) throw new Error('未能辨識出住宿訂單內容');

        const hotels = rawList.map((h) => {
          const ci = /^\d{4}-\d{2}-\d{2}$/.test(String(h.checkInDate || '').trim()) ? String(h.checkInDate).trim() : '';
          const co = /^\d{4}-\d{2}-\d{2}$/.test(String(h.checkOutDate || '').trim()) ? String(h.checkOutDate).trim() : '';
          const city = normalizeCity(h.city || '', h.name || '', h.address || '');
          return {
            city,
            checkInDate: ci,
            checkOutDate: co,
            dates: computeNightsLabel(ci, co) || String(h.dates || '').trim() || '待確認日期',
            name: String(h.name || '未命名飯店').trim(),
            address: String(h.address || '').trim(),
            phone: String(h.phone || '').trim(),
            bookingRef: String(h.bookingRef || '').trim(),
            roomType: String(h.roomType || '').trim(),
            checkIn: String(h.checkIn || '15:00').trim(),
            checkOut: String(h.checkOut || '11:00').trim(),
            platform: String(h.platform || '').trim(),
            note: String(h.note || '').trim()
          };
        });

        return { ok: true, hotels, modelUsed: model };
      } catch (err) {
        const errType = classifyGeminiError(err);
        if (errType === 'RATE_LIMIT_429' || errType === 'MODEL_NOT_FOUND_404') break;
        if (errType === 'UNAVAILABLE_503' && attempt <= 2) {
          await sleep(700 * attempt);
          continue;
        }
        break;
      }
    }
  }

  return { ok: false, error: 'AI 目前忙碌，無法解析此住宿訂單，請稍後再試或改用手動填入' };
}

module.exports = {
  getModelChain,
  classifyGeminiError,
  analyzeSpotsWithGemini,
  buildHeuristicDemoSpots,
  askConciergeWithGemini,
  analyzeImageWithGemini,
  parseHotelBookingWithGemini
};
