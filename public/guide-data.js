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
    ]
  };
})();
