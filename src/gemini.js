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
7. trivia 為一則關於此地點、美食或區域的「有趣冷知識或在地小故事」（35–85 字，像精品旅遊雜誌的導覽彩蛋）。
8. 務必填寫合理的日本精確經緯度 lat 與 lng（浮點數）。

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
  "trivia": "一則有趣的在地冷知識或歷史小故事",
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
            trivia: String(s.trivia || '').trim(),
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

const ALLOWED_BOOKING_TYPES = ['hotel', 'flight', 'train', 'luggage', 'ticket', 'restaurant', 'activity'];

function inferBookingTypeFromText(text = '', hint = 'auto') {
  if (ALLOWED_BOOKING_TYPES.includes(hint)) return hint;
  const t = String(text || '');
  if (/航空|班機|航班|登機|機場|TPE|NRT|HND|CTS|JX\d|BR\d|CI\d|JL\d|NH\d|flight|boarding/i.test(t)) return 'flight';
  if (/新幹線|JR|車票|指定席|特急|えきねっと|乘車券|車廂|shinkansen|hayabusa|toki|train/i.test(t)) return 'train';
  if (/行李|宅急便|黑貓|yamato|佐川|寄送|配送|luggage|delivery|airporter|takuhaibin/i.test(t)) return 'luggage';
  if (/樂園|迪士尼|環球|門票|展望台|SHIBUYA SKY|美術館|水族館|入場券|ticket|disney|usj|teamlab/i.test(t)) return 'ticket';
  if (/餐廳|訂位|燒肉|壽司|拉麵|居酒屋|懷石|tabelog|tablecheck|omakase|hotpepper|restaurant|人數|席/i.test(t)) return 'restaurant';
  if (/滑雪|課程|租借|和服|包車|一日遊|體驗|klook|kkday|tour|activity|ski|rental/i.test(t)) return 'activity';
  return 'hotel';
}

function normalizeBookingRecord(b = {}, hint = 'auto') {
  const combined = `${b.title || ''} ${b.name || ''} ${b.subInfo || ''} ${b.route || ''} ${b.platform || ''} ${b.note || ''}`;
  const bookingType = ALLOWED_BOOKING_TYPES.includes(b.bookingType)
    ? b.bookingType
    : inferBookingTypeFromText(combined, hint);
  const city = normalizeCity(b.city || '', b.address || '', combined);
  const center = getCityCenter(city);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || b.checkInDate || '').trim())
    ? String(b.date || b.checkInDate).trim()
    : '';
  const endDate = /^\d{4}-\d{2}-\d{2}$/.test(String(b.endDate || b.checkOutDate || '').trim())
    ? String(b.endDate || b.checkOutDate).trim()
    : '';
  const startTime = /^\d{1,2}:\d{2}$/.test(String(b.startTime || b.checkIn || '').trim())
    ? String(b.startTime || b.checkIn).trim().padStart(5, '0')
    : bookingType === 'hotel'
      ? '15:00'
      : '10:00';
  const endTime = /^\d{1,2}:\d{2}$/.test(String(b.endTime || b.checkOut || '').trim())
    ? String(b.endTime || b.checkOut).trim().padStart(5, '0')
    : bookingType === 'hotel'
      ? '11:00'
      : '';

  return {
    bookingType,
    title: String(b.title || b.name || '未命名預訂項目').trim(),
    city,
    date,
    endDate,
    dates: bookingType === 'hotel' ? computeNightsLabel(date, endDate) || String(b.dates || '').trim() || '待確認日期' : date || '待確認日期',
    startTime,
    endTime,
    duration: Number(b.duration) > 0 && Number(b.duration) <= 10 ? Number(b.duration) : bookingType === 'hotel' ? 0.5 : bookingType === 'ticket' ? 3.0 : 1.5,
    address: String(b.address || '').trim(),
    phone: String(b.phone || '').trim(),
    bookingRef: String(b.bookingRef || '').trim(),
    subInfo: String(b.subInfo || b.roomType || '').trim(),
    platform: String(b.platform || '').trim(),
    route: String(b.route || '').trim(),
    direction: String(b.direction || '').trim(),
    estimatedCostJpy: Math.max(0, Math.round(Number(b.estimatedCostJpy) || 0)),
    openHours: String(b.openHours || '').trim(),
    transitTip: String(b.transitTip || '').trim(),
    tips: Array.isArray(b.tips) ? b.tips.map((t) => String(t).trim()).filter(Boolean).slice(0, 4) : [],
    trivia: String(b.trivia || '').trim(),
    note: String(b.note || '').trim(),
    lat: Number.isFinite(Number(b.lat)) ? Number(b.lat) : center.lat,
    lng: Number.isFinite(Number(b.lng)) ? Number(b.lng) : center.lng
  };
}

async function parseUniversalBookingWithGemini({ imageBase64 = '', mimeType = 'image/jpeg', rawText = '', files = [], bookingTypeHint = 'auto' }) {
  const apiKey = process.env.GEMINI_API_KEY;
  const models = getModelChain();
  const cleanText = String(rawText || '').trim();

  // Normalize single legacy imageBase64 + multi-file array (images, PDFs, text/html/eml)
  const normalizedFiles = [];
  if (Array.isArray(files)) {
    for (const f of files.slice(0, 12)) {
      if (!f || typeof f !== 'object') continue;
      const name = String(f.name || 'attachment').trim();
      const mt = String(f.mimeType || 'application/octet-stream').trim().toLowerCase();
      const b64 = String(f.dataBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
      const txt = String(f.textContent || '').trim();
      if (b64 || txt) {
        normalizedFiles.push({ name, mimeType: mt, dataBase64: b64, textContent: txt });
      }
    }
  }
  const legacyBase64 = String(imageBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  if (legacyBase64 && normalizedFiles.length === 0) {
    normalizedFiles.push({
      name: 'screenshot.jpg',
      mimeType: String(mimeType || 'image/jpeg').trim().toLowerCase(),
      dataBase64: legacyBase64,
      textContent: ''
    });
  }

  if (normalizedFiles.length === 0 && !cleanText) {
    return { ok: false, error: '請上傳至少 1 份訂單／票券檔案（支援多張圖片或 PDF）或貼上確認文字' };
  }

  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    const sources = normalizedFiles.length > 0
      ? normalizedFiles.map((f) => `${f.name} ${f.textContent || ''} ${cleanText}`.trim())
      : [cleanText];

    const titleFallbackMap = {
      hotel: (c) => `${c}精選飯店（示範解析）`,
      flight: () => '台北桃園 → 東京 航班（示範解析）',
      train: (c) => `JR 新幹線往 ${c}（示範解析）`,
      luggage: (c) => `黑貓宅急便行李寄送 → ${c}`,
      ticket: (c) => `${c}熱門樂園／展望台電子門票`,
      restaurant: (c) => `${c}精選預約餐廳`,
      activity: (c) => `${c}雪國特色體驗活動`
    };
    const triviaMap = {
      hotel: '日本商務與溫泉飯店多數提供免費「入住前＆退房後寄放行李」服務，報到前也能先空手開逛！',
      flight: '日本入境前預先填好 Visit Japan Web 並截圖 QR Code，通關時間通常能省下一半以上。',
      train: '東北／北海道新幹線「はやぶさ」最高時速達 320 公里，連通青函隧道更是世界最長海底鐵路隧道之一！',
      luggage: '日本「手ぶら観光（空手觀光）」文化超發達，黑貓宅急便跨區寄送大行李通常隔日即可送達下一間飯店櫃檯。',
      ticket: '日本大型樂園與展望台進場 QR Code 建議提前調高螢幕亮度並離線截圖，驗票感應最順暢！',
      restaurant: '日本預約制名店非常重視準時與「不臨時放鳥（No-show）」，若行程延誤建議提早致電告知。',
      activity: '北海道與雪國冬季活動日照時間短（16:15 左右日落），預約上午場通常光線最清澈好拍！'
    };

    const demoBookings = sources.map((srcText, idx) => {
      const fMeta = normalizedFiles[idx];
      const type = inferBookingTypeFromText(srcText, bookingTypeHint);
      const detectedCity = normalizeCity(srcText, srcText, srcText);
      const dateMatches = srcText.match(/20\d{2}[-/]\d{1,2}[-/]\d{1,2}/g) || [];
      const d1 = dateMatches[0] ? dateMatches[0].replace(/\//g, '-') : '2026-12-25';
      const d2 = dateMatches[1] ? dateMatches[1].replace(/\//g, '-') : type === 'hotel' ? '2026-12-27' : '';
      const timeMatch = srcText.match(/\b([01]?\d|2[0-3]):[0-5]\d\b/);
      const cleanName = fMeta ? fMeta.name.replace(/\.[^.]+$/, '') : '';
      const rawLabel = (cleanText || cleanName || '').slice(0, 32);
      return normalizeBookingRecord(
        {
          bookingType: type,
          title: rawLabel || titleFallbackMap[type](detectedCity),
          city: detectedCity,
          date: d1,
          endDate: d2,
          startTime: timeMatch ? timeMatch[0] : type === 'hotel' ? '15:00' : '11:00',
          endTime: type === 'hotel' ? '11:00' : '',
          address: `${detectedCity}市區`,
          phone: type === 'hotel' || type === 'restaurant' ? '+81-3-0000-0000' : '',
          bookingRef: `DEMO-${202612 + idx}`,
          subInfo: type === 'train' ? '指定席 8號車 12A' : type === 'hotel' ? '雙人房（禁菸）' : type === 'luggage' ? '28吋行李箱 × 2 件' : '預約確認單',
          platform: fMeta?.mimeType === 'application/pdf' ? 'PDF 憑證' : type === 'train' ? 'えきねっと / JR' : type === 'luggage' ? '黑貓宅急便' : '預訂確認單',
          route: type === 'flight' ? 'TPE 台北桃園 → NRT 東京成田' : type === 'train' ? `東京 → ${detectedCity}` : '',
          direction: type === 'flight' ? (/回程|2027-01/.test(srcText) ? '回程' : '去程') : '',
          tips: ['請提前 15 分鐘抵達現場並備妥預約編號／QR Code 截圖', '已由 AI 自動補齊實用攻略與小密技'],
          trivia: triviaMap[type],
          note: fMeta ? `來源檔案：${fMeta.name}` : '本地示範模式解析結果'
        },
        bookingTypeHint
      );
    });
    return { ok: true, bookings: demoBookings, modelUsed: 'local-universal-demo' };
  }

  const trimmedKey = apiKey.trim();
  const useVertexAi = String(process.env.GOOGLE_GENAI_USE_VERTEXAI || '').toLowerCase() === 'true';
  const ai = new GoogleGenAI(
    useVertexAi ? { apiKey: trimmedKey, vertexai: true } : { apiKey: trimmedKey }
  );

  const hintNote = bookingTypeHint && bookingTypeHint !== 'auto'
    ? `使用者指定的訂單類型提示為：${bookingTypeHint}（若檔案內容明顯屬於其他類型請以實際內容為準）。`
    : '請自動辨識每一份檔案或文字屬於哪一種旅遊預訂類型。';

  const instruction = `你是「ReelsTrip AI 旅拾手帖」的日本旅遊萬用訂單解析專家兼資深導遊。
${hintNote}
本次使用者可能同時上傳【多個檔案（包含多頁 PDF 電子機票／訂房憑證／JR 車票／門票憑證、多張圖片截圖或純文字檔）】。
重要規則：
1. 請逐一完整閱讀「所有」附加的 PDF 頁面、圖片與文字檔，將每一筆不同的訂單／車票／航班／訂位都拆成 bookings 陣列中的獨立物件，絕不可漏掉任何一筆！
2. 如果多張連續截圖屬於「同一筆訂單」的不同段落（例如上下兩張截圖），請自動合併成同一筆完整物件，不要重複建立。

支援的所有訂單與票券類型（bookingType 必須為以下 7 種之一）：
- "hotel"：住宿飯店／溫泉旅館／民宿訂單（Agoda、Booking、樂天、Jalan、Airbnb、官網等）
- "flight"：航班機票行程（星宇、長榮、華航、JAL、ANA、廉航電子機票等；若同一份 PDF 含去程＋回程，請拆成 2 筆 flight 物件！）
- "train"：車票／JR／新幹線／特急指定席／鐵路周遊券（えきねっと、SmartEX、Klook JR Pass 等）
- "luggage"：行李寄送／宅急便／機場配送（黑貓 Yamato、佐川、Airporter、飯店代寄單等）
- "ticket"：樂園門票／展望台／美術館／展覽電子票（迪士尼、USJ、SHIBUYA SKY、teamLab 等）
- "restaurant"：餐廳訂位確認單（Tabelog、TableCheck、Omakase、HotPepper、官網預約等）
- "activity"：活動／課程／租借／包車／一日遊預約（滑雪課、雪具租借、和服、KKday、Klook 等）

請主動以你對日本旅遊的豐富知識「補充交通出口、實戰小密技 tips 與一則有趣的冷知識／在地小故事 trivia」。
本次旅程日期範圍為 2026-12-22 至 2027-01-02（若檔案沒寫年份，請依此區間合理推斷 YYYY-MM-DD）。
請回傳純 JSON：
{
  "bookings": [
    {
      "bookingType": "hotel | flight | train | luggage | ticket | restaurant | activity",
      "title": "精準項目名稱（例如：札幌大通公園皇家花園飯店 / 東北新幹線はやぶさ15號 / 星宇航空 JX800 / 六歌仙燒肉 / 黑貓宅急便行李寄送）",
      "city": "東京 | 越後湯澤 | 札幌 | 函館 | 青森（若為其他日本城市填真實城市名）",
      "date": "YYYY-MM-DD（入住日／出發日／搭車日／用餐日／活動日）",
      "endDate": "YYYY-MM-DD（退房日／領取日，無則留空字串）",
      "startTime": "HH:mm（入住時間／發車起飛時間／預約時間）",
      "endTime": "HH:mm（退房時間／抵達時間，無則留空字串）",
      "duration": 1.5,
      "address": "完整日文或英文地址／車站／航廈位置（方便司機卡與導航）",
      "phone": "聯絡電話（含區碼或 +81，無則留空）",
      "bookingRef": "訂單編號／預約代號／PIN／航班編號／宅配追蹤單號",
      "subInfo": "房型與餐食／座位車廂（如 8號車 12A）／行李件數／人數／票種",
      "platform": "Agoda / Booking / えきねっと / Klook / Tabelog / 黑貓宅急便 / 航空公司名稱等",
      "route": "航班或車票起訖站（例：TPE 桃園 → NRT 成田 或 大宮 → 越後湯澤）",
      "direction": "去程 | 回程（僅航班填寫，其餘留空）",
      "estimatedCostJpy": 0,
      "openHours": "使用時段／營業時間／入住退房時間摘要",
      "transitTip": "最近車站出口、月台提醒或報到動線",
      "tips": ["具體實戰小密技 1（如取票、提前到場、特大行李席、必點菜色、避坑）", "具體實戰小密技 2"],
      "trivia": "一則 40–85 字的有趣日本冷知識或在地小故事（讓旅伴看了會心一笑的雜誌級彩蛋）",
      "note": "其他重要提醒（金額、免費取消期限、是否已付款、集合點等）",
      "lat": 35.6812,
      "lng": 139.7671
    }
  ]
}
${cleanText ? `\n使用者補充或貼上的文字：\n${cleanText}` : ''}`;

  const parts = [{ text: instruction }];
  normalizedFiles.forEach((f, idx) => {
    if (f.textContent) {
      parts.push({
        text: `\n--- 附件檔案 ${idx + 1}「${f.name}」文字內容 ---\n${f.textContent.slice(0, 15000)}`
      });
    } else if (f.dataBase64) {
      parts.push({
        text: `\n--- 附件檔案 ${idx + 1}「${f.name}」（類型：${f.mimeType}）---`
      });
      parts.push({
        inlineData: {
          mimeType: f.mimeType || 'image/jpeg',
          data: f.dataBase64
        }
      });
    }
  });

  for (const model of models) {
    let attempt = 0;
    while (attempt <= 2) {
      attempt += 1;
      try {
        const response = await ai.models.generateContent({
          model,
          contents: [{ role: 'user', parts }],
          config: { responseMimeType: 'application/json', temperature: 0.25 }
        });

        const parsed = JSON.parse(String(response?.text || '{}'));
        const rawList = Array.isArray(parsed?.bookings)
          ? parsed.bookings
          : Array.isArray(parsed?.hotels)
            ? parsed.hotels.map((h) => ({ ...h, bookingType: 'hotel' }))
            : parsed?.title || parsed?.name
              ? [parsed]
              : [];
        if (rawList.length === 0) throw new Error('未能辨識出訂單或票券內容');

        const bookings = rawList.map((b) => normalizeBookingRecord(b, bookingTypeHint));
        return { ok: true, bookings, modelUsed: model };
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

  return { ok: false, error: 'AI 目前忙碌，無法解析此訂單截圖，請稍後再試或改用手動填入' };
}

async function enrichSpotWithGemini({ title = '', city = '東京', address = '', date = '', customStartTime = '', note = '', category = '' }) {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) return { ok: false, error: '請提供景點或活動名稱' };

  const apiKey = process.env.GEMINI_API_KEY;
  const models = getModelChain();
  const normCity = normalizeCity(city, address, cleanTitle);
  const center = getCityCenter(normCity);

  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    return {
      ok: true,
      enriched: {
        area: `${normCity}・精選區域`,
        address: address || `${normCity}市區`,
        category: normalizeCategory(category || cleanTitle),
        openHours: customStartTime ? `鎖定時段 ${customStartTime}（請留意日本年末年初營業公告）` : '10:00–20:00（冬季請留意公休日）',
        transitTip: `建議從 ${normCity} 主要 JR／地鐵站搭乘大眾運輸或步行前往，並提前確認出口方向`,
        note: note || `${normCity}不可錯過的精選旅途站點`,
        tips: [
          `小密技：建議提前 10–15 分鐘抵達「${cleanTitle}」，避開尖峰排隊人潮並預留拍照時間。`,
          '冬日日本室內外溫差大，建議洋蔥式穿搭並將隨身行動電源放內袋保溫。'
        ],
        trivia: `冷知識：日本各地冬季（12 月下旬）天黑特別早（約 16:05–16:35），因此在日落前後 30 分鐘的「藍調時刻」往往是拍照最夢幻的黃金瞬間！`,
        lat: center.lat,
        lng: center.lng
      },
      modelUsed: 'local-enrich-demo'
    };
  }

  const trimmedKey = apiKey.trim();
  const useVertexAi = String(process.env.GOOGLE_GENAI_USE_VERTEXAI || '').toLowerCase() === 'true';
  const ai = new GoogleGenAI(
    useVertexAi ? { apiKey: trimmedKey, vertexai: true } : { apiKey: trimmedKey }
  );

  const prompt = `你是「ReelsTrip AI 旅拾手帖」的日本旅遊資深研究員與說書人。
使用者剛在 2026 冬日日本行程中插入了一筆行程，請你針對此地點／活動進行深度整理，回傳完整實用的繁體中文旅遊情報、內行小密技，以及一則令人驚喜的「冷知識或在地小故事」！

使用者輸入的行程資訊：
- 名稱：${cleanTitle}
- 城市：${normCity}
- 已知地址：${address || '未提供，請補齊正確日文/中文地址'}
- 預定日期與時間：${date || '2026年12月底'} ${customStartTime || ''}
- 使用者備註：${note || '無'}

請回傳純 JSON 格式：
{
  "area": "城市・區域（例如 東京・新宿 或 北海道・函館元町）",
  "address": "正確且完整的日本地址（保留日文漢字方便司機看）",
  "category": "必訪景點 | 美食咖啡 | 購物逛街 | 夜景體驗",
  "openHours": "真實營業時間、公休日與 12 月底年末年始特別提醒",
  "transitTip": "最近 JR／地鐵車站、最佳出口編號與步行分鐘數",
  "note": "一句話精煉描述此站點最值得期待的亮點",
  "tips": [
    "內行小密技 1（必點招牌、最佳拍照角度、排隊避坑或冬日防寒建議）",
    "內行小密技 2（預約、退稅、寄物或順路彩蛋）"
  ],
  "trivia": "一則 45–90 字與此地點、料理、建築或區域歷史相關的有趣冷知識或在地小故事（不要寫空泛廢話，要具體有趣！）",
  "lat": 35.6812,
  "lng": 139.7671
}`;

  for (const model of models) {
    let attempt = 0;
    while (attempt <= 2) {
      attempt += 1;
      try {
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config: { responseMimeType: 'application/json', temperature: 0.4 }
        });
        const parsed = JSON.parse(String(response?.text || '{}'));
        if (!parsed || typeof parsed !== 'object') throw new Error('Empty enrich response');

        return {
          ok: true,
          enriched: {
            area: String(parsed.area || `${normCity}・市區`).trim(),
            address: String(parsed.address || address || `${normCity}市區`).trim(),
            category: normalizeCategory(parsed.category || category || cleanTitle),
            openHours: String(parsed.openHours || '請依現場或官網公告為主').trim(),
            transitTip: String(parsed.transitTip || '建議搭乘大眾運輸或步行前往').trim(),
            note: String(parsed.note || note || '精選冬日日本行程亮點').trim(),
            tips: Array.isArray(parsed.tips) && parsed.tips.length > 0
              ? parsed.tips.map((t) => String(t).trim()).filter(Boolean).slice(0, 4)
              : ['建議出發前確認冬季營業時間與現場預約狀況'],
            trivia: String(parsed.trivia || '').trim(),
            lat: Number.isFinite(Number(parsed.lat)) ? Number(parsed.lat) : center.lat,
            lng: Number.isFinite(Number(parsed.lng)) ? Number(parsed.lng) : center.lng
          },
          modelUsed: model
        };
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

  return { ok: false, error: 'AI 攻略補全目前繁忙，已保留您的原始行程內容' };
}

function buildAssistantStateContext(state, activeDayId = '') {
  const daysSummary = (state?.days || []).map((d) => ({
    id: d.id,
    dayNum: d.dayNum,
    date: d.date,
    city: d.city,
    subLabel: d.subLabel,
    startTime: d.startTime,
    endTime: d.endTime,
    noHotel: Boolean(d.noHotel),
    spots: (d.spots || []).map((s, idx) => ({
      index: idx + 1,
      id: s.id,
      title: s.title,
      address: s.address || '',
      customStartTime: s.customStartTime || '',
      duration: s.duration,
      visited: Boolean(s.visited),
      bookingRef: s.bookingRef || '',
      transitFromPrev: s.transitFromPrev || null
    }))
  }));

  const inboxSpots = (state?.items || [])
    .filter((i) => i.status === 'want')
    .slice(0, 40)
    .map((s) => ({ id: s.id, title: s.title, city: s.city, duration: s.duration }));

  const hotels = (state?.tripMeta?.hotels || []).map((h) => ({
    id: h.id,
    name: h.name,
    city: h.city,
    checkInDate: h.checkInDate || '',
    checkOutDate: h.checkOutDate || '',
    dates: h.dates || '',
    roomType: h.roomType || '',
    bookingRef: h.bookingRef || '',
    note: h.note || ''
  }));

  return JSON.stringify(
    {
      activeDayId: activeDayId || 'day-1',
      tripMeta: {
        title: state?.tripMeta?.title || '',
        subtitle: state?.tripMeta?.subtitle || '',
        travelers: state?.tripMeta?.travelers || '',
        flights: state?.tripMeta?.flights || [],
        hotels,
        passes: state?.tripMeta?.passes || []
      },
      days: daysSummary,
      inboxWantSpots: inboxSpots,
      checklistCount: (state?.checklist || []).length,
      expensesCount: (state?.expenses || []).length
    },
    null,
    2
  );
}

function parseLocalAssistantFallback(message = '', state = {}, activeDayId = 'day-1') {
  const msg = String(message || '').trim();
  const actions = [];
  const days = Array.isArray(state?.days) ? state.days : [];

  // Helper: find day mentioned by "1/2", "12/25", "Day 12", "D12", or "2027-01-02"
  const findMentionedDay = () => {
    const isoMatch = msg.match(/20\d{2}-\d{2}-\d{2}/);
    if (isoMatch) return days.find((d) => d.date === isoMatch[0]);
    const dayNumMatch = msg.match(/(?:Day|D|第)\s*(\d{1,2})/i);
    if (dayNumMatch) return days.find((d) => d.dayNum === Number(dayNumMatch[1]));
    const mdMatch = msg.match(/(\d{1,2})\s*[/月.]\s*(\d{1,2})/);
    if (mdMatch) {
      const mm = String(Number(mdMatch[1])).padStart(2, '0');
      const dd = String(Number(mdMatch[2])).padStart(2, '0');
      return days.find((d) => d.date && d.date.endsWith(`-${mm}-${dd}`));
    }
    return days.find((d) => d.id === activeDayId) || days[0];
  };

  // Case 1: Remove / disable hotel on a specific day (e.g., "1/2 當天已經回到台灣了不會有住宿資訊，幫我拿掉")
  if (/(住宿|飯店|旅館)/.test(msg) && /(拿掉|移除|刪除|不要|不會有|沒有|取消|無住宿|回台灣)/.test(msg)) {
    const targetDay = findMentionedDay();
    if (targetDay) {
      actions.push({ type: 'set_day_settings', dayId: targetDay.id, noHotel: true });
      actions.push({ type: 'remove_hotel', matchDate: targetDay.date });
      return {
        ok: true,
        reply: `沒問題！已幫你把 **Day ${targetDay.dayNum}（${targetDay.shortDate}）** 標記為「當日無住宿」，並同步調整或移除該日對應的住宿顯示囉 ✨`,
        actions,
        modelUsed: 'local-assistant-demo'
      };
    }
  }

  // Case 2: Change day start/end time
  if (/(出發|開始|上限|結束)/.test(msg) && /\d{1,2}:\d{2}/.test(msg)) {
    const targetDay = findMentionedDay();
    const times = msg.match(/\b([01]?\d|2[0-3]):[0-5]\d\b/g) || [];
    if (targetDay && times.length > 0) {
      const act = { type: 'set_day_settings', dayId: targetDay.id };
      if (/出發|開始/.test(msg)) act.startTime = times[0].padStart(5, '0');
      if (/上限|結束/.test(msg)) act.endTime = (times[1] || times[0]).padStart(5, '0');
      actions.push(act);
      return {
        ok: true,
        reply: `好的！已幫你調整 **Day ${targetDay.dayNum}（${targetDay.shortDate}）** 的時間設定。`,
        actions,
        modelUsed: 'local-assistant-demo'
      };
    }
  }

  // Case 2b: Adjust transit time / mode / route (e.g., "12/22 前三個點都在機場內，通勤改成 5 分鐘")
  if (/(通勤|交通|移動時間|航廈|車程|步行)/.test(msg)) {
    const targetDay = findMentionedDay();
    if (targetDay && Array.isArray(targetDay.spots) && targetDay.spots.length > 1) {
      const minMatch = msg.match(/(\d+)\s*分/);
      const mins = minMatch ? Number(minMatch[1]) : /(機場|航廈|同棟|館內)/.test(msg) ? 5 : 15;
      const mode = /(無需|不用通勤|0\s*分)/.test(msg)
        ? 'none'
        : /(機場|航廈|同場館|館內)/.test(msg)
          ? 'same_venue'
          : /(新幹線|JR|特快|N'EX|NEX|Skyliner)/i.test(msg)
            ? 'shinkansen'
            : /(計程車|包車|uber|taxi)/i.test(msg)
              ? 'taxi'
              : /(巴士|公車|接駁)/.test(msg)
                ? 'bus'
                : /(步行|走路)/.test(msg)
                  ? 'walk'
                  : 'subway';
      const routeNote = /(機場|航廈)/.test(msg) ? '機場航廈內步行移動' : '';
      const targetSpots = /(前三個|前3個|全部|都)/.test(msg)
        ? targetDay.spots.slice(1, /(前三個|前3個)/.test(msg) ? 3 : targetDay.spots.length)
        : [targetDay.spots[1]];
      for (const sp of targetSpots) {
        actions.push({
          type: 'set_transit',
          dayId: targetDay.id,
          spotId: sp.id,
          mode,
          minutes: mins,
          route: routeNote
        });
      }
      return {
        ok: true,
        reply: `收到！已幫你把 **Day ${targetDay.dayNum}（${targetDay.shortDate}）** 的相關路段通勤調整為 **${mins} 分鐘**${routeNote ? `（${routeNote}）` : ''} ✨`,
        actions,
        modelUsed: 'local-assistant-demo'
      };
    }
  }

  // Case 3: Add checklist item
  if (/(打包|清單|記得帶)/.test(msg) && /(加|新增|補)/.test(msg)) {
    const cleaned = msg.replace(/.*?(加一個|新增一個|加上|新增|補上|記得帶)[：:\s]*/i, '').trim() || '旅行必備小物';
    actions.push({ type: 'add_checklist', category: '隨身備品', text: cleaned });
    return {
      ok: true,
      reply: `沒問題！已把「**${cleaned}**」加入你的冬日打包清單囉 🎒`,
      actions,
      modelUsed: 'local-assistant-demo'
    };
  }

  return {
    ok: true,
    reply: '我收到你的訊息了！目前伺服器處於本地示範模式（未設定 GEMINI_API_KEY），連上 Gemini API 後我可以直接聽懂任何自然語言並幫你修改行程、調整住宿、排景點、更新航班與記帳喔！',
    actions: [],
    modelUsed: 'local-assistant-demo'
  };
}

async function runAssistantCommandWithGemini({ message = '', history = [], state = {}, activeDayId = 'day-1' }) {
  const cleanMsg = String(message || '').trim();
  if (!cleanMsg) return { ok: false, error: '請輸入想請助理幫忙調整的內容' };

  const apiKey = process.env.GEMINI_API_KEY;
  const models = getModelChain();

  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    return parseLocalAssistantFallback(cleanMsg, state, activeDayId);
  }

  const trimmedKey = apiKey.trim();
  const useVertexAi = String(process.env.GOOGLE_GENAI_USE_VERTEXAI || '').toLowerCase() === 'true';
  const ai = new GoogleGenAI(
    useVertexAi ? { apiKey: trimmedKey, vertexai: true } : { apiKey: trimmedKey }
  );

  const stateJson = buildAssistantStateContext(state, activeDayId);
  const recentHistory = Array.isArray(history)
    ? history
        .slice(-6)
        .map((h) => `${h.role === 'user' ? '管理者' : 'AI 助理'}：${String(h.text || '').slice(0, 260)}`)
        .join('\n')
    : '';

  const prompt = `你是「旅拾手帖」的專屬「AI 行程執行助理」（個性貼心、俐落、專業，像專屬日本旅遊秘書）。
管理者會用自然口語交代你直接修改行程內的任何資訊（例如移除某天住宿、調整出發時間、增刪改景點、把靈感箱景點排進某天、修改航班、更新飯店、記帳、新增打包清單、順路重排等）。

請仔細閱讀下方【目前完整行程資料 JSON】，判斷管理者的需求，並回傳純 JSON：
{
  "reply": "用親切俐落的繁體中文向管理者回報你做了什麼（或回答他的問題），可使用 **粗體** 與條列式",
  "actions": [
    // 若使用者只是純問問題不需要改資料，回傳空陣列 []
    // 若需要修改行程，請從以下支援的標準 action 格式中組合 1 到多個動作：
  ]
}

支援的 action 格式（務必嚴格遵守欄位名稱）：
1. 修改某日設定（含取消某日住宿顯示、改出發/結束時間、改城市）：
   { "type": "set_day_settings", "dayId": "day-12", "noHotel": true, "startTime": "09:00", "endTime": "21:00", "city": "東京", "subLabel": "東京→返台" }
   （註：只需要填有變動的欄位！例如「1/2 當天已回台灣不會有住宿」→ 設 "dayId": "day-12", "noHotel": true，若該日時間軸剛好有飯店入住卡或住宿日期涵蓋到 1/2 也可一併發 remove_hotel / delete_spot！）
2. 移除或縮短某住宿（如某天沒住宿、刪除某飯店）：
   { "type": "remove_hotel", "hotelId": "可選", "matchName": "可選飯店名關鍵字", "matchDate": "可選 YYYY-MM-DD（若某飯店入住日為此日則刪除，若退房日晚於此日則縮短退房日到此日）", "matchCity": "可選城市" }
3. 新增或更新住宿飯店：
   { "type": "upsert_hotel", "hotelId": "可選", "matchName": "可選", "name": "飯店名稱", "city": "城市", "checkInDate": "YYYY-MM-DD", "checkOutDate": "YYYY-MM-DD", "address": "地址", "phone": "電話", "bookingRef": "編號", "roomType": "房型", "checkIn": "15:00", "checkOut": "11:00", "platform": "平台", "note": "備註" }
4. 新增景點／行程（若給 dayId 則直接排進該日時間軸＋靈感箱；未給 dayId 則加入靈感箱，請主動補上交通、小密技 tips 與冷知識 trivia！）：
   { "type": "add_spot", "dayId": "day-4（可選）", "title": "名稱", "city": "札幌", "area": "札幌・薄野", "address": "完整日文地址", "category": "必訪景點 | 美食咖啡 | 購物逛街 | 夜景體驗", "duration": 1.5, "customStartTime": "18:30（可選）", "openHours": "營業時間", "transitTip": "交通出口", "note": "一句話亮點", "tips": ["小密技1", "小密技2"], "trivia": "有趣冷知識或小故事", "estimatedCostJpy": 0, "bookingRef": "", "lat": 43.0558, "lng": 141.3516 }
5. 移動／排入既有景點到指定日期或時段：
   { "type": "move_spot", "spotId": "優先填 JSON 中的真實 id", "spotTitle": "備援標題關鍵字", "targetDayId": "day-5", "customStartTime": "19:00（可選）" }
6. 修改既有景點欄位（名稱、時間、停留時長、預算、備註、預約編號、攻略、打卡狀態等）：
   { "type": "update_spot", "spotId": "真實 id", "spotTitle": "備援關鍵字", "patch": { "title": "", "duration": 2, "customStartTime": "14:00", "estimatedCostJpy": 3000, "bookingRef": "", "userMemo": "", "visited": false } }
7. 將景點移回靈感箱（取消排程但保留小卡）：
   { "type": "unschedule_spot", "spotId": "真實 id", "spotTitle": "備援關鍵字" }
8. 徹底刪除景點：
   { "type": "delete_spot", "spotId": "真實 id", "spotTitle": "備援關鍵字", "dayId": "可選限定日期" }
9. 更新去程或回程航班：
   { "type": "update_flight", "direction": "去程 | 回程", "date": "YYYY-MM-DD", "code": "JX800", "route": "TPE → NRT", "time": "08:30 → 12:45", "note": "備註" }
10. 新增或刪除交通票券／周遊券：
    { "type": "add_pass", "name": "票券名稱", "detail": "詳細說明" }
    { "type": "remove_pass", "matchName": "關鍵字" }
11. 記一筆旅費支出：
    { "type": "add_expense", "dayId": "day-4", "category": "餐飲 | 交通 | 購物 | 門票 | 住宿 | 其他", "title": "項目", "amountJpy": 3600 }
12. 新增或移除打包清單項目：
    { "type": "add_checklist", "category": "證件金錢 | 雪國穿搭 | 電子網路 | 票券預約 | 隨身備品", "text": "項目文字" }
    { "type": "remove_checklist", "matchText": "關鍵字" }
13. 某日行程順路重排：
    { "type": "optimize_day_route", "dayId": "day-4" }
14. 更新旅程標題／副標／匯率：
    { "type": "update_trip_meta", "title": "", "subtitle": "", "travelers": "", "currencyRate": 0.21 }
15. 調整兩站之間的通勤時間、交通方式或路線備註（spotId 為「目的地站點」的真實 id；若要一次改多段可輸出多個 set_transit 物件！）：
    { "type": "set_transit", "dayId": "day-1", "spotId": "目的地站點真實 id", "spotTitle": "備援站點關鍵字", "mode": "same_venue | walk | subway | shinkansen | taxi | bus | flight | none", "minutes": 5, "route": "交通路線／班次／航廈移動說明（例：成田第1航廈步行、成田特快 N'EX 往大宮、上越新幹線 Toki）", "resetAuto": false }
    （特別提示：如果使用者說「前三個點都在機場內通勤不該 50 分鐘」，第 1 站沒有前段通勤，請針對第 2 站與第 3 站各自輸出 set_transit，設 mode: "same_venue", minutes: 5, route: "同機場／航廈內步行移動"！）
16. 自動偵測並無損合併去除行程與靈感箱內的重複景點：
    { "type": "deduplicate_spots" }

【目前完整行程資料 JSON】
${stateJson}
${recentHistory ? `\n【近期對話紀錄】\n${recentHistory}\n` : ''}
【管理者最新指令】
${cleanMsg}`;

  for (const model of models) {
    let attempt = 0;
    while (attempt <= 2) {
      attempt += 1;
      try {
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config: { responseMimeType: 'application/json', temperature: 0.25 }
        });
        const parsed = JSON.parse(String(response?.text || '{}'));
        const reply = String(parsed?.reply || '').trim() || '已完成您的指示！';
        const actions = Array.isArray(parsed?.actions) ? parsed.actions : [];
        return { ok: true, reply, actions, modelUsed: model };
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

  return { ok: false, error: 'AI 助理目前繁忙，請稍後再試一次' };
}

async function suggestTransitRouteWithGemini({ fromSpot = {}, toSpot = {}, mode = 'subway', city = '東京' }) {
  const apiKey = process.env.GEMINI_API_KEY;
  const models = getModelChain();

  const fromName = String(fromSpot.title || '起點').trim();
  const toName = String(toSpot.title || '終點').trim();
  const fromAddr = String(fromSpot.address || fromSpot.city || city).trim();
  const toAddr = String(toSpot.address || toSpot.city || city).trim();

  const modeNameMap = {
    same_venue: '同場館／航廈內移動',
    walk: '步行',
    subway: '地鐵／電車',
    shinkansen: 'JR／新幹線／特急',
    taxi: '計程車／包車',
    bus: '巴士／接駁車',
    flight: '日本國內線飛機',
    none: '無需通勤'
  };

  // Compute straight-line km for realistic fallback
  const toRad = (deg) => (deg * Math.PI) / 180;
  let km = 0;
  if ([fromSpot.lat, fromSpot.lng, toSpot.lat, toSpot.lng].every((n) => Number.isFinite(Number(n)))) {
    const dLat = toRad(Number(toSpot.lat) - Number(fromSpot.lat));
    const dLng = toRad(Number(toSpot.lng) - Number(fromSpot.lng));
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(Number(fromSpot.lat))) * Math.cos(toRad(Number(toSpot.lat))) * Math.sin(dLng / 2) ** 2;
    km = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    const fallbackMins =
      mode === 'none'
        ? 0
        : mode === 'same_venue'
          ? 5
          : mode === 'walk'
            ? Math.max(4, Math.round(km * 13))
            : mode === 'taxi'
              ? Math.max(8, Math.round(6 + km * 2.1))
              : mode === 'shinkansen'
                ? Math.max(30, Math.round(20 + km * 0.45))
                : Math.max(12, Math.round(10 + km * 2.5));
    return {
      ok: true,
      suggestion: {
        mode,
        minutes: fallbackMins,
        route:
          mode === 'same_venue'
            ? '同機場／場館內步行移動'
            : `${modeNameMap[mode] || '大眾運輸'}前往「${toName}」（可點下方 Google Maps 查看即時班次）`
      },
      modelUsed: 'local-route-estimator'
    };
  }

  const trimmedKey = apiKey.trim();
  const useVertexAi = String(process.env.GOOGLE_GENAI_USE_VERTEXAI || '').toLowerCase() === 'true';
  const ai = new GoogleGenAI(
    useVertexAi ? { apiKey: trimmedKey, vertexai: true } : { apiKey: trimmedKey }
  );

  const prompt = `你是精通日本交通路線的導遊（熟悉 JR、新幹線、東京 Metro、都營地下鐵、札幌市營地下鐵、函館市電、機場特快 N'EX / Skyliner / Airport）。
請估算以下兩點之間，採用「${modeNameMap[mode] || mode}」的真實移動時間與最順路的精簡路線說明（繁體中文）：
- 起點：${fromName}（${fromAddr}）
- 終點：${toName}（${toAddr}）
- 參考直線距離：約 ${km.toFixed(1)} km

注意：若起終點明顯位於同一機場航廈、同一車站大樓或同一樂園園區內，請自動將 mode 改回 "same_venue"、minutes 設為 3–8 分鐘，並說明館內移動方式。
請回傳純 JSON：
{
  "mode": "same_venue | walk | subway | shinkansen | taxi | bus | flight | none",
  "minutes": 18,
  "route": "25字內精準路線註記（例：JR 山手線 4 站至新宿南口，步行 4 分 / 成田特快 N'EX 直達大宮 / 第 1 航廈步行 5 分）"
}`;

  for (const model of models) {
    let attempt = 0;
    while (attempt <= 1) {
      attempt += 1;
      try {
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config: { responseMimeType: 'application/json', temperature: 0.2 }
        });
        const parsed = JSON.parse(String(response?.text || '{}'));
        const allowed = ['same_venue', 'walk', 'subway', 'shinkansen', 'taxi', 'bus', 'flight', 'none'];
        return {
          ok: true,
          suggestion: {
            mode: allowed.includes(parsed.mode) ? parsed.mode : mode,
            minutes: Math.max(0, Math.round(Number(parsed.minutes) || 10)),
            route: String(parsed.route || '').trim()
          },
          modelUsed: model
        };
      } catch (err) {
        const errType = classifyGeminiError(err);
        if (errType === 'RATE_LIMIT_429' || errType === 'MODEL_NOT_FOUND_404') break;
        if (errType === 'UNAVAILABLE_503' && attempt <= 1) {
          await sleep(600);
          continue;
        }
        break;
      }
    }
  }

  return { ok: false, error: 'AI 路線查詢繁忙，請直接點 Google Maps 確認並填入分鐘數' };
}

async function planDetailedTransitRouteWithGemini({
  origin = '',
  destination = '',
  mode = 'transit',
  departureDate = '',
  departureTime = '',
  city = ''
}) {
  const from = String(origin || '').trim();
  const to = String(destination || '').trim();
  if (!from || !to) {
    return { ok: false, error: '請輸入起點與終點名稱或地址' };
  }

  const dirflg = mode === 'walking' || mode === 'walk' ? 'w' : mode === 'driving' || mode === 'taxi' ? 'd' : 'r';
  const googleMapsEmbedUrl = `https://maps.google.com/maps?saddr=${encodeURIComponent(from)}&daddr=${encodeURIComponent(to)}&dirflg=${dirflg}&output=embed&hl=zh-TW`;
  const googleMapsExternalUrl = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(to)}&travelmode=${
    dirflg === 'w' ? 'walking' : dirflg === 'd' ? 'driving' : 'transit'
  }`;

  // Tier 1: Live Google Maps Directions API if GOOGLE_MAPS_API_KEY is configured
  const gmapsKey = String(process.env.GOOGLE_MAPS_API_KEY || '').trim();
  if (gmapsKey) {
    try {
      const gMode = dirflg === 'w' ? 'walking' : dirflg === 'd' ? 'driving' : 'transit';
      const url = `https://maps.googleapis.com/maps/api/directions/json?origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(to)}&mode=${gMode}&language=zh-TW&alternatives=true&region=jp&key=${encodeURIComponent(gmapsKey)}`;
      const gRes = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (gRes.ok) {
        const gData = await gRes.json();
        if (gData.status === 'OK' && Array.isArray(gData.routes) && gData.routes.length > 0) {
          const routes = gData.routes.slice(0, 3).map((r, idx) => {
            const leg = r.legs?.[0] || {};
            const totalMinutes = Math.max(1, Math.round((leg.duration?.value || 600) / 60));
            const steps = (leg.steps || []).map((st) => {
              const td = st.transit_details;
              if (td) {
                const lineName = td.line?.short_name || td.line?.name || '大眾運輸';
                const veh = String(td.line?.vehicle?.type || '').toUpperCase();
                return {
                  type: /HIGH_SPEED|HEAVY_RAIL|RAIL/.test(veh) ? 'shinkansen' : /BUS/.test(veh) ? 'bus' : 'subway',
                  line: lineName,
                  from: td.departure_stop?.name || '',
                  to: td.arrival_stop?.name || '',
                  minutes: Math.max(1, Math.round((st.duration?.value || 60) / 60)),
                  detail: `${td.departure_time?.text || ''} → ${td.arrival_time?.text || ''}（共 ${td.num_stops || '?'} 站，往 ${td.headsign || ''}）`
                };
              }
              return {
                type: gMode === 'driving' ? 'taxi' : 'walk',
                line: gMode === 'driving' ? '開車／計程車' : '步行',
                from: '',
                to: '',
                minutes: Math.max(1, Math.round((st.duration?.value || 60) / 60)),
                detail: String(st.html_instructions || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
              };
            });
            const transitLines = steps.filter((s) => !['walk', 'taxi'].includes(s.type)).map((s) => s.line);
            const recMode =
              gMode === 'walking'
                ? 'walk'
                : gMode === 'driving'
                  ? 'taxi'
                  : steps.some((s) => s.type === 'shinkansen')
                    ? 'shinkansen'
                    : steps.some((s) => s.type === 'bus') && transitLines.length === 1
                      ? 'bus'
                      : 'subway';
            return {
              title: idx === 0 ? `Google 推薦方案 · ${transitLines.join(' → ') || (gMode === 'walking' ? '步行' : '計程車')}` : `備選方案 ${idx + 1} · ${transitLines.join(' → ') || '其他路線'}`,
              recommendedMode: recMode,
              totalMinutes,
              distanceText: leg.distance?.text || '',
              fareText: r.fare?.text || (gMode === 'walking' ? '免費' : '依 IC 卡／現場票價'),
              jrPassCovered: transitLines.some((l) => /JR|新幹線|Shinkansen|Narita Express|はやぶさ|とき/i.test(l)),
              summaryRouteNote: transitLines.length > 0 ? `${transitLines.join(' → ')}（約 ${totalMinutes} 分）` : `${gMode === 'walking' ? '步行' : '計程車'}約 ${totalMinutes} 分`,
              steps,
              tips: ['即時來自 Google Maps Directions API 路線資料']
            };
          });
          return {
            ok: true,
            source: 'Google Maps Directions API',
            googleMapsEmbedUrl,
            googleMapsExternalUrl,
            routes
          };
        }
      }
    } catch (err) {
      console.warn('[TransitPlan] Google Directions fallback:', err.message);
    }
  }

  // Tier 2: Gemini Japanese Transit Planner (works immediately with GEMINI_API_KEY!)
  const apiKey = process.env.GEMINI_API_KEY;
  const models = getModelChain();

  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    const isWalk = dirflg === 'w';
    const isDrive = dirflg === 'd';
    const sameAirport = /機場|空港|航廈|NRT|HND|CTS/i.test(from) && /機場|空港|航廈|NRT|HND|CTS/i.test(to);
    const demoRoute = sameAirport
      ? {
          title: '航廈內直達步行',
          recommendedMode: 'same_venue',
          totalMinutes: 5,
          distanceText: '約 300 公尺',
          fareText: '免費',
          jrPassCovered: false,
          summaryRouteNote: '同機場航廈內步行約 5 分鐘',
          steps: [
            { type: 'walk', line: '航廈內步行', from, to, minutes: 5, detail: '依機場指標步行移動，無需搭車' }
          ],
          tips: ['機場內指標清楚（繁體中文／漢字皆有），預留 5 分鐘即可輕鬆到達。']
        }
      : {
          title: isWalk ? '市區步行路線' : isDrive ? '計程車／包車直達' : `推薦大眾運輸（${from} → ${to}）`,
          recommendedMode: isWalk ? 'walk' : isDrive ? 'taxi' : 'subway',
          totalMinutes: isWalk ? 15 : isDrive ? 20 : 28,
          distanceText: isWalk ? '約 1.1 km' : '約 8.5 km',
          fareText: isWalk ? '免費' : isDrive ? '約 ¥3,200' : '約 ¥220–¥580（可用 Suica）',
          jrPassCovered: !isWalk && !isDrive,
          summaryRouteNote: isWalk ? `步行至 ${to}（約 15 分）` : isDrive ? `計程車直達 ${to}（約 20 分）` : `JR／地鐵轉乘往 ${to}（約 28 分）`,
          steps: [
            { type: 'walk', line: '步行進站', from, to: '最近車站', minutes: 4, detail: '步行至鄰近 JR／地鐵入口' },
            { type: isWalk ? 'walk' : isDrive ? 'taxi' : 'subway', line: isWalk ? '市區步行' : isDrive ? '計程車' : 'JR / 地鐵主要路線', from, to, minutes: isWalk ? 11 : 20, detail: '連上 GEMINI_API_KEY 後會顯示真實日本路線名、月台與轉乘站！' },
            { type: 'walk', line: '步行抵達', from: '目的地出口', to, minutes: 4, detail: '依出口指標步行即達' }
          ],
          tips: ['上方已同步內嵌真實 Google Maps 路線地圖，免跳轉即可直接查看！']
        };
    return {
      ok: true,
      source: '站內路線示範引擎（內嵌 Google Maps 地圖）',
      googleMapsEmbedUrl,
      googleMapsExternalUrl,
      routes: [demoRoute]
    };
  }

  const trimmedKey = apiKey.trim();
  const useVertexAi = String(process.env.GOOGLE_GENAI_USE_VERTEXAI || '').toLowerCase() === 'true';
  const ai = new GoogleGenAI(
    useVertexAi ? { apiKey: trimmedKey, vertexai: true } : { apiKey: trimmedKey }
  );

  const modeLabel = dirflg === 'w' ? '步行' : dirflg === 'd' ? '計程車／自駕' : '大眾運輸（JR／新幹線／地鐵／私鐵／巴士）';
  const prompt = `你是精通日本全國鐵道與市區大眾運輸的頂級轉乘導遊（熟悉 Google Maps 日本路線、JR 東日本、北海道新幹線、東京 Metro、都營地下鐵、京成 Skyliner、N'EX、札幌地鐵、函館市電、青森市營巴士）。

請規劃從「${from}」到「${to}」的詳細日本交通轉乘路線（優先交通方式：${modeLabel}${city ? `，所在城市參考：${city}` : ''}${departureDate ? `，日期：${departureDate}` : ''}${departureTime ? `，出發時間：${departureTime}` : ''}）。

重要規則：
1. 若兩點都在同一個機場、同一棟車站或步行 8 分鐘內，請直接給 1 條步行／航廈內方案（不要硬湊搭車）。
2. 一般跨區或跨城路線請提供 **2 條實用方案**（方案 1：最快／最順路；方案 2：省錢／JR Pass 適用或免轉車備案）。
3. 每個步驟（steps）都要寫出真實的日本路線名稱（例：JR 宇都宮線、東京 Metro 銀座線、成田特快 N'EX、上越新幹線 とき、函館市電 2 號系統）、上車站、下車站、所需分鐘數、出口／月台／車廂建議！
4. 請回傳純 JSON：
{
  "routes": [
    {
      "title": "方案名稱（例：最快直達 · 成田特快 N'EX）",
      "recommendedMode": "same_venue | walk | subway | shinkansen | taxi | bus | flight",
      "totalMinutes": 68,
      "distanceText": "約 74 km",
      "fareText": "約 ¥3,290（可用 Suica / JR Pass）",
      "jrPassCovered": true,
      "summaryRouteNote": "精簡 25 字內路線註記，適合直接存入行程表（例：成田特快 N'EX 直達大宮站）",
      "steps": [
        {
          "type": "walk | subway | shinkansen | bus | taxi | flight",
          "line": "路線或交通名稱（例：JR 成田特快 N'EX）",
          "from": "上車站／起點",
          "to": "下車站／終點",
          "minutes": 58,
          "detail": "月台、出口方向、是否需劃位或大件行李提醒"
        }
      ],
      "tips": ["實戰轉乘避坑提醒 1（例：12 月大雪預留轉乘緩衝、推薦車廂或出口）"]
    }
  ]
}`;

  for (const model of models) {
    let attempt = 0;
    while (attempt <= 1) {
      attempt += 1;
      try {
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config: { responseMimeType: 'application/json', temperature: 0.2 }
        });
        const parsed = JSON.parse(String(response?.text || '{}'));
        const allowedModes = ['same_venue', 'walk', 'subway', 'shinkansen', 'taxi', 'bus', 'flight', 'none'];
        const routes = (Array.isArray(parsed?.routes) ? parsed.routes : []).slice(0, 3).map((r) => ({
          title: String(r.title || '推薦交通方案').trim(),
          recommendedMode: allowedModes.includes(r.recommendedMode) ? r.recommendedMode : 'subway',
          totalMinutes: Math.max(0, Math.round(Number(r.totalMinutes) || 15)),
          distanceText: String(r.distanceText || '').trim(),
          fareText: String(r.fareText || '').trim(),
          jrPassCovered: Boolean(r.jrPassCovered),
          summaryRouteNote: String(r.summaryRouteNote || r.title || '').trim(),
          steps: Array.isArray(r.steps)
            ? r.steps.map((st) => ({
                type: String(st.type || 'walk').trim(),
                line: String(st.line || '').trim(),
                from: String(st.from || '').trim(),
                to: String(st.to || '').trim(),
                minutes: Math.max(0, Math.round(Number(st.minutes) || 5)),
                detail: String(st.detail || '').trim()
              }))
            : [],
          tips: Array.isArray(r.tips) ? r.tips.map(String).filter(Boolean).slice(0, 3) : []
        }));
        if (routes.length === 0) throw new Error('未能產生轉乘方案');
        return {
          ok: true,
          source: `Google Maps 內嵌地圖 ＋ Gemini (${model})`,
          googleMapsEmbedUrl,
          googleMapsExternalUrl,
          routes
        };
      } catch (err) {
        const errType = classifyGeminiError(err);
        if (errType === 'RATE_LIMIT_429' || errType === 'MODEL_NOT_FOUND_404') break;
        if (errType === 'UNAVAILABLE_503' && attempt <= 1) {
          await sleep(600);
          continue;
        }
        break;
      }
    }
  }

  return {
    ok: true,
    source: 'Google Maps 內嵌地圖（AI 轉乘明細暫時繁忙）',
    googleMapsEmbedUrl,
    googleMapsExternalUrl,
    routes: []
  };
}

async function generateProactiveOptimizationsWithGemini({ state, healthReport }) {
  const apiKey = process.env.GEMINI_API_KEY;
  const models = getModelChain();

  const compactDays = (state.days || []).map((d) => ({
    id: d.id,
    dayNum: d.dayNum,
    date: d.date,
    city: d.city,
    subLabel: d.subLabel,
    startTime: d.startTime,
    endTime: d.endTime,
    spots: (d.spots || []).map((s) => ({
      id: s.id,
      title: s.title,
      city: s.city,
      area: s.area,
      category: s.category,
      duration: s.duration,
      bestTime: s.bestTime,
      customStartTime: s.customStartTime || ''
    }))
  }));

  const inboxWant = (state.items || [])
    .filter((i) => i.status === 'want')
    .slice(0, 35)
    .map((i) => ({
      id: i.id,
      title: i.title,
      city: i.city,
      area: i.area,
      category: i.category,
      duration: i.duration,
      bestTime: i.bestTime,
      note: (i.note || '').slice(0, 60)
    }));

  const existingTitles = (healthReport?.recommendations || []).map((r) => r.title);

  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    return {
      ok: true,
      summary: '已完成全 12 天行程健檢（離線規則引擎模式），請檢視下方可一鍵套用的優化建議！',
      aiRecommendations: [],
      modelUsed: 'rule-engine'
    };
  }

  const trimmedKey = apiKey.trim();
  const useVertexAi = String(process.env.GOOGLE_GENAI_USE_VERTEXAI || '').toLowerCase() === 'true';
  const ai = new GoogleGenAI(
    useVertexAi ? { apiKey: trimmedKey, vertexai: true } : { apiKey: trimmedKey }
  );

  const prompt = `你是「JP Travel」的頂級日本冬季行程總監（精通東京／大宮／越後湯澤／札幌／函館／青森 12 月底至元旦實戰動線、日落時間、跨年公休、雪地步行與美食銜接）。

請主動審查這份 12 天行程（2026-12-22 至 2027-01-02）與待排靈感箱，給出 **3 到 5 條高價值、具體、可直接一鍵執行的主動優化推薦**！
注意：
1. 不要重複下面「系統已偵測到的項目」，請從更深層的旅遊體驗切入：例如「某兩天對調或移點讓動線更順」、「某天空檔可加入靈感箱的哪個景點或當地必吃美食」、「12/25 聖誕市集／12/31 除夕／01/01 元旦營業避雷」、「大雪室內備案穿插」、「從機場／新幹線到景點的順路餐飲銜接」。
2. 每條建議若可直接在行程表自動執行，請附上精準的 actions 陣列（使用真實的 dayId / spotId！支援：move_spot, add_spot, update_spot, optimize_day_route, set_day_settings, deduplicate_spots, set_transit）。若為純建議提醒則 actions 給空陣列 []。
3. 語氣簡潔專業、像 Apple 私人旅遊禮賓師，請用繁體中文回覆純 JSON：
{
  "summary": "一句話總評這趟 12 天冬旅的整體節奏與最值得優先調整的亮點（45字內）",
  "recommendations": [
    {
      "badge": "動線升級 | 美食銜接 | 跨年避雷 | 冬日體驗 | 補排推薦 | 節奏平衡",
      "priority": "high | medium | low",
      "dayId": "day-4（可選）",
      "title": "精準標題（28字內）",
      "reason": "具體原因與當地冬季實戰考量（70字內）",
      "impact": "執行後帶來的具體好處（25字內）",
      "actionLabel": "按鈕文字（例：一鍵加入 D5 札幌、一鍵順路重排、鎖定 16:00 前往）",
      "actions": []
    }
  ]
}

【系統已偵測到的基礎項目（請避免重複）】
${JSON.stringify(existingTitles)}

【目前 12 天行程】
${JSON.stringify(compactDays)}

【待排靈感箱（want）】
${JSON.stringify(inboxWant)}`;

  for (const model of models) {
    let attempt = 0;
    while (attempt <= 1) {
      attempt += 1;
      try {
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config: { responseMimeType: 'application/json', temperature: 0.35 }
        });
        const parsed = JSON.parse(String(response?.text || '{}'));
        const summary = String(parsed?.summary || '').trim();
        const rawList = Array.isArray(parsed?.recommendations) ? parsed.recommendations : [];
        const aiRecommendations = rawList.slice(0, 5).map((r, idx) => ({
          id: `ai_rec_${idx + 1}`,
          type: 'ai_proactive',
          source: 'ai',
          priority: ['high', 'medium', 'low'].includes(r.priority) ? r.priority : 'medium',
          badge: String(r.badge || 'AI 主動推薦').trim(),
          dayId: r.dayId ? String(r.dayId).trim() : '',
          title: String(r.title || '行程優化建議').trim(),
          reason: String(r.reason || '').trim(),
          impact: String(r.impact || '提升整體旅程順暢度').trim(),
          actionLabel: String(r.actionLabel || '一鍵套用優化').trim(),
          actions: Array.isArray(r.actions) ? r.actions : []
        }));
        return {
          ok: true,
          summary: summary || 'AI 行程總監已完成全趟檢視，以下為精選優化建議：',
          aiRecommendations,
          modelUsed: model
        };
      } catch (err) {
        const errType = classifyGeminiError(err);
        if (errType === 'RATE_LIMIT_429' || errType === 'MODEL_NOT_FOUND_404') break;
        if (errType === 'UNAVAILABLE_503' && attempt <= 1) {
          await sleep(600);
          continue;
        }
        break;
      }
    }
  }

  return {
    ok: true,
    summary: '已完成全 12 天系統智慧健檢（AI 深度模型暫時繁忙，以下為即時規則引擎精選建議）。',
    aiRecommendations: [],
    modelUsed: 'rule-engine-fallback'
  };
}

module.exports = {
  getModelChain,
  classifyGeminiError,
  analyzeSpotsWithGemini,
  buildHeuristicDemoSpots,
  askConciergeWithGemini,
  analyzeImageWithGemini,
  parseHotelBookingWithGemini,
  parseUniversalBookingWithGemini,
  enrichSpotWithGemini,
  runAssistantCommandWithGemini,
  suggestTransitRouteWithGemini,
  planDetailedTransitRouteWithGemini,
  generateProactiveOptimizationsWithGemini
};
