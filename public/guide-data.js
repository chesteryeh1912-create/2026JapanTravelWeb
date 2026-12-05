(() => {
  'use strict';

  window.GUIDE_DATA = {
    cityProfiles: {
      '東京': {
        emoji: '🗼',
        winterTemp: '3°C – 11°C',
        sunset: '16:32',
        snowRisk: '低（晴朗乾燥為主）',
        outfit: '發熱衣 ＋ 針織衫 ＋ 輕量防風大衣／羽絨；傍晚登展望台需圍巾與手套。',
        transitPass: 'Apple Pay Suica / PASMO 最萬用；大宮往返市區搭 JR 湘南新宿線或埼京線直達。',
        mustEat: ['壽喜燒／燒肉', '職人手沖咖啡', '築地／豐洲海鮮', '銀座限定甜點'],
        souvenirs: ['New York Perfect Cheese', 'Press Butter Sand', '砂糖奶油樹', '銀座限定清酒蛋糕'],
        yearEndTip: '12/31 百貨多提早至 18:00 打烊，01/01 部分餐廳公休，適合排初詣神社（淺草寺、明治神宮）與新年福袋商場！'
      },
      '越後湯澤': {
        emoji: '⛷️',
        winterTemp: '-3°C – 3°C',
        sunset: '16:33',
        snowRisk: '極高（豪雪粉雪地帶）',
        outfit: '防水防風雪衣褲或長版防潑水羽絨 ＋ 防滑防水雪靴 ＋ 毛帽手套，備暖暖包。',
        transitPass: '上越新幹線從大宮約 55 分鐘直達；往 GALA 湯澤有免費接駁巴士或直通新幹線。',
        mustEat: ['南魚沼越光米爆彈飯糰', 'ぽんしゅ館 500円清酒試飲', 'へぎそば海藻蕎麥麵', '越後牛料理'],
        souvenirs: ['新潟限定地酒（八海山／久保田）', '笹糰子', '南魚沼越光米仙貝'],
        yearEndTip: '行李建議先寄放車站大型置物櫃或請旅館接駁車載運，雪地拖行李箱非常吃力。'
      },
      '札幌': {
        emoji: '❄️',
        winterTemp: '-6°C – 0°C',
        sunset: '16:04',
        snowRisk: '高（積雪結冰黑冰路面）',
        outfit: '厚發熱衣 ＋ 刷毛中層 ＋ 長羽絨 ＋ 防滑冰爪鞋套（過馬路斑馬線最滑！）；善用地下步行空間避寒。',
        transitPass: '善用「札幌站 ↔ 大通 ↔ 薄野」地下連通道（チ・カ・ホ）；去小樽搭 JR 快速 Airport 約 33 分鐘。',
        mustEat: ['Suage+ / GARAKU 湯咖哩', '成吉思汗烤羊肉', '二條市場海膽海鮮丼', '札幌夜宵聖代（シメパフェ）'],
        souvenirs: ['六花亭蘭姆葡萄夾心', '北菓樓妖精之森＆開拓米菓', 'LeTAO 雙層起司蛋糕', '白色戀人'],
        yearEndTip: '12/25 是大通公園慕尼黑聖誕市集最終日！16:00 天黑即可先拍白色燈樹節。'
      },
      '函館': {
        emoji: '🚡',
        winterTemp: '-4°C – 2°C',
        sunset: '16:11',
        snowRisk: '高（海港強風＋元町斜坡結冰）',
        outfit: '高防風外套 ＋ 遮耳毛帽 ＋ 簡易冰爪（走元町坂道必備！）；函館山頂風極大。',
        transitPass: '市區買「函館市電一日券（¥600）」搭三次就回本；金森倉庫→元町→纜車站皆可串聯。',
        mustEat: ['幸運小丑漢堡中華雞腿堡', '函館朝市釣活烏賊＆海鮮丼', '函館鹽味拉麵', '長谷川商店烤肉便當'],
        souvenirs: ['Pastry Snaffle’s 輕乳酪蛋糕', '五島軒咖哩包', '函館牛乳布丁'],
        yearEndTip: '函館山纜車若遇強風可能停駛，出發前先查官網運行狀態，並於 15:30 上山卡位百萬夜景！'
      },
      '青森': {
        emoji: '🍎',
        winterTemp: '-3°C – 2°C',
        sunset: '16:15',
        snowRisk: '高（豪雪與港風）',
        outfit: '防水防滑靴 ＋ 防風連帽羽絨 ＋ 觸控手套；青森站海灣區景點集中且多為室內館。',
        transitPass: '函館搭北海道新幹線至「新青森站」（約 1 小時），轉 JR 奧羽本線 6 分鐘到「青森站」。',
        mustEat: ['古川市場のっけ丼自助海鮮丼', '陸奧灣大干貝味噌燒', '青森現烤蘋果派', '津輕煮干拉麵'],
        souvenirs: ['A-FACTORY 青森蘋果氣泡酒', '蘋果年輪蛋糕（気になるリンゴ）', '津輕玻璃工藝品'],
        yearEndTip: '古川市場、睡魔之家 WA RASSE 與 A-FACTORY 全在車站步行 5 分鐘內，超適合當雪天輕鬆動線！'
      }
    },

    quickPrompts: [
      { label: '🩺 健檢今天行程', text: '請幫我健檢目前這一天的行程：會不會太趕、順不順路、冬季日落時間來得及嗎？' },
      { label: '🍽️ 推薦附近晚餐', text: '根據目前這一天的城市與最後一站位置，推薦 3 間在地必吃晚餐或宵夜，並說明要點什麼與排隊提醒。' },
      { label: '❄️ 大雪室內備案', text: '如果這天遇上暴風雪、太冷或纜車停駛，請幫我規劃一份不用淋雪的室內替代動線！' },
      { label: '🧥 今日穿搭提醒', text: '這一天在當地 12 月底要怎麼穿最保暖、進室內暖氣房又好穿脫？需要帶冰爪嗎？' },
      { label: '🚃 交通票券建議', text: '這一天景點之間怎麼搭車最省時省錢？有沒有推薦的一日券或轉乘技巧？' },
      { label: '🎁 必買伴手禮', text: '這個城市有哪些內行必買伴手禮、在哪裡買最順路且可以退稅？' }
    ],

    phrases: [
      {
        category: '餐飲點餐',
        zh: '不好意思，我們有兩位，請問有位子嗎？',
        jp: 'すみません、2名です。席は空いていますか？',
        romaji: 'Sumimasen, ni-mei desu. Seki wa aite imasu ka?',
        hint: '人數可比手勢（1名 ichi-mei / 2名 ni-mei / 3名 san-mei / 4名 yon-mei）'
      },
      {
        category: '餐飲點餐',
        zh: '請問有中文或英文菜單嗎？',
        jp: '中国語か英語のメニューはありますか？',
        romaji: 'Chūgokugo ka Eigo no menyū wa arimasu ka?',
        hint: '進店入座時詢問最禮貌'
      },
      {
        category: '餐飲點餐',
        zh: '請推薦這家店最受歡迎的招牌菜！',
        jp: 'このお店で一番おすすめのメニューは何ですか？',
        romaji: 'Kono omise de ichiban osusume no menyū wa nan desu ka?',
        hint: '不知道點什麼時超級好用'
      },
      {
        category: '餐飲點餐',
        zh: '我不吃牛肉／生食，這個可以幫我去掉嗎？',
        jp: '牛肉（生もの）が食べられません。抜いてもらえますか？',
        romaji: 'Gyūniku (namamono) ga taberaremasen. Nuite moraemasu ka?',
        hint: '過敏或忌口時直接展示大字卡給店員看'
      },
      {
        category: '餐飲點餐',
        zh: '不好意思，麻煩結帳（可以刷卡嗎？）',
        jp: 'お会計お願いします。クレジットカードは使えますか？',
        romaji: 'Okaikei onegaishimasu. Kurejitto kādo wa tsukaemasu ka?',
        hint: '部分市場攤位或老拉麵店只收現金'
      },
      {
        category: '購物退稅',
        zh: '請問這裡可以辦理免稅（Tax-Free）嗎？',
        jp: '免税（タックスフリー）はできますか？',
        romaji: 'Menzei (takkusu furī) wa dekimasu ka?',
        hint: '需出示實體護照（不可用照片），滿未稅 ¥5,000（含稅 ¥5,500）'
      },
      {
        category: '購物退稅',
        zh: '請問這件可以試穿嗎？有其他尺寸嗎？',
        jp: '試着してもいいですか？別のサイズはありますか？',
        romaji: 'Shichaku shite mo ii desu ka? Betsu no saizu wa arimasu ka?',
        hint: '進試衣間前記得脫鞋'
      },
      {
        category: '購物退稅',
        zh: '我要結帳，請問需要加購塑膠袋嗎？（我自備購物袋）',
        jp: '袋はいりません。マイバッグがあります。',
        romaji: 'Fukuro wa irimasen. Mai baggu ga arimasu.',
        hint: '日本超商與店家塑膠袋需收費 ¥3–¥10'
      },
      {
        category: '交通移動',
        zh: '請問往這個車站／月台要從哪裡搭車？',
        jp: 'この駅へ行く電車は、何番線ホームですか？',
        romaji: 'Kono eki e iku densha wa, nan-bansen hōmu desu ka?',
        hint: '搭配手機上的站名漢字詢問站務員最快'
      },
      {
        category: '交通移動',
        zh: '請問這附近有大型投幣式寄物櫃（Coin Locker）嗎？',
        jp: '近くに大きいコインロッカーはありますか？',
        romaji: 'Chikaku ni ōkii koin rokkā wa arimasu ka?',
        hint: '雪地移動先把行李箱鎖起來最輕鬆'
      },
      {
        category: '交通移動',
        zh: '司機先生，麻煩載我到這個地址，謝謝！',
        jp: '運転手さん、こちらの住所までお願いします。',
        romaji: 'Untenshu-san, kochira no jūsho made onegaishimasu.',
        hint: '可直接在景點詳情按「🚕 司機卡」全螢幕顯示'
      },
      {
        category: '飯店住宿',
        zh: '我要辦理入住，這是我預約的名字。',
        jp: 'チェックインをお願いします。予約した名前はこちらです。',
        romaji: 'Chekkuin o onegaishimasu. Yoyaku shita namae wa kochira desu.',
        hint: '同時準備好護照與訂房編號'
      },
      {
        category: '飯店住宿',
        zh: '請問退房後／入住前可以暫時寄放行李嗎？',
        jp: 'チェックイン前（チェックアウト後）に荷物を預かってもらえますか？',
        romaji: 'Chekkuin mae (chekkuauto go) ni nimotsu o azukatte moraemasu ka?',
        hint: '日本多數飯店皆免費提供當日寄放行李'
      },
      {
        category: '緊急求助',
        zh: '我不小心弄丟了東西／護照，請問失物招領處在哪？',
        jp: '落とし物をしました。遺失物取扱所はどこですか？',
        romaji: 'Otoshimono o shimashita. Ishitsubutsu toriatsukaijo wa doko desu ka?',
        hint: '在車站請立刻找「駅員室」或「遺失物中心」'
      },
      {
        category: '緊急求助',
        zh: '我身體不太舒服，請問附近有醫院或藥局嗎？',
        jp: '体調が悪いです。近くに病院か薬局はありますか？',
        romaji: 'Taichō ga warui desu. Chikaku ni byōin ka yakkyoku wa arimasu ka?',
        hint: '緊急狀況直撥 119 救護車'
      }
    ],

    emergencyContacts: [
      { title: '日本報警（警察）', number: '110', desc: '遺失護照報案證明、治安事件（免付費，支援多語轉接）', urgent: true },
      { title: '日本救護車／火警', number: '119', desc: '急病、雪地滑倒重傷、緊急醫療救援', urgent: true },
      { title: '訪日外國人急難熱線（JNTO）', number: '050-3816-2787', desc: '24 小時中文／英文服務，涵蓋生病就醫、災害與交通意外', urgent: false },
      { title: '台北駐日經濟文化代表處（東京）', number: '+81-3-3280-7811', desc: '護照遺失補辦、急難協助（緊急專線：080-1009-7179）', urgent: false },
      { title: '台北駐日經濟文化代表處（札幌分處）', number: '+81-11-222-2930', desc: '北海道地區急難救助（緊急專線：080-1460-2568）', urgent: false },
      { title: '外交部旅外國人急難救助專線', number: '+886-800-085-095', desc: '24 小時全年無休（諧音：你幫我、你救我）', urgent: false }
    ],

    vjw: {
      appUrl: 'https://www.vjw.digital.go.jp/',
      guideUrl: 'https://services.digital.go.jp/zh-cmn-hant/visit-japan-web',
      taxReformNote: '⚠️ 2026/11/01 起日本已全面改為「先付含稅價、離境機場退稅（Refund Method）」：免稅門檻仍為同店當日未稅滿 ¥5,000，已取消透明免稅封袋與 50 萬上限！但離境前消耗品仍不可在日本拆用，且 2027/01/02 回程請提前 30 分鐘至機場退稅機台掃描護照／VJW 完成海關確認與退稅。'
    },

    coupons: [
      {
        id: 'cp_donki',
        category: '家電賣場',
        store: '驚安殿堂 唐吉訶德（Don Quijote）',
        badge: '免稅 10% + 最高 7% OFF',
        validity: '已實測官方 API 有效 · 效期至 2099/12/31（跨年 24H／全年無休）',
        color: 'amber',
        threshold: '未稅滿 ¥10,000 再折 5% ｜ 滿 ¥30,000 再折 7%',
        cities: '東京・大宮・札幌狸小路・函館・青森皆有門市',
        tip: '⚠️ 結帳時必須「現場手機開啟本頁連結點擊」出示動態條碼，不可截圖！已帶入 LIVE JAPAN 官方有效合作代碼（ptcd=0099000503），不會出現「沒有折價券」。',
        btnLabel: '開啟官方電子條碼',
        url: 'https://japanportal.donki-global.com/coupon/?ptcd=0099000503',
        backupLabel: '備用：LIVE JAPAN 官方唐吉訶德專頁 ↗',
        backupUrl: 'https://livejapan.com/public/operation/coupon/donki/zh-tw.html',
        jpAsk: '免税とドンキの電子クーポンを使いたいです。'
      },
      {
        id: 'cp_bic',
        category: '家電賣場',
        store: 'Bic Camera（ビックカメラ）',
        badge: '免稅 10% + 電器 7% / 藥妝 5%',
        validity: '已實測有效 · 效期至 2027/04/30（退稅手續費 0 日圓）',
        color: 'rose',
        threshold: '未稅滿 ¥5,000（家電／相機 7%、藥妝／日用品 5%、清酒 3%）',
        cities: '東京新宿／有樂町・大宮西口・札幌站直結東急百貨內',
        tip: '頁面直接顯示掃碼條碼＋2026/11 新制「退稅手續費 0 日圓」說明與 J-TaxRefund 申請 QR。元旦 1/1 多數分店照常營業！',
        btnLabel: '開啟掃碼優惠券',
        url: 'https://livejapan.com/public/operation/coupon/biccamera/zh-tw.html',
        jpAsk: '免税とビックカメラの割引クーポンをお願いします。'
      },
      {
        id: 'cp_matsukiyo',
        category: '藥妝藥局',
        store: '松本清（Matsumoto Kiyoshi）',
        badge: '免稅 10% + 最高 7% OFF',
        validity: '已實測有效 · 效期至 2027/03/31（MATCHA 官方掃碼頁）',
        color: 'amber',
        threshold: '滿 ¥10,000 折 3% ｜ 滿 ¥30,000 折 5% ｜ 滿 ¥50,000 折 7%',
        cities: '東京各區・大宮・札幌狸小路・函館皆有大量門市',
        tip: '點開即顯示 2026/10 更新之松本清掃碼優惠券畫面（適用 11/1 新制先付後退）。結帳前請直接出示手機畫面給店員掃描！',
        btnLabel: '開啟掃碼優惠券',
        url: 'https://matcha-jp.com/tw/coupon/72',
        jpAsk: '免税とマツキヨのクーポンを使えますか？'
      },
      {
        id: 'cp_satudora',
        category: '藥妝藥局',
        store: '札幌藥妝（SATUDORA / サツドラ）',
        badge: '北海道必備 · 免稅 10% + 最高 7%',
        validity: '已實測有效 · 效期至 2029/12/31（北海道在地最強）',
        color: 'sky',
        threshold: '未稅滿 ¥5,000 折 5% ｜ 滿 ¥38,888 折 7%',
        cities: '札幌狸小路 5 丁目大店・大通・函館金森周邊超多門市',
        tip: '滿 ¥5,000 就直接折 5% 門檻超低！12/25–12/28 逛札幌狸小路與函館金森時全力開買，常駐中文店員。',
        btnLabel: '開啟掃碼優惠券',
        url: 'https://matcha-jp.com/tw/coupon/22',
        backupLabel: '備用：LIVE JAPAN 札幌藥妝券（2026/11 更新）↗',
        backupUrl: 'https://livejapan.com/public/operation/coupon/satudora/zh-tw.html',
        jpAsk: '免税とサツドラの割引クーポンをお願いします。'
      },
      {
        id: 'cp_tsuruha',
        category: '藥妝藥局',
        store: '鶴羽藥妝（Tsuruha Drug / ツルハドラッグ）',
        badge: '東北北海道最強 · 免稅 10% + 最高 7%',
        validity: '已實測有效 · 效期至 2027/12/31（MATCHA 官方掃碼頁）',
        color: 'rose',
        threshold: '含稅滿 ¥10,000 折 3% ｜ 滿 ¥30,000 折 5% ｜ 滿 ¥50,000 折 7%',
        cities: '青森站周邊・函館・札幌門市密度最高',
        tip: '12/29 抵達青森與北海道行程中門市密度最高！補買暖暖包、防滑鞋套、飲料零食超方便，結帳前直接出示條碼。',
        btnLabel: '開啟掃碼優惠券',
        url: 'https://matcha-jp.com/tw/coupon/74',
        backupLabel: '備用：LIVE JAPAN 鶴羽藥妝券 ↗',
        backupUrl: 'https://livejapan.com/public/operation/coupon/tsuruhadrug/zh-tw.html',
        jpAsk: '免税とツルハの割引クーポンを使いたいです。'
      },
      {
        id: 'cp_sundrug',
        category: '藥妝藥局',
        store: '尚都樂客（SUNDRUG / サンドラッグ）',
        badge: '免稅 10% + 最高 7% OFF',
        validity: '已實測有效 · 長期有效至 2099/05/30（MATCHA 官方掃碼頁）',
        color: 'amber',
        threshold: '滿 ¥10,000 折 3% ｜ 滿 ¥30,000 折 5% ｜ 滿 ¥50,000 折 7%',
        cities: '東京新宿／澀谷／上野／池袋・大宮・札幌狸小路皆有大店',
        tip: '藥品與開架美妝定價極具競爭力（常常比松本清便宜），結帳前於收銀台直接出示手機掃碼畫面即可！',
        btnLabel: '開啟掃碼優惠券',
        url: 'https://matcha-jp.com/tw/coupon/79',
        backupLabel: '備用：LIVE JAPAN 尚都樂客券 ↗',
        backupUrl: 'https://livejapan.com/public/operation/coupon/sundrug/zh-tw.html',
        jpAsk: '免税とサンドラッグのクーポンを使えますか？'
      },
      {
        id: 'cp_sugi',
        category: '藥妝藥局',
        store: 'SUGI 藥局（スギ薬局）',
        badge: '免稅 10% + 最高 8% OFF',
        validity: '已實測有效 · 效期至 2027/02/28（MATCHA 官方掃碼頁）',
        color: 'emerald',
        threshold: '含稅滿 ¥10,000 折 4% ｜ 滿 ¥30,000 折 6% ｜ 滿 ¥50,000 折 8%',
        cities: '東京各主要車站商圈・大宮',
        tip: '關東門市超多，滿 1 萬日圓就折 4%、滿 5 萬最高折 8% 超划算！全日本免稅門市直接出示手機條碼即可。',
        btnLabel: '開啟掃碼優惠券',
        url: 'https://matcha-jp.com/tw/coupon/133',
        jpAsk: '免税とスギ薬局のクーポンを使えますか？'
      },
      {
        id: 'cp_cocokara',
        category: '藥妝藥局',
        store: 'Cocokara Fine（ココカラファイン）',
        badge: '免稅 10% + 最高 7% OFF',
        validity: '已實測有效 · 效期至 2027/03/31（MATCHA 官方掃碼頁）',
        color: 'sky',
        threshold: '滿 ¥10,000 折 3% ｜ 滿 ¥30,000 折 5% ｜ 滿 ¥50,000 折 7%',
        cities: '東京新宿／原宿／銀座・札幌市中心免稅門市',
        tip: '松本清同集團超好逛藥妝，美妝與保養品陳列超齊全，適用 2026/11 新制免稅，結帳前出示手機條碼。',
        btnLabel: '開啟掃碼優惠券',
        url: 'https://matcha-jp.com/tw/coupon/73',
        jpAsk: '免税とココカラファインのクーポンを使えますか？'
      },
      {
        id: 'cp_edion',
        category: '家電賣場',
        store: 'EDION 愛電王（エディオン）',
        badge: '免稅 10% + 家電 7% / 藥妝 5%',
        validity: '已實測有效 · 效期至 2027/12/31（2026/11 最新版）',
        color: 'sky',
        threshold: '未稅滿 ¥5,000，家電／相機／手錶 7%、藥妝／日用品／零食 5%',
        cities: '東京秋葉原（AKIBA 店）等全國 132 間免稅門市',
        tip: '頁面直接顯示繁中條碼圖片！買 Panasonic 吹風機、美容儀或廚房家電可享 93 折＋退稅。',
        btnLabel: '開啟掃碼優惠券',
        url: 'https://livejapan.com/public/operation/coupon/edion/zh-tw.html',
        jpAsk: '免税とエディオンの割引クーポンを使いたいです。'
      },
      {
        id: 'cp_yamada',
        category: '家電賣場',
        store: '山田電機（YAMADA DENKI / LABI）',
        badge: '免稅 10% + 最高 7% · 手續費 0 円',
        validity: '已實測有效 · 效期至 2027/03/31（退稅手續費 0 日圓）',
        color: 'indigo',
        threshold: '未稅滿 ¥5,000，家電最高 7% OFF，且退稅手續費由店家負擔 0 日圓',
        cities: '東京池袋 LABI 總本店・新宿・新橋・札幌站周邊',
        tip: '2026/11 新制最佛心亮點：使用此券「退稅手續費顧客負擔 0 日圓」！1/1–1/2 搭配新年初賣與福袋更省。',
        btnLabel: '開啟掃碼優惠券',
        url: 'https://livejapan.com/public/operation/coupon/yamadadenki/zh-tw.html',
        jpAsk: '免税とヤマダ電機の割引クーポンをお願いします。'
      },
      {
        id: 'cp_takeya',
        category: '家電賣場',
        store: '多慶屋（TAKEYA / 東京上野御徒町）',
        badge: '免稅 10% + 最高 7% · 手續費 0 円',
        validity: '已實測有效 · 效期至 2027/04/30（2026/11 最新版）',
        color: 'violet',
        threshold: '滿額最高 7% OFF ＋ 2026/11 新制退稅手續費 0 日圓',
        cities: '東京上野・御徒町站步行 2 分鐘（紫色地標大樓）',
        tip: '東京掃貨零食、伴手禮、藥妝、手錶與名牌包的天堂！2026/11 起主打退稅手續費 0 日圓，去阿美橫丁必順逛。',
        btnLabel: '開啟掃碼優惠券',
        url: 'https://livejapan.com/public/operation/coupon/takeya/zh-tw.html',
        jpAsk: '免税と多慶屋のクーポンを使いたいです。'
      },
      {
        id: 'cp_daimaru',
        category: '百貨Outlet',
        store: '大丸松坂屋百貨（Daimaru / 札幌站・東京站直結）',
        badge: '5% 折扣券 ＋ 滿額贈美食券',
        validity: '已實測有效 · 效期至 2027/08/31（⚠️ 1/1 元旦通常休館）',
        color: 'violet',
        threshold: '單筆含稅滿 ¥3,000 享 5% OFF；單筆退稅滿 ¥10,000 加贈美食券',
        cities: 'JR 札幌站直結（大丸札幌）・JR 東京站直結（大丸東京）・松坂屋上野',
        tip: '12/25–12/26 逛札幌大丸、12/30–12/31 逛東京大丸最順！出示本券畫面＋護照即可（⚠️ 1/1 百貨多休館、1/2 初賣）。',
        btnLabel: '開啟 5% 優惠畫面',
        url: 'https://matcha-jp.com/tw/coupon/83',
        jpAsk: 'パスポート提示の5%割引クーポンを使いたいです。'
      },
      {
        id: 'cp_odakyu',
        category: '百貨Outlet',
        store: '小田急百貨 新宿店 ／ 池袋東武百貨',
        badge: '小田急 6% OFF ／ 東武 5% OFF',
        validity: '已實測有效 · 小田急至 2028/03/31（東武至 2027/09/30）',
        color: 'violet',
        threshold: '小田急滿 ¥1,000 即享 6% OFF ｜ 東武憑券至 2F 諮詢處換 5% 折扣券',
        cities: '東京新宿西口 HALC 直結（小田急）・池袋站直結（東武百貨）',
        tip: '新宿與池袋血拚必帶！門檻超低且效期都到 2027 下半年以後（12/31 提早打烊、1/1 多休館、1/2 新年初賣）。',
        btnLabel: '開啟小田急 6% 券',
        url: 'https://livejapan.com/public/operation/coupon/odakyudepartmentstore/zh-tw.html',
        backupLabel: '備用：池袋東武百貨 5% 優惠券 ↗',
        backupUrl: 'https://matcha-jp.com/tw/coupon/64',
        jpAsk: '外国人向けの割引クーポンを使いたいです。'
      },
      {
        id: 'cp_mitsui',
        category: '百貨Outlet',
        store: '三井 Outlet Park（札幌北廣島／木更津／幕張）',
        badge: '最高 10% OFF 手冊 ＋ 迎賓禮',
        validity: '已實測有效 · 2026/11 最新版（元旦 1/1–1/2 初賣照常營業）',
        color: 'emerald',
        threshold: '開啟頁內官方 QR Code 至綜合服務台兌換最高 10% OFF 實體手冊',
        cities: '札幌車站直達巴士 50 分（全室內暖氣！）・東京近郊木更津／幕張',
        tip: '1/1–1/2 是日本 Outlet 新年最強折扣季！札幌北廣島為全室內商場不怕暴風雪，大雪天備案首選。',
        btnLabel: '開啟官方領券頁',
        url: 'https://livejapan.com/public/operation/coupon/mitsui/zh-tw.html',
        jpAsk: '外国人向けの割引クーポンブックをいただけますか？'
      },
      {
        id: 'cp_airport',
        category: '機場免稅',
        store: 'ANA DUTY FREE SHOP（成田 T1 ／ 羽田 T3 機場免稅店）',
        badge: '機場免稅價再享 5% OFF',
        validity: '已實測有效 · 效期至 2027/03/31（365 天全年無休）',
        color: 'indigo',
        threshold: '結帳前出示手機掃碼券即享菸酒／美妝再 95 折（羽田需先於 anadf.com 預約）',
        cities: '成田機場第一航廈 NRT T1 ・ 羽田機場第三航廈 HND T3',
        tip: '2027/01/02 回程最後衝刺！出境後直接免稅價再打 95 折，完全免走新制退稅排隊且不佔託運行李額度！',
        btnLabel: '開啟成田 T1 5% 券',
        url: 'https://matcha-jp.com/tw/coupon/127',
        backupLabel: '備用：羽田機場 T3 預約 5% 券 ↗',
        backupUrl: 'https://matcha-jp.com/tw/coupon/125',
        jpAsk: 'こちらの5%オフクーポンを使えますか？'
      }
    ],

    localDeals: [
      {
        icon: '🛂',
        tag: '2026/11 新制退稅必看',
        title: '日本 2026 新制「先付含稅、離境機場退稅」＋ VJW 綁定',
        desc: '2026/11/1 起日本已改為先付含稅價、於離境機場掃護照／Visit Japan Web 完成海關確認再退稅！好消息是「取消麻煩的透明免稅封袋」與 50 萬上限；提醒消耗品仍不可在日本拆用，1/2 回程請多留 30 分鐘至退稅機台掃描。'
      },
      {
        icon: '📱',
        tag: '交通神技',
        title: 'iPhone Apple Pay 綁 Suica／ICOCA',
        desc: '打開 iPhone「錢包 → ＋ → 交通卡」免實體押金直接開卡，刷台灣海外高回饋信用卡儲值，過閘門免解鎖「嗶」一下就過，超商販賣機也能直接付！'
      },
      {
        icon: '💳',
        tag: '信用卡＆行動支付',
        title: 'JCB 免費機場貴賓室 ＋ PayPay 省手續費',
        desc: '持台灣 JCB 白金／晶緻卡可免費進成田、羽田、新千歲指定機場貴賓室！街口／全支付／玉山 Wallet 綁定日本 PayPay 付款免收 1.5% 海外刷卡費再享回饋。'
      },
      {
        icon: '🧳',
        tag: '空手觀光',
        title: 'ecbo cloak 寄放行李 ＋ 黑貓宅急便跨城寄',
        desc: '車站置物櫃滿了？用 ecbo cloak 預約附近咖啡廳／店鋪寄放（約 ¥800/天）。大宮→札幌跨城移動時，把大行李交給飯店寄黑貓宅急便，輕裝玩越後湯澤最爽！'
      },
      {
        icon: '🍱',
        tag: '超划算宵夜',
        title: '日本超市 19:30 後熟食生魚片「半額」＋ Seicomart',
        desc: 'AEON、Life、東急 Store 等超市每晚 19:30–20:30 會貼「30% OFF／半額」貼紙，草莓、干貝壽司、和牛便當超便宜！北海道必逛橘色超商 Seicomart 現做熱食 Hot Chef 炸雞豬排丼 CP 值爆表！'
      },
      {
        icon: '🚃',
        tag: '在地一日券',
        title: '札幌假日地鐵 ¥520 ／ 函館市電 ¥600 ／ 東京 Metro ¥600',
        desc: '札幌週六日限定「ドニチカキップ」¥520 無限搭地鐵（12/26 週六剛好可用！）；函館市電 1 日券 ¥600 搭 3 趟就回本；東京 Metro 24h 券 ¥600 在地鐵售票機即買即用。'
      },
      {
        icon: '📲',
        tag: '旅日神 App',
        title: 'Payke 掃碼翻譯 ／ NAVITIME ／ GO Taxi',
        desc: '逛藥妝必備「Payke」掃條碼 1 秒顯示繁體中文成分與網友評價；查新幹線月台用「Japan Travel by NAVITIME」；下大雪攔不到車用「GO Taxi」或 Uber 直接叫計程車。'
      },
      {
        icon: '❄️',
        tag: '跨年＆雪國提醒',
        title: '12/31–1/2 年末年始營業提醒 ＋ 百元防滑神器',
        desc: '12/31 百貨多提早至 18:00 打烊，1/1 多數百貨休館（唐吉訶德、超商、Outlet 與大型家電賣場多照常開且有新年初賣！）。雪地必在鶴羽藥妝或超商買「簡易防滑冰爪鞋套」與鞋底暖暖包。'
      }
    ]
  };
})();
