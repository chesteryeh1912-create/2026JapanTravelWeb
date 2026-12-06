(() => {
  'use strict';

  function esc(str = '') {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatYen(n) {
    const num = Math.round(Number(n) || 0);
    return `¥${num.toLocaleString('zh-TW')}`;
  }

  function formatTwd(jpy, rate) {
    const twd = Math.round((Number(jpy) || 0) * (Number(rate) || 0.215));
    return `NT$${twd.toLocaleString('zh-TW')}`;
  }

  function buildGoogleMapsSpotUrl(spot) {
    if (Number.isFinite(Number(spot.lat)) && Number.isFinite(Number(spot.lng))) {
      return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${spot.title} ${spot.address || ''}`)}&query_place_id=&center=${spot.lat},${spot.lng}`;
    }
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${spot.title} ${spot.city || ''} Japan`)}`;
  }

  function getBookOptions() {
    return {
      title: document.getElementById('bookTitleInput')?.value.trim() || 'JP Travel · 2026 日本冬旅 12 日紀行',
      travelers: document.getElementById('bookTravelersInput')?.value.trim() || '旅伴同行',
      theme: document.getElementById('bookThemeSelect')?.value || 'indigo',
      includeVault: document.getElementById('optBookVault')?.checked !== false,
      includeWeather: document.getElementById('optBookWeather')?.checked !== false,
      includeBudget: document.getElementById('optBookBudget')?.checked !== false,
      includePhrases: document.getElementById('optBookPhrases')?.checked !== false,
      includeChecklist: document.getElementById('optBookChecklist')?.checked !== false,
      includeBackup: document.getElementById('optBookBackup')?.checked !== false
    };
  }

  function computeTripStats(state, computeDayTimeline) {
    let totalSpots = 0;
    let totalKm = 0;
    let spotBudgetJpy = 0;

    const dayPlans = (state.days || []).map((day) => {
      const tl = computeDayTimeline(day);
      totalSpots += tl.entries.length;
      totalKm += tl.totalKm;
      const daySpotCost = tl.entries.reduce((acc, e) => acc + (Number(e.spot.estimatedCostJpy) || 0), 0);
      spotBudgetJpy += daySpotCost;
      return { day, tl, daySpotCost };
    });

    const manualExpensesJpy = (state.expenses || []).reduce((acc, ex) => acc + (Number(ex.amountJpy) || 0), 0);
    return {
      dayPlans,
      totalSpots,
      totalKm,
      spotBudgetJpy,
      manualExpensesJpy,
      grandTotalJpy: spotBudgetJpy + manualExpensesJpy
    };
  }

  function renderTravelBookPreview(state, computeDayTimeline) {
    const container = document.getElementById('travelBookPrintArea');
    if (!container) return;

    const opts = getBookOptions();
    const rate = Number(state.tripMeta?.currencyRate) || 0.215;
    const stats = computeTripStats(state, computeDayTimeline);
    const guide = window.GUIDE_DATA || { cityProfiles: {}, phrases: [], emergencyContacts: [] };
    const coverClass =
      opts.theme === 'washi'
        ? 'book-cover-washi'
        : opts.theme === 'sakura'
          ? 'book-cover-sakura'
          : 'book-cover-indigo';
    const isDarkCover = opts.theme === 'indigo';

    const tocHtml = stats.dayPlans
      .map(
        ({ day, tl }) => `
          <div class="flex flex-wrap items-center justify-between gap-2 py-1.5 border-b border-dashed border-slate-200 text-xs">
            <div class="flex flex-wrap items-center gap-2 min-w-0">
              <span class="px-1.5 py-0.5 rounded bg-[#162238] text-[#edd6a3] font-black text-[10px] shrink-0">D${day.dayNum}</span>
              <span class="font-bold text-[#141c2b] shrink-0">${esc(day.shortDate)}</span>
              <span class="font-semibold text-slate-700 leading-snug break-words">${esc(day.subLabel)}</span>
            </div>
            <div class="text-[11px] text-slate-500 shrink-0">
              ${day.spots.length > 0 ? `${day.spots.length} 站 · ${day.startTime}–${tl.finishLabel}` : '自由彈性日'}
            </div>
          </div>
        `
      )
      .join('');

    const user = state.currentUser;
    const personalProfileHtml =
      user && user.role === 'traveler' && (user.flightSeat || user.roomInfo || user.passInfo || user.personalNote)
        ? `
          <section class="print-avoid-break p-4 rounded-2xl border-2 border-[#c59b4e] bg-[#fffdf6] space-y-2 text-xs">
            <div class="text-[10px] font-black tracking-widest uppercase text-[#a87e34]">PERSONAL PASS · 個人專屬資訊</div>
            <h3 class="text-base font-black text-[#162238]">🪪 ${esc(user.displayName)} 的專屬旅程檔案</h3>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-slate-700">
              ${user.flightSeat ? `<div><strong>✈️ 座位／機票：</strong>${esc(user.flightSeat)}</div>` : ''}
              ${user.roomInfo ? `<div><strong>🏨 住宿房型：</strong>${esc(user.roomInfo)}</div>` : ''}
              ${user.passInfo ? `<div class="sm:col-span-2"><strong>🎫 個人票券：</strong>${esc(user.passInfo)}</div>` : ''}
              ${user.personalNote ? `<div class="sm:col-span-2 text-[#75541a]"><strong>📝 專屬提醒：</strong>${esc(user.personalNote)}</div>` : ''}
            </div>
          </section>
        `
        : '';

    const vaultHtml = opts.includeVault
      ? `
        <section class="print-page-break space-y-4">
          <div class="border-b-2 border-[#c59b4e] pb-2 flex items-end justify-between">
            <div>
              <div class="text-[10px] font-black tracking-widest uppercase text-[#a87e34]">CHAPTER 01 · TRIP VAULT</div>
              <h2 class="text-xl font-black font-serif-editorial text-[#162238]">航班、住宿與交通票券總表</h2>
            </div>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            ${(state.tripMeta?.flights || [])
              .map(
                (f) => `
                <div class="print-avoid-break p-3.5 rounded-xl border border-slate-200 bg-[#fbfaf6]">
                  <div class="flex items-center justify-between text-xs mb-1">
                    <span class="px-2 py-0.5 rounded-full bg-[#162238] text-[#edd6a3] font-bold">${esc(f.direction)}</span>
                    <span class="font-mono font-bold text-slate-600">${esc(f.date)}</span>
                  </div>
                  <div class="text-sm font-black text-[#141c2b]">${esc(f.route)}</div>
                  <div class="text-xs font-bold text-[#a87e34] mt-0.5">${esc(f.code)} · ${esc(f.time)}</div>
                  ${f.note ? `<div class="text-[11px] text-slate-600 mt-1">${esc(f.note)}</div>` : ''}
                </div>
              `
              )
              .join('')}
          </div>

          <div class="space-y-2">
            <h3 class="text-xs font-black text-[#162238] tracking-wider">🏨 住宿飯店清單（含地址供計程車司機確認）</h3>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              ${
                (state.tripMeta?.hotels || []).length > 0
                  ? (state.tripMeta?.hotels || [])
                      .map(
                        (h) => `
                  <div class="print-avoid-break p-3 rounded-xl border border-slate-200 bg-white text-xs space-y-1">
                    <div class="flex items-center justify-between gap-2">
                      <span class="font-black text-[#162238]">${esc(h.city)}</span>
                      <span class="text-[11px] font-bold text-[#a87e34]">${esc(h.dates)}</span>
                    </div>
                    <div class="font-extrabold text-[#141c2b]">${esc(h.name)}</div>
                    ${h.roomType ? `<div class="text-slate-700 font-semibold">🛏️ 房型：${esc(h.roomType)}${h.platform ? `（${esc(h.platform)}）` : ''}</div>` : ''}
                    <div class="text-slate-600">📍 ${esc(h.address)}</div>
                    ${h.phone ? `<div class="text-slate-600">📞 ${esc(h.phone)}</div>` : ''}
                    <div class="text-[11px] text-slate-500">入住 ${esc(h.checkIn || '15:00')} ／ 退房 ${esc(h.checkOut || '11:00')}${h.bookingRef ? ` · 訂單編號：${esc(h.bookingRef)}` : ''}</div>
                    ${h.note ? `<div class="text-[11px] text-[#75541a]">📝 ${esc(h.note)}</div>` : ''}
                  </div>
                `
                      )
                      .join('')
                  : `<div class="md:col-span-2 p-3 rounded-xl border border-dashed border-slate-200 bg-[#fbfaf6] text-xs text-slate-500 text-center">尚未新增住宿訂單</div>`
              }
            </div>
          </div>

          <div class="space-y-1.5">
            <h3 class="text-xs font-black text-[#162238] tracking-wider">🎫 交通票券與周遊券備忘</h3>
            ${(state.tripMeta?.passes || [])
              .map(
                (p) => `
                <div class="print-avoid-break p-3 rounded-xl border border-slate-200 bg-[#fbfaf6] text-xs">
                  <div class="font-extrabold text-[#141c2b]">${esc(p.name)}</div>
                  <div class="text-slate-600 mt-0.5">${esc(p.detail)}</div>
                </div>
              `
              )
              .join('')}
          </div>
        </section>
      `
      : '';

    const weatherHtml = opts.includeWeather
      ? `
        <section class="print-avoid-break space-y-3 pt-2">
          <div class="border-b-2 border-[#c59b4e] pb-2">
            <div class="text-[10px] font-black tracking-widest uppercase text-[#a87e34]">CHAPTER 02 · WINTER BRIEFING</div>
            <h2 class="text-xl font-black font-serif-editorial text-[#162238]">行程五城 12 月氣候、日落與穿搭攻略</h2>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            ${Object.entries(guide.cityProfiles || {})
              .map(
                ([city, info]) => `
                <div class="print-avoid-break p-3 rounded-xl border border-slate-200 bg-white text-xs space-y-1">
                  <div class="flex items-center justify-between">
                    <span class="font-black text-sm text-[#162238]">${info.emoji} ${esc(city)}</span>
                    <span class="text-[11px] font-bold text-[#a87e34]">${esc(info.winterTemp)} · 🌇 ${esc(info.sunset)}</span>
                  </div>
                  <div class="text-slate-700"><strong>穿搭：</strong>${esc(info.outfit)}</div>
                  <div class="text-slate-600"><strong>交通：</strong>${esc(info.transitPass)}</div>
                </div>
              `
              )
              .join('')}
          </div>
        </section>
      `
      : '';

    const daysHtml = stats.dayPlans
      .map(({ day, tl, daySpotCost }) => {
        const profile = (guide.cityProfiles || {})[day.city] || {};
        const entriesHtml =
          tl.entries.length === 0
            ? `<div class="p-4 rounded-xl border border-dashed border-slate-300 text-xs text-slate-500 text-center">本日尚未安排固定景點，可視天候彈性散步或從備案靈感挑選。</div>`
            : tl.entries
                .map((entry, idx) => {
                  const s = entry.spot;
                  const transitIconHtml = window.uiIcon
                    ? window.uiIcon(entry.transit?.icon || (entry.transit?.mode === 'walk' ? 'footprints' : 'train'), 'w-3 h-3 text-[#a1762c] shrink-0')
                    : '';
                  const transitBadge = entry.transit
                    ? `<div class="pl-5 py-1 text-[11px] text-slate-600 font-semibold flex flex-wrap items-center gap-1.5">${transitIconHtml}<span>${esc(entry.transit.label)}</span>${entry.transit.route ? `<span>· <strong>${esc(entry.transit.route)}</strong></span>` : ''}${entry.gapMinutes >= 15 ? `<span>· 彈性空檔 ${entry.gapMinutes} 分鐘</span>` : ''}</div>`
                    : '';
                  return `
                    ${transitBadge}
                    <div class="print-avoid-break p-3.5 rounded-xl border border-slate-200 bg-white space-y-1.5">
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="flex items-center gap-2">
                          <span class="w-6 h-6 rounded-full bg-[#162238] text-[#edd6a3] text-xs font-black flex items-center justify-center shrink-0">${idx + 1}</span>
                          <span class="font-mono text-xs font-black text-[#a87e34]">${entry.startLabel}–${entry.endLabel}</span>
                          <span class="text-sm font-black text-[#141c2b]">${esc(s.title)}</span>
                        </div>
                        <div class="flex items-center gap-1.5 text-[11px]">
                          <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold">${esc(s.category || '景點')} · ${s.duration}h</span>
                          ${Number(s.estimatedCostJpy) > 0 ? `<span class="px-2 py-0.5 rounded-full bg-[#fbf4e4] text-[#a87e34] font-bold">${formatYen(s.estimatedCostJpy)}</span>` : ''}
                          ${s.bookingRef ? `<span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-mono font-bold">預約碼 ${esc(s.bookingRef)}</span>` : ''}
                        </div>
                      </div>
                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-1 text-xs text-slate-700 pl-8">
                        <div><strong>📍 地址：</strong>${esc(s.address || '-')}</div>
                        <div><strong>🚇 交通：</strong>${esc(s.transitTip || '-')}</div>
                        <div><strong>🕒 營業：</strong>${esc(s.openHours || '-')}</div>
                        <div><strong>🗺️ 導航：</strong><a href="${buildGoogleMapsSpotUrl(s)}" target="_blank" rel="noopener" class="text-[#a87e34] underline">開啟 Google Maps</a></div>
                      </div>
                      ${
                        (s.tips || []).length > 0
                          ? `<ul class="pl-8 pt-1 space-y-0.5 text-[11.5px] text-slate-700">${s.tips
                              .map((t) => `<li>✦ ${esc(t)}</li>`)
                              .join('')}</ul>`
                          : ''
                      }
                      ${s.trivia ? `<div class="ml-8 text-[11.5px] bg-indigo-50/80 text-indigo-950 px-2.5 py-1.5 rounded-lg border border-indigo-200/70"><strong>💡 冷知識：</strong>${esc(s.trivia)}</div>` : ''}
                      ${s.userMemo ? `<div class="ml-8 text-[11.5px] bg-[#fbf4e4] text-[#6f5019] px-2.5 py-1.5 rounded-lg font-medium">📝 個人筆記：${esc(s.userMemo)}</div>` : ''}
                    </div>
                  `;
                })
                .join('');

        return `
          <article class="print-page-break space-y-3">
            <div class="p-4 rounded-2xl bg-[#162238] text-white flex flex-wrap items-center justify-between gap-2">
              <div>
                <div class="flex items-center gap-2">
                  <span class="px-2 py-0.5 rounded bg-[#c59b4e] text-[#121a2a] text-xs font-black">DAY ${day.dayNum}</span>
                  <h3 class="text-base sm:text-lg font-black">${esc(day.date)} · ${esc(day.subLabel)}</h3>
                </div>
                <div class="text-[11px] text-slate-300 mt-1">
                  ${profile.emoji || '❄️'} 氣候參考 ${esc(profile.winterTemp || '-')} · 🌇 日落 ${esc(profile.sunset || '16:30')} · 預估移動 ${tl.totalKm.toFixed(1)} km${daySpotCost > 0 ? ` · 當日景點預估 ${formatYen(daySpotCost)}` : ''}
                </div>
              </div>
              <div class="text-right text-xs font-mono text-[#edd6a3] font-bold">
                ${day.startTime} → ${tl.finishLabel}（${tl.entries.length} 站）
              </div>
            </div>
            <div class="space-y-2">${entriesHtml}</div>
          </article>
        `;
      })
      .join('');

    const budgetHtml = opts.includeBudget
      ? `
        <section class="print-page-break space-y-3">
          <div class="border-b-2 border-[#c59b4e] pb-2">
            <div class="text-[10px] font-black tracking-widest uppercase text-[#a87e34]">CHAPTER 04 · BUDGET SUMMARY</div>
            <h2 class="text-xl font-black font-serif-editorial text-[#162238]">旅費預算與支出明細</h2>
          </div>
          <div class="grid grid-cols-3 gap-3 text-center">
            <div class="p-3 rounded-xl bg-[#fbfaf6] border border-slate-200">
              <div class="text-[11px] text-slate-500 font-bold">景點預估合計</div>
              <div class="text-base font-black text-[#162238] mt-0.5">${formatYen(stats.spotBudgetJpy)}</div>
              <div class="text-[11px] text-slate-500">${formatTwd(stats.spotBudgetJpy, rate)}</div>
            </div>
            <div class="p-3 rounded-xl bg-[#fbfaf6] border border-slate-200">
              <div class="text-[11px] text-slate-500 font-bold">額外記帳合計</div>
              <div class="text-base font-black text-[#162238] mt-0.5">${formatYen(stats.manualExpensesJpy)}</div>
              <div class="text-[11px] text-slate-500">${formatTwd(stats.manualExpensesJpy, rate)}</div>
            </div>
            <div class="p-3 rounded-xl bg-[#162238] text-white">
              <div class="text-[11px] text-[#edd6a3] font-bold">總計（匯率 ${rate}）</div>
              <div class="text-base font-black mt-0.5">${formatYen(stats.grandTotalJpy)}</div>
              <div class="text-[11px] text-slate-300">${formatTwd(stats.grandTotalJpy, rate)}</div>
            </div>
          </div>
          ${
            (state.expenses || []).length > 0
              ? `<div class="space-y-1.5 text-xs">${state.expenses
                  .map(
                    (ex) => `
                    <div class="flex items-center justify-between py-1.5 border-b border-slate-100">
                      <span><strong>[${esc(ex.category)}]</strong> ${esc(ex.title)}</span>
                      <span class="font-mono font-bold">${formatYen(ex.amountJpy)}（${formatTwd(ex.amountJpy, rate)}）</span>
                    </div>
                  `
                  )
                  .join('')}</div>`
              : ''
          }
        </section>
      `
      : '';

    const phrasesHtml = opts.includePhrases
      ? `
        <section class="print-page-break space-y-4">
          <div class="border-b-2 border-[#c59b4e] pb-2">
            <div class="text-[10px] font-black tracking-widest uppercase text-[#a87e34]">CHAPTER 05 · SURVIVAL & SOS</div>
            <h2 class="text-xl font-black font-serif-editorial text-[#162238]">緊急聯絡資訊與實戰日語指指通</h2>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            ${(guide.emergencyContacts || [])
              .map(
                (c) => `
                <div class="print-avoid-break p-3 rounded-xl border ${c.urgent ? 'border-red-300 bg-red-50/50' : 'border-slate-200 bg-white'} text-xs">
                  <div class="flex items-center justify-between">
                    <span class="font-black text-[#141c2b]">${esc(c.title)}</span>
                    <span class="font-mono font-black ${c.urgent ? 'text-red-700 text-sm' : 'text-[#a87e34]'}">${esc(c.number)}</span>
                  </div>
                  <div class="text-[11px] text-slate-600 mt-0.5">${esc(c.desc)}</div>
                </div>
              `
              )
              .join('')}
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            ${(guide.phrases || [])
              .slice(0, 12)
              .map(
                (p) => `
                <div class="print-avoid-break p-2.5 rounded-xl border border-slate-200 bg-[#fbfaf6] text-xs">
                  <div class="text-[10px] font-bold text-[#a87e34]">${esc(p.category)}</div>
                  <div class="font-bold text-[#141c2b]">${esc(p.zh)}</div>
                  <div class="font-extrabold text-[#162238] mt-0.5">${esc(p.jp)}</div>
                  <div class="text-[10.5px] text-slate-500">${esc(p.romaji)}</div>
                </div>
              `
              )
              .join('')}
          </div>
        </section>
      `
      : '';

    const checklistHtml = opts.includeChecklist
      ? `
        <section class="print-avoid-break space-y-3 pt-2">
          <div class="border-b-2 border-[#c59b4e] pb-2">
            <div class="text-[10px] font-black tracking-widest uppercase text-[#a87e34]">CHAPTER 06 · PACKING LIST</div>
            <h2 class="text-xl font-black font-serif-editorial text-[#162238]">冬日雪國行前打包核對表</h2>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            ${(state.checklist || [])
              .map(
                (c) => `
                <div class="flex items-center gap-2 py-1 border-b border-slate-100">
                  <span class="font-bold">${c.checked ? '☑️' : '⬜'}</span>
                  <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-bold shrink-0">${esc(c.category)}</span>
                  <span class="${c.checked ? 'line-through text-slate-400' : 'text-[#141c2b] font-medium'}">${esc(c.text)}</span>
                </div>
              `
              )
              .join('')}
          </div>
        </section>
      `
      : '';

    const wantBackups = (state.items || []).filter((i) => i.status === 'want');
    const backupHtml =
      opts.includeBackup && wantBackups.length > 0
        ? `
          <section class="print-page-break space-y-3">
            <div class="border-b-2 border-[#c59b4e] pb-2">
              <div class="text-[10px] font-black tracking-widest uppercase text-[#a87e34]">APPENDIX · BACKUP SPOTS</div>
              <h2 class="text-xl font-black font-serif-editorial text-[#162238]">隨身口袋備案清單（${wantBackups.length} 處）</h2>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              ${wantBackups
                .map(
                  (s) => `
                  <div class="print-avoid-break p-3 rounded-xl border border-slate-200 bg-white space-y-1">
                    <div class="flex items-center justify-between gap-2">
                      <span class="font-black text-[#162238]">${esc(s.title)}</span>
                      <span class="text-[10px] px-2 py-0.5 rounded-full bg-[#fbf4e4] text-[#a87e34] font-bold shrink-0">${esc(s.city)} · ${esc(s.bestTime)}</span>
                    </div>
                    <div class="text-slate-600">📍 ${esc(s.address || '-')}</div>
                    <div class="text-slate-600">🚇 ${esc(s.transitTip || '-')}</div>
                    <div class="text-slate-700">${esc(s.note || '')}</div>
                  </div>
                `
                )
                .join('')}
            </div>
          </section>
        `
        : '';

    container.innerHTML = `
      <!-- COVER PAGE -->
      <section class="${coverClass} rounded-2xl p-6 sm:p-10 text-center space-y-5 relative overflow-hidden">
        <div class="text-xs font-black tracking-[0.28em] uppercase ${isDarkCover ? 'text-[#edd6a3]' : 'text-[#a87e34]'}">
          JP Travel · WINTER JAPAN EDITION
        </div>
        <h1 class="text-2xl sm:text-4xl font-black font-serif-editorial leading-tight">
          ${esc(opts.title)}
        </h1>
        <p class="text-sm sm:text-base font-bold ${isDarkCover ? 'text-slate-200' : 'text-slate-700'}">
          ${esc(state.tripMeta?.subtitle || '東京 × 越後湯澤 × 札幌 × 函館 × 青森')}
        </p>
        <div class="inline-flex flex-wrap items-center justify-center gap-3 px-4 py-2 rounded-full ${isDarkCover ? 'bg-white/10 border border-white/20 text-[#edd6a3]' : 'bg-white/80 border border-[#c59b4e]/40 text-[#162238]'} text-xs font-extrabold">
          <span>📅 2026.12.22 — 2027.01.02（12 天 11 夜）</span>
          <span>·</span>
          <span>👥 ${esc(opts.travelers)}</span>
        </div>
        <div class="grid grid-cols-3 gap-3 max-w-md mx-auto pt-3">
          <div class="rounded-xl p-3 ${isDarkCover ? 'bg-white/10' : 'bg-white/85 border border-slate-200'}">
            <div class="text-xl font-black">${stats.totalSpots}</div>
            <div class="text-[11px] opacity-80">精選景點</div>
          </div>
          <div class="rounded-xl p-3 ${isDarkCover ? 'bg-white/10' : 'bg-white/85 border border-slate-200'}">
            <div class="text-xl font-black">5 城</div>
            <div class="text-[11px] opacity-80">跨區雪國</div>
          </div>
          <div class="rounded-xl p-3 ${isDarkCover ? 'bg-white/10' : 'bg-white/85 border border-slate-200'}">
            <div class="text-xl font-black">${stats.totalKm.toFixed(0)} km</div>
            <div class="text-[11px] opacity-80">城內動線</div>
          </div>
        </div>
      </section>

      <!-- TABLE OF CONTENTS -->
      <section class="print-avoid-break space-y-2.5">
        <div class="border-b-2 border-[#c59b4e] pb-1.5">
          <div class="text-[10px] font-black tracking-widest uppercase text-[#a87e34]">INDEX · 12-DAY OVERVIEW</div>
          <h2 class="text-lg font-black font-serif-editorial text-[#162238]">12 天行程總覽目錄</h2>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-x-6">${tocHtml}</div>
      </section>

      ${personalProfileHtml}
      ${vaultHtml}
      ${weatherHtml}

      <!-- DAILY ITINERARY CHAPTERS -->
      <section class="space-y-6">
        <div class="border-b-2 border-[#c59b4e] pb-2">
          <div class="text-[10px] font-black tracking-widest uppercase text-[#a87e34]">CHAPTER 03 · DAILY ITINERARY</div>
          <h2 class="text-xl font-black font-serif-editorial text-[#162238]">每日詳細時間軸與交通攻略</h2>
        </div>
        ${daysHtml}
      </section>

      ${budgetHtml}
      ${phrasesHtml}
      ${checklistHtml}
      ${backupHtml}

      <footer class="pt-4 border-t border-slate-200 text-center text-[11px] text-slate-400">
        由 JP Travel自動排版生成 · 匯出時間：${new Date().toLocaleString('zh-TW')}
      </footer>
    `;
  }

  function downloadOfflineHtmlBook(state, computeDayTimeline) {
    renderTravelBookPreview(state, computeDayTimeline);
    const bodyHtml = document.getElementById('travelBookPrintArea')?.innerHTML || '';
    const opts = getBookOptions();

    const standaloneHtml = `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${esc(opts.title)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif; background: #f5f4ef; color: #141c2b; line-height: 1.55; }
  .toolbar { position: sticky; top: 0; z-index: 20; background: #162238; color: #fff; padding: 10px 16px; display: flex; justify-content: space-between; align-items: center; gap: 10px; border-bottom: 2px solid #c59b4e; }
  .toolbar button { background: #c59b4e; color: #121a2a; border: none; padding: 8px 14px; border-radius: 10px; font-weight: 800; cursor: pointer; font-size: 13px; }
  .wrap { max-width: 920px; margin: 18px auto; background: #fffefb; padding: 24px; border-radius: 18px; border: 1px solid #e5dfd2; box-shadow: 0 8px 28px rgba(0,0,0,0.06); }
  h1,h2,h3 { margin: 0 0 6px; }
  a { color: #a87e34; }
  .book-cover-indigo { background: linear-gradient(145deg,#10192b,#1c2e4a,#2a3954); color: #fff; border: 2px solid #c59b4e; }
  .book-cover-washi { background: linear-gradient(145deg,#fbf8f1,#f1e8d6); color: #162238; border: 2px solid #c59b4e; }
  .book-cover-sakura { background: linear-gradient(145deg,#fff7f5,#f7e4df); color: #351b1b; border: 2px solid #c97a6d; }
  .rounded-2xl { border-radius: 16px; } .rounded-xl { border-radius: 12px; } .rounded-full { border-radius: 999px; } .rounded { border-radius: 6px; }
  .p-6, .sm\\:p-10 { padding: 26px; } .p-4 { padding: 14px; } .p-3\\.5 { padding: 13px; } .p-3 { padding: 11px; } .p-2\\.5 { padding: 9px; }
  .px-4 { padding-left: 14px; padding-right: 14px; } .py-2 { padding-top: 7px; padding-bottom: 7px; } .px-2 { padding-left: 8px; padding-right: 8px; } .py-0\\.5 { padding-top: 2px; padding-bottom: 2px; } .px-1\\.5 { padding-left: 6px; padding-right: 6px; } .py-1\\.5 { padding-top: 6px; padding-bottom: 6px; } .pl-8 { padding-left: 24px; } .pl-5 { padding-left: 16px; } .ml-8 { margin-left: 24px; } .mt-1 { margin-top: 4px; } .mt-0\\.5 { margin-top: 2px; } .pb-2 { padding-bottom: 8px; } .pt-3 { padding-top: 12px; } .pt-4 { padding-top: 16px; }
  .space-y-6 > * + * { margin-top: 24px; } .space-y-5 > * + * { margin-top: 18px; } .space-y-4 > * + * { margin-top: 14px; } .space-y-3 > * + * { margin-top: 11px; } .space-y-2 > * + * { margin-top: 8px; } .space-y-1\\.5 > * + * { margin-top: 6px; } .space-y-1 > * + * { margin-top: 4px; }
  .grid { display: grid; gap: 10px; } .grid-cols-3 { grid-template-columns: repeat(3, 1fr); } .md\\:grid-cols-2, .sm\\:grid-cols-2 { grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); } .lg\\:grid-cols-3 { grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); }
  .flex { display: flex; } .flex-wrap { flex-wrap: wrap; } .items-center { align-items: center; } .justify-between { justify-content: space-between; } .justify-center { justify-content: center; } .gap-2 { gap: 8px; } .gap-3 { gap: 12px; } .gap-1\\.5 { gap: 6px; }
  .text-center { text-align: center; } .text-right { text-align: right; }
  .text-2xl { font-size: 24px; } .text-xl { font-size: 19px; } .text-lg { font-size: 17px; } .text-base { font-size: 15px; } .text-sm { font-size: 13.5px; } .text-xs { font-size: 12px; } .text-\\[11px\\], .text-\\[11\\.5px\\] { font-size: 11.5px; } .text-\\[10px\\] { font-size: 10px; }
  .font-black, .font-extrabold { font-weight: 800; } .font-bold { font-weight: 700; } .font-mono { font-family: ui-monospace, monospace; }
  .bg-white { background: #fff; } .bg-\\[\\#162238\\] { background: #162238; color: #fff; } .bg-\\[\\#c59b4e\\] { background: #c59b4e; } .bg-\\[\\#fbfaf6\\] { background: #fbfaf6; } .bg-\\[\\#fbf4e4\\] { background: #fbf4e4; } .bg-slate-100 { background: #f1f5f9; } .bg-red-50\\/50 { background: #fef2f2; } .bg-emerald-50 { background: #ecfdf5; }
  .text-white { color: #fff; } .text-\\[\\#edd6a3\\] { color: #edd6a3; } .text-\\[\\#a87e34\\] { color: #a87e34; } .text-\\[\\#162238\\] { color: #162238; } .text-\\[\\#141c2b\\] { color: #141c2b; } .text-slate-700 { color: #334155; } .text-slate-600 { color: #475569; } .text-slate-500 { color: #64748b; } .text-slate-400 { color: #94a3b8; } .text-slate-300 { color: #cbd5e1; } .text-red-700 { color: #b91c1c; } .text-emerald-800 { color: #065f46; }
  .border { border: 1px solid #e2e8f0; } .border-b { border-bottom: 1px solid #e2e8f0; } .border-b-2 { border-bottom: 2px solid #c59b4e; } .border-t { border-top: 1px solid #e2e8f0; } .border-dashed { border-style: dashed; } .border-red-300 { border-color: #fca5a5; }
  .w-6.h-6 { width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; }
  ul { margin: 4px 0 0; padding-left: 18px; }
  @media print {
    .toolbar { display: none; }
    body { background: #fff; }
    .wrap { margin: 0; border: none; box-shadow: none; padding: 0; max-width: 100%; }
    .print-page-break { page-break-before: always; break-before: page; }
    .print-avoid-break { page-break-inside: avoid; break-inside: avoid; }
  }
</style>
</head>
<body>
  <div class="toolbar">
    <div><strong>📖 ${esc(opts.title)}</strong> <span style="font-size:11px;color:#edd6a3;">· 離線隨身電子旅行書（免網路可讀）</span></div>
    <button onclick="window.print()">🖨️ 列印 / 存成 PDF</button>
  </div>
  <main class="wrap space-y-6">${bodyHtml}</main>
</body>
</html>`;

    const blob = new Blob([standaloneHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `2026-Japan-Travel-Book.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function buildMarkdownTravelBook(state, computeDayTimeline) {
    const opts = getBookOptions();
    const rate = Number(state.tripMeta?.currencyRate) || 0.215;
    const stats = computeTripStats(state, computeDayTimeline);
    const lines = [];

    lines.push(`# ${opts.title}`);
    lines.push(`> ${state.tripMeta?.subtitle || '東京 × 越後湯澤 × 札幌 × 函館 × 青森'} ｜ 2026.12.22 – 2027.01.02 ｜ ${opts.travelers}`);
    lines.push('');

    if (opts.includeVault) {
      lines.push('## ✈️ 航班與住宿資訊');
      (state.tripMeta?.flights || []).forEach((f) => {
        lines.push(`- **${f.direction}** (${f.date}) ${f.route} ｜ ${f.code} (${f.time})`);
      });
      (state.tripMeta?.hotels || []).forEach((h) => {
        lines.push(`- 🏨 **${h.city}** (${h.dates}) ${h.name} — ${h.address}${h.bookingRef ? `（確認碼：${h.bookingRef}）` : ''}`);
      });
      lines.push('');
    }

    lines.push('## 🗓️ 12 天每日詳細行程');
    stats.dayPlans.forEach(({ day, tl }) => {
      lines.push(`### Day ${day.dayNum} · ${day.date} ${day.subLabel}（${day.startTime}–${tl.finishLabel}）`);
      if (tl.entries.length === 0) {
        lines.push('- （自由彈性日）');
      } else {
        tl.entries.forEach((e, idx) => {
          const s = e.spot;
          if (e.transit) lines.push(`  - *↳ ${e.transit.label}*`);
          lines.push(`- **${idx + 1}. [${e.startLabel}–${e.endLabel}] ${s.title}**（${s.category} · ${s.duration}h${Number(s.estimatedCostJpy) > 0 ? ` · ${formatYen(s.estimatedCostJpy)}` : ''}）`);
          if (s.address) lines.push(`  - 📍 地址：${s.address}`);
          if (s.transitTip) lines.push(`  - 🚇 交通：${s.transitTip}`);
          if (s.openHours) lines.push(`  - 🕒 營業：${s.openHours}`);
          (s.tips || []).forEach((t) => lines.push(`  - ✦ ${t}`));
          if (s.userMemo) lines.push(`  - 📝 筆記：${s.userMemo}`);
        });
      }
      lines.push('');
    });

    if (opts.includeBudget) {
      lines.push('## 💴 旅費預算總計');
      lines.push(`- 總預估／支出：**${formatYen(stats.grandTotalJpy)}**（約 ${formatTwd(stats.grandTotalJpy, rate)}，匯率 ${rate}）`);
      lines.push('');
    }

    if (opts.includeChecklist) {
      lines.push('## 🎒 行前打包清單');
      (state.checklist || []).forEach((c) => {
        lines.push(`- [${c.checked ? 'x' : ' '}] [${c.category}] ${c.text}`);
      });
      lines.push('');
    }

    return lines.join('\n');
  }

  window.TravelBook = {
    renderPreview: renderTravelBookPreview,
    downloadOfflineHtml: downloadOfflineHtmlBook,
    buildMarkdown: buildMarkdownTravelBook,
    printPdf: () => window.print()
  };
})();
