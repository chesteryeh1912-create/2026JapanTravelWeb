const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_FILE = path.join(__dirname, '..', 'data.json');
const SEED_BACKUP_FILE = path.join(__dirname, 'seed-backup.json');

function loadSeedBackup() {
  try {
    if (fs.existsSync(SEED_BACKUP_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SEED_BACKUP_FILE, 'utf8'));
      if (parsed && Array.isArray(parsed.items) && parsed.items.length > 0 && Array.isArray(parsed.days) && parsed.days.length === 12) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('[Store] Failed to load seed-backup.json:', err.message);
  }
  return null;
}

function createUuid(prefix = 'spot') {
  return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
}

function createDefaultDays() {
  return [
    {
      id: 'day-1',
      dayNum: 1,
      date: '2026-12-22',
      shortDate: '12.22',
      city: '東京',
      label: 'Day 1 · 12.22（二）東京・大宮',
      subLabel: '東京・大宮',
      lat: 35.9063,
      lng: 139.6240,
      startTime: '09:30',
      endTime: '21:00',
      spots: []
    },
    {
      id: 'day-2',
      dayNum: 2,
      date: '2026-12-23',
      shortDate: '12.23',
      city: '東京',
      label: 'Day 2 · 12.23（三）東京・大宮',
      subLabel: '東京・大宮',
      lat: 35.9063,
      lng: 139.6240,
      startTime: '09:30',
      endTime: '21:00',
      spots: []
    },
    {
      id: 'day-3',
      dayNum: 3,
      date: '2026-12-24',
      shortDate: '12.24',
      city: '越後湯澤',
      label: 'Day 3 · 12.24（四）越後湯澤',
      subLabel: '越後湯澤',
      lat: 36.9355,
      lng: 138.8098,
      startTime: '09:30',
      endTime: '21:00',
      spots: []
    },
    {
      id: 'day-4',
      dayNum: 4,
      date: '2026-12-25',
      shortDate: '12.25',
      city: '札幌',
      label: 'Day 4 · 12.25（五）札幌',
      subLabel: '札幌',
      lat: 43.0687,
      lng: 141.3508,
      startTime: '09:30',
      endTime: '21:00',
      spots: []
    },
    {
      id: 'day-5',
      dayNum: 5,
      date: '2026-12-26',
      shortDate: '12.26',
      city: '札幌',
      label: 'Day 5 · 12.26（六）札幌',
      subLabel: '札幌',
      lat: 43.0687,
      lng: 141.3508,
      startTime: '09:30',
      endTime: '21:00',
      spots: []
    },
    {
      id: 'day-6',
      dayNum: 6,
      date: '2026-12-27',
      shortDate: '12.27',
      city: '函館',
      label: 'Day 6 · 12.27（日）函館',
      subLabel: '函館',
      lat: 41.7737,
      lng: 140.7264,
      startTime: '09:30',
      endTime: '21:00',
      spots: []
    },
    {
      id: 'day-7',
      dayNum: 7,
      date: '2026-12-28',
      shortDate: '12.28',
      city: '函館',
      label: 'Day 7 · 12.28（一）函館',
      subLabel: '函館',
      lat: 41.7737,
      lng: 140.7264,
      startTime: '09:30',
      endTime: '21:00',
      spots: []
    },
    {
      id: 'day-8',
      dayNum: 8,
      date: '2026-12-29',
      shortDate: '12.29',
      city: '青森',
      label: 'Day 8 · 12.29（二）青森',
      subLabel: '青森',
      lat: 40.8286,
      lng: 140.7347,
      startTime: '09:30',
      endTime: '21:00',
      spots: []
    },
    {
      id: 'day-9',
      dayNum: 9,
      date: '2026-12-30',
      shortDate: '12.30',
      city: '東京',
      label: 'Day 9 · 12.30（三）東京',
      subLabel: '東京',
      lat: 35.6812,
      lng: 139.7671,
      startTime: '09:30',
      endTime: '21:00',
      spots: []
    },
    {
      id: 'day-10',
      dayNum: 10,
      date: '2026-12-31',
      shortDate: '12.31',
      city: '東京',
      label: 'Day 10 · 12.31（四）東京',
      subLabel: '東京',
      lat: 35.6812,
      lng: 139.7671,
      startTime: '09:30',
      endTime: '21:00',
      spots: []
    },
    {
      id: 'day-11',
      dayNum: 11,
      date: '2027-01-01',
      shortDate: '01.01',
      city: '東京',
      label: 'Day 11 · 01.01（五）東京',
      subLabel: '東京',
      lat: 35.6812,
      lng: 139.7671,
      startTime: '09:30',
      endTime: '21:00',
      spots: []
    },
    {
      id: 'day-12',
      dayNum: 12,
      date: '2027-01-02',
      shortDate: '01.02',
      city: '東京',
      label: 'Day 12 · 01.02（六）東京',
      subLabel: '東京',
      lat: 35.6812,
      lng: 139.7671,
      startTime: '09:30',
      endTime: '21:00',
      spots: []
    }
  ];
}

function createDefaultTripMeta() {
  return {
    title: '2026 冬日日本 · 12 日雪國旅拾手帖',
    subtitle: '東京 × 越後湯澤 × 札幌 × 函館 × 青森',
    travelers: '旅伴同行',
    currencyRate: 0.215,
    flights: [
      {
        id: 'flt_out',
        direction: '去程',
        date: '2026-12-22',
        code: '待填寫航班編號（例：JX800 / BR198）',
        route: 'TPE 台北桃園 → NRT / HND 東京',
        time: '08:30 → 12:45',
        note: '建議提前 2.5 小時抵達機場，預先截圖 Visit Japan Web QR Code'
      },
      {
        id: 'flt_in',
        direction: '回程',
        date: '2027-01-02',
        code: '待填寫航班編號',
        route: 'NRT / HND 東京 → TPE 台北桃園',
        time: '16:30 → 19:30',
        note: '退稅液體超過 100ml 需放託運行李，免稅封袋勿在離境前拆封'
      }
    ],
    hotels: [
      {
        id: 'htl_1',
        city: '東京・大宮',
        checkInDate: '2026-12-22',
        checkOutDate: '2026-12-24',
        dates: '12/22–12/24（2 晚）',
        name: '東京／大宮住宿（點擊編輯填入飯店名稱）',
        address: '埼玉縣埼玉市大宮區／東京都（請更新實際飯店地址）',
        phone: '',
        roomType: '',
        platform: '',
        note: '',
        checkIn: '15:00',
        checkOut: '11:00',
        bookingRef: ''
      },
      {
        id: 'htl_2',
        city: '越後湯澤',
        checkInDate: '2026-12-24',
        checkOutDate: '2026-12-25',
        dates: '12/24–12/25（1 晚）',
        name: '越後湯澤溫泉旅館（點擊編輯）',
        address: '新潟縣南魚沼郡湯澤町',
        phone: '',
        roomType: '',
        platform: '',
        note: '',
        checkIn: '15:00',
        checkOut: '10:00',
        bookingRef: ''
      },
      {
        id: 'htl_3',
        city: '札幌',
        checkInDate: '2026-12-25',
        checkOutDate: '2026-12-27',
        dates: '12/25–12/27（2 晚）',
        name: '札幌市區飯店（點擊編輯）',
        address: '北海道札幌市中央區',
        phone: '',
        roomType: '',
        platform: '',
        note: '',
        checkIn: '15:00',
        checkOut: '11:00',
        bookingRef: ''
      },
      {
        id: 'htl_4',
        city: '函館',
        checkInDate: '2026-12-27',
        checkOutDate: '2026-12-29',
        dates: '12/27–12/29（2 晚）',
        name: '函館港灣／車站飯店（點擊編輯）',
        address: '北海道函館市',
        phone: '',
        roomType: '',
        platform: '',
        note: '',
        checkIn: '15:00',
        checkOut: '11:00',
        bookingRef: ''
      },
      {
        id: 'htl_5',
        city: '青森',
        checkInDate: '2026-12-29',
        checkOutDate: '2026-12-30',
        dates: '12/29–12/30（1 晚）',
        name: '青森站周邊飯店（點擊編輯）',
        address: '青森縣青森市',
        phone: '',
        roomType: '',
        platform: '',
        note: '',
        checkIn: '15:00',
        checkOut: '11:00',
        bookingRef: ''
      },
      {
        id: 'htl_6',
        city: '東京',
        checkInDate: '2026-12-30',
        checkOutDate: '2027-01-02',
        dates: '12/30–01/02（3 晚）',
        name: '東京跨年住宿（點擊編輯）',
        address: '東京都',
        phone: '',
        roomType: '',
        platform: '',
        note: '',
        checkIn: '15:00',
        checkOut: '11:00',
        bookingRef: ''
      }
    ],
    passes: [
      {
        id: 'pass_1',
        name: 'JR 東日本・南北海道鐵路周遊券 / 新幹線指定席',
        detail: '跨城段：大宮→越後湯澤→札幌→函館→青森→東京（建議提前於 えきねっと 劃位大件行李席）'
      },
      {
        id: 'pass_2',
        name: 'Apple Pay Suica / ICOCA 交通卡',
        detail: '市區地鐵、巴士、超商與投幣置物櫃必備，先儲值 ¥5,000 備用'
      }
    ]
  };
}

function createDefaultChecklist() {
  return [
    { id: 'chk_1', category: '證件金錢', text: '護照（效期 6 個月以上）＋ 影本備份', checked: false },
    { id: 'chk_2', category: '證件金錢', text: 'Visit Japan Web（入境審查＋海關申報 QR Code 截圖）', checked: false },
    { id: 'chk_3', category: '證件金錢', text: '海外回饋信用卡（實體＋綁定 Apple Pay / Suica）與日幣現金', checked: false },
    { id: 'chk_4', category: '證件金錢', text: '旅平險＋旅遊不便險保單（含班機延誤與雪地醫療）', checked: false },
    { id: 'chk_5', category: '雪國穿搭', text: '防滑防水雪靴 ＋ 可拆式簡易冰爪鞋套（函館斜坡／札幌必備）', checked: false },
    { id: 'chk_6', category: '雪國穿搭', text: '防風羽絨大衣 ＋ 發熱衣（Heattech）＋ 保暖中層（洋蔥式穿搭）', checked: false },
    { id: 'chk_7', category: '雪國穿搭', text: '可觸控保暖手套、毛帽（遮耳）、圍巾、厚羊毛襪', checked: false },
    { id: 'chk_8', category: '雪國穿搭', text: '暖暖包（貼式＋手握式）與保濕護唇膏／護手霜（日本室內暖氣極乾）', checked: false },
    { id: 'chk_9', category: '電子網路', text: '日本 eSIM / 漫遊開通（確認雙卡設定與熱點）', checked: false },
    { id: 'chk_10', category: '電子網路', text: '行動電源（低溫掉電極快，務必放隨身手提行李）＋ 充電線', checked: false },
    { id: 'chk_11', category: '票券預約', text: 'SHIBUYA SKY / 新幹線 / 熱門餐廳訂位確認信截圖', checked: false },
    { id: 'chk_12', category: '隨身備品', text: '常備藥（感冒藥、腸胃藥、暈車藥、止痛藥）與摺疊購物袋', checked: false }
  ];
}

function createInitialState() {
  const backup = loadSeedBackup();
  if (backup) {
    const defaultMeta = createDefaultTripMeta();
    const defaultDays = createDefaultDays();
    return {
      version: 1,
      isSeedState: true,
      backupMerged20261204: true,
      updatedAt: new Date().toISOString(),
      items: backup.items,
      days: backup.days.map((d, idx) => ({ ...defaultDays[idx], ...d, spots: Array.isArray(d.spots) ? d.spots : [] })),
      tripMeta: { ...defaultMeta, ...(backup.tripMeta || {}) },
      checklist: Array.isArray(backup.checklist) ? backup.checklist : createDefaultChecklist(),
      expenses: Array.isArray(backup.expenses) ? backup.expenses : [],
      announcements: [],
      pushConfig: {},
      pushSubscriptions: [],
      authConfig: {},
      recentWebhooks: []
    };
  }

  const days = createDefaultDays();

  const seedSpots = [
    {
      id: 'spot_asakusa_01',
      status: 'scheduled',
      scheduledDayId: 'day-1',
      title: '淺草寺 & 仲見世通',
      city: '東京',
      area: '東京・淺草',
      address: '東京都台東區淺草 2-3-1',
      category: '必訪景點',
      duration: 1.5,
      bestTime: '上午',
      openHours: '06:30–17:00（仲見世通約 09:30 開店）',
      transitTip: '銀座線「淺草站」1 號出口步行 3 分鐘',
      tips: [
        'Reels 攻略：09:00 前到雷門拍空景，10 點後團體客湧入',
        '必吃木村家人形燒，文化觀光中心 8 樓免費展望台可拍全景'
      ],
      note: '東京下町代表地標，清晨參拜與老街散步一次收集',
      lat: 35.7148,
      lng: 139.7967,
      customStartTime: '',
      source: 'Instagram 小飛機自動匯入',
      reelUrl: 'https://www.instagram.com/reel/C8asakusaWinterDemo/',
      createdAt: '2026-12-01T10:15:00.000Z'
    },
    {
      id: 'spot_omiya_rail_02',
      status: 'scheduled',
      scheduledDayId: 'day-1',
      title: '大宮鐵道博物館',
      city: '東京',
      area: '埼玉・大宮',
      address: '埼玉縣埼玉市大宮區大成町 3-47',
      category: '必訪景點',
      duration: 2.0,
      bestTime: '下午',
      openHours: '10:00–17:00（週二休館，入館至 16:30）',
      transitTip: 'JR 大宮站轉乘 New Shuttle 至「鐵道博物館站」步行 1 分鐘',
      tips: [
        'Reels 攻略：館內 1 樓轉車台每日 12:00 / 15:00 有蒸氣火車鳴笛旋轉秀',
        '出發前往越後湯澤前可順便在館內屋頂露台近距離看東北與上越新幹線奔馳'
      ],
      note: 'JR 東日本旗艦鐵道殿堂，實車展廳與新幹線展望台超震撼',
      lat: 35.9209,
      lng: 139.6184,
      customStartTime: '',
      source: 'Instagram 小飛機自動匯入',
      reelUrl: 'https://www.instagram.com/reel/C8omiyaRailDemo/',
      createdAt: '2026-12-01T11:00:00.000Z'
    },
    {
      id: 'spot_shibuya_sky_03',
      status: 'want',
      title: 'SHIBUYA SKY 展望台',
      city: '東京',
      area: '東京・澀谷',
      address: '東京都澀谷區澀谷 2-24-12 Scramble Square 45F–46F',
      category: '夜景體驗',
      duration: 1.5,
      bestTime: '傍晚',
      openHours: '10:00–22:30（最後入場 21:20）',
      transitTip: 'JR / 東京 Metro「澀谷站」B6 出口直結電梯',
      tips: [
        'Reels 攻略：冬季日落約 16:30，務必搶 15:40–16:00 場次一次拍夕陽、富士山與夜景',
        '頂樓風大且禁止戴無繩帽子與圍巾，需提前寄放於 45F 置物櫃（備 100 日圓硬幣）'
      ],
      note: '360 度無死角露天高空展望台，東京冬日魔幻時刻首選',
      lat: 35.6585,
      lng: 139.7022,
      customStartTime: '',
      source: 'Instagram 小飛機自動匯入',
      reelUrl: 'https://www.instagram.com/reel/C8shibuyaSkyDemo/',
      createdAt: '2026-12-01T12:20:00.000Z'
    },
    {
      id: 'spot_marunouchi_04',
      status: 'want',
      title: '丸之內仲通香檳金點燈 & GARB Tokyo',
      city: '東京',
      area: '東京・丸之內',
      address: '東京都千代田區丸之內 2-2-3 丸之內仲通',
      category: '夜景體驗',
      duration: 1.5,
      bestTime: '晚上',
      openHours: '點燈 16:00–23:00（12 月延長至 24:00）',
      transitTip: 'JR「東京站」丸之內南口步行 4 分鐘',
      tips: [
        'Reels 攻略：綿延 1.2 公里的香檳金色行道樹燈海，從東京車站一路散步到有樂町最美',
        '冬季限定聖誕市集有熱紅酒與現烤法式鹹派，超適合排在回程晚餐後'
      ],
      note: '東京最具精品氣息的香檳金冬日林蔭燈飾大道',
      lat: 35.6797,
      lng: 139.7634,
      customStartTime: '',
      source: 'Instagram 小飛機自動匯入',
      reelUrl: 'https://www.instagram.com/reel/C8marunouchiGold/',
      createdAt: '2026-12-01T13:05:00.000Z'
    },
    {
      id: 'spot_yuzawa_ponshukan_05',
      status: 'want',
      title: '越後湯澤 CoCoLo 清酒博物館（ぽんしゅ館）',
      city: '越後湯澤',
      area: '新潟・越後湯澤站內',
      address: '新潟縣南魚沼郡湯澤町湯澤 2427-3',
      category: '美食咖啡',
      duration: 1.5,
      bestTime: '下午',
      openHours: '09:30–19:00（冬季依新幹線班次略有調整）',
      transitTip: '上越新幹線「越後湯澤站」西口驗票閘門旁直結',
      tips: [
        'Reels 攻略：500 日圓兌換 5 枚代幣即可試飲超過 100 款新潟地酒，必配味噌小黃瓜',
        '爆彈飯糰（雪ん洞）採用南魚沼越光米現捏，份量超大建議兩人合點一顆'
      ],
      note: '雪國轉乘必訪清酒試飲聖地與現捏越光米爆彈飯糰',
      lat: 36.9359,
      lng: 138.8095,
      customStartTime: '',
      source: 'Instagram 小飛機自動匯入',
      reelUrl: 'https://www.instagram.com/reel/C8yuzawaSakeDemo/',
      createdAt: '2026-12-01T14:10:00.000Z'
    },
    {
      id: 'spot_sapporo_suage_06',
      status: 'want',
      title: '札幌 Suage+ 炭烤知床雞湯咖哩',
      city: '札幌',
      area: '北海道・札幌薄野',
      address: '北海道札幌市中央區南 4 條西 5 丁目 都志松大廈 2F',
      category: '美食咖啡',
      duration: 1.5,
      bestTime: '晚上',
      openHours: '11:30–21:30（L.O. 21:00）',
      transitTip: '地鐵南北線「薄野站」2 號出口步行 2 分鐘',
      tips: [
        'Reels 攻略：推薦點脆皮知床雞串配墨魚湯底、辣度選 3 辛最剛好，加點炙燒起司飯超罪惡',
        '尖峰時段排隊約 40 分鐘，建議 17:00 開門或 20:00 後前往減少等候'
      ],
      note: '札幌薄野超人氣炭火串燒湯咖哩，雪夜暖胃首選',
      lat: 43.0558,
      lng: 141.3516,
      customStartTime: '',
      source: 'Instagram 小飛機自動匯入',
      reelUrl: 'https://www.instagram.com/reel/C8sapporoCurryDemo/',
      createdAt: '2026-12-01T15:30:00.000Z'
    },
    {
      id: 'spot_sapporo_odori_07',
      status: 'want',
      title: '札幌大通公園白色燈樹節 & 慕尼黑聖誕市集',
      city: '札幌',
      area: '北海道・札幌大通',
      address: '北海道札幌市中央區大通西 1 丁目～6 丁目',
      category: '夜景體驗',
      duration: 1.5,
      bestTime: '傍晚',
      openHours: '點燈 16:30–22:00（聖誕市集至 12/25 21:00）',
      transitTip: '地鐵「大通站」出口直達公園地面',
      tips: [
        'Reels 攻略：12/25 剛好是慕尼黑聖誕市集最後一天！必買限定馬克杯裝熱紅酒',
        '登上札幌電視塔 90 公尺展望台可俯瞰整條大通公園璀璨光廊'
      ],
      note: '12/25 壓軸聖誕市集與雪地光雕大道，浪漫滿點',
      lat: 43.0601,
      lng: 141.3512,
      customStartTime: '',
      source: 'Instagram 小飛機自動匯入',
      reelUrl: 'https://www.instagram.com/reel/C8odoriWhiteIllum/',
      createdAt: '2026-12-01T16:15:00.000Z'
    },
    {
      id: 'spot_hakodate_ropeway_08',
      status: 'want',
      title: '函館山纜車百萬雪夜景',
      city: '函館',
      area: '北海道・函館元町',
      address: '北海道函館市元町 19-7',
      category: '夜景體驗',
      duration: 2.0,
      bestTime: '傍晚',
      openHours: '10:00–21:00（冬季末班下山 21:00）',
      transitTip: '函館市電「十字街站」下車步行上坡約 10 分鐘',
      tips: [
        'Reels 攻略：冬季約 16:15 日落，建議 15:30 搭纜車上山卡位 3 樓戶外欄杆第一排',
        '下山排隊人潮多，預留 30 分鐘排纜車，並備妥防滑冰爪鞋套走元町斜坡'
      ],
      note: '世界三大夜景之一，冬日白雪勾勒雙弧海岸線絕景',
      lat: 41.7604,
      lng: 140.7145,
      customStartTime: '',
      source: 'Instagram 小飛機自動匯入',
      reelUrl: 'https://www.instagram.com/reel/C8hakodateNightDemo/',
      createdAt: '2026-12-01T17:00:00.000Z'
    },
    {
      id: 'spot_aomori_nokkedon_09',
      status: 'want',
      title: '青森魚菜中心・古川市場自助海鮮丼（のっけ丼）',
      city: '青森',
      area: '青森・JR 青森站周邊',
      address: '青森縣青森市古川 1-11-16',
      category: '美食咖啡',
      duration: 1.5,
      bestTime: '上午',
      openHours: '07:00–16:00（週二公休，年底 12/29 照常營業）',
      transitTip: 'JR「青森站」東口步行 5 分鐘',
      tips: [
        'Reels 攻略：先在入口購買 2,000 日圓餐券組（12 張），必換大間鮪魚中腹、陸奧灣干貝與甜蝦',
        '逛完可順步 6 分鐘到海邊 A-FACTORY 買青森蘋果氣泡酒與伴手禮'
      ],
      note: '現挑現鋪的青森在地海鮮丼，冬季肥美干貝與鮪魚必吃',
      lat: 40.8260,
      lng: 140.7366,
      customStartTime: '',
      source: 'Instagram 小飛機自動匯入',
      reelUrl: 'https://www.instagram.com/reel/C8aomoriDonDemo/',
      createdAt: '2026-12-01T18:20:00.000Z'
    },
    {
      id: 'spot_pending_demo_10',
      status: 'pending',
      title: '待辨認的 Reel（函館金森紅磚倉庫 & 小丑漢堡攻略）',
      city: '函館',
      area: '待 AI 辨認',
      address: '點擊「現在分析攻略」自動解析詳細地址與經緯度',
      category: '必訪景點',
      duration: 1.5,
      bestTime: '下午',
      openHours: '待解析',
      transitTip: '待解析',
      tips: [
        '系統已透過暫存保護先儲存此則 IG Reels，避免 AI 忙碌時漏單',
        '原始摘要：函館港邊金森紅磚倉庫聖誕樹點燈＋幸運小丑漢堡中華雞腿堡必吃攻略'
      ],
      note: '收到來自 IG 小飛機的 Reels，等待執行 Gemini AI 攻略拆解',
      lat: 41.7662,
      lng: 140.7166,
      customStartTime: '',
      source: 'Instagram 小飛機自動匯入',
      reelUrl: 'https://www.instagram.com/reel/C8hakodateKanemoriDemo/',
      rawCaption: '函館必去！金森紅磚倉庫冬日聖誕海港超夢幻，走3分鐘吃幸運小丑漢堡碼頭末廣店，中華雞腿堡配起司薯條絕配！',
      errorMessage: '示範暫存保護卡片：模擬先前 AI 限流（429）時安全保留，可點擊下方按鈕立即解析',
      createdAt: '2026-12-02T09:10:00.000Z'
    }
  ];

  // Populate day-1 spots from scheduled seed spots
  for (const spot of seedSpots) {
    if (spot.status === 'scheduled' && spot.scheduledDayId) {
      const targetDay = days.find((d) => d.id === spot.scheduledDayId);
      if (targetDay) {
        targetDay.spots.push({ ...spot });
      }
    }
  }

  return {
    version: 1,
    isSeedState: true,
    updatedAt: new Date().toISOString(),
    items: seedSpots,
    days,
    tripMeta: createDefaultTripMeta(),
    checklist: createDefaultChecklist(),
    expenses: [],
    announcements: [],
    pushConfig: {},
    pushSubscriptions: [],
    authConfig: {},
    recentWebhooks: [
      {
        id: 'wh_demo_1',
        receivedAt: '2026-12-02T09:10:00.000Z',
        senderId: 'ig_user_traveler_01',
        attachmentType: 'ig_reel',
        reelUrl: 'https://www.instagram.com/reel/C8hakodateKanemoriDemo/',
        status: 'pending_saved',
        spotsCreated: 1,
        modelUsed: 'fallback-queued',
        replyMessage: '✈️ 已先為您把這則 Reels 安全收進「待辨認清單」！待 AI 恢復後可一鍵解析攻略。'
      },
      {
        id: 'wh_demo_2',
        receivedAt: '2026-12-01T17:00:00.000Z',
        senderId: 'ig_user_traveler_01',
        attachmentType: 'ig_reel',
        reelUrl: 'https://www.instagram.com/reel/C8hakodateNightDemo/',
        status: 'analyzed',
        spotsCreated: 1,
        modelUsed: 'gemini-3.8-flash',
        replyMessage: '✨ ReelsTrip AI 已解析完成！新增 1 張小卡：【函館山纜車百萬雪夜景】（函館），已同步至您的旅拾手帖。'
      }
    ]
  };
}

let stateCache = null;
let cloudSyncTimer = null;
let hydrationPromise = null;
const cloudSyncStatus = {
  lastSyncOk: null,
  lastSyncAt: null,
  lastError: ''
};

function getCloudStorageConfig() {
  const upstashUrl = String(process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const upstashToken = String(process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (upstashUrl && upstashToken) {
    return { mode: 'upstash-redis', upstashUrl, upstashToken, key: process.env.UPSTASH_STATE_KEY || 'reelstrip_state_v1' };
  }

  const ghToken = String(process.env.GITHUB_TOKEN || '').trim();
  const ghGistId = String(process.env.GITHUB_GIST_ID || '').trim();
  if (ghToken && ghGistId) {
    return { mode: 'github-gist', ghToken, ghGistId, filename: 'reelstrip-data.json' };
  }

  return { mode: 'ephemeral-local' };
}

function getStorageMode() {
  return getCloudStorageConfig().mode;
}

function getCloudSyncStatus() {
  return {
    mode: getStorageMode(),
    ...cloudSyncStatus
  };
}

function isValidPersistedState(obj) {
  return Boolean(
    obj &&
      typeof obj === 'object' &&
      Array.isArray(obj.items) &&
      obj.items.length > 0 &&
      Array.isArray(obj.days) &&
      obj.days.length === 12
  );
}

async function fetchFromCloud() {
  const cfg = getCloudStorageConfig();
  if (cfg.mode === 'ephemeral-local') return null;

  try {
    if (cfg.mode === 'upstash-redis') {
      const res = await fetch(`${cfg.upstashUrl}/get/${encodeURIComponent(cfg.key)}`, {
        headers: { Authorization: `Bearer ${cfg.upstashToken}` },
        signal: AbortSignal.timeout(8000)
      });
      if (!res.ok) throw new Error(`Upstash GET HTTP ${res.status}`);
      const json = await res.json();
      if (!json?.result) return null;
      const parsed = typeof json.result === 'string' ? JSON.parse(json.result) : json.result;
      cloudSyncStatus.lastSyncOk = true;
      cloudSyncStatus.lastError = '';
      return isValidPersistedState(parsed) ? parsed : null;
    }

    if (cfg.mode === 'github-gist') {
      const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(cfg.ghGistId)}`, {
        headers: {
          Authorization: `Bearer ${cfg.ghToken}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'ReelsTripAI/1.0'
        },
        signal: AbortSignal.timeout(8000)
      });
      if (!res.ok) {
        const bodyTxt = await res.text().catch(() => '');
        throw new Error(`GitHub Gist GET HTTP ${res.status} ${bodyTxt.slice(0, 120)}`);
      }
      const gist = await res.json();
      const files = gist?.files || {};
      const file =
        files[cfg.filename] ||
        Object.values(files).find((f) => /\.json$/i.test(f?.filename || '')) ||
        Object.values(files)[0];
      if (!file) return null;
      const content = file.truncated && file.raw_url
        ? await (await fetch(file.raw_url, { signal: AbortSignal.timeout(8000) })).text()
        : file.content;
      cloudSyncStatus.lastSyncOk = true;
      cloudSyncStatus.lastError = '';
      if (!content || !content.trim()) return null;
      const parsed = JSON.parse(content);
      return isValidPersistedState(parsed) ? parsed : null;
    }
  } catch (err) {
    cloudSyncStatus.lastSyncOk = false;
    cloudSyncStatus.lastError = err.message;
    console.error(`[Store] Failed to hydrate from ${cfg.mode}:`, err.message);
  }
  return null;
}

async function pushToCloud(snapshot) {
  const cfg = getCloudStorageConfig();
  if (cfg.mode === 'ephemeral-local') return { ok: false, skipped: true };

  try {
    const serialized = JSON.stringify(snapshot);
    if (cfg.mode === 'upstash-redis') {
      const res = await fetch(`${cfg.upstashUrl}/set/${encodeURIComponent(cfg.key)}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.upstashToken}`,
          'Content-Type': 'application/json'
        },
        body: serialized,
        signal: AbortSignal.timeout(8000)
      });
      if (!res.ok) throw new Error(`Upstash SET HTTP ${res.status}`);
      cloudSyncStatus.lastSyncOk = true;
      cloudSyncStatus.lastSyncAt = new Date().toISOString();
      cloudSyncStatus.lastError = '';
      return { ok: true };
    }

    if (cfg.mode === 'github-gist') {
      const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(cfg.ghGistId)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${cfg.ghToken}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
          'User-Agent': 'ReelsTripAI/1.0'
        },
        body: JSON.stringify({
          files: {
            [cfg.filename]: { content: JSON.stringify(snapshot, null, 2) }
          }
        }),
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) {
        const bodyTxt = await res.text().catch(() => '');
        throw new Error(`GitHub Gist PATCH HTTP ${res.status} ${bodyTxt.slice(0, 140)}`);
      }
      cloudSyncStatus.lastSyncOk = true;
      cloudSyncStatus.lastSyncAt = new Date().toISOString();
      cloudSyncStatus.lastError = '';
      return { ok: true };
    }
  } catch (err) {
    cloudSyncStatus.lastSyncOk = false;
    cloudSyncStatus.lastError = err.message;
    console.error(`[Store] Failed to sync state to ${cfg.mode}:`, err.message);
    return { ok: false, error: err.message };
  }
  return { ok: false };
}

async function syncCloudNow() {
  if (cloudSyncTimer) {
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = null;
  }
  if (!stateCache) return { ok: false, skipped: true };
  return pushToCloud(stateCache);
}

function scheduleCloudSync(snapshot) {
  const cfg = getCloudStorageConfig();
  if (cfg.mode === 'ephemeral-local') return;
  if (cloudSyncTimer) clearTimeout(cloudSyncTimer);
  cloudSyncTimer = setTimeout(() => {
    cloudSyncTimer = null;
    pushToCloud(snapshot);
  }, 350);
}

function ensureHydrated() {
  if (hydrationPromise) return hydrationPromise;
  hydrationPromise = (async () => {
    const cfg = getCloudStorageConfig();
    if (cfg.mode === 'ephemeral-local') {
      loadState();
      return stateCache;
    }
    const cloudRaw = await fetchFromCloud();
    if (cloudRaw) {
      stateCache = ensureConsistentState({ ...cloudRaw, isSeedState: false });

      // One-time recovery merge: if Gist had only the old default seed before backup restore, merge the user's 2026-12-04 backup spots!
      if (!stateCache.backupMerged20261204) {
        const backup = loadSeedBackup();
        if (backup && Array.isArray(backup.items)) {
          const existingIds = new Set(stateCache.items.map((i) => i.id));
          const missingItems = backup.items.filter((i) => !existingIds.has(i.id));
          if (missingItems.length > 0) {
            stateCache.items = [...missingItems, ...stateCache.items];
            console.log(`[Store] Auto-merged ${missingItems.length} backup spots into cloud state.`);
          }
          stateCache.backupMerged20261204 = true;
          await pushToCloud(stateCache);
        }
      }

      try {
        const tempPath = `${DATA_FILE}.tmp`;
        fs.writeFileSync(tempPath, JSON.stringify(stateCache, null, 2), 'utf8');
        fs.renameSync(tempPath, DATA_FILE);
      } catch {}
      console.log(`[Store] Hydrated permanent state from ${cfg.mode} (v${stateCache.version}, ${stateCache.items.length} items).`);
      return stateCache;
    }

    // Cloud Gist was empty ({}) — initialize with user's restored backup & immediately persist to cloud!
    const local = loadState();
    local.isSeedState = false;
    local.backupMerged20261204 = true;
    await pushToCloud(local);
    console.log(`[Store] Seeded empty cloud storage (${cfg.mode}) with ${local.items.length} spots.`);
    return local;
  })();
  return hydrationPromise;
}

function ensureConsistentState(raw) {
  const fallback = createInitialState();
  const defaultMeta = createDefaultTripMeta();
  const rawMeta = raw?.tripMeta && typeof raw.tripMeta === 'object' ? raw.tripMeta : {};
  const state = {
    version: Number(raw?.version) || 1,
    isSeedState: Boolean(raw?.isSeedState),
    backupMerged20261204: Boolean(raw?.backupMerged20261204),
    updatedAt: raw?.updatedAt || new Date().toISOString(),
    items: Array.isArray(raw?.items) ? raw.items : fallback.items,
    days: Array.isArray(raw?.days) && raw.days.length === 12 ? raw.days : fallback.days,
    tripMeta: {
      ...defaultMeta,
      ...rawMeta,
      flights: Array.isArray(rawMeta.flights) ? rawMeta.flights : defaultMeta.flights,
      hotels: Array.isArray(rawMeta.hotels) ? rawMeta.hotels : defaultMeta.hotels,
      passes: Array.isArray(rawMeta.passes) ? rawMeta.passes : defaultMeta.passes
    },
    checklist: Array.isArray(raw?.checklist) ? raw.checklist : fallback.checklist,
    expenses: Array.isArray(raw?.expenses) ? raw.expenses : [],
    announcements: Array.isArray(raw?.announcements) ? raw.announcements : [],
    pushConfig: raw?.pushConfig && typeof raw.pushConfig === 'object' ? raw.pushConfig : {},
    pushSubscriptions: Array.isArray(raw?.pushSubscriptions) ? raw.pushSubscriptions : [],
    authConfig: raw?.authConfig && typeof raw.authConfig === 'object' ? raw.authConfig : {},
    recentWebhooks: Array.isArray(raw?.recentWebhooks) ? raw.recentWebhooks : fallback.recentWebhooks
  };

  // Ensure every day has valid startTime/endTime/spots array
  const defaultDays = createDefaultDays();
  state.days = state.days.map((day, idx) => ({
    ...defaultDays[idx],
    ...day,
    startTime: day.startTime || '09:30',
    endTime: day.endTime || '21:00',
    spots: Array.isArray(day.spots) ? day.spots : []
  }));

  return state;
}

function loadState() {
  if (stateCache) return stateCache;
  try {
    if (fs.existsSync(DATA_FILE)) {
      const content = fs.readFileSync(DATA_FILE, 'utf8');
      stateCache = ensureConsistentState(JSON.parse(content));
      return stateCache;
    }
  } catch (err) {
    console.error('[Store] Failed to read data.json, using default state:', err.message);
  }
  stateCache = createInitialState();
  saveState(stateCache, { keepSeedFlag: true });
  return stateCache;
}

function saveState(nextState, options = {}) {
  const normalized = ensureConsistentState(nextState);
  normalized.isSeedState = options.keepSeedFlag ? Boolean(normalized.isSeedState) : false;
  normalized.version = (stateCache?.version || normalized.version || 0) + 1;
  normalized.updatedAt = new Date().toISOString();
  stateCache = normalized;

  const tempPath = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(stateCache, null, 2), 'utf8');
  fs.renameSync(tempPath, DATA_FILE);
  if (!options.keepSeedFlag) {
    scheduleCloudSync(stateCache);
  }
  return stateCache;
}

function addPendingSpot({ reelUrl, caption, source = 'Instagram 小飛機自動匯入', senderId = '' }) {
  const state = loadState();
  const shortTitle = caption
    ? `待辨認的 Reel（${caption.slice(0, 26)}${caption.length > 26 ? '…' : ''}）`
    : '待辨認的 Reel（等待 Gemini AI 解析）';

  const pendingSpot = {
    id: createUuid('pending'),
    status: 'pending',
    title: shortTitle,
    city: '東京',
    area: '待 AI 辨認',
    address: '待解析詳細地址',
    category: '必訪景點',
    duration: 1.5,
    bestTime: '下午',
    openHours: '待解析',
    transitTip: '待解析',
    tips: [
      '已啟用暫存保護，確保 AI 忙碌或網路波動時絕不漏單',
      caption ? `原始內容提示：${caption.slice(0, 120)}` : '點擊「現在分析攻略」立即交由 Gemini 解析景點與交通'
    ],
    note: '正在等待或重新執行 Gemini AI 攻略拆解',
    lat: 35.6812,
    lng: 139.7671,
    customStartTime: '',
    source,
    reelUrl: reelUrl || '',
    rawCaption: caption || '',
    senderId,
    errorMessage: '',
    createdAt: new Date().toISOString()
  };

  state.items.unshift(pendingSpot);
  saveState(state);
  return pendingSpot;
}

function replacePendingWithSpots(pendingId, analyzedSpots) {
  const state = loadState();
  const idx = state.items.findIndex((item) => item.id === pendingId);
  const existing = idx >= 0 ? state.items[idx] : null;

  const prepared = analyzedSpots.map((spot) => ({
    id: createUuid('spot'),
    status: 'want',
    title: spot.title || '未命名景點',
    city: normalizeCity(spot.city, spot.area, spot.address),
    area: spot.area || `${normalizeCity(spot.city, spot.area, spot.address)}・市區`,
    address: spot.address || '日本（詳見地圖定位）',
    category: normalizeCategory(spot.category),
    duration: Number(spot.duration) > 0 ? Number(spot.duration) : 1.5,
    bestTime: normalizeBestTime(spot.bestTime),
    openHours: spot.openHours || '請依現場或官網公告為主',
    transitTip: spot.transitTip || '建議搭乘地鐵或步行前往',
    tips: Array.isArray(spot.tips) && spot.tips.length > 0 ? spot.tips.slice(0, 4) : ['建議出發前確認冬季營業時間與預約規定'],
    note: spot.note || '精選冬日日本旅遊亮點',
    lat: Number.isFinite(Number(spot.lat)) ? Number(spot.lat) : getCityCenter(spot.city).lat,
    lng: Number.isFinite(Number(spot.lng)) ? Number(spot.lng) : getCityCenter(spot.city).lng,
    customStartTime: '',
    source: existing?.source || spot.source || 'Instagram 小飛機自動匯入',
    reelUrl: existing?.reelUrl || spot.reelUrl || '',
    createdAt: new Date().toISOString()
  }));

  if (idx >= 0) {
    state.items.splice(idx, 1, ...prepared);
  } else {
    state.items.unshift(...prepared);
  }
  saveState(state);
  return prepared;
}

function markPendingError(pendingId, errorMessage) {
  const state = loadState();
  const item = state.items.find((i) => i.id === pendingId);
  if (item) {
    item.status = 'pending';
    item.errorMessage = errorMessage;
    item.updatedAt = new Date().toISOString();
    saveState(state);
  }
  return item;
}

function recordWebhookLog(entry) {
  const state = loadState();
  const logItem = {
    id: createUuid('wh'),
    receivedAt: new Date().toISOString(),
    ...entry
  };
  state.recentWebhooks.unshift(logItem);
  state.recentWebhooks = state.recentWebhooks.slice(0, 30);
  saveState(state);
  return logItem;
}

function normalizeCity(city = '', area = '', address = '') {
  const text = `${city} ${area} ${address}`;
  if (/越後湯澤|湯澤|新潟|GALA/i.test(text)) return '越後湯澤';
  if (/札幌|薄野|大通|小樽|狸小路|定山溪/i.test(text)) return '札幌';
  if (/函館|五稜郭|金森|元町|朝市/i.test(text)) return '函館';
  if (/青森|弘前|八戶|十和田|奧入瀨|淺蟲/i.test(text)) return '青森';
  if (/東京|大宮|埼玉|淺草|澀谷|新宿|銀座|原宿|上野|丸之內|台場|橫濱|鎌倉/i.test(text)) return '東京';
  return city && city.trim() ? city.trim() : '東京';
}

function getCityCenter(city) {
  const centers = {
    '東京': { lat: 35.6812, lng: 139.7671 },
    '越後湯澤': { lat: 36.9355, lng: 138.8098 },
    '札幌': { lat: 43.0687, lng: 141.3508 },
    '函館': { lat: 41.7737, lng: 140.7264 },
    '青森': { lat: 40.8286, lng: 140.7347 }
  };
  return centers[normalizeCity(city)] || centers['東京'];
}

function normalizeCategory(category = '') {
  const allowed = ['必訪景點', '美食咖啡', '購物逛街', '夜景體驗'];
  if (allowed.includes(category)) return category;
  if (/食|餐|咖啡|拉麵|壽司|丼|甜點|漢堡|咖哩|酒|燒肉|居酒屋/.test(category)) return '美食咖啡';
  if (/購|逛|百貨|藥妝|商場|免稅|伴手禮|市集/.test(category)) return '購物逛街';
  if (/夜|燈|展望|夜景|點燈|夕陽/.test(category)) return '夜景體驗';
  return '必訪景點';
}

function normalizeBestTime(bestTime = '') {
  const allowed = ['上午', '下午', '傍晚', '晚上'];
  if (allowed.includes(bestTime)) return bestTime;
  if (/早|晨|上午/.test(bestTime)) return '上午';
  if (/傍晚|黃昏|日落/.test(bestTime)) return '傍晚';
  if (/晚|夜/.test(bestTime)) return '晚上';
  return '下午';
}

module.exports = {
  createUuid,
  createDefaultDays,
  createDefaultTripMeta,
  createDefaultChecklist,
  loadState,
  saveState,
  ensureHydrated,
  syncCloudNow,
  getStorageMode,
  getCloudSyncStatus,
  addPendingSpot,
  replacePendingWithSpots,
  markPendingError,
  recordWebhookLog,
  normalizeCity,
  getCityCenter,
  normalizeCategory,
  normalizeBestTime
};
