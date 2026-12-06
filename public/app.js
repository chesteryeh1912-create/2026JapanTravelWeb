(() => {
  'use strict';

  const ico = (name, cls = 'w-3.5 h-3.5') => (window.uiIcon ? window.uiIcon(name, cls) : '');

  // =========================================================================
  // Application State
  // =========================================================================
  const appState = {
    version: 0,
    updatedAt: null,
    items: [],
    days: [],
    tripMeta: {
      title: 'JP Travel · 2026 日本冬旅 12 日紀行',
      subtitle: '東京 × 越後湯澤 × 札幌 × 函館 × 青森',
      travelers: '旅伴同行',
      currencyRate: 0.215,
      flights: [],
      hotels: [],
      passes: []
    },
    checklist: [],
    expenses: [],
    announcements: [],
    recentWebhooks: [],
    weatherCities: [],
    chatHistory: [],
    assistantHistory: [],
    currentUser: null,
    adminUsers: [],
    pendingUpdateSummary: '',
    appBooted: false,
    pollTimerId: null,
    clockTimerId: null,
    meta: {
      igHandle: '@2026_jp_',
      hasGeminiKey: false,
      hasMetaSecret: false,
      hasIgToken: false,
      webhookPath: '/api/webhooks/instagram',
      modelChain: ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite']
    },
    ui: {
      activeTab: 'planner', // planner | inbox | guide | book | instagram
      plannerMode: 'timeline', // timeline | map | overview
      guidePanel: 'ai', // ai | vision | weather | money | phrases | deals | vault | passport | survival
      phraseCategory: '全部',
      dealsCategory: '全部',
      activeDayId: 'day-1',
      statusFilter: 'all',
      cityFilter: 'all',
      searchQuery: '',
      snowEnabled: localStorage.getItem('reelstrip_snow') !== 'off',
      simTimeEnabled: false,
      simDate: '2026-12-22',
      simTime: '10:15'
    },
    saving: false,
    lastLocalMutationTs: 0,
    dragPayload: null,
    taxiCardCurrent: { speakText: '', copyText: '' }
  };

  let leafletMap = null;
  let mapLayerGroup = null;
  let mapMarkersById = {};

  // =========================================================================
  // Luxury Visual Theme Switcher (aurora | midnight | sakura)
  // =========================================================================
  function applyVisualTheme(themeName = 'aurora', save = true) {
    const valid = ['aurora', 'midnight', 'sakura'].includes(themeName) ? themeName : 'aurora';
    document.documentElement.setAttribute('data-theme', valid);
    if (save) localStorage.setItem('reelstrip_theme', valid);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', valid === 'midnight' ? '#0b1120' : valid === 'sakura' ? '#331f2e' : '#111b31');
    }
    document.querySelectorAll('.theme-choice-btn').forEach((btn) => {
      const active = btn.dataset.themeChoice === valid;
      btn.style.boxShadow = active ? '0 0 0 2.5px #cca256' : 'none';
      btn.style.transform = active ? 'scale(1.03)' : 'scale(1)';
    });
  }

  function isAdmin() {
    return appState.currentUser?.role === 'admin';
  }

  function showAuthGate(errorMsg = '') {
    document.getElementById('appShell')?.classList.add('hidden');
    document.getElementById('authGateScreen')?.classList.remove('hidden');
    const errEl = document.getElementById('authErrorMsg');
    if (errEl) {
      errEl.textContent = errorMsg;
      errEl.classList.toggle('hidden', !errorMsg);
    }
  }

  function applyRoleUI(user) {
    appState.currentUser = user;
    const admin = user?.role === 'admin';
    document.body.classList.toggle('role-admin', admin);
    document.body.classList.toggle('role-traveler', !admin);

    const navGrid = document.getElementById('mobileBottomNavGrid');
    if (navGrid) {
      navGrid.classList.toggle('grid-cols-5', admin);
      navGrid.classList.toggle('grid-cols-3', !admin);
    }

    const timelineCol = document.getElementById('plannerTimelineColumn');
    const mapCol = document.getElementById('plannerMapColumn');
    if (timelineCol && mapCol) {
      timelineCol.classList.toggle('lg:col-span-5', admin);
      timelineCol.classList.toggle('xl:col-span-5', admin);
      timelineCol.classList.toggle('lg:col-span-7', !admin);
      timelineCol.classList.toggle('xl:col-span-7', !admin);
      mapCol.classList.toggle('lg:col-span-4', admin);
      mapCol.classList.toggle('xl:col-span-4', admin);
      mapCol.classList.toggle('lg:col-span-5', !admin);
      mapCol.classList.toggle('xl:col-span-5', !admin);
    }

    const startIn = document.getElementById('dayStartTimeInput');
    const endIn = document.getElementById('dayEndTimeInput');
    if (startIn) startIn.disabled = !admin;
    if (endIn) endIn.disabled = !admin;

    const roleIcon = document.getElementById('headerUserRoleIcon');
    const userName = document.getElementById('headerUserName');
    if (roleIcon) roleIcon.innerHTML = admin ? ico('crown', 'w-3.5 h-3.5') : ico('luggage', 'w-3.5 h-3.5');
    if (userName) userName.textContent = user?.displayName || user?.username || (admin ? '管理者' : '旅行者');

    renderTravelerProfileCard();
  }

  function renderTravelerProfileCard() {
    const card = document.getElementById('travelerProfileCard');
    if (!card) return;
    const user = appState.currentUser;
    if (!user || user.role === 'admin') {
      card.innerHTML = '';
      return;
    }

    const hasDetails = user.flightSeat || user.roomInfo || user.passInfo || user.personalNote;
    card.innerHTML = `
      <div class="bg-[#fbf4e4] border-b border-[#c59b4e]/35 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <span class="px-2 py-0.5 rounded-full bg-[#162238] text-[#edd6a3] text-[10px] font-black">🧳 旅行者唯讀模式</span>
          <span class="text-xs sm:text-sm font-black text-[#141c2b]">嗨，${escapeHtml(user.displayName)}！歡迎檢視您的專屬行程</span>
        </div>
        <button type="button" id="btnJumpPersonalChecklist" class="px-2.5 py-1 rounded-lg bg-white border border-[#c59b4e]/50 text-[11px] font-extrabold text-[#8a621c]">🎒 我的打包清單 →</button>
      </div>
      ${
        hasDetails
          ? `<div class="p-3.5 sm:p-4 bg-white grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700">
              ${user.flightSeat ? `<div class="p-2.5 rounded-xl bg-[#f7f6f1]"><strong>✈️ 我的座位／機票：</strong>${escapeHtml(user.flightSeat)}</div>` : ''}
              ${user.roomInfo ? `<div class="p-2.5 rounded-xl bg-[#f7f6f1]"><strong>🏨 我的房型／同房：</strong>${escapeHtml(user.roomInfo)}</div>` : ''}
              ${user.passInfo ? `<div class="sm:col-span-2 p-2.5 rounded-xl bg-[#f7f6f1]"><strong>🎫 個人票券與預約：</strong>${escapeHtml(user.passInfo)}</div>` : ''}
              ${user.personalNote ? `<div class="sm:col-span-2 p-2.5 rounded-xl bg-[#fbf4e4]/70 text-[#75541a] font-semibold"><strong>📝 給您的專屬提醒：</strong>${escapeHtml(user.personalNote)}</div>` : ''}
            </div>`
          : `<div class="px-4 py-2.5 bg-white text-xs text-slate-500">本介面為旅行者隨身手帖（不可更動主行程），可即時查看行程、路線導航、AI 導遊問答、個人打包清單與匯出離線旅行書。</div>`
      }
    `;
    document.getElementById('btnJumpPersonalChecklist')?.addEventListener('click', () => {
      switchTab('guide');
      switchGuidePanel('vault');
    });
  }

  // =========================================================================
  // Helpers
  // =========================================================================
  function escapeHtml(str = '') {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function timeToMin(hhmm = '09:30') {
    const parts = String(hhmm).split(':');
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return 9 * 60 + 30;
    return h * 60 + m;
  }

  function minToTime(totalMin) {
    const wrapped = ((Math.round(totalMin) % 1440) + 1440) % 1440;
    const h = Math.floor(wrapped / 60);
    const m = wrapped % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  function haversineKm(lat1, lng1, lat2, lng2) {
    const a1 = Number(lat1);
    const o1 = Number(lng1);
    const a2 = Number(lat2);
    const o2 = Number(lng2);
    if (![a1, o1, a2, o2].every(Number.isFinite)) return 0;
    const R = 6371;
    const dLat = ((a2 - a1) * Math.PI) / 180;
    const dLng = ((o2 - o1) * Math.PI) / 180;
    const sinLat = Math.sin(dLat / 2);
    const sinLng = Math.sin(dLng / 2);
    const a = sinLat * sinLat + Math.cos((a1 * Math.PI) / 180) * Math.cos((a2 * Math.PI) / 180) * sinLng * sinLng;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  const TRANSIT_MODE_META = {
    same_venue: { icon: 'building', name: '同場館／航廈內', pillClass: 'bg-teal-50 text-teal-800 border-teal-200', gmapMode: 'walking' },
    walk: { icon: 'footprints', name: '步行', pillClass: 'bg-emerald-50 text-emerald-800 border-emerald-200', gmapMode: 'walking' },
    subway: { icon: 'train', name: '地鐵／電車', pillClass: 'bg-sky-50 text-sky-900 border-sky-200', gmapMode: 'transit' },
    shinkansen: { icon: 'route', name: 'JR／新幹線', pillClass: 'bg-indigo-50 text-indigo-900 border-indigo-200', gmapMode: 'transit' },
    taxi: { icon: 'car', name: '計程車／包車', pillClass: 'bg-amber-50 text-amber-900 border-amber-200', gmapMode: 'driving' },
    bus: { icon: 'bus', name: '巴士／接駁車', pillClass: 'bg-orange-50 text-orange-900 border-orange-200', gmapMode: 'transit' },
    flight: { icon: 'plane', name: '國內線飛機', pillClass: 'bg-purple-50 text-purple-900 border-purple-200', gmapMode: 'transit' },
    none: { icon: 'sparkles', name: '無需通勤', pillClass: 'bg-slate-100 text-slate-600 border-slate-200', gmapMode: 'walking' }
  };

  function renderTransitIcon(iconKey, cls = 'w-3 h-3') {
    const known = ['building', 'footprints', 'train', 'route', 'car', 'bus', 'plane', 'sparkles'];
    return ico(known.includes(iconKey) ? iconKey : 'train', cls);
  }

  // =========================================================================
  // Silky View Transitions API + Apple Spring Sheet Dismiss Engine
  // =========================================================================
  function runSmoothTransition(updateDom, { vtType = 'fade' } = {}) {
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || typeof document.startViewTransition !== 'function') {
      updateDom();
      return;
    }
    try {
      document.documentElement.dataset.vt = vtType;
      const vt = document.startViewTransition(() => {
        updateDom();
      });
      vt.finished.finally(() => {
        if (document.documentElement.dataset.vt === vtType) {
          delete document.documentElement.dataset.vt;
        }
      });
    } catch {
      delete document.documentElement.dataset.vt;
      updateDom();
    }
  }

  function closeSheetSmooth(sheetOrId) {
    const el = typeof sheetOrId === 'string' ? document.getElementById(sheetOrId) : sheetOrId;
    if (!el || el.classList.contains('hidden') || el.classList.contains('sheet-closing')) return;
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      el.classList.add('hidden');
      return;
    }
    el.classList.add('sheet-closing');
    setTimeout(() => {
      el.classList.add('hidden');
      el.classList.remove('sheet-closing');
    }, 210);
  }

  function detectSharedHubVenue(a, b) {
    const tA = `${a?.title || ''} ${a?.area || ''} ${a?.address || ''} ${a?.note || ''}`;
    const tB = `${b?.title || ''} ${b?.area || ''} ${b?.address || ''} ${b?.note || ''}`;

    const airportHubs = [
      { name: '成田機場航廈內', re: /成田機場|成田国際空港|成田空港|\bNRT\b|narita\s*airport|narita\s*terminal/i },
      { name: '羽田機場航廈內', re: /羽田機場|羽田空港|\bHND\b|haneda/i },
      { name: '新千歲機場航廈內', re: /新千歲機場|新千歳空港|\bCTS\b|new\s*chitose/i },
      { name: '桃園機場航廈內', re: /桃園機場|\bTPE\b|taoyuan/i },
      { name: '函館機場航廈內', re: /函館機場|函館空港|\bHKD\b/i },
      { name: '青森機場航廈內', re: /青森機場|青森空港|\bAOJ\b/i }
    ];
    for (const hub of airportHubs) {
      if (hub.re.test(tA) && hub.re.test(tB)) return hub.name;
    }

    // Generic same-airport detection when both stops mention airport/terminal/flight operations in the same city
    const genericAirportRe = /機場|空港|航廈|terminal|免稅店|入境|出境|海關|報到|領行李|貴賓室|lounge|登機|航班/i;
    if (genericAirportRe.test(tA) && genericAirportRe.test(tB) && (a?.city === b?.city || !a?.city || !b?.city)) {
      return '同機場航廈內';
    }

    const stationComplexHubs = [
      { name: '東京車站內', re: /東京車站|東京駅|東京站一番街/i },
      { name: '新宿車站內', re: /新宿車站|新宿駅|LUMINE\s*新宿|NEWoMan\s*新宿|EATo\s*LUMINE/i },
      { name: '大宮車站內', re: /大宮車站|大宮駅|大宮站/i },
      { name: '越後湯澤站內', re: /越後湯澤站|越後湯沢駅|CoCoLo\s*湯澤|ぽんしゅ館/i },
      { name: '札幌車站內', re: /札幌車站|札幌駅|JR\s*Tower\s*札幌/i },
      { name: '金森紅磚倉庫園區內', re: /金森紅磚|金森赤レンガ/i },
      { name: '東京迪士尼園區內', re: /迪士尼|disney/i }
    ];
    for (const hub of stationComplexHubs) {
      if (hub.re.test(tA) && hub.re.test(tB)) return hub.name;
    }
    return '';
  }

  function estimateTransit(fromSpot, toSpot) {
    const rawKm = haversineKm(fromSpot.lat, fromSpot.lng, toSpot.lat, toSpot.lng);

    // 1. Explicit User or AI Assistant Transit Override!
    const custom = toSpot?.transitFromPrev;
    if (custom && typeof custom === 'object' && (custom.mode || Number.isFinite(Number(custom.minutes)) || custom.route)) {
      const mode = TRANSIT_MODE_META[custom.mode] ? custom.mode : 'subway';
      const meta = TRANSIT_MODE_META[mode];
      const minutes = mode === 'none' ? 0 : Math.max(0, Math.round(Number(custom.minutes) || 0));
      const route = String(custom.route || '').trim();
      const isSameOrZero = mode === 'same_venue' || mode === 'none';
      const label =
        mode === 'none'
          ? '無需通勤（0 分鐘）'
          : `${meta.name} ${minutes} 分鐘`;
      return {
        km: isSameOrZero ? 0 : rawKm,
        minutes,
        mode,
        icon: meta.icon,
        pillClass: meta.pillClass,
        route,
        isCustom: true,
        label
      };
    }

    // 2. Smart Same-Airport / Same-Station / Same-Complex Detection (Prevents false 50-min airport bugs!)
    const sharedHub = detectSharedHubVenue(fromSpot, toSpot);
    if (sharedHub) {
      const meta = TRANSIT_MODE_META.same_venue;
      return {
        km: 0,
        minutes: 5,
        mode: 'same_venue',
        icon: meta.icon,
        pillClass: meta.pillClass,
        route: sharedHub,
        isCustom: false,
        label: `${sharedHub}步行約 5 分鐘`
      };
    }

    // 3. Distance-Based Smart Estimation
    if (rawKm <= 0.08) {
      const meta = TRANSIT_MODE_META.same_venue;
      return {
        km: rawKm,
        minutes: 3,
        mode: 'same_venue',
        icon: meta.icon,
        pillClass: meta.pillClass,
        route: '',
        isCustom: false,
        label: '原地／同棟步行約 3 分鐘'
      };
    }
    if (rawKm <= 0.9) {
      const mins = Math.max(3, Math.round(rawKm * 13));
      const meta = TRANSIT_MODE_META.walk;
      return {
        km: rawKm,
        minutes: mins,
        mode: 'walk',
        icon: meta.icon,
        pillClass: meta.pillClass,
        route: '',
        isCustom: false,
        label: `步行約 ${mins} 分鐘（${rawKm.toFixed(2)} km）`
      };
    }
    if (rawKm > 60) {
      const mins = Math.max(45, Math.round(25 + rawKm * 0.45));
      const meta = TRANSIT_MODE_META.shinkansen;
      return {
        km: rawKm,
        minutes: mins,
        mode: 'shinkansen',
        icon: meta.icon,
        pillClass: meta.pillClass,
        route: '',
        isCustom: false,
        label: `跨區搭車約 ${mins} 分鐘（直線 ${Math.round(rawKm)} km）`
      };
    }
    const mins = Math.max(12, Math.round(10 + rawKm * 2.4));
    const meta = TRANSIT_MODE_META.subway;
    return {
      km: rawKm,
      minutes: mins,
      mode: 'subway',
      icon: meta.icon,
      pillClass: meta.pillClass,
      route: '',
      isCustom: false,
      label: `搭車約 ${mins} 分鐘（直線 ${rawKm.toFixed(1)} km）`
    };
  }

  function buildGoogleMapsSpotUrl(spot) {
    const q = encodeURIComponent(`${spot.title} ${spot.address || spot.city || ''}`);
    return `https://www.google.com/maps/search/?api=1&query=${q}`;
  }

  function buildGoogleMapsLegUrl(fromSpot, toSpot) {
    const origin =
      Number.isFinite(Number(fromSpot.lat)) && Number.isFinite(Number(fromSpot.lng))
        ? `${fromSpot.lat},${fromSpot.lng}`
        : encodeURIComponent(`${fromSpot.title} ${fromSpot.city || 'Japan'}`);
    const dest =
      Number.isFinite(Number(toSpot.lat)) && Number.isFinite(Number(toSpot.lng))
        ? `${toSpot.lat},${toSpot.lng}`
        : encodeURIComponent(`${toSpot.title} ${toSpot.city || 'Japan'}`);
    const customMode = toSpot?.transitFromPrev?.mode;
    const travelmode =
      (customMode && TRANSIT_MODE_META[customMode]?.gmapMode) ||
      (haversineKm(fromSpot.lat, fromSpot.lng, toSpot.lat, toSpot.lng) <= 0.9 ? 'walking' : 'transit');
    return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${dest}&travelmode=${travelmode}`;
  }

  function buildGoogleMapsDayRouteUrl(day) {
    const spots = (day?.spots || []).filter((s) => Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lng)));
    if (spots.length === 0) {
      return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${day?.city || '東京'} Japan`)}`;
    }
    if (spots.length === 1) return buildGoogleMapsSpotUrl(spots[0]);
    const origin = `${spots[0].lat},${spots[0].lng}`;
    const destination = `${spots[spots.length - 1].lat},${spots[spots.length - 1].lng}`;
    const waypoints = spots
      .slice(1, -1)
      .map((s) => `${s.lat},${s.lng}`)
      .join('|');
    return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}${waypoints ? `&waypoints=${encodeURIComponent(waypoints)}` : ''}&travelmode=transit`;
  }

  function formatYen(amount) {
    return `¥${Math.round(Number(amount) || 0).toLocaleString('zh-TW')}`;
  }

  function formatTwd(jpy) {
    const rate = Number(appState.tripMeta?.currencyRate) || 0.215;
    return `NT$${Math.round((Number(jpy) || 0) * rate).toLocaleString('zh-TW')}`;
  }

  function copyText(text, successMsg = '已複製到剪貼簿') {
    if (!text) return;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast(successMsg)).catch(() => showToast('複製失敗', true));
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast(successMsg);
    }
  }

  function speakJapanese(text) {
    if (!('speechSynthesis' in window)) {
      showToast('此瀏覽器不支援語音朗讀，請直接展示大字卡', true);
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'ja-JP';
      utter.rate = 0.92;
      window.speechSynthesis.speak(utter);
    } catch {
      showToast('語音播放失敗', true);
    }
  }

  function formatDateTimeShort(iso) {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    } catch {
      return iso;
    }
  }

  function formatMarkdownLite(text = '') {
    const safe = escapeHtml(text);
    return safe
      .replace(/\*\*(.+?)\*\*/g, '<strong class="font-extrabold text-[#141c2b]">$1</strong>')
      .replace(/\n/g, '<br/>');
  }

  function showToast(message, isError = false, action = null) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    playNotificationChime(isError ? 'alert' : 'default');
    const el = document.createElement('div');
    el.className = 'toast-item flex items-center justify-between gap-3';
    if (isError) el.style.borderLeftColor = '#ef4444';

    const msgSpan = document.createElement('span');
    msgSpan.textContent = message;
    el.appendChild(msgSpan);

    let removed = false;
    const dismiss = () => {
      if (removed) return;
      removed = true;
      el.style.opacity = '0';
      el.style.transform = 'translateY(-8px)';
      el.style.transition = 'all 0.22s ease';
      setTimeout(() => el.remove(), 230);
    };

    if (action && typeof action.onClick === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = action.label || '復原';
      btn.className = 'px-2.5 py-1 rounded-lg bg-[#c59b4e] text-[#121a2a] text-xs font-extrabold whitespace-nowrap';
      btn.addEventListener('click', () => {
        action.onClick();
        dismiss();
      });
      el.appendChild(btn);
    }

    container.appendChild(el);
    setTimeout(dismiss, action ? 6000 : 3400);
  }

  // =========================================================================
  // Timeline Calculation & Smart Reorder Engine
  // =========================================================================
  function computeDayTimeline(day) {
    const startMinBase = timeToMin(day.startTime || '09:30');
    const endMinLimit = timeToMin(day.endTime || '21:00');
    const spots = Array.isArray(day.spots) ? day.spots : [];

    let cursor = startMinBase;
    let totalKm = 0;
    const entries = [];

    spots.forEach((spot, index) => {
      let transit = null;
      if (index > 0) {
        transit = estimateTransit(spots[index - 1], spot);
        totalKm += transit.km;
        cursor += transit.minutes;
      }

      let startMin = cursor;
      let gapMinutes = 0;
      let hasTimeConflict = false;

      if (spot.customStartTime && /^\d{1,2}:\d{2}$/.test(spot.customStartTime)) {
        const lockedMin = timeToMin(spot.customStartTime);
        if (lockedMin >= cursor) {
          gapMinutes = lockedMin - cursor;
          startMin = lockedMin;
        } else {
          hasTimeConflict = true;
          startMin = lockedMin;
        }
      }

      const durationMin = Math.max(30, Math.round((Number(spot.duration) || 1.5) * 60));
      const endMin = startMin + durationMin;
      cursor = Math.max(cursor, endMin);

      entries.push({
        spot,
        index,
        transit,
        gapMinutes,
        hasTimeConflict,
        startMin,
        endMin,
        startLabel: minToTime(startMin),
        endLabel: minToTime(endMin)
      });
    });

    const finishMin = entries.length > 0 ? entries[entries.length - 1].endMin : startMinBase;
    const isOvertime = entries.length > 0 && finishMin > endMinLimit;
    const overtimeMinutes = isOvertime ? finishMin - endMinLimit : 0;

    return {
      entries,
      totalKm,
      startMinBase,
      endMinLimit,
      finishMin,
      finishLabel: entries.length > 0 ? minToTime(finishMin) : day.startTime || '09:30',
      isOvertime,
      overtimeMinutes
    };
  }

  function reorderDaySpotsSmart(day) {
    if (!day || !Array.isArray(day.spots) || day.spots.length <= 1) return false;
    const bestTimeOrder = { '上午': 0, '下午': 1, '傍晚': 2, '晚上': 3 };
    const locked = [];
    const flexible = [];

    day.spots.forEach((s) => {
      if (s.customStartTime && /^\d{1,2}:\d{2}$/.test(s.customStartTime)) locked.push(s);
      else flexible.push(s);
    });

    locked.sort((a, b) => timeToMin(a.customStartTime) - timeToMin(b.customStartTime));
    const buckets = [[], [], [], []];
    flexible.forEach((s) => buckets[bestTimeOrder[s.bestTime] ?? 1].push(s));

    const orderedFlexible = [];
    let anchorLat = day.lat;
    let anchorLng = day.lng;

    buckets.forEach((bucket) => {
      const pool = [...bucket];
      while (pool.length > 0) {
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < pool.length; i++) {
          const d = haversineKm(anchorLat, anchorLng, pool[i].lat, pool[i].lng);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        const chosen = pool.splice(bestIdx, 1)[0];
        orderedFlexible.push(chosen);
        anchorLat = chosen.lat;
        anchorLng = chosen.lng;
      }
    });

    if (locked.length === 0) {
      day.spots = orderedFlexible;
      return true;
    }

    const combined = [];
    let cursor = timeToMin(day.startTime || '09:30');
    let flexIdx = 0;
    let lockIdx = 0;
    while (flexIdx < orderedFlexible.length || lockIdx < locked.length) {
      if (lockIdx >= locked.length) {
        combined.push(orderedFlexible[flexIdx++]);
        continue;
      }
      if (flexIdx >= orderedFlexible.length) {
        combined.push(locked[lockIdx++]);
        continue;
      }
      const nextLocked = locked[lockIdx];
      const nextFlex = orderedFlexible[flexIdx];
      const flexDur = Math.round((Number(nextFlex.duration) || 1.5) * 60);
      if (cursor + flexDur + 15 <= timeToMin(nextLocked.customStartTime)) {
        combined.push(nextFlex);
        cursor += flexDur + 15;
        flexIdx++;
      } else {
        combined.push(nextLocked);
        cursor = Math.max(cursor, timeToMin(nextLocked.customStartTime)) + Math.round((Number(nextLocked.duration) || 1.5) * 60);
        lockIdx++;
      }
    }
    day.spots = combined;
    return true;
  }

  // =========================================================================
  // Private Tour Guide 12-Day Scoring Engine
  // =========================================================================
  function getDayContextualTip(day) {
    const tipsByDayNum = {
      1: 'Day 1 抵達東京・大宮，建議優先寄放行李，安排車站沿線或輕量散策。',
      2: 'Day 2 東京完整日，集中走訪同區景點，晚上保留體力隔天前進雪國。',
      3: 'Day 3 越後湯澤雪國轉換日，安排站內清酒館或 GALA 接駁動線最輕鬆。',
      4: 'Day 4 適逢 12/25 聖誕夜札幌！必去大通公園聖誕市集壓軸與薄野暖胃美食。',
      5: 'Day 5 札幌深度日，適合安排小樽半日漫遊或二條市場＋市區名店。',
      6: 'Day 6 函館初抵日，推薦金森倉庫串聯函館山夜景（15:30 上山最佳）。',
      7: 'Day 7 函館慢旅日，補齊朝市現釣活烏賊、元町斜坡與特色咖啡館。',
      8: 'Day 8 青森海灣日，古川市場、睡魔之家與 A-FACTORY 皆在車站旁步行 5 分鐘。',
      9: 'Day 9 返回東京採買日，適合安排願望餐廳與大型商場退稅。',
      10: 'Day 10 跨年日（12/31），百貨傍晚多提早打烊，購物排白天、點燈跨年排晚上。',
      11: 'Day 11 元旦（01/01），適合初詣參拜與福袋商場，先確認餐廳是否公休。',
      12: 'Day 12 返程日，預留機場交通與行李打包時間，排市區輕鬆點位最安心。'
    };
    return tipsByDayNum[day.dayNum] || '建議搭配同區景點串聯節省交通時間。';
  }

  function evaluateSpotForAllDays(spot) {
    const spotDurationMin = Math.round((Number(spot.duration) || 1.5) * 60);
    const evaluations = appState.days.map((day) => {
      const sameCity = day.city === spot.city;
      const timeline = computeDayTimeline(day);
      const endLimit = timeline.endMinLimit;
      const existingSpots = day.spots || [];

      let nearestSpot = null;
      let nearestDistKm = Infinity;
      let nearestTransit = null;

      if (existingSpots.length > 0) {
        existingSpots.forEach((ex) => {
          const d = haversineKm(ex.lat, ex.lng, spot.lat, spot.lng);
          if (d < nearestDistKm) {
            nearestDistKm = d;
            nearestSpot = ex;
            nearestTransit = estimateTransit(ex, spot);
          }
        });
      } else {
        nearestDistKm = haversineKm(day.lat, day.lng, spot.lat, spot.lng);
        nearestTransit = estimateTransit({ lat: day.lat, lng: day.lng }, spot);
      }

      const addedTransitMin = existingSpots.length > 0 ? nearestTransit.minutes : 0;
      const projectedFinishMin = timeline.finishMin + addedTransitMin + spotDurationMin;
      const willOvertime = projectedFinishMin > endLimit;
      const remainingSlackMin = endLimit - projectedFinishMin;

      let score = sameCity ? 72 : 18;
      if (existingSpots.length > 0) {
        if (nearestDistKm <= 1.2) score += 18;
        else if (nearestDistKm <= 3.5) score += 12;
        else if (nearestDistKm <= 8) score += 6;
        else if (nearestDistKm > 20) score -= 8;
      } else {
        score += 10;
      }

      if (willOvertime) score -= 22;
      else if (remainingSlackMin >= 150) score += 9;
      else if (remainingSlackMin >= 45) score += 5;
      else score -= 4;

      if (spot.category === '購物逛街' && [9, 10, 11].includes(day.dayNum)) score += 6;
      if ((spot.bestTime === '晚上' || spot.category === '夜景體驗') && day.dayNum === 12) score -= 14;
      if (day.dayNum === 4 && /聖誕|燈|大通/.test(spot.title)) score += 10;
      score = Math.max(5, Math.min(99, Math.round(score)));

      let paceText = '節奏從容';
      let paceClass = 'bg-emerald-50 text-emerald-800 border-emerald-200';
      if (willOvertime) {
        paceText = `會超時 ${projectedFinishMin - endLimit} 分鐘`;
        paceClass = 'bg-red-50 text-red-700 border-red-200';
      } else if (remainingSlackMin < 60) {
        paceText = '節奏偏趕';
        paceClass = 'bg-amber-50 text-amber-800 border-amber-200';
      } else if (existingSpots.length >= 3) {
        paceText = '充實適中';
        paceClass = 'bg-blue-50 text-blue-800 border-blue-200';
      }

      const reasonParts = [];
      if (existingSpots.length > 0 && nearestSpot) {
        const moveText = nearestTransit.mode === 'walk' ? `步行約 ${nearestTransit.minutes} 分鐘` : `搭車約 ${nearestTransit.minutes} 分鐘`;
        reasonParts.push(`可與同日「${nearestSpot.title}」順遊，直線距離 ${nearestDistKm.toFixed(1)} km（${moveText}）。`);
      } else {
        reasonParts.push(`當日尚未排程，距市中心約 ${nearestDistKm.toFixed(1)} km，可作為今日主軸。`);
      }
      reasonParts.push(`加入後預計至 ${minToTime(projectedFinishMin)}（上限 ${day.endTime}），${paceText}。`);

      return {
        day,
        sameCity,
        score,
        alreadyHere: existingSpots.some((s) => s.id === spot.id),
        nearestSpot,
        nearestDistKm,
        nearestTransit,
        projectedFinishLabel: minToTime(projectedFinishMin),
        willOvertime,
        paceText,
        paceClass,
        reasonText: reasonParts.join(' '),
        contextTip: getDayContextualTip(day)
      };
    });

    return {
      sameCityDays: evaluations.filter((e) => e.sameCity).sort((a, b) => b.score - a.score || a.day.dayNum - b.day.dayNum),
      otherCityDays: evaluations.filter((e) => !e.sameCity).sort((a, b) => a.day.dayNum - b.day.dayNum)
    };
  }

  // =========================================================================
  // State Sync & Persistence
  // =========================================================================
  function syncItemsWithDays() {
    const scheduledMap = new Map();
    appState.days.forEach((day) => {
      day.spots.forEach((sp) => {
        sp.status = 'scheduled';
        sp.scheduledDayId = day.id;
        scheduledMap.set(sp.id, { dayId: day.id, spot: sp });
      });
    });

    appState.items.forEach((item) => {
      if (scheduledMap.has(item.id)) {
        const { dayId, spot } = scheduledMap.get(item.id);
        Object.assign(item, spot, { status: 'scheduled', scheduledDayId: dayId });
      } else if (item.status === 'scheduled') {
        item.status = 'want';
        delete item.scheduledDayId;
      }
    });

    scheduledMap.forEach(({ dayId, spot }, id) => {
      if (!appState.items.some((i) => i.id === id)) {
        appState.items.unshift({ ...spot, status: 'scheduled', scheduledDayId: dayId });
      }
    });
  }

  const LOCAL_BACKUP_KEY = 'reelstrip_state_backup_v2';

  function saveLocalBackup(stateObj) {
    try {
      if (!stateObj || !Array.isArray(stateObj.days) || stateObj.days.length !== 12) return;
      const snapshot = {
        savedAt: new Date().toISOString(),
        items: stateObj.items || [],
        days: stateObj.days || [],
        tripMeta: stateObj.tripMeta || {},
        checklist: stateObj.checklist || [],
        expenses: stateObj.expenses || [],
        recentWebhooks: stateObj.recentWebhooks || []
      };
      localStorage.setItem(LOCAL_BACKUP_KEY, JSON.stringify(snapshot));
    } catch {}
  }

  function loadLocalBackup() {
    try {
      const raw = localStorage.getItem(LOCAL_BACKUP_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.days) || parsed.days.length !== 12) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function applyServerState(data, { silent = false } = {}) {
    if (!data) return;

    // Anti-Wipe Guard (Admin only): if Render restarted with a fresh ephemeral default seed while admin device has a real user backup, restore it automatically!
    const localBackup = isAdmin() ? loadLocalBackup() : null;
    if (isAdmin() && data.isSeedState === true && localBackup && !appState.saving) {
      appState.items = localBackup.items;
      appState.days = localBackup.days;
      if (localBackup.tripMeta) appState.tripMeta = { ...appState.tripMeta, ...localBackup.tripMeta };
      if (Array.isArray(localBackup.checklist)) appState.checklist = localBackup.checklist;
      if (Array.isArray(localBackup.expenses)) appState.expenses = localBackup.expenses;
      if (Array.isArray(localBackup.recentWebhooks)) appState.recentWebhooks = localBackup.recentWebhooks;
      if (data.meta) appState.meta = data.meta;
      syncItemsWithDays();
      syncBookInputsFromState();
      persistState('🛡️ 偵測到伺服器剛重啟，已自動從此裝置備份還原您的完整行程！');
      return;
    }

    const prevItemIds = new Set(appState.items.map((i) => i.id));
    const prevAnnIds = new Set((appState.announcements || []).map((a) => a.id));

    appState.version = data.version || appState.version;
    appState.updatedAt = data.updatedAt || new Date().toISOString();
    appState.items = Array.isArray(data.items) ? data.items : [];
    appState.days = Array.isArray(data.days) ? data.days : [];
    if (data.tripMeta && typeof data.tripMeta === 'object') appState.tripMeta = data.tripMeta;
    if (Array.isArray(data.checklist)) appState.checklist = data.checklist;
    if (Array.isArray(data.expenses)) appState.expenses = data.expenses;
    if (Array.isArray(data.announcements)) appState.announcements = data.announcements;
    appState.recentWebhooks = Array.isArray(data.recentWebhooks) ? data.recentWebhooks : [];
    if (data.currentUser) applyRoleUI(data.currentUser);
    if (data.meta) appState.meta = data.meta;

    syncItemsWithDays();
    if (isAdmin() && data.isSeedState !== true) {
      saveLocalBackup(appState);
    }
    syncBookInputsFromState();
    renderAll();

    if (prevAnnIds.size > 0 && Array.isArray(appState.announcements)) {
      const newAnns = appState.announcements.filter((a) => !prevAnnIds.has(a.id));
      if (newAnns.length > 0) {
        playNotificationChime('announcement');
        showToast(`新行程公告：${newAnns[0].title || newAnns[0].message}`);
      }
    }

    if (!silent && prevItemIds.size > 0) {
      const newlyArrived = appState.items.filter((i) => !prevItemIds.has(i.id));
      if (newlyArrived.length > 0) {
        playNotificationChime('announcement');
        showToast(`同步收到 ${newlyArrived.length} 張新小卡：${newlyArrived[0].title}`);
      }
    }
  }

  async function fetchState({ silent = false } = {}) {
    if (appState.saving) return;
    if (silent && Date.now() - appState.lastLocalMutationTs < 3500) return;

    try {
      const res = await fetch('/api/state', { cache: 'no-store' });
      if (res.status === 401) {
        showAuthGate('登入階段已過期，請重新登入');
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      if (!silent || data.version !== appState.version) {
        applyServerState(data, { silent });
      }
      const syncText = document.getElementById('syncText');
      if (syncText) syncText.textContent = `已同步 ${formatDateTimeShort(new Date().toISOString()).slice(6)}`;
    } catch (err) {
      console.warn('[Sync] Failed to poll state:', err);
    }
  }

  async function persistState(toastMsg = '') {
    if (!isAdmin()) {
      showToast('目前為旅行者唯讀模式，僅管理者可編輯行程', true);
      return;
    }
    syncItemsWithDays();
    saveLocalBackup(appState);
    appState.saving = true;
    appState.lastLocalMutationTs = Date.now();
    renderAll();

    try {
      const res = await fetch('/api/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: appState.items,
          days: appState.days,
          tripMeta: appState.tripMeta,
          checklist: appState.checklist,
          expenses: appState.expenses,
          recentWebhooks: appState.recentWebhooks
        })
      });
      if (res.ok) {
        const saved = await res.json();
        appState.version = saved.version || appState.version;
        appState.updatedAt = saved.updatedAt;
      }
      if (toastMsg) showToast(toastMsg);
    } catch {
      showToast('雲端同步失敗，請稍後重試', true);
    } finally {
      appState.saving = false;
    }
  }

  async function persistChecklistChange(toastMsg = '') {
    if (isAdmin()) {
      return persistState(toastMsg);
    }
    renderVaultAndChecklist();
    try {
      const res = await fetch('/api/traveler/checklist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checklist: appState.checklist })
      });
      if (!res.ok) throw new Error('儲存個人清單失敗');
      if (toastMsg) showToast(toastMsg);
    } catch (err) {
      showToast(err.message || '儲存失敗', true);
    }
  }

  // =========================================================================
  // Core Mutations
  // =========================================================================
  function flagItineraryUpdated(summaryText = '') {
    if (!isAdmin()) return;
    appState.pendingUpdateSummary = summaryText || '行程安排已更新，請開啟查看最新時間軸！';
    const bar = document.getElementById('itineraryUpdatePromptBar');
    const txt = document.getElementById('itineraryUpdatePromptText');
    if (txt) txt.textContent = `行程已更新（${appState.pendingUpdateSummary}）！要推播通知旅伴嗎？`;
    bar?.classList.remove('hidden');
  }

  function assignSpotToDay(spotId, targetDayId, insertIndex = null) {
    const item = appState.items.find((i) => i.id === spotId);
    const targetDay = appState.days.find((d) => d.id === targetDayId);
    if (!item || !targetDay) return;

    appState.days.forEach((d) => {
      d.spots = d.spots.filter((s) => s.id !== spotId);
    });

    const spotCopy = { ...item, status: 'scheduled', scheduledDayId: targetDayId };
    if (insertIndex !== null && insertIndex >= 0 && insertIndex <= targetDay.spots.length) {
      targetDay.spots.splice(insertIndex, 0, spotCopy);
    } else {
      targetDay.spots.push(spotCopy);
    }
    flagItineraryUpdated(`D${targetDay.dayNum}（${targetDay.subLabel}）新增「${item.title}」`);
    persistState(`✅ 已排入 D${targetDay.dayNum}（${targetDay.subLabel}）：${item.title}`);
  }

  function unscheduleSpot(spotId) {
    let removedTitle = '';
    appState.days.forEach((d) => {
      const found = d.spots.find((s) => s.id === spotId);
      if (found) removedTitle = found.title;
      d.spots = d.spots.filter((s) => s.id !== spotId);
    });
    const item = appState.items.find((i) => i.id === spotId);
    if (item) {
      item.status = 'want';
      delete item.scheduledDayId;
      item.customStartTime = '';
      if (!removedTitle) removedTitle = item.title;
    }
    flagItineraryUpdated(`已調整行程（移出「${removedTitle}」）`);
    persistState(`↩ 已將「${removedTitle}」移回靈感箱`);
  }

  function toggleSpotVisited(spotId) {
    if (!isAdmin()) {
      showToast('目前為旅行者唯讀模式', true);
      return;
    }
    let nextVal = null;
    let title = '';
    appState.days.forEach((d) => {
      const s = d.spots.find((sp) => sp.id === spotId);
      if (s) {
        nextVal = !Boolean(s.visited);
        s.visited = nextVal;
        title = s.title;
      }
    });
    const item = appState.items.find((i) => i.id === spotId);
    if (item) {
      if (nextVal === null) nextVal = !Boolean(item.visited);
      item.visited = nextVal;
      if (!title) title = item.title;
    }
    if (nextVal) window.TravelCopilot?.launchConfetti();
    persistState(nextVal ? `✅ 已打卡：${title}（點「取消打卡」可隨時取消）` : `↩ 已取消打卡：${title}`);
    window.TravelCopilot?.updateGpsUiAndProximity();
  }

  function deleteSpotCompletely(spotId) {
    const snapshotItems = JSON.parse(JSON.stringify(appState.items));
    const snapshotDays = JSON.parse(JSON.stringify(appState.days));
    const item = appState.items.find((i) => i.id === spotId);
    const title = item ? item.title : '此小卡';
    appState.items = appState.items.filter((i) => i.id !== spotId);
    appState.days.forEach((d) => {
      d.spots = d.spots.filter((s) => s.id !== spotId);
    });
    persistState();
    showToast(`已刪除「${title}」`, false, {
      label: '↶ 復原',
      onClick: () => {
        appState.items = snapshotItems;
        appState.days = snapshotDays;
        persistState(`已復原「${title}」`);
      }
    });
  }

  function moveSpotInDay(dayId, spotId, delta) {
    const day = appState.days.find((d) => d.id === dayId);
    if (!day) return;
    const idx = day.spots.findIndex((s) => s.id === spotId);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= day.spots.length) return;
    const [moved] = day.spots.splice(idx, 1);
    day.spots.splice(nextIdx, 0, moved);
    flagItineraryUpdated(`D${day.dayNum} 景點順序已調整`);
    persistState(`已調至 D${day.dayNum} 第 ${nextIdx + 1} 站：${moved.title}`);
  }

  function reorderSpotByDrop(dayId, draggedSpotId, targetIndex) {
    const targetDay = appState.days.find((d) => d.id === dayId);
    if (!targetDay) return;
    const existingIdx = targetDay.spots.findIndex((s) => s.id === draggedSpotId);
    if (existingIdx >= 0) {
      const [moved] = targetDay.spots.splice(existingIdx, 1);
      const adjustedIdx = existingIdx < targetIndex ? targetIndex - 1 : targetIndex;
      targetDay.spots.splice(Math.max(0, Math.min(adjustedIdx, targetDay.spots.length)), 0, moved);
      persistState('已更新當日行程順序');
    } else {
      assignSpotToDay(draggedSpotId, dayId, targetIndex);
    }
  }

  function runSmartAutoScheduleAll() {
    const wantItems = appState.items.filter((i) => i.status === 'want');
    if (wantItems.length === 0) {
      showToast('目前沒有待排的「想去」小卡');
      return;
    }
    const touchedDays = new Set();
    wantItems.forEach((spot) => {
      const { sameCityDays, otherCityDays } = evaluateSpotForAllDays(spot);
      const best = sameCityDays[0] || otherCityDays[0];
      if (best) {
        best.day.spots.push({ ...spot, status: 'scheduled', scheduledDayId: best.day.id });
        touchedDays.add(best.day.id);
      }
    });
    touchedDays.forEach((dayId) => {
      const day = appState.days.find((d) => d.id === dayId);
      if (day) reorderDaySpotsSmart(day);
    });
    persistState(`🪄 一鍵排程完成！已將 ${wantItems.length} 張小卡配對同城最佳日並順路排序`);
  }

  // =========================================================================
  // Navigation & Mode Switching
  // =========================================================================
  function switchTab(tabName) {
    if (!isAdmin() && (tabName === 'inbox' || tabName === 'instagram')) {
      tabName = 'planner';
    }
    const prevTab = appState.ui.activeTab;
    appState.ui.activeTab = tabName;
    const applyTabDom = () => {
      ['planner', 'inbox', 'guide', 'book', 'instagram'].forEach((name) => {
        const el = document.getElementById(`tab-${name}`);
        if (!el) return;
        el.classList.toggle('hidden', name !== tabName);
        if (name === tabName && typeof document.startViewTransition !== 'function') {
          el.classList.remove('tab-animate-in');
          void el.offsetWidth;
          el.classList.add('tab-animate-in');
        }
      });
      document.querySelectorAll('[data-tab]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.tab === tabName);
      });

      // Update mobile App Header title dynamically (concise so it NEVER truncates on small iPhones)
      const headerTitleMap = {
        planner: 'JP Travel',
        inbox: '靈感箱',
        guide: '行動導遊',
        book: '旅行書',
        instagram: 'IG 收件'
      };
      const mTitle = document.getElementById('mobileHeaderTitle');
      if (mTitle) mTitle.textContent = window.innerWidth < 1024 ? (headerTitleMap[tabName] || 'JP Travel') : 'JP Travel';

      if (tabName === 'planner') {
        applyPlannerModeUI();
      } else if (tabName === 'book') {
        window.TravelBook?.renderPreview(appState, computeDayTimeline);
      } else if (tabName === 'guide') {
        renderGuideAll();
      }
    };

    window.TravelCopilot?.haptic(8);
    if (prevTab && prevTab !== tabName) {
      runSmoothTransition(applyTabDom, { vtType: 'tab' });
    } else {
      applyTabDom();
    }

    // Scroll internal mobile App viewport (or window on desktop) smoothly to top
    const mainScroll = document.getElementById('appMainScroll');
    if (window.innerWidth < 1024 && mainScroll) {
      mainScroll.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function applyPlannerModeUI() {
    const mode = appState.ui.plannerMode;
    const isDesktop = window.innerWidth >= 1024;
    const singleView = document.getElementById('plannerSingleView');
    const overviewView = document.getElementById('plannerOverviewView');
    const timelineCol = document.getElementById('plannerTimelineColumn');
    const mapCol = document.getElementById('plannerMapColumn');

    document.getElementById('btnModeTimeline')?.classList.toggle('active', mode === 'timeline');
    document.getElementById('btnModeMap')?.classList.toggle('active', mode === 'map');
    document.getElementById('btnModeOverview')?.classList.toggle('active', mode === 'overview');

    if (mode === 'overview') {
      singleView?.classList.add('hidden');
      overviewView?.classList.remove('hidden');
      render12DayOverview();
      return;
    }

    singleView?.classList.remove('hidden');
    overviewView?.classList.add('hidden');

    if (isDesktop) {
      timelineCol?.classList.remove('hidden');
      mapCol?.classList.remove('hidden');
    } else {
      timelineCol?.classList.toggle('hidden', mode === 'map');
      mapCol?.classList.toggle('hidden', mode !== 'map');
    }

    if (isDesktop || mode === 'map') {
      setTimeout(() => {
        ensureMapInitialized();
        renderDayMap();
        if (leafletMap) leafletMap.invalidateSize();
      }, 60);
    }
  }

  function switchGuidePanel(panelName) {
    const prevPanel = appState.ui.guidePanel;
    appState.ui.guidePanel = panelName;
    const applyPanelDom = () => {
      ['ai', 'transit', 'vision', 'weather', 'money', 'phrases', 'deals', 'vault', 'passport', 'survival'].forEach((name) => {
        const el = document.getElementById(`guide-panel-${name}`);
        if (!el) return;
        el.classList.toggle('hidden', name !== panelName);
        if (name === panelName && typeof document.startViewTransition !== 'function') {
          el.classList.remove('tab-animate-in');
          void el.offsetWidth;
          el.classList.add('tab-animate-in');
        }
      });
      document.querySelectorAll('[data-guide-panel]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.guidePanel === panelName);
      });
      if (panelName === 'passport') window.TravelCopilot?.renderStampPassport();
      if (panelName === 'deals') renderDealsPanel();
      if (panelName === 'transit') populateTransitApplySpotSelect();
    };
    if (prevPanel && prevPanel !== panelName) {
      runSmoothTransition(applyPanelDom, { vtType: 'guide' });
    } else {
      applyPanelDom();
    }
  }

  function populateTransitApplySpotSelect() {
    const sel = document.getElementById('transitPlanApplySpotSelect');
    if (!sel) return;
    const prevVal = sel.value;
    const opts = ['<option value="">（選填）查完直接導入行程站點...</option>'];
    (appState.days || []).forEach((d) => {
      (d.spots || []).forEach((s, idx) => {
        if (idx === 0) return; // First stop of a day has no incoming leg
        const prevTitle = d.spots[idx - 1]?.title || '';
        opts.push(
          `<option value="${escapeHtml(s.id)}">D${d.dayNum} (${escapeHtml(d.shortDate)}) ${escapeHtml(prevTitle)} → ${escapeHtml(s.title)}</option>`
        );
      });
    });
    sel.innerHTML = opts.join('');
    if (prevVal) sel.value = prevVal;
  }

  // =========================================================================
  // Header Badges & Filters
  // =========================================================================
  function renderHeaderMeta() {
    const pendingCount = appState.items.filter((i) => i.status === 'pending').length;
    const scheduledCount = appState.days.reduce((acc, d) => acc + d.spots.length, 0);

    document.querySelectorAll('[data-badge="inbox"]').forEach((el) => (el.textContent = appState.items.length));
    document.querySelectorAll('[data-badge="scheduled"]').forEach((el) => (el.textContent = scheduledCount));
    document.querySelectorAll('[data-badge="pending-dot"]').forEach((el) => el.classList.toggle('hidden', pendingCount === 0));

    const igHandleEl = document.getElementById('headerIgHandle');
    if (igHandleEl) igHandleEl.textContent = appState.meta.igHandle || '@2026_jp_';

    const counts = {
      all: appState.items.length,
      want: appState.items.filter((i) => i.status === 'want').length,
      pending: pendingCount,
      scheduled: appState.items.filter((i) => i.status === 'scheduled').length
    };
    const labels = { all: '全部', want: '想去', pending: '待辨認', scheduled: '已排入' };
    document.querySelectorAll('.status-filter-btn').forEach((btn) => {
      const key = btn.dataset.status;
      btn.textContent = `${labels[key]} ${counts[key]}`;
      const isActive = appState.ui.statusFilter === key;
      btn.className = isActive
        ? 'status-filter-btn px-3 py-1.5 rounded-xl text-xs font-extrabold bg-[#162238] text-[#edd6a3] shrink-0'
        : 'status-filter-btn px-3 py-1.5 rounded-xl text-xs font-extrabold bg-[#f4f3ee] text-slate-700 shrink-0';
    });
  }

  // =========================================================================
  // Live Japan Clock & Current Time-Slot Focus Engine
  // =========================================================================
  const WEEKDAYS_ZH = ['日', '一', '二', '三', '四', '五', '六'];

  function getWeekdayZh(isoDate) {
    const [y, m, d] = String(isoDate || '').split('-').map(Number);
    if (!y || !m || !d) return '';
    return WEEKDAYS_ZH[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] || '';
  }

  function getEffectiveJapanNow() {
    if (appState.ui.simTimeEnabled && appState.ui.simDate && appState.ui.simTime) {
      const [year, month, day] = appState.ui.simDate.split('-').map(Number);
      const [hour, minute] = appState.ui.simTime.split(':').map(Number);
      return {
        isSimulated: true,
        year,
        month,
        day,
        weekday: getWeekdayZh(appState.ui.simDate),
        hour,
        minute,
        minutesOfDay: hour * 60 + minute,
        hhmm: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
        isoDate: appState.ui.simDate,
        displayLabel: `${month}月${day}日（週${getWeekdayZh(appState.ui.simDate)}）${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
      };
    }

    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tokyo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(now);

    const get = (type) => Number(parts.find((p) => p.type === type)?.value || 0);
    const year = get('year');
    const month = get('month');
    const day = get('day');
    const hour = get('hour') % 24;
    const minute = get('minute');
    const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const weekday = getWeekdayZh(isoDate);

    return {
      isSimulated: false,
      year,
      month,
      day,
      weekday,
      hour,
      minute,
      minutesOfDay: hour * 60 + minute,
      hhmm: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
      isoDate,
      displayLabel: `${month}月${day}日（週${weekday}）${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
    };
  }

  function analyzeLiveTripMoment() {
    const now = getEffectiveJapanNow();
    const days = appState.days || [];
    if (days.length === 0) return { now, phase: 'pre_trip', todayDay: null };

    const firstDate = days[0].date;
    const lastDate = days[days.length - 1].date;
    const todayDay = days.find((d) => d.date === now.isoDate) || null;

    if (!todayDay) {
      if (now.isoDate < firstDate) {
        const diffDays = Math.max(
          1,
          Math.round((Date.parse(`${firstDate}T00:00:00Z`) - Date.parse(`${now.isoDate}T00:00:00Z`)) / 86400000)
        );
        return { now, phase: 'pre_trip', diffDays, todayDay: null, firstDay: days[0] };
      }
      return { now, phase: 'post_trip', todayDay: null, lastDay: days[days.length - 1] };
    }

    const tl = computeDayTimeline(todayDay);
    const entries = tl.entries;
    const m = now.minutesOfDay;
    const nextDay = days.find((d) => d.dayNum === todayDay.dayNum + 1) || null;

    if (entries.length === 0) {
      return { now, phase: 'free_day', todayDay, nextDay, entries, activeEntry: null, nextEntry: null };
    }

    const activeEntry = entries.find((e) => m >= e.startMin && m < e.endMin) || null;
    if (activeEntry) {
      const nextEntry = entries[activeEntry.index + 1] || null;
      const elapsed = m - activeEntry.startMin;
      const total = Math.max(1, activeEntry.endMin - activeEntry.startMin);
      return {
        now,
        phase: 'in_spot',
        todayDay,
        nextDay,
        entries,
        activeEntry,
        nextEntry,
        remainingMin: activeEntry.endMin - m,
        progressPct: Math.min(100, Math.max(4, Math.round((elapsed / total) * 100))),
        focusSpotId: activeEntry.spot.id
      };
    }

    const nextEntry = entries.find((e) => m < e.startMin) || null;
    if (nextEntry) {
      const prevEntry = nextEntry.index > 0 ? entries[nextEntry.index - 1] : null;
      return {
        now,
        phase: prevEntry ? 'in_transit' : 'before_start',
        todayDay,
        nextDay,
        entries,
        prevEntry,
        activeEntry: null,
        nextEntry,
        minsUntilNext: nextEntry.startMin - m,
        dividerBeforeIndex: nextEntry.index,
        focusSpotId: nextEntry.spot.id
      };
    }

    return {
      now,
      phase: 'after_end',
      todayDay,
      nextDay,
      entries,
      activeEntry: null,
      nextEntry: null,
      focusSpotId: entries[entries.length - 1].spot.id
    };
  }

  function renderLiveNowBanner() {
    const clockEl = document.getElementById('liveNowClockText');
    const modeBadge = document.getElementById('liveNowModeBadge');
    const bodyEl = document.getElementById('liveNowBody');
    const simSelect = document.getElementById('simDateSelect');
    if (!clockEl || !bodyEl) return;

    if (simSelect && simSelect.options.length === 0 && appState.days.length > 0) {
      simSelect.innerHTML = appState.days
        .map((d) => `<option value="${escapeHtml(d.date)}">D${d.dayNum} · ${escapeHtml(d.shortDate)}（週${getWeekdayZh(d.date)}）${escapeHtml(d.subLabel)}</option>`)
        .join('');
      simSelect.value = appState.ui.simDate;
    }

    const moment = analyzeLiveTripMoment();
    const { now } = moment;
    const countdownSuffix = moment.phase === 'pre_trip' ? ` · 距出發 ${moment.diffDays} 天` : '';
    clockEl.textContent = `🕒 ${now.displayLabel}${countdownSuffix}`;
    if (modeBadge) {
      modeBadge.textContent = now.isSimulated ? '模擬中' : 'JST';
      modeBadge.className = now.isSimulated
        ? 'text-[10px] px-2 py-0.5 rounded-full bg-[#c59b4e] text-[#121a2a] font-black shrink-0'
        : 'hidden sm:inline text-[10px] px-2 py-0.5 rounded-full bg-white/15 text-white font-bold shrink-0';
    }

    // Keep pre-trip / post-trip body collapsed so it NEVER wastes mobile screen space!
    if (moment.phase === 'pre_trip' || moment.phase === 'post_trip') {
      bodyEl.classList.add('hidden');
      bodyEl.innerHTML = '';
      return;
    }

    bodyEl.classList.remove('hidden');

    if (moment.phase === 'in_spot') {
      const cur = moment.activeEntry;
      const next = moment.nextEntry;
      bodyEl.innerHTML = `
        <div class="space-y-3">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">🟢 正在進行 · D${moment.todayDay.dayNum} 第 ${cur.index + 1} 站</span>
                <span class="font-mono text-xs font-extrabold text-[#a87e34]">${cur.startLabel}–${cur.endLabel}</span>
                <span class="text-xs font-bold text-slate-500">剩餘 ${moment.remainingMin} 分鐘</span>
              </div>
              <h3 class="text-base sm:text-lg font-black text-[#141c2b] mt-1 leading-snug">${escapeHtml(cur.spot.title)}</h3>
              <p class="text-xs text-slate-600 mt-0.5">🚇 ${escapeHtml(cur.spot.transitTip || cur.spot.address || '')}</p>
            </div>
            <div class="flex flex-wrap gap-1.5 shrink-0">
              <a href="${buildGoogleMapsSpotUrl(cur.spot)}" target="_blank" rel="noopener" class="btn-indigo px-3 py-2 rounded-xl text-xs">🗺️ 導航</a>
              <button type="button" data-action="open-taxi-card" data-spot-id="${escapeHtml(cur.spot.id)}" class="btn-soft px-3 py-2 rounded-xl text-xs">🚕 司機卡</button>
              <button type="button" data-action="open-spot-detail" data-spot-id="${escapeHtml(cur.spot.id)}" class="btn-soft px-3 py-2 rounded-xl text-xs">詳細攻略</button>
            </div>
          </div>

          <div class="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
            <div class="h-full bg-gradient-to-r from-[#1b7a5e] to-[#c59b4e] transition-all" style="width:${moment.progressPct}%"></div>
          </div>

          ${
            next
              ? `<div class="p-2.5 rounded-xl bg-[#f7f6f1] border border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div class="min-w-0">
                    <span class="font-black text-[#a87e34]">⏭️ 下一站（${next.startLabel}）：</span>
                    <span class="font-extrabold text-[#141c2b]">${escapeHtml(next.spot.title)}</span>
                    ${next.transit ? `<span class="text-slate-500"> · ${escapeHtml(next.transit.label)}</span>` : ''}
                  </div>
                  <a href="${buildGoogleMapsLegUrl(cur.spot, next.spot)}" target="_blank" rel="noopener" class="px-2.5 py-1 rounded-lg bg-[#162238] text-[#edd6a3] text-[11px] font-extrabold shrink-0">導航去下一站 ↗</a>
                </div>`
              : `<div class="text-xs text-slate-500 font-semibold">✨ 這站結束後就是今日最後一站，祝您旅途愉快！</div>`
          }
        </div>
      `;
      return;
    }

    if (moment.phase === 'in_transit' || moment.phase === 'before_start') {
      const next = moment.nextEntry;
      const prev = moment.prevEntry;
      const navUrl = prev ? buildGoogleMapsLegUrl(prev.spot, next.spot) : buildGoogleMapsSpotUrl(next.spot);
      bodyEl.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0 flex-1 space-y-1">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10px] font-black">${moment.phase === 'in_transit' ? '🚃 移動前往下一站' : '☀️ 準備出發'} · D${moment.todayDay.dayNum}</span>
              <span class="text-xs font-black text-[#c94a3d]">還有 ${moment.minsUntilNext} 分鐘（${next.startLabel} 開始）</span>
            </div>
            <h3 class="text-base sm:text-lg font-black text-[#141c2b] leading-snug">第 ${next.index + 1} 站：${escapeHtml(next.spot.title)}</h3>
            <p class="text-xs text-slate-600">🚇 ${escapeHtml(next.spot.transitTip || next.spot.address || '')}</p>
          </div>
          <div class="flex flex-wrap gap-1.5 shrink-0">
            <a href="${navUrl}" target="_blank" rel="noopener" class="btn-gold px-3.5 py-2 rounded-xl text-xs">🗺️ 立即導航 ↗</a>
            <button type="button" data-action="open-taxi-card" data-spot-id="${escapeHtml(next.spot.id)}" class="btn-indigo px-3 py-2 rounded-xl text-xs">🚕 司機卡</button>
          </div>
        </div>
      `;
      return;
    }

    if (moment.phase === 'after_end') {
      const nxtDay = moment.nextDay;
      const nxtFirst = nxtDay?.spots?.[0] || null;
      bodyEl.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="space-y-1">
            <div class="text-xs font-black text-[#a87e34]">🌙 Day ${moment.todayDay.dayNum} 行程已圓滿結束！辛苦了</div>
            <div class="text-xs sm:text-sm font-bold text-[#141c2b]">
              ${
                nxtDay
                  ? `明日預告：D${nxtDay.dayNum}（${nxtDay.shortDate} ${escapeHtml(nxtDay.subLabel)}）${nxtDay.startTime} 出發${nxtFirst ? ` → 首站「${escapeHtml(nxtFirst.title)}」` : ''}`
                  : '🎉 12 天冬日日本行程全部完成！快去「📖 旅行書」匯出專屬回憶手帖吧！'
              }
            </div>
          </div>
          ${
            nxtDay
              ? `<button type="button" data-action="open-single-day" data-day-id="${escapeHtml(nxtDay.id)}" class="btn-indigo px-3.5 py-2 rounded-xl text-xs shrink-0">預覽明日 D${nxtDay.dayNum} →</button>`
              : `<button type="button" data-tab-jump="book" class="btn-gold px-3.5 py-2 rounded-xl text-xs shrink-0">📖 匯出旅行書</button>`
          }
        </div>
      `;
      return;
    }

    if (moment.phase === 'free_day') {
      bodyEl.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span class="px-2 py-0.5 rounded-full bg-[#fbf4e4] text-[#a87e34] font-black">📍 今天是 D${moment.todayDay.dayNum}（${escapeHtml(moment.todayDay.subLabel)}）</span>
            <span class="font-bold text-[#141c2b] ml-1.5">今日為自由彈性日</span>
          </div>
          ${isAdmin() ? `<button type="button" id="btnLiveQuickAdd" class="btn-gold px-3 py-1.5 rounded-xl text-xs">＋ 挑景點</button>` : ''}
        </div>
      `;
      document.getElementById('btnLiveQuickAdd')?.addEventListener('click', openQuickAddSheet);
      return;
    }
  }

  // =========================================================================
  // Announcements Board & Admin Publisher
  // =========================================================================
  function renderAnnouncementsBoard() {
    const board = document.getElementById('announcementBoard');
    const manageList = document.getElementById('annManageList');
    const list = Array.isArray(appState.announcements) ? appState.announcements : [];

    if (board) {
      if (list.length === 0) {
        board.classList.add('hidden');
        board.innerHTML = '';
      } else {
        board.classList.remove('hidden');
        const latest = list[0];
        const rest = list.slice(1, 5);
        const levelStyle = {
          urgent: { bg: 'bg-red-50 border-red-300', badge: 'bg-red-600 text-white', icon: '🚨', label: '緊急公告' },
          important: { bg: 'bg-[#fffdf6] border-[#c59b4e]', badge: 'bg-[#162238] text-[#edd6a3]', icon: '📢', label: '重要公告' },
          info: { bg: 'bg-sky-50/70 border-sky-200', badge: 'bg-sky-700 text-white', icon: '📌', label: '行程公告' }
        };
        const st = levelStyle[latest.level] || levelStyle.important;
        const targetPill =
          isAdmin() && latest.targetLabel
            ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">對象：${escapeHtml(latest.targetLabel)}</span>`
            : '';
        board.innerHTML = `
          <div class="washi-card p-3.5 border ${st.bg} space-y-1.5">
            <div class="flex items-start justify-between gap-2">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="px-2 py-0.5 rounded-full text-[10px] font-black ${st.badge}">${st.icon} ${st.label}</span>
                ${targetPill}
                <span class="text-xs sm:text-sm font-black text-[#141c2b]">${escapeHtml(latest.title)}</span>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <span class="text-[10px] text-slate-400 font-mono">${formatDateTimeShort(latest.createdAt)}</span>
                ${isAdmin() ? `<button type="button" data-delete-ann="${escapeHtml(latest.id)}" title="移除此公告" class="w-6 h-6 rounded-full text-slate-400 hover:text-red-600 hover:bg-red-50 font-bold">×</button>` : ''}
              </div>
            </div>
            <p class="text-xs text-slate-700 leading-relaxed">${escapeHtml(latest.message)}</p>
            ${
              rest.length > 0
                ? `<details class="pt-1 text-[11px] text-slate-600">
                    <summary class="cursor-pointer font-bold text-[#a87e34]">查看先前 ${rest.length} 則公告</summary>
                    <div class="space-y-1.5 mt-2 border-t border-slate-200/70 pt-2">
                      ${rest
                        .map(
                          (a) => `
                          <div class="flex items-start justify-between gap-2">
                            <div><strong>${escapeHtml(a.title)}</strong>：${escapeHtml(a.message)} <span class="text-[10px] text-slate-400">(${formatDateTimeShort(a.createdAt)})</span></div>
                            ${isAdmin() ? `<button type="button" data-delete-ann="${escapeHtml(a.id)}" class="text-slate-400 hover:text-red-600 font-bold">×</button>` : ''}
                          </div>
                        `
                        )
                        .join('')}
                    </div>
                  </details>`
                : ''
            }
          </div>
        `;
      }
    }

    if (manageList) {
      if (list.length === 0) {
        manageList.innerHTML = `<div class="text-center py-4 text-slate-400">尚無已發佈的公告</div>`;
      } else {
        manageList.innerHTML = list
          .map(
            (a) => `
              <div class="p-3 rounded-xl bg-[#f7f6f1] border border-slate-200 flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="font-extrabold text-[#141c2b]">${escapeHtml(a.title)} <span class="text-[10px] text-slate-400 font-mono">${formatDateTimeShort(a.createdAt)}</span></div>
                  <div class="text-slate-600 mt-0.5">${escapeHtml(a.message)}</div>
                </div>
                <button type="button" data-delete-ann="${escapeHtml(a.id)}" class="px-2 py-1 rounded-lg bg-red-50 text-red-600 font-bold text-[11px] shrink-0">刪除</button>
              </div>
            `
          )
          .join('');
      }
    }
  }

  async function openAnnouncementSheet(prefillTitle = '', prefillMessage = '', prefillLevel = 'important') {
    if (!isAdmin()) return;
    document.getElementById('annTitleInput').value = prefillTitle;
    document.getElementById('annMessageInput').value = prefillMessage;
    document.getElementById('annLevelSelect').value = prefillLevel;
    document.getElementById('annTargetScopeSelect').value = 'travelers';
    document.getElementById('annTargetUsersWrap')?.classList.add('hidden');
    document.getElementById('annSendPushCheck').checked = true;
    const tCount = appState.meta?.travelerSubscriberCount || 0;
    const infoEl = document.getElementById('annTravelerSubInfo');
    if (infoEl) infoEl.textContent = `📡 目前已訂閱推播的旅伴裝置：${tCount} 台（載入最新狀態中...）`;
    renderAnnouncementsBoard();
    document.getElementById('announcementSheet')?.classList.remove('hidden');

    // Load fresh push subscription status + all users so Admin sees exactly who has push enabled!
    try {
      const [usersRes, pushRes] = await Promise.all([
        fetch('/api/admin/users', { cache: 'no-store' }),
        fetch('/api/push/public-key', { cache: 'no-store' })
      ]);
      const usersData = await usersRes.json();
      const pushData = await pushRes.json().catch(() => ({}));
      if (pushData.ok) {
        appState.subscribedPushUserIds = Array.isArray(pushData.subscribedUserIds) ? pushData.subscribedUserIds : [];
        if (infoEl) {
          infoEl.textContent = `📡 已訂閱推播：旅伴 ${pushData.travelerSubscriberCount || 0} 台 · 管理者 ${pushData.adminSubscriberCount || 0} 台（可選全部或指定特定成員）`;
        }
      }
      if (usersData.ok) {
        appState.adminUsers = usersData.users || [];
        renderAnnTargetUsersList();
      }
    } catch {}
  }

  function renderAnnTargetUsersList() {
    const listEl = document.getElementById('annTargetUsersList');
    if (!listEl) return;
    if (!appState.adminUsers || appState.adminUsers.length === 0) {
      listEl.innerHTML = `<span class="text-slate-400">尚無其他帳號，請先至「👥 帳號」建立成員</span>`;
      return;
    }
    const subSet = new Set(appState.subscribedPushUserIds || []);
    listEl.innerHTML = appState.adminUsers
      .map((u) => {
        const hasPush = subSet.has(u.id);
        return `
          <label class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white border ${hasPush ? 'border-emerald-300' : 'border-slate-200'} cursor-pointer text-[11px] font-bold text-[#141c2b] hover:border-[#c59b4e]">
            <input type="checkbox" class="ann-user-chk accent-[#162238]" value="${escapeHtml(u.id)}" ${u.role === 'traveler' ? 'checked' : ''} />
            <span>${u.role === 'admin' ? '👑' : '🧳'} ${escapeHtml(u.displayName)}</span>
            <span class="text-[9.5px] px-1.5 py-0.2 rounded-full ${hasPush ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-400'}">${hasPush ? '🔔 已開推播' : '未開推播'}</span>
          </label>
        `;
      })
      .join('');
  }

  function focusCurrentTimeSlot({ autoSwitchDay = true, scroll = true } = {}) {
    const moment = analyzeLiveTripMoment();
    if (moment.todayDay) {
      if (autoSwitchDay) {
        appState.ui.activeDayId = moment.todayDay.id;
        if (appState.ui.plannerMode === 'overview') appState.ui.plannerMode = 'timeline';
      }
      renderAll();
      applyPlannerModeUI();

      // Scroll today's pill into horizontal center
      setTimeout(() => {
        const activePill = document.querySelector(`#daySelectorStrip [data-day-id="${moment.todayDay.id}"]`);
        activePill?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });

        if (scroll) {
          const targetCard =
            (moment.focusSpotId && document.querySelector(`#dayTimelineDropzone [data-spot-id="${moment.focusSpotId}"]`)) ||
            document.getElementById('liveNowTimeDivider');
          if (targetCard) {
            targetCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }
      }, 90);
      return true;
    }

    // Outside trip dates: focus on the nearest matching time slot of currently viewed day!
    const activeDay = appState.days.find((d) => d.id === appState.ui.activeDayId) || appState.days[0];
    if (!activeDay) return false;
    const tl = computeDayTimeline(activeDay);
    const nowMin = moment.now.minutesOfDay;
    const matchEntry =
      tl.entries.find((e) => nowMin >= e.startMin && nowMin < e.endMin) ||
      tl.entries.find((e) => nowMin < e.startMin) ||
      tl.entries[0];

    renderAll();
    if (scroll && matchEntry) {
      setTimeout(() => {
        const el = document.querySelector(`#dayTimelineDropzone [data-spot-id="${matchEntry.spot.id}"]`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 90);
      showToast(`🕒 目前為 ${moment.now.displayLabel}（尚未到 12/22 出發日），已為您定位至 D${activeDay.dayNum} 最接近時段：${matchEntry.spot.title}`);
    } else {
      showToast(`🕒 目前為 ${moment.now.displayLabel}（距離 12/22 出發還有 ${moment.diffDays || 0} 天），可點「🎮 模擬時間」體驗旅途中自動定位！`);
    }
    return false;
  }

  // =========================================================================
  // Tab 1: Mobile-First Planner
  // =========================================================================
  function getSpotCategoryCardClass(spot) {
    if (!spot) return 'spot-card-sight';
    if (spot.bookingType && ['hotel', 'flight', 'train', 'luggage'].includes(spot.bookingType)) {
      return 'spot-card-booking';
    }
    if (/^[🏨✈️🚄🧳]/.test(spot.title || '')) return 'spot-card-booking';
    const cat = spot.category || '';
    if (cat === '美食咖啡' || spot.bookingType === 'restaurant') return 'spot-card-food';
    if (cat === '購物逛街') return 'spot-card-shop';
    if (cat === '夜景體驗') return 'spot-card-night';
    return 'spot-card-sight';
  }

  function getCategoryBadgeStyle(cat, spot = null) {
    if (spot && (['hotel', 'flight', 'train', 'luggage'].includes(spot.bookingType) || /^[🏨✈️🚄🧳]/.test(spot.title || ''))) {
      return 'bg-teal-600 text-white';
    }
    const map = {
      '必訪景點': 'bg-sky-600 text-white',
      '美食咖啡': 'bg-orange-500 text-white',
      '購物逛街': 'bg-rose-600 text-white',
      '夜景體驗': 'bg-violet-700 text-white'
    };
    return map[cat] || 'bg-slate-600 text-white';
  }

  function getCategoryEmoji(cat, spot = null) {
    if (spot && (['hotel', 'flight', 'train', 'luggage'].includes(spot.bookingType) || /^[🏨✈️🚄🧳]/.test(spot.title || ''))) {
      return ico('ticket', 'w-3 h-3');
    }
    const map = {
      '必訪景點': ico('torii', 'w-3 h-3'),
      '美食咖啡': ico('utensils', 'w-3 h-3'),
      '購物逛街': ico('shopping-bag', 'w-3 h-3'),
      '夜景體驗': ico('moon-stars', 'w-3 h-3')
    };
    return map[cat] || ico('map-pin', 'w-3 h-3');
  }

  function renderCityHeroArtwork(city = '') {
    const el = document.getElementById('activeDayCityArt');
    if (!el) return;
    const c = String(city || '');
    if (c.includes('湯澤') || c.includes('越後')) {
      // Minimal Japanese Snow Peaks & Powder Crystal Lines
      el.innerHTML = `<svg viewBox="0 0 260 150" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 140 L76 46 L124 106 L168 32 L248 140"/><path d="M56 76 L76 86 L96 74"/><path d="M148 64 L168 74 L188 62"/><circle cx="212" cy="34" r="14" stroke-dasharray="3 4"/><path d="M36 30v12M30 36h12"/></svg>`;
    } else if (c.includes('札幌')) {
      // Minimal Sapporo TV Tower & Winter Horizon
      el.innerHTML = `<svg viewBox="0 0 260 150" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M170 16v18M156 54h28M150 62h40M158 54l12-20 12 20M152 62l-24 78M188 62l24 78M140 100h60M132 124h76"/><circle cx="170" cy="46" r="5"/><path d="M22 140h226"/></svg>`;
    } else if (c.includes('函館')) {
      // Minimal Mt. Hakodate Bay Arc & Starlight Night View
      el.innerHTML = `<svg viewBox="0 0 260 150" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 132 C64 114, 96 66, 146 66 C188 66, 212 108, 250 126"/><path d="M26 142 Q130 108 236 142"/><circle cx="192" cy="32" r="10"/><circle cx="72" cy="38" r="1.5" fill="currentColor"/><circle cx="114" cy="24" r="1.5" fill="currentColor"/><circle cx="144" cy="42" r="1.5" fill="currentColor"/></svg>`;
    } else if (c.includes('青森')) {
      // Minimal Aomori Bay Bridge & Sea Horizon
      el.innerHTML = `<svg viewBox="0 0 260 150" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 118h228"/><path d="M96 118 L116 32 L136 118"/><path d="M116 32 L46 118 M116 32 L72 118 M116 32 L162 118 M116 32 L192 118"/><path d="M28 136 Q84 128 140 136 T244 136"/></svg>`;
    } else {
      // Minimal Tokyo Tower Architectural Silhouette
      el.innerHTML = `<svg viewBox="0 0 260 150" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M174 12v22M164 62h20M154 90h40M174 34 L164 62 L154 90 L132 140M174 34 L184 62 L194 90 L216 140M152 140 Q174 112 196 140"/><path d="M20 140h228"/></svg>`;
    }
  }

  function renderDaySelectorStrip() {
    const strip = document.getElementById('daySelectorStrip');
    if (!strip) return;
    const nowInfo = getEffectiveJapanNow();
    strip.innerHTML = appState.days
      .map((day) => {
        const isActive = day.id === appState.ui.activeDayId;
        const isToday = day.date === nowInfo.isoDate;
        const tl = computeDayTimeline(day);
        return `
          <button
            type="button"
            data-action="select-day"
            data-day-id="${escapeHtml(day.id)}"
            class="day-pill ${isActive ? 'active' : ''} ${isToday && !isActive ? 'border-emerald-500 bg-emerald-50/40' : ''} px-3 py-2 rounded-2xl text-left shrink-0 min-w-[96px] sm:min-w-[118px]"
          >
            <div class="flex items-center justify-between gap-1.5">
              <span class="text-xs font-black ${isActive ? 'text-[#edd6a3]' : 'text-[#a87e34]'}">D${day.dayNum}</span>
              ${
                isToday
                  ? `<span class="text-[9px] px-1.5 py-0.2 rounded-full bg-emerald-500 text-white font-black">TODAY</span>`
                  : `<span class="text-[10px] font-bold ${isActive ? 'text-slate-300' : 'text-slate-400'}">${escapeHtml(day.shortDate)}</span>`
              }
            </div>
            <div class="text-xs font-extrabold mt-0.5 whitespace-nowrap">${escapeHtml(day.subLabel)}</div>
            <div class="flex items-center justify-between mt-1 text-[10px] ${isActive ? 'text-slate-300' : 'text-slate-500'}">
              <span>${day.spots.length} 站</span>
              ${tl.isOvertime ? `<span class="text-rose-400 font-bold inline-flex items-center gap-0.5">${ico('alert-triangle', 'w-2.5 h-2.5')}<span>超時</span></span>` : `<span class="font-mono">${day.spots.length > 0 ? tl.finishLabel : '自由'}</span>`}
            </div>
          </button>
        `;
      })
      .join('');
  }

  function renderUnscheduledSidebar() {
    const listEl = document.getElementById('unscheduledList');
    const activeDay = appState.days.find((d) => d.id === appState.ui.activeDayId) || appState.days[0];
    if (!activeDay) return;

    const candidates = appState.items
      .filter((i) => i.status === 'want')
      .sort((a, b) => (a.city === activeDay.city ? 0 : 1) - (b.city === activeDay.city ? 0 : 1));

    const badge = document.getElementById('unscheduledCountBadge');
    if (badge) badge.textContent = candidates.length;
    const hint = document.getElementById('unscheduledHint');
    if (hint) hint.textContent = `已置頂「${activeDay.city}」同城小卡`;

    const renderCards = (isSheet = false) => {
      if (candidates.length === 0) {
        return `
          <div class="text-center py-8 px-4 rounded-2xl bg-[#f5f4ef] border border-dashed border-slate-300 space-y-2">
            <div class="text-2xl">✨</div>
            <div class="text-xs font-extrabold text-[#141c2b]">所有想去小卡都排進去了！</div>
            <p class="text-[11px] text-slate-500">可到「靈感箱」匯入新景點，或按「📌 穿插時段」手動新增。</p>
          </div>
        `;
      }
      return candidates
        .map((spot) => {
          const sameCity = spot.city === activeDay.city;
          return `
            <div
              ${isSheet ? '' : 'draggable="true" data-drag-type="spot"'}
              data-spot-id="${escapeHtml(spot.id)}"
              class="${isSheet ? '' : 'draggable-card'} ${getSpotCategoryCardClass(spot)} rounded-2xl border ${
                sameCity ? 'border-[#c59b4e]' : 'border-slate-200'
              } p-3 space-y-2 shadow-sm hover:shadow-md transition"
            >
              <div class="flex items-start gap-2">
                ${
                  isSheet
                    ? ''
                    : `<div class="drag-handle drag-handle-sm mt-0.5" title="按住拖曳至右側時間軸或上方日期">${ico('grip', 'w-3.5 h-3.5')}</div>`
                }
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <span class="text-[10px] px-2 py-0.5 rounded-full font-extrabold ${
                      sameCity ? 'bg-[#162238] text-[#edd6a3]' : 'bg-slate-100 text-slate-600'
                    }">${sameCity ? `★ 同城 · ${escapeHtml(spot.city)}` : escapeHtml(spot.city)}</span>
                    <span class="text-[10px] font-bold text-slate-500">${escapeHtml(spot.bestTime)} · ${spot.duration}h</span>
                  </div>
                  <div class="text-xs sm:text-sm font-extrabold text-[#141c2b] mt-1 leading-snug">${escapeHtml(spot.title)}</div>
                  <div class="text-[11px] text-slate-600 mt-0.5 leading-relaxed break-words">${escapeHtml(spot.note)}</div>
                </div>
              </div>
              <div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <button type="button" data-action="open-guide" data-spot-id="${escapeHtml(spot.id)}" class="btn-chip btn-chip-gold">${ico('sparkles', 'w-3.5 h-3.5')}<span>導遊配對</span></button>
                <button type="button" data-action="quick-add" data-spot-id="${escapeHtml(spot.id)}" data-day-id="${escapeHtml(activeDay.id)}" class="btn-indigo px-3 py-1.5 rounded-xl text-[11px]">${ico('plus', 'w-3.5 h-3.5')}<span>加入 D${activeDay.dayNum}</span></button>
              </div>
            </div>
          `;
        })
        .join('');
    };

    if (listEl) listEl.innerHTML = renderCards(false);
    const sheetList = document.getElementById('quickAddSheetList');
    if (sheetList && !document.getElementById('quickAddSheet')?.classList.contains('hidden')) {
      sheetList.innerHTML = renderCards(true);
    }
  }

  function renderActiveDayWeatherPill(day) {
    const pill = document.getElementById('activeDayWeatherPill');
    if (!pill || !day) return;
    const profile = window.GUIDE_DATA?.cityProfiles?.[day.city] || { sunset: '16:30', winterTemp: '0–8°C' };
    const live = appState.weatherCities.find((c) => c.city === day.city);
    const tempText =
      live && live.live && Number.isFinite(Number(live.currentTemp))
        ? `${Math.round(live.currentTemp)}°C · ${live.condition}`
        : `${profile.winterTemp}`;
    pill.innerHTML = `
      <div class="text-xs font-bold text-[#f2da9f] inline-flex items-center justify-end gap-1">${ico('cloud-snow', 'w-3.5 h-3.5 shrink-0')}<span>${escapeHtml(tempText)}</span></div>
      <div class="text-[10px] text-slate-300 mt-0.5 inline-flex items-center justify-end gap-1">${ico('sunset', 'w-3 h-3 shrink-0')}<span>冬日日落 ${escapeHtml(profile.sunset)}</span></div>
    `;
  }

  function getHotelForDay(day) {
    if (!day || day.noHotel) return null;
    const hotels = appState.tripMeta?.hotels || [];
    return (
      hotels.find((h) => day.date && h.checkInDate && h.checkOutDate && day.date >= h.checkInDate && day.date < h.checkOutDate) ||
      hotels.find((h) => !h.checkInDate && !h.checkOutDate && ((h.city || '').includes(day.city) || day.city.includes(h.city || ''))) ||
      null
    );
  }

  function formatHotelDatesLabel(ci, co, fallback = '') {
    if (ci && co) {
      const d1 = Date.parse(`${ci}T00:00:00Z`);
      const d2 = Date.parse(`${co}T00:00:00Z`);
      const s1 = ci.slice(5).replace('-', '/');
      const s2 = co.slice(5).replace('-', '/');
      if (Number.isFinite(d1) && Number.isFinite(d2) && d2 > d1) {
        return `${s1}–${s2}（${Math.round((d2 - d1) / 86400000)} 晚）`;
      }
      return `${s1}–${s2}`;
    }
    return fallback || '待確認日期';
  }

  function renderActiveDayHotelBar(day) {
    const bar = document.getElementById('activeDayHotelBar');
    if (!bar) return;
    const h = getHotelForDay(day);
    if (!h) {
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');
    bar.innerHTML = `
      <div class="min-w-0 flex-1 leading-snug">
        <span class="text-[#f2da9f] font-bold inline-flex items-center gap-1 align-middle">${ico('hotel', 'w-3.5 h-3.5 shrink-0')}<span>今晚住宿</span></span>
        <span class="mx-1 text-white/30">·</span>
        <span class="font-semibold text-white">${escapeHtml(h.name)}</span>
        ${h.roomType ? `<span class="text-slate-300"> · ${escapeHtml(h.roomType)}</span>` : ''}
        ${h.bookingRef ? `<span class="ml-1 px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-200 font-mono text-[10px]">#${escapeHtml(h.bookingRef)}</span>` : ''}
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        ${h.phone ? `<a href="tel:${escapeHtml(h.phone.replace(/[^0-9+]/g, ''))}" class="btn-glass-dark px-2.5 py-1 rounded-lg text-[11px]">${ico('phone', 'w-3 h-3')}<span>電話</span></a>` : ''}
        <button type="button" data-hotel-taxi-name="${escapeHtml(h.name)}" data-hotel-taxi-addr="${escapeHtml(h.address || h.name)}" class="btn-gold px-2.5 py-1 rounded-lg text-[11px]">${ico('car', 'w-3 h-3')}<span>司機卡</span></button>
      </div>
    `;
  }

  function renderActiveDayTimeline() {
    const day = appState.days.find((d) => d.id === appState.ui.activeDayId) || appState.days[0];
    if (!day) return;

    const tl = computeDayTimeline(day);
    const dayCost = day.spots.reduce((acc, s) => acc + (Number(s.estimatedCostJpy) || 0), 0);

    document.getElementById('activeDayTag').textContent = `D${day.dayNum}`;
    document.getElementById('activeDayTitle').textContent = `${day.shortDate} ${day.subLabel}`;
    document.getElementById('activeDayMeta').textContent = getDayContextualTip(day);
    renderCityHeroArtwork(day.city);
    renderActiveDayWeatherPill(day);
    renderActiveDayHotelBar(day);
    window.TravelCopilot?.applyAmbientSkyTheme(getEffectiveJapanNow(), day);

    document.getElementById('dayStartTimeInput').value = day.startTime || '09:30';
    document.getElementById('dayEndTimeInput').value = day.endTime || '21:00';

    document.getElementById('dayScheduleSummary').textContent =
      day.spots.length > 0
        ? `${day.spots.length} 站 · 至 ${tl.finishLabel} · ${tl.totalKm.toFixed(1)}km${dayCost > 0 ? ` · ${formatYen(dayCost)}` : ''}`
        : '尚無排程 · 點「挑景點排入」開始';

    const warnBanner = document.getElementById('overtimeWarningBanner');
    if (tl.isOvertime) {
      warnBanner.classList.remove('hidden');
      document.getElementById('overtimeWarningText').textContent =
        `本日預估至 ${tl.finishLabel}，超過上限 ${day.endTime} 共 ${tl.overtimeMinutes} 分鐘。建議點「順路重排」或調整停留時長。`;
    } else {
      warnBanner.classList.add('hidden');
    }

    const dropzone = document.getElementById('dayTimelineDropzone');
    if (tl.entries.length === 0) {
      dropzone.innerHTML = `
        <div class="py-12 px-5 rounded-2xl border border-dashed border-slate-200 bg-[#f9f9fb] text-center space-y-3">
          <div class="w-11 h-11 mx-auto rounded-2xl bg-[#0b162a]/[0.06] text-[#0b162a] flex items-center justify-center">${ico('calendar-days', 'w-5 h-5')}</div>
          <div class="text-sm font-bold text-[#1d1d1f]">Day ${day.dayNum}（${escapeHtml(day.subLabel)}）尚未安排站點</div>
          <p class="text-xs text-[#6e6e73] max-w-xs mx-auto leading-relaxed">
            點上方「<strong>挑景點排入</strong>」加入已收集的景點，或點「<strong>穿插時段</strong>」安排訂位與新幹線。
          </p>
        </div>
      `;
      return;
    }

    const liveMoment = analyzeLiveTripMoment();
    const isViewingToday = liveMoment.todayDay && liveMoment.todayDay.id === day.id;
    const categoryLegendHtml = `
      <div class="flex flex-wrap items-center justify-between gap-2 pb-2 mb-1 border-b border-black/[0.05] text-[10.5px] font-medium text-[#6e6e73]">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span class="inline-flex items-center gap-1.5"><span class="w-1.5 h-1.5 rounded-full bg-sky-500"></span>景點</span>
          <span class="inline-flex items-center gap-1.5"><span class="w-1.5 h-1.5 rounded-full bg-orange-500"></span>美食</span>
          <span class="inline-flex items-center gap-1.5"><span class="w-1.5 h-1.5 rounded-full bg-rose-500"></span>購物</span>
          <span class="inline-flex items-center gap-1.5"><span class="w-1.5 h-1.5 rounded-full bg-violet-600"></span>夜景</span>
          <span class="inline-flex items-center gap-1.5"><span class="w-1.5 h-1.5 rounded-full bg-teal-600"></span>預訂／交通</span>
        </div>
        ${
          isAdmin() && tl.entries.length > 0
            ? `<span class="inline-flex items-center gap-1 text-[10px] text-[#86868b]">${ico('grip', 'w-3 h-3 shrink-0')}<span>長按左側手把拖曳排序 · 點通勤膠囊改路線</span></span>`
            : ''
        }
      </div>
    `;
    const dragHintHtml = '';

    dropzone.innerHTML =
      categoryLegendHtml +
      dragHintHtml +
      tl.entries
        .map((entry, idx) => {
        const s = entry.spot;
        const prevSpot = idx > 0 ? tl.entries[idx - 1].spot : null;
        const isLocked = Boolean(s.customStartTime);
        const isVisited = Boolean(s.visited);
        const isNowActive = isViewingToday && liveMoment.phase === 'in_spot' && liveMoment.activeEntry?.spot?.id === s.id;
        const isNowNext =
          isViewingToday &&
          (liveMoment.phase === 'in_transit' || liveMoment.phase === 'before_start') &&
          liveMoment.nextEntry?.spot?.id === s.id;
        const showDividerBefore = isViewingToday && liveMoment.dividerBeforeIndex === idx;

        const nowDividerHtml = showDividerBefore
          ? `<div id="liveNowTimeDivider" class="now-time-divider"><span class="px-2.5 py-0.5 rounded-full bg-[#c94a3d] text-white text-[10px] font-black shadow-sm">🕒 現在時間 ${escapeHtml(liveMoment.now.hhmm)} · ${liveMoment.phase === 'in_transit' ? '前往下一站中' : '即將出發'}</span></div>`
          : '';

        const adminMode = isAdmin();
        const transitHtml =
          entry.transit && prevSpot
            ? `
              <div class="flex flex-wrap items-center justify-between gap-1.5 py-1 pl-3 text-[11px]">
                <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                  <div class="w-0.5 h-6 bg-[#c59b4e]/60 rounded-full shrink-0"></div>
                  ${
                    adminMode
                      ? `<button
                           type="button"
                           data-action="edit-transit"
                           data-day-id="${escapeHtml(day.id)}"
                           data-spot-id="${escapeHtml(s.id)}"
                           title="點擊編輯交通方式、通勤分鐘數與路線備註"
                           class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold border transition hover:brightness-95 active:scale-95 ${entry.transit.pillClass || 'bg-slate-100 text-slate-700 border-slate-200'}"
                         >
                           ${renderTransitIcon(entry.transit.icon, 'w-3 h-3 shrink-0')}
                           <span>${escapeHtml(entry.transit.label)}</span>
                           ${entry.transit.isCustom ? '<span class="text-[9px] px-1 rounded bg-white/70 font-bold">自訂</span>' : ''}
                           <span class="opacity-60">${ico('edit', 'w-3 h-3')}</span>
                         </button>`
                      : `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold border ${entry.transit.pillClass || 'bg-slate-100 text-slate-700 border-slate-200'}">${renderTransitIcon(entry.transit.icon, 'w-3 h-3 shrink-0')}<span>${escapeHtml(entry.transit.label)}</span></span>`
                  }
                  ${
                    entry.transit.route
                      ? `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xl bg-white/95 border border-slate-200 text-slate-700 font-medium text-[10.5px] leading-snug break-words" title="${escapeHtml(entry.transit.route)}">${ico('map-pin', 'w-3 h-3 text-[#a1762c] shrink-0')}<span>${escapeHtml(entry.transit.route)}</span></span>`
                      : ''
                  }
                  ${
                    entry.gapMinutes >= 15
                      ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-semibold">${ico('coffee', 'w-3 h-3 shrink-0')}<span>空檔 ${entry.gapMinutes} 分</span></span>`
                      : ''
                  }
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    data-action="plan-leg-inapp"
                    data-day-id="${escapeHtml(day.id)}"
                    data-spot-id="${escapeHtml(s.id)}"
                    title="直接在網頁內查詢 Google Maps 與轉乘明細（免跳轉）"
                    class="btn-chip btn-chip-soft !min-h-[26px] !py-1 !px-2 !rounded-full !text-[10.5px]"
                  >${ico('train', 'w-3 h-3')}<span>站內轉乘</span></button>
                  <a
                    href="${buildGoogleMapsLegUrl(prevSpot, s)}"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="btn-chip btn-chip-gold !min-h-[26px] !py-1 !px-2.5 !rounded-full !text-[10.5px]"
                  >${ico('navigation', 'w-3 h-3')}<span>導航</span></a>
                </div>
              </div>
            `
            : '';

        const conflictHtml = entry.hasTimeConflict
          ? `<div class="mt-2 text-[11px] font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-1.5">⚠️ 指定時間 ${escapeHtml(s.customStartTime)} 與前站重疊，請調整順序或停留時間</div>`
          : '';

        const liveDist = window.TravelCopilot?.getLiveDistanceForSpot(s);
        return `
          ${transitHtml}
          ${nowDividerHtml}
          <article
            draggable="${adminMode ? 'true' : 'false'}"
            data-drag-type="timeline-spot"
            data-spot-id="${escapeHtml(s.id)}"
            data-day-id="${escapeHtml(day.id)}"
            data-index="${idx}"
            style="--stagger:${idx}"
            class="${adminMode ? 'draggable-card' : ''} ${getSpotCategoryCardClass(s)} cascade-card timeline-item rounded-2xl border ${
              isNowActive
                ? 'now-live-card'
                : isNowNext
                  ? 'now-next-card'
                  : isVisited
                    ? 'border-emerald-300 opacity-90'
                    : isLocked
                      ? 'border-[#c59b4e]'
                      : 'border-slate-200/90'
            } p-3.5 shadow-sm transition"
          >
            ${
              isNowActive
                ? `<div class="mb-2 flex items-center justify-between gap-2 px-2.5 py-1 rounded-xl bg-emerald-600 text-white text-[11px] font-black"><span>🟢 正在進行中（${liveMoment.now.hhmm}）</span><span>還剩 ${liveMoment.remainingMin} 分鐘</span></div>`
                : isNowNext
                  ? `<div class="mb-2 flex items-center justify-between gap-2 px-2.5 py-1 rounded-xl bg-blue-600 text-white text-[11px] font-black"><span>🔔 下一站即將開始</span><span>還有 ${liveMoment.minsUntilNext} 分鐘</span></div>`
                  : ''
            }
            <div class="flex items-start gap-2">
              ${
                adminMode
                  ? `<div class="drag-handle mt-0.5" data-touch-drag-handle="1" title="按住拖曳調整順序或跨日移動" aria-label="拖曳排序手把">
                       ${ico('grip', 'w-4 h-4')}
                     </div>`
                  : ''
              }
              <!-- Numbered Pin + Visit Check -->
              <div class="flex flex-col items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  data-action="${adminMode && isVisited ? 'toggle-visited' : 'focus-map-spot'}"
                  data-spot-id="${escapeHtml(s.id)}"
                  title="${adminMode && isVisited ? '點擊取消打卡' : '在地圖檢視'}"
                  class="w-8 h-8 rounded-full font-black text-xs flex items-center justify-center shadow transition hover:scale-105 active:scale-95 ${
                    isVisited
                      ? 'bg-emerald-600 text-white'
                      : isLocked
                        ? 'bg-[#c59b4e] text-[#121a2a]'
                        : 'bg-[#162238] text-[#edd6a3]'
                  }"
                >${isVisited ? ico('check', 'w-4 h-4') : idx + 1}</button>
                ${
                  adminMode
                    ? `<button
                        type="button"
                        data-action="toggle-visited"
                        data-spot-id="${escapeHtml(s.id)}"
                        title="${isVisited ? '點擊取消打卡' : '點擊標記已造訪'}"
                        class="text-[10px] font-extrabold px-1.5 py-0.5 rounded-md border transition ${
                          isVisited
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-red-50 hover:text-red-700 hover:border-red-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-emerald-50 hover:text-emerald-700'
                        }"
                      >${isVisited ? '取消' : '打卡'}</button>`
                    : ''
                }
              </div>

              <!-- Content -->
              <div class="flex-1 min-w-0">
                <div class="flex flex-wrap items-center justify-between gap-1.5">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="px-2 py-0.5 rounded-lg bg-[#162238] text-[#edd6a3] text-xs font-black font-mono">
                      ${entry.startLabel}–${entry.endLabel}
                    </span>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 ${getCategoryBadgeStyle(s.category, s)}">${getCategoryEmoji(s.category, s)}<span>${escapeHtml(s.category || '景點')}</span></span>
                    ${liveDist ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 ${liveDist.isClose ? 'bg-emerald-100 text-emerald-800 animate-pulse' : 'bg-sky-100 text-sky-800'}">${ico('radar', 'w-3 h-3')}<span>${escapeHtml(liveDist.shortText)}</span></span>` : ''}
                    ${isLocked ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-[#faf5e8] text-[#8c631c] font-bold inline-flex items-center gap-0.5">${ico('pin', 'w-2.5 h-2.5')}<span>鎖定</span></span>` : ''}
                    ${Number(s.estimatedCostJpy) > 0 ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 font-bold">${formatYen(s.estimatedCostJpy)}</span>` : ''}
                    ${s.bookingRef ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-mono font-bold">#${escapeHtml(s.bookingRef)}</span>` : ''}
                  </div>

                  <!-- Quick Reorder Steppers (Admin Only) -->
                  ${
                    adminMode
                      ? `<div class="flex items-center gap-1">
                          <button type="button" data-action="move-up" data-day-id="${escapeHtml(day.id)}" data-spot-id="${escapeHtml(s.id)}" ${idx === 0 ? 'disabled' : ''} title="往上移一站" class="btn-order-step">${ico('chevron-up', 'w-3.5 h-3.5')}</button>
                          <button type="button" data-action="move-down" data-day-id="${escapeHtml(day.id)}" data-spot-id="${escapeHtml(s.id)}" ${idx === tl.entries.length - 1 ? 'disabled' : ''} title="往下移一站" class="btn-order-step">${ico('chevron-down', 'w-3.5 h-3.5')}</button>
                        </div>`
                      : ''
                  }
                </div>

                <button type="button" data-action="open-spot-detail" data-spot-id="${escapeHtml(s.id)}" class="text-left block w-full mt-1.5 group">
                  <h4 class="text-[15px] font-black text-[#141c2b] group-hover:text-[#a87e34] transition leading-snug ${isVisited ? 'line-through text-slate-500' : ''}">
                    ${escapeHtml(s.title)}
                  </h4>
                </button>

                <p class="text-xs text-[#6e6e73] mt-1 leading-relaxed flex items-start gap-1.5">${ico('train', 'w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5')}<span>${escapeHtml(s.transitTip || s.address || '')}</span></p>
                ${
                  s.tips && s.tips[0]
                    ? `<div class="text-[11.5px] text-[#75541a] bg-[#faf5e8]/90 rounded-xl px-2.5 py-1.5 mt-1.5 font-medium leading-relaxed flex items-start gap-1.5">${ico('sparkles', 'w-3.5 h-3.5 text-[#b58937] shrink-0 mt-0.5')}<span>${escapeHtml(s.tips[0])}</span></div>`
                    : ''
                }
                ${
                  s.trivia
                    ? `<div class="text-[11px] text-indigo-950 bg-indigo-50/70 border border-indigo-200/60 rounded-xl px-2.5 py-1.5 mt-1.5 leading-relaxed flex items-start gap-1.5">${ico('lightbulb', 'w-3.5 h-3.5 text-indigo-600 shrink-0 mt-0.5')}<span><strong class="text-indigo-700 font-semibold">冷知識 · </strong>${escapeHtml(s.trivia)}</span></div>`
                    : ''
                }
                ${s.userMemo ? `<div class="text-[11px] text-slate-700 bg-slate-100/90 rounded-lg px-2.5 py-1 mt-1.5 flex items-start gap-1.5">${ico('sticky-note', 'w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5')}<span>${escapeHtml(s.userMemo)}</span></div>` : ''}
                ${conflictHtml}

                <!-- Unified Tactile Action Strip -->
                <div class="mt-2.5 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1.5">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <a href="${buildGoogleMapsSpotUrl(s)}" target="_blank" rel="noopener noreferrer" class="btn-chip btn-chip-indigo">${ico('navigation', 'w-3.5 h-3.5')}<span>導航</span></a>
                    <button type="button" data-action="open-taxi-card" data-spot-id="${escapeHtml(s.id)}" class="btn-chip btn-chip-gold">${ico('car', 'w-3.5 h-3.5')}<span>司機卡</span></button>
                    <button type="button" data-action="open-spot-detail" data-spot-id="${escapeHtml(s.id)}" class="btn-chip btn-chip-soft">${ico(adminMode ? 'edit' : 'book-open', 'w-3.5 h-3.5')}<span>${adminMode ? '編輯' : '詳細攻略'}</span></button>
                  </div>
                  ${
                    adminMode
                      ? `<div class="flex items-center gap-1.5">
                          <button type="button" data-action="open-day-picker" data-spot-id="${escapeHtml(s.id)}" class="btn-chip btn-chip-outline">${ico('calendar', 'w-3.5 h-3.5')}<span>換日</span></button>
                          <button type="button" data-action="unschedule-spot" data-spot-id="${escapeHtml(s.id)}" class="btn-chip btn-chip-outline hover:!bg-amber-50">${ico('undo', 'w-3.5 h-3.5')}<span>移回</span></button>
                        </div>`
                      : ''
                  }
                </div>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function render12DayOverview() {
    const container = document.getElementById('plannerOverviewView');
    if (!container) return;
    container.innerHTML = appState.days
      .map((day) => {
        const tl = computeDayTimeline(day);
        const spotsHtml =
          tl.entries.length === 0
            ? `<div class="text-xs text-slate-400 py-5 text-center border border-dashed border-slate-200 rounded-xl">尚未排入景點</div>`
            : tl.entries
                .map(
                  (e, i) => `
                  <div
                    draggable="${isAdmin() ? 'true' : 'false'}"
                    data-drag-type="overview-spot"
                    data-spot-id="${escapeHtml(e.spot.id)}"
                    data-day-id="${escapeHtml(day.id)}"
                    data-index="${i}"
                    class="${isAdmin() ? 'draggable-card' : ''} ${getSpotCategoryCardClass(e.spot)} overview-spot-item flex items-center gap-2 p-2.5 rounded-xl border border-slate-200/80 text-xs hover:border-[#c59b4e]/60 transition"
                  >
                    ${isAdmin() ? `<div class="drag-handle drag-handle-sm" title="按住拖曳至其他日期卡片">${ico('grip', 'w-3.5 h-3.5')}</div>` : ''}
                    <span class="w-5 h-5 rounded-full bg-[#162238] text-[#edd6a3] font-black text-[10px] flex items-center justify-center shrink-0">${i + 1}</span>
                    <button type="button" data-action="open-spot-detail" data-spot-id="${escapeHtml(e.spot.id)}" class="min-w-0 flex-1 text-left">
                      <div class="font-mono text-[10px] font-extrabold text-[#a87e34]">${e.startLabel}–${e.endLabel}</div>
                      <div class="font-extrabold text-[#141c2b] leading-snug break-words">${escapeHtml(e.spot.title)}</div>
                    </button>
                    ${isAdmin() ? `<button type="button" data-action="open-day-picker" data-spot-id="${escapeHtml(e.spot.id)}" class="btn-chip btn-chip-outline !min-h-[26px] !px-2 !text-[10px]">${ico('calendar', 'w-3 h-3')}<span>換日</span></button>` : ''}
                  </div>
                `
                )
                .join('');

        return `
          <div data-overview-day-drop="${escapeHtml(day.id)}" class="washi-card overflow-hidden flex flex-col">
            <div class="bg-[#162238] text-white px-4 py-3 flex items-center justify-between border-b border-[#c59b4e]/35">
              <div>
                <div class="flex items-center gap-2">
                  <span class="px-1.5 py-0.5 rounded bg-[#c59b4e] text-[#121a2a] text-[11px] font-black">D${day.dayNum}</span>
                  <span class="text-sm font-extrabold">${escapeHtml(day.shortDate)} ${escapeHtml(day.subLabel)}</span>
                </div>
                <div class="text-[11px] text-slate-300 mt-0.5">${day.startTime}–${tl.finishLabel} · ${day.spots.length} 站 ${tl.isOvertime ? '· ⚠️ 超時' : ''}</div>
              </div>
              <button type="button" data-action="open-single-day" data-day-id="${escapeHtml(day.id)}" class="btn-glass-gold px-2.5 py-1.5 rounded-xl text-[11px]"><span>${isAdmin() ? '編輯' : '查看'}</span>${ico('arrow-right', 'w-3 h-3')}</button>
            </div>
            <div class="p-3 space-y-2 flex-1">${spotsHtml}</div>
          </div>
        `;
      })
      .join('');
  }

  // =========================================================================
  // Tab 2: Inbox
  // =========================================================================
  function renderInbox() {
    const grid = document.getElementById('inboxGrid');
    if (!grid) return;
    const q = appState.ui.searchQuery.trim().toLowerCase();

    const filtered = appState.items.filter((item) => {
      if (appState.ui.statusFilter !== 'all' && item.status !== appState.ui.statusFilter) return false;
      if (appState.ui.cityFilter !== 'all' && item.city !== appState.ui.cityFilter) return false;
      if (q) {
        const hay = [item.title, item.city, item.area, item.address, item.note, item.transitTip, ...(item.tips || [])]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      grid.innerHTML = `
        <div class="col-span-full washi-card p-10 text-center space-y-2">
          <div class="text-3xl">❄️</div>
          <div class="text-sm font-extrabold text-[#141c2b]">這個篩選條件目前沒有小卡</div>
          <p class="text-xs text-slate-500">可以在上方貼上 IG Reels 連結或輸入景點筆記，立即讓 AI 拆出攻略！</p>
        </div>
      `;
      return;
    }

    grid.innerHTML = filtered
      .map((item) => {
        const isPending = item.status === 'pending';
        const isScheduled = item.status === 'scheduled';
        const scheduledDay = isScheduled ? appState.days.find((d) => d.id === item.scheduledDayId) : null;

        return `
          <article class="washi-card ${isPending ? 'pending-card' : getSpotCategoryCardClass(item)} p-4 flex flex-col justify-between gap-3">
            <div class="space-y-2.5">
              <div class="flex items-start justify-between gap-2">
                <div class="flex flex-wrap items-center gap-1.5">
                  ${
                    isPending
                      ? `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-900">⏳ 待辨認</span>`
                      : isScheduled && scheduledDay
                        ? `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">✓ 已排入 D${scheduledDay.dayNum}</span>`
                        : `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-[#fbf4e4] text-[#946c22]">★ 想去靈感</span>`
                  }
                  <span class="px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 ${getCategoryBadgeStyle(item.category, item)}">${getCategoryEmoji(item.category, item)}<span>${escapeHtml(item.category)}</span></span>
                  <span class="text-[10px] font-bold text-slate-500">${escapeHtml(item.bestTime)} · ${item.duration}h</span>
                </div>
                <button type="button" data-action="delete-spot" data-spot-id="${escapeHtml(item.id)}" title="刪除此靈感卡" class="w-7 h-7 rounded-full text-slate-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center transition">${ico('trash', 'w-3.5 h-3.5')}</button>
              </div>

              <div>
                <div class="text-[11px] font-extrabold text-[#a87e34]">📍 ${escapeHtml(item.area || item.city)}</div>
                <button type="button" data-action="open-spot-detail" data-spot-id="${escapeHtml(item.id)}" class="text-left block w-full">
                  <h3 class="text-base font-black text-[#141c2b] hover:text-[#a87e34] leading-snug mt-0.5">${escapeHtml(item.title)}</h3>
                </button>
                <p class="text-xs text-slate-600 mt-1 leading-relaxed">${escapeHtml(item.note)}</p>
              </div>

              ${isPending && item.errorMessage ? `<div class="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900 font-semibold">🛡️ ${escapeHtml(item.errorMessage)}</div>` : ''}

              <div class="rounded-xl bg-[#f7f6f1] border border-slate-200/70 p-2.5 space-y-1 text-xs text-slate-700">
                <div><strong>🚇 交通：</strong>${escapeHtml(item.transitTip || '-')}</div>
                <div><strong>🕒 營業：</strong>${escapeHtml(item.openHours || '-')}</div>
              </div>

              ${
                (item.tips || []).length > 0
                  ? `<div class="text-[11.5px] text-[#75541a] bg-[#fbf4e4]/70 rounded-xl px-3 py-2 leading-relaxed">✦ ${escapeHtml(item.tips[0])}</div>`
                  : ''
              }
              ${
                item.trivia
                  ? `<div class="text-[11px] text-indigo-950 bg-indigo-50/75 border border-indigo-200/70 rounded-xl px-3 py-2 leading-relaxed"><strong class="text-indigo-700">💡 冷知識＆小故事：</strong>${escapeHtml(item.trivia)}</div>`
                  : ''
              }
            </div>

            <div class="pt-2.5 border-t border-slate-100 space-y-2">
              ${
                isPending
                  ? `<button type="button" data-action="analyze-pending" data-spot-id="${escapeHtml(item.id)}" class="w-full btn-gold py-2.5 rounded-xl text-xs">${ico('zap', 'w-3.5 h-3.5')}<span>立即呼叫 Gemini 解析攻略</span></button>`
                  : `
                    <div class="grid grid-cols-3 gap-1.5">
                      <button type="button" data-action="open-day-picker" data-spot-id="${escapeHtml(item.id)}" class="btn-indigo py-2 rounded-xl text-xs">${ico(isScheduled ? 'calendar' : 'plus', 'w-3.5 h-3.5')}<span>${isScheduled ? '換日期' : '排入'}</span></button>
                      <button type="button" data-action="open-guide" data-spot-id="${escapeHtml(item.id)}" class="btn-gold py-2 rounded-xl text-xs">${ico('sparkles', 'w-3.5 h-3.5')}<span>導遊推薦</span></button>
                      <button type="button" data-action="open-spot-detail" data-spot-id="${escapeHtml(item.id)}" class="btn-soft py-2 rounded-xl text-xs">${ico('navigation', 'w-3.5 h-3.5')}<span>詳情</span></button>
                    </div>
                  `
              }
              <div class="flex items-center justify-between text-[10.5px] text-slate-400">
                <span>${escapeHtml(item.source || 'JP Travel')}</span>
                ${item.reelUrl ? `<a href="${escapeHtml(item.reelUrl)}" target="_blank" rel="noopener noreferrer" class="text-[#a87e34] font-bold hover:underline">原始 Reels ↗</a>` : ''}
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  // =========================================================================
  // Leaflet + ArcGIS Map
  // =========================================================================
  function ensureMapInitialized() {
    if (leafletMap || typeof L === 'undefined') return;
    const mapEl = document.getElementById('dayMap');
    if (!mapEl) return;

    leafletMap = L.map('dayMap', { zoomControl: true, scrollWheelZoom: true }).setView([35.6812, 139.7671], 12);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Tiles &copy; Esri',
      maxZoom: 18
    }).addTo(leafletMap);
    mapLayerGroup = L.layerGroup().addTo(leafletMap);
  }

  function renderDayMap() {
    if (!leafletMap || !mapLayerGroup) return;
    mapLayerGroup.clearLayers();
    mapMarkersById = {};

    const day = appState.days.find((d) => d.id === appState.ui.activeDayId) || appState.days[0];
    if (!day) return;

    const tl = computeDayTimeline(day);
    const distEl = document.getElementById('mapTotalDistance');
    if (distEl) distEl.textContent = tl.entries.length > 1 ? `城內移動約 ${tl.totalKm.toFixed(1)} km` : `${day.city} 據點`;

    if (tl.entries.length === 0) {
      leafletMap.setView([day.lat, day.lng], 12);
      L.circleMarker([day.lat, day.lng], {
        radius: 9,
        color: '#162238',
        fillColor: '#c59b4e',
        fillOpacity: 0.9,
        weight: 2
      })
        .bindPopup(`<strong>${escapeHtml(day.label)}</strong><br/>當日城市據點`)
        .addTo(mapLayerGroup);
      return;
    }

    const latLngs = [];
    tl.entries.forEach((entry, idx) => {
      const s = entry.spot;
      const lat = Number(s.lat);
      const lng = Number(s.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      latLngs.push([lat, lng]);
      const pinClass = s.visited ? 'is-visited' : s.customStartTime ? 'is-custom' : '';
      const icon = L.divIcon({
        className: 'custom-div-icon',
        html: `<div class="luxury-map-pin ${pinClass}">${s.visited ? '✓' : idx + 1}</div>`,
        iconSize: [34, 34],
        iconAnchor: [17, 17],
        popupAnchor: [0, -16]
      });

      const marker = L.marker([lat, lng], { icon }).bindPopup(`
        <div style="min-width:210px;font-family:'Noto Sans TC',sans-serif;">
          <div style="font-size:11px;font-weight:800;color:#a87e34;">第 ${idx + 1} 站 · ${entry.startLabel}–${entry.endLabel}</div>
          <div style="font-size:14px;font-weight:900;color:#141c2b;margin:2px 0;">${escapeHtml(s.title)}</div>
          <div style="font-size:11px;color:#475569;margin-bottom:6px;">${escapeHtml(s.transitTip || s.address || '')}</div>
          <a href="${buildGoogleMapsSpotUrl(s)}" target="_blank" rel="noopener" style="display:inline-block;background:#162238;color:#edd6a3;padding:4px 10px;border-radius:8px;font-size:11px;font-weight:800;text-decoration:none;">🗺️ 開啟 Google Maps 導航 ↗</a>
        </div>
      `);
      marker.addTo(mapLayerGroup);
      mapMarkersById[s.id] = marker;
    });

    if (latLngs.length >= 2) {
      L.polyline(latLngs, { color: '#162238', weight: 3.5, opacity: 0.85, dashArray: '8, 8' }).addTo(mapLayerGroup);
      L.polyline(latLngs, { color: '#c59b4e', weight: 2, opacity: 0.95, dashArray: '8, 8', dashOffset: '4' }).addTo(mapLayerGroup);
    }

    // Render Live User GPS Pulsing Blue Dot on Map if active
    const gps = window.TravelCopilot?.getGpsState?.();
    if (gps?.active && Number.isFinite(gps.lat) && Number.isFinite(gps.lng)) {
      const gpsIcon = L.divIcon({
        className: 'custom-gps-icon',
        html: `<div class="gps-user-dot"></div>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9]
      });
      L.marker([gps.lat, gps.lng], { icon: gpsIcon, zIndexOffset: 900 })
        .bindPopup(`<strong>📡 您目前的位置</strong><br/>${gps.simulated ? '模擬日本體驗座標' : '即時 GPS 定位中'}`)
        .addTo(mapLayerGroup);
    }

    if (latLngs.length === 1) leafletMap.setView(latLngs[0], 14);
    else if (latLngs.length > 1) leafletMap.fitBounds(L.latLngBounds(latLngs), { padding: [34, 34], maxZoom: 15 });
  }

  // =========================================================================
  // Tab 3: AI Mobile Assistant & Tour Guide Suite
  // =========================================================================
  function renderGuideAll() {
    renderConciergeChat();
    renderWeatherPanel();
    renderMoneyPanel();
    renderPhrasesPanel();
    renderDealsPanel();
    renderVaultAndChecklist();
    window.TravelCopilot?.renderStampPassport();
    renderSurvivalPanel();
  }

  function renderDealsPanel() {
    const coupons = window.GUIDE_DATA?.coupons || [];
    const localDeals = window.GUIDE_DATA?.localDeals || [];
    const cats = ['全部', ...new Set(coupons.map((c) => c.category))];

    const pillsEl = document.getElementById('dealsCategoryPills');
    if (pillsEl) {
      pillsEl.innerHTML = cats
        .map(
          (c) => `
            <button type="button" data-deals-cat="${escapeHtml(c)}" class="px-3 py-1.5 rounded-xl text-xs font-extrabold shrink-0 transition ${
              appState.ui.dealsCategory === c ? 'bg-[#162238] text-[#edd6a3] shadow-sm' : 'bg-[#f4f3ee] text-slate-700 hover:bg-[#fbf4e4]'
            }">${escapeHtml(c)}</button>
          `
        )
        .join('');
    }

    const colorAccentMap = {
      amber: 'border-l-4 border-l-amber-500',
      rose: 'border-l-4 border-l-rose-500',
      sky: 'border-l-4 border-l-sky-500',
      emerald: 'border-l-4 border-l-emerald-500',
      violet: 'border-l-4 border-l-violet-600',
      indigo: 'border-l-4 border-l-indigo-600'
    };

    const grid = document.getElementById('couponsGrid');
    if (grid) {
      const filtered = coupons.filter((c) => appState.ui.dealsCategory === '全部' || c.category === appState.ui.dealsCategory);
      grid.innerHTML = filtered
        .map(
          (c) => `
            <div class="washi-card ${colorAccentMap[c.color] || ''} p-4 flex flex-col justify-between gap-3">
              <div class="space-y-2">
                <div class="flex flex-wrap items-center justify-between gap-1.5">
                  <span class="px-2 py-0.5 rounded-full bg-[#162238] text-[#edd6a3] text-[10px] font-black">${escapeHtml(c.category)}</span>
                  <span class="px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10.5px] font-black">${escapeHtml(c.badge)}</span>
                </div>
                <div class="text-sm font-black text-[#141c2b] leading-snug">${escapeHtml(c.store)}</div>
                ${
                  c.validity
                    ? `<div class="text-[10.5px] font-extrabold text-emerald-800 bg-emerald-50 border border-emerald-200/80 rounded-lg px-2 py-1">✅ ${escapeHtml(c.validity)}</div>`
                    : ''
                }
                <div class="p-2.5 rounded-xl bg-[#f7f6f1] border border-slate-200/70 space-y-1 text-[11.5px] text-slate-700">
                  <div><strong>💰 優惠門檻：</strong>${escapeHtml(c.threshold)}</div>
                  <div><strong>📍 沿途分店：</strong>${escapeHtml(c.cities)}</div>
                </div>
                <div class="text-[11px] text-[#75541a] bg-[#fbf4e4]/80 rounded-xl px-2.5 py-1.5 leading-relaxed">${escapeHtml(c.tip)}</div>
              </div>
              <div class="space-y-1.5 pt-1">
                <div class="grid grid-cols-2 gap-1.5">
                  <a href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer" class="btn-gold py-2 px-2 rounded-xl text-[11.5px]">${ico('external-link', 'w-3.5 h-3.5')}<span>${escapeHtml(c.btnLabel || '開啟掃碼優惠券')}</span></a>
                  <button type="button" data-coupon-jp="${escapeHtml(c.jpAsk)}" data-coupon-store="${escapeHtml(c.store)}" class="btn-indigo py-2 px-2 rounded-xl text-[11.5px]">${ico('maximize', 'w-3.5 h-3.5')}<span>給店員看日語</span></button>
                </div>
                ${
                  c.backupUrl
                    ? `<a href="${escapeHtml(c.backupUrl)}" target="_blank" rel="noopener noreferrer" class="w-full btn-soft py-1.5 px-2.5 rounded-xl text-[11px]">${ico('external-link', 'w-3 h-3')}<span>${escapeHtml(c.backupLabel || '備用已驗證優惠頁 ↗')}</span></a>`
                    : ''
                }
              </div>
            </div>
          `
        )
        .join('');
    }

    const dealsGrid = document.getElementById('localDealsGrid');
    if (dealsGrid) {
      dealsGrid.innerHTML = localDeals
        .map(
          (d) => `
            <div class="p-3.5 rounded-2xl bg-[#f7f6f1] border border-slate-200/80 space-y-1.5 text-xs">
              <div class="flex items-center gap-2">
                <span class="text-lg">${d.icon}</span>
                <span class="px-2 py-0.5 rounded-full bg-[#fbf4e4] text-[#8a621c] border border-[#c59b4e]/40 text-[10px] font-black">${escapeHtml(d.tag)}</span>
              </div>
              <div class="font-black text-[#141c2b] text-sm">${escapeHtml(d.title)}</div>
              <p class="text-slate-600 leading-relaxed">${escapeHtml(d.desc)}</p>
            </div>
          `
        )
        .join('');
    }
  }

  function renderConciergeChat() {
    const activeDay = appState.days.find((d) => d.id === appState.ui.activeDayId) || appState.days[0];
    const ctxEl = document.getElementById('conciergeContextLabel');
    if (ctxEl && activeDay) {
      ctxEl.textContent = `目前聚焦：D${activeDay.dayNum} ${activeDay.shortDate} ${activeDay.subLabel}（已排 ${activeDay.spots.length} 站）· 隨時可問任何旅遊問題`;
    }

    const chipsEl = document.getElementById('conciergeQuickChips');
    if (chipsEl && chipsEl.childElementCount === 0) {
      chipsEl.innerHTML = (window.GUIDE_DATA?.quickPrompts || [])
        .map(
          (p, i) => `
            <button type="button" data-quick-prompt="${i}" class="px-3 py-1.5 rounded-full bg-white border border-slate-200 hover:border-[#c59b4e] text-xs font-extrabold text-[#162238] shrink-0 shadow-sm">
              ${escapeHtml(p.label)}
            </button>
          `
        )
        .join('');
    }

    const msgEl = document.getElementById('conciergeMessages');
    if (!msgEl) return;

    if (appState.chatHistory.length === 0) {
      msgEl.innerHTML = `
        <div class="chat-bubble-ai p-3.5 text-xs sm:text-sm leading-relaxed max-w-[92%] shadow-sm">
          <div class="text-[10px] font-black text-[#a87e34] mb-1">🧭 JP Travel AI 隨身導遊</div>
          嗨！我已經讀完您的 12 天冬日日本行程了。點上方「<strong>⚡ 一鍵問導遊</strong>」立刻幫您健檢今天的路線、推薦在地晚餐、查大雪室內備案或怎麼搭車最順！
        </div>
      `;
      return;
    }

    msgEl.innerHTML = appState.chatHistory
      .map((m) =>
        m.role === 'user'
          ? `<div class="flex justify-end"><div class="chat-bubble-user px-3.5 py-2.5 text-xs sm:text-sm max-w-[85%] leading-relaxed shadow-sm">${escapeHtml(m.text)}</div></div>`
          : `<div class="flex justify-start"><div class="chat-bubble-ai px-3.5 py-3 text-xs sm:text-sm max-w-[92%] leading-relaxed shadow-sm"><div class="flex items-center justify-between gap-2 text-[10px] font-black text-[#a87e34] mb-1"><span>🧭 私人導遊回覆</span>${m.modelUsed ? `<span class="text-slate-400 font-normal">${escapeHtml(m.modelUsed)}</span>` : ''}</div><div>${formatMarkdownLite(m.text)}</div></div></div>`
      )
      .join('');
    msgEl.scrollTop = msgEl.scrollHeight;
  }

  async function sendConciergeQuestion(questionText) {
    const q = String(questionText || '').trim();
    if (!q) return;

    const btn = document.getElementById('btnSendConcierge');
    const input = document.getElementById('conciergeInput');
    appState.chatHistory.push({ role: 'user', text: q });
    if (input) input.value = '';
    renderConciergeChat();

    const msgEl = document.getElementById('conciergeMessages');
    const typingEl = document.createElement('div');
    typingEl.className = 'chat-bubble-ai px-3.5 py-2.5 text-xs text-slate-500 max-w-[75%]';
    typingEl.textContent = '🧭 導遊正在翻閱地圖與最新攻略中...';
    msgEl?.appendChild(typingEl);
    if (msgEl) msgEl.scrollTop = msgEl.scrollHeight;

    if (btn) btn.disabled = true;
    try {
      const res = await fetch('/api/concierge/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          activeDayId: appState.ui.activeDayId,
          history: appState.chatHistory.slice(-8)
        })
      });
      const data = await res.json();
      typingEl.remove();
      if (data.ok && data.reply) {
        appState.chatHistory.push({ role: 'assistant', text: data.reply, modelUsed: data.modelUsed });
      } else {
        appState.chatHistory.push({ role: 'assistant', text: data.error || '導遊目前暫時忙碌，請稍後再試一次！' });
      }
      renderConciergeChat();
    } catch (err) {
      typingEl.remove();
      appState.chatHistory.push({ role: 'assistant', text: `連線失敗：${err.message}` });
      renderConciergeChat();
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function fetchLiveWeather() {
    try {
      const res = await fetch('/api/weather');
      const data = await res.json();
      if (data.ok && Array.isArray(data.cities)) {
        appState.weatherCities = data.cities;
        const activeDay = appState.days.find((d) => d.id === appState.ui.activeDayId) || appState.days[0];
        renderActiveDayWeatherPill(activeDay);
        renderWeatherPanel();
      }
    } catch {
      renderWeatherPanel();
    }
  }

  function renderWeatherPanel() {
    const grid = document.getElementById('weatherCitiesGrid');
    if (!grid) return;
    const profiles = window.GUIDE_DATA?.cityProfiles || {};

    grid.innerHTML = Object.entries(profiles)
      .map(([city, info]) => {
        const live = appState.weatherCities.find((w) => w.city === city);
        const dailyHtml =
          live?.daily && live.daily.length > 0
            ? `<div class="grid grid-cols-3 gap-1.5 pt-2">${live.daily
                .map(
                  (d) => `
                  <div class="rounded-xl bg-[#f5f4ef] p-2 text-center text-[11px]">
                    <div class="text-slate-500 font-bold">${escapeHtml(d.date.slice(5))}</div>
                    <div class="text-base my-0.5">${d.icon}</div>
                    <div class="font-black text-[#141c2b]">${Math.round(d.min)}°/${Math.round(d.max)}°</div>
                    <div class="text-[10px] text-sky-700">💧${d.precip}%</div>
                  </div>
                `
                )
                .join('')}</div>`
            : '';

        return `
          <div class="washi-card p-4 space-y-2.5">
            <div class="flex items-start justify-between gap-2">
              <div>
                <div class="flex items-center gap-1.5">
                  <span class="text-xl">${info.emoji}</span>
                  <h4 class="text-base font-black text-[#162238]">${escapeHtml(city)}</h4>
                </div>
                <div class="text-[11px] font-bold text-[#a87e34] mt-0.5">12 月均溫 ${escapeHtml(info.winterTemp)} · 🌇 日落 ${escapeHtml(info.sunset)}</div>
              </div>
              <div class="text-right">
                ${
                  live?.live && Number.isFinite(Number(live.currentTemp))
                    ? `<div class="text-xl font-black text-[#162238]">${live.icon} ${Math.round(live.currentTemp)}°C</div><div class="text-[10px] text-slate-500">體感 ${Math.round(live.apparentTemp ?? live.currentTemp)}°C · ${escapeHtml(live.condition)}</div>`
                    : `<span class="px-2 py-1 rounded-lg bg-slate-100 text-[10px] font-bold text-slate-600">積雪風險：${escapeHtml(info.snowRisk)}</span>`
                }
              </div>
            </div>
            ${dailyHtml}
            <div class="text-xs text-slate-700 bg-[#fbf4e4]/65 rounded-xl p-2.5 leading-relaxed">
              <strong>🧥 穿搭建議：</strong>${escapeHtml(info.outfit)}
            </div>
            <div class="text-[11.5px] text-slate-600 leading-relaxed">
              <strong>💡 季節提醒：</strong>${escapeHtml(info.yearEndTip)}
            </div>
          </div>
        `;
      })
      .join('');
  }

  async function fetchLiveExchangeRate() {
    try {
      const res = await fetch('/api/exchange-rate');
      const data = await res.json();
      if (data.ok && Number.isFinite(Number(data.rate))) {
        appState.tripMeta.currencyRate = Number(data.rate);
        const rateInput = document.getElementById('currencyRateInput');
        if (rateInput) rateInput.value = String(data.rate);
        const srcEl = document.getElementById('exchangeRateSource');
        if (srcEl) srcEl.textContent = `${data.source} · 1 日圓 ≈ ${data.rate} 台幣`;
        updateCurrencyCalcFromJpy();
        renderMoneyPanel();
      }
    } catch {
      const srcEl = document.getElementById('exchangeRateSource');
      if (srcEl) srcEl.textContent = '參考匯率 · 1 JPY = 0.215 TWD（可自行修改）';
    }
  }

  function updateCurrencyCalcFromJpy() {
    const rate = Number(document.getElementById('currencyRateInput')?.value) || Number(appState.tripMeta?.currencyRate) || 0.215;
    const jpy = Number(document.getElementById('calcJpyInput')?.value) || 0;
    const twdInput = document.getElementById('calcTwdInput');
    if (twdInput) twdInput.value = String(Math.round(jpy * rate));
    renderTaxFreeSummary(jpy, rate);
  }

  function updateCurrencyCalcFromTwd() {
    const rate = Number(document.getElementById('currencyRateInput')?.value) || Number(appState.tripMeta?.currencyRate) || 0.215;
    const twd = Number(document.getElementById('calcTwdInput')?.value) || 0;
    const jpy = rate > 0 ? Math.round(twd / rate) : 0;
    const jpyInput = document.getElementById('calcJpyInput');
    if (jpyInput) jpyInput.value = String(jpy);
    renderTaxFreeSummary(jpy, rate);
  }

  function renderTaxFreeSummary(jpy, rate) {
    const box = document.getElementById('taxFreeSummaryBox');
    if (!box) return;
    const eligible = jpy >= 5500;
    const taxFree10 = Math.round(jpy / 1.1);
    const saved10 = jpy - taxFree10;
    const taxFree8 = Math.round(jpy / 1.08);
    const saved8 = jpy - taxFree8;
    box.innerHTML = `
      <div class="flex items-center justify-between">
        <span class="font-extrabold text-[#edd6a3]">🛍️ 日本退稅試算（免稅門檻 ¥5,500 含稅）</span>
        <span class="px-2 py-0.5 rounded-full text-[10px] font-black ${eligible ? 'bg-emerald-500/25 text-emerald-300' : 'bg-white/10 text-slate-300'}">${eligible ? '✓ 已達免稅門檻' : `還差 ${formatYen(5500 - jpy)}`}</span>
      </div>
      <div class="grid grid-cols-2 gap-2 pt-1">
        <div class="bg-white/10 rounded-xl p-2">
          <div class="text-[10px] text-slate-300">一般商品免稅（10%）</div>
          <div class="font-black text-sm text-white">${formatYen(taxFree10)} <span class="text-[11px] font-normal text-[#edd6a3]">≈ NT$${Math.round(taxFree10 * rate)}</span></div>
          <div class="text-[10px] text-emerald-300">現省 ${formatYen(saved10)}（NT$${Math.round(saved10 * rate)}）</div>
        </div>
        <div class="bg-white/10 rounded-xl p-2">
          <div class="text-[10px] text-slate-300">食品／外帶免稅（8%）</div>
          <div class="font-black text-sm text-white">${formatYen(taxFree8)} <span class="text-[11px] font-normal text-[#edd6a3]">≈ NT$${Math.round(taxFree8 * rate)}</span></div>
          <div class="text-[10px] text-emerald-300">現省 ${formatYen(saved8)}（NT$${Math.round(saved8 * rate)}）</div>
        </div>
      </div>
    `;
  }

  function renderMoneyPanel() {
    const daySelect = document.getElementById('expenseDaySelect');
    if (daySelect && daySelect.options.length === 0) {
      daySelect.innerHTML = appState.days
        .map((d) => `<option value="${escapeHtml(d.id)}">D${d.dayNum} ${escapeHtml(d.shortDate)}</option>`)
        .join('');
    }
    const spotCostTotal = appState.days.reduce(
      (acc, d) => acc + d.spots.reduce((sAcc, s) => sAcc + (Number(s.estimatedCostJpy) || 0), 0),
      0
    );
    const manualTotal = (appState.expenses || []).reduce((acc, e) => acc + (Number(e.amountJpy) || 0), 0);
    const grandTotal = spotCostTotal + manualTotal;

    const badge = document.getElementById('budgetTotalBadge');
    if (badge) {
      badge.innerHTML = `
        <div class="text-lg font-black text-[#162238]">${formatYen(grandTotal)}</div>
        <div class="text-xs font-bold text-[#a87e34]">約 ${formatTwd(grandTotal)}</div>
      `;
    }

    const listEl = document.getElementById('expenseList');
    if (!listEl) return;
    const rows = [
      ...(appState.expenses || []).map((ex) => ({ ...ex, isManual: true })),
      ...appState.days.flatMap((d) =>
        d.spots
          .filter((s) => Number(s.estimatedCostJpy) > 0)
          .map((s) => ({
            id: s.id,
            dayId: d.id,
            title: `${s.title}（行程預估）`,
            category: s.category || '景點',
            amountJpy: Number(s.estimatedCostJpy),
            isManual: false
          }))
      )
    ];

    if (rows.length === 0) {
      listEl.innerHTML = `<div class="text-center py-6 text-xs text-slate-400">尚無記帳紀錄，可在上方新增花費，或在景點編輯頁填寫預估日圓。</div>`;
      return;
    }

    listEl.innerHTML = rows
      .map((r) => {
        const d = appState.days.find((day) => day.id === r.dayId);
        return `
          <div class="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#f7f6f1] border border-slate-200/70 text-xs">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="px-1.5 py-0.5 rounded bg-[#162238] text-[#edd6a3] text-[10px] font-bold shrink-0">${d ? `D${d.dayNum}` : '全趟'}</span>
                <span class="px-1.5 py-0.5 rounded bg-white text-slate-600 text-[10px] font-bold border border-slate-200 shrink-0">${escapeHtml(r.category)}</span>
                <span class="font-extrabold text-[#141c2b] leading-snug break-words">${escapeHtml(r.title)}</span>
              </div>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <div class="text-right">
                <div class="font-black text-[#141c2b]">${formatYen(r.amountJpy)}</div>
                <div class="text-[10px] text-slate-500">${formatTwd(r.amountJpy)}</div>
              </div>
              ${r.isManual && isAdmin() ? `<button type="button" data-action="delete-expense" data-expense-id="${escapeHtml(r.id)}" class="w-6 h-6 rounded-full text-slate-400 hover:text-red-600 hover:bg-red-50 font-bold">×</button>` : ''}
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderPhrasesPanel() {
    const phrases = window.GUIDE_DATA?.phrases || [];
    const cats = ['全部', ...Array.from(new Set(phrases.map((p) => p.category)))];
    const pillBox = document.getElementById('phraseCategoryPills');
    if (pillBox) {
      pillBox.innerHTML = cats
        .map(
          (c) => `
            <button type="button" data-phrase-cat="${escapeHtml(c)}" class="px-3 py-1.5 rounded-xl text-xs font-extrabold shrink-0 ${
              appState.ui.phraseCategory === c ? 'bg-[#162238] text-[#edd6a3]' : 'bg-[#f4f3ee] text-slate-600'
            }">${escapeHtml(c)}</button>
          `
        )
        .join('');
    }

    const grid = document.getElementById('phraseCardsGrid');
    if (!grid) return;
    const filtered = phrases.filter((p) => appState.ui.phraseCategory === '全部' || p.category === appState.ui.phraseCategory);

    grid.innerHTML = filtered
      .map(
        (p, idx) => `
          <div class="washi-card p-4 flex flex-col justify-between gap-3">
            <div class="space-y-1.5">
              <span class="inline-block px-2 py-0.5 rounded-full bg-[#fbf4e4] text-[#a87e34] text-[10px] font-black">${escapeHtml(p.category)}</span>
              <div class="text-sm font-black text-[#141c2b]">${escapeHtml(p.zh)}</div>
              <div class="text-base font-extrabold text-[#162238] bg-[#f6f5f0] p-2.5 rounded-xl border border-slate-200/70">${escapeHtml(p.jp)}</div>
              <div class="text-[11px] font-mono text-slate-500">${escapeHtml(p.romaji)}</div>
              <div class="text-[11px] text-slate-500">💡 ${escapeHtml(p.hint)}</div>
            </div>
            <div class="grid grid-cols-2 gap-2 pt-1">
              <button type="button" data-speak-jp="${escapeHtml(p.jp)}" class="btn-gold py-2 rounded-xl text-xs">${ico('volume', 'w-3.5 h-3.5')}<span>日語發音</span></button>
              <button type="button" data-show-phrase-idx="${idx}" data-phrase-jp="${escapeHtml(p.jp)}" data-phrase-zh="${escapeHtml(p.zh)}" class="btn-indigo py-2 rounded-xl text-xs">${ico('maximize', 'w-3.5 h-3.5')}<span>放大顯示</span></button>
            </div>
          </div>
        `
      )
      .join('');
  }

  function renderVaultAndChecklist() {
    const vaultEl = document.getElementById('vaultDisplayArea');
    if (vaultEl) {
      const flights = appState.tripMeta?.flights || [];
      const hotels = appState.tripMeta?.hotels || [];
      const passes = appState.tripMeta?.passes || [];

      vaultEl.innerHTML = `
        <div class="space-y-2">
          <div class="text-xs font-black text-[#a87e34]">✈️ 來回航班</div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            ${flights
              .map(
                (f) => `
                <div class="p-3 rounded-2xl bg-[#f7f6f1] border border-slate-200/80 text-xs space-y-1">
                  <div class="flex items-center justify-between"><span class="px-2 py-0.5 rounded-full bg-[#162238] text-[#edd6a3] font-bold">${escapeHtml(f.direction)}</span><span class="font-mono font-bold text-slate-500">${escapeHtml(f.date)}</span></div>
                  <div class="font-black text-sm text-[#141c2b]">${escapeHtml(f.route)}</div>
                  <div class="font-bold text-[#a87e34]">${escapeHtml(f.code)} · ${escapeHtml(f.time)}</div>
                  ${f.note ? `<div class="text-[11px] text-slate-500">${escapeHtml(f.note)}</div>` : ''}
                </div>
              `
              )
              .join('')}
          </div>
        </div>

        <div class="space-y-2.5">
          <div class="flex items-center justify-between">
            <div class="text-xs font-black text-[#a87e34]">🏨 住宿飯店訂單總表（共 ${hotels.length} 筆）</div>
          </div>
          <div class="space-y-2.5">
            ${
              hotels.length > 0
                ? hotels
                    .map(
                      (h) => `
                <div class="p-3.5 rounded-2xl bg-white border border-slate-200/90 text-xs space-y-2 shadow-sm">
                  <div class="flex flex-wrap items-start justify-between gap-2">
                    <div class="min-w-0 flex-1 space-y-1">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="px-2 py-0.5 rounded-full bg-[#162238] text-[#edd6a3] font-black">${escapeHtml(h.city || '日本')}</span>
                        <span class="px-2 py-0.5 rounded-full bg-[#fbf4e4] text-[#9a7228] font-black">${escapeHtml(formatHotelDatesLabel(h.checkInDate, h.checkOutDate, h.dates))}</span>
                        ${h.platform ? `<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-bold text-[10px]">${escapeHtml(h.platform)}</span>` : ''}
                      </div>
                      <div class="font-black text-sm text-[#141c2b] leading-snug">${escapeHtml(h.name)}</div>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                      <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${h.name} ${h.address || ''}`)}" target="_blank" rel="noopener" class="btn-indigo px-2.5 py-1.5 rounded-xl text-[11px]">${ico('map-pin', 'w-3.5 h-3.5')}<span>地圖</span></a>
                      <button type="button" data-hotel-taxi-name="${escapeHtml(h.name)}" data-hotel-taxi-addr="${escapeHtml(h.address || h.name)}" class="btn-gold px-2.5 py-1.5 rounded-xl text-[11px]">${ico('car', 'w-3.5 h-3.5')}<span>司機卡</span></button>
                    </div>
                  </div>

                  <div class="p-2.5 rounded-xl bg-[#f7f6f1] border border-slate-200/70 space-y-1 text-[11.5px] text-slate-700">
                    ${h.roomType ? `<div><strong>🛏️ 房型：</strong>${escapeHtml(h.roomType)}</div>` : ''}
                    <div><strong>📍 地址：</strong>${escapeHtml(h.address || '-')}</div>
                    <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span><strong>🕒 入住/退房：</strong>${escapeHtml(h.checkIn || '15:00')} ／ ${escapeHtml(h.checkOut || '11:00')}</span>
                      ${h.phone ? `<span><strong>📞 電話：</strong><a href="tel:${escapeHtml(h.phone.replace(/[^0-9+]/g, ''))}" class="text-[#a87e34] font-bold underline">${escapeHtml(h.phone)}</a></span>` : ''}
                    </div>
                    ${
                      h.bookingRef
                        ? `<div class="flex items-center justify-between gap-2 pt-0.5">
                            <span class="text-emerald-700 font-mono font-bold">🎫 訂單編號：${escapeHtml(h.bookingRef)}</span>
                            <button type="button" data-copy-addr="${escapeHtml(h.bookingRef)}" class="px-2 py-0.5 rounded-lg bg-white border border-slate-200 text-[10px] font-bold text-slate-600">複製編號</button>
                          </div>`
                        : ''
                    }
                    ${h.note ? `<div class="text-[#75541a] pt-0.5">📝 ${escapeHtml(h.note)}</div>` : ''}
                  </div>
                </div>
              `
                    )
                    .join('')
                : `<div class="p-6 rounded-2xl border-2 border-dashed border-slate-200 bg-[#f9f8f4] text-center space-y-1.5">
                    <div class="text-2xl">🏨</div>
                    <div class="text-xs font-black text-[#141c2b]">尚未建立住宿訂單</div>
                    <p class="text-[11px] text-slate-500">${isAdmin() ? '點上方「📸 截圖訂單 AI 匯入」直接辨識訂房截圖，或點「✏️ 手動編輯」自行新增。' : '待管理者匯入訂房資訊後，這裡會自動顯示每晚飯店、地址與司機卡。'}</p>
                  </div>`
            }
          </div>
        </div>

        <div class="space-y-2">
          <div class="text-xs font-black text-[#a87e34]">🎫 交通票券與周遊券</div>
          ${passes
            .map(
              (p) => `
              <div class="p-3 rounded-2xl bg-[#f7f6f1] border border-slate-200/80 text-xs">
                <div class="font-black text-[#141c2b]">${escapeHtml(p.name)}</div>
                <div class="text-slate-600 mt-0.5">${escapeHtml(p.detail)}</div>
              </div>
            `
            )
            .join('')}
        </div>
      `;
    }

    const list = appState.checklist || [];
    const doneCount = list.filter((c) => c.checked).length;
    const pct = list.length > 0 ? Math.round((doneCount / list.length) * 100) : 0;
    const pText = document.getElementById('checklistProgressText');
    if (pText) pText.textContent = `已完成 ${doneCount} / ${list.length} 項`;
    const pBadge = document.getElementById('checklistPercentBadge');
    if (pBadge) pBadge.textContent = `${pct}%`;
    const pBar = document.getElementById('checklistProgressBar');
    if (pBar) pBar.style.width = `${pct}%`;

    const itemsBox = document.getElementById('checklistItemsList');
    if (itemsBox) {
      itemsBox.innerHTML = list
        .map(
          (c) => `
            <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl ${c.checked ? 'bg-emerald-50/60 border border-emerald-200' : 'bg-[#f7f6f1] border border-slate-200/70'}">
              <label class="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0 text-xs">
                <input type="checkbox" data-toggle-check="${escapeHtml(c.id)}" ${c.checked ? 'checked' : ''} class="w-4 h-4 accent-[#162238] shrink-0" />
                <span class="px-1.5 py-0.5 rounded bg-white text-[10px] font-bold text-slate-500 border border-slate-200 shrink-0">${escapeHtml(c.category)}</span>
                <span class="${c.checked ? 'line-through text-slate-400' : 'text-[#141c2b] font-semibold'} break-words">${escapeHtml(c.text)}</span>
              </label>
              <button type="button" data-delete-check="${escapeHtml(c.id)}" class="text-slate-400 hover:text-red-600 font-bold px-1">×</button>
            </div>
          `
        )
        .join('');
    }
  }

  function renderSurvivalPanel() {
    const sosEl = document.getElementById('emergencySosCard');
    const contacts = window.GUIDE_DATA?.emergencyContacts || [];
    if (sosEl) {
      sosEl.innerHTML = `
        <div class="space-y-3">
          <div>
            <span class="text-[10px] font-black uppercase tracking-widest text-red-700">EMERGENCY SOS</span>
            <h3 class="text-base font-black text-red-900">🆘 日本緊急聯絡電話（點擊號碼直接撥打）</h3>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            ${contacts
              .map(
                (c) => `
                <a href="tel:${escapeHtml(c.number.replace(/[^0-9+]/g, ''))}" class="block p-3 rounded-xl bg-white border ${c.urgent ? 'border-red-300' : 'border-slate-200'} hover:border-red-400 transition">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-xs font-black text-[#141c2b]">${escapeHtml(c.title)}</span>
                    <span class="font-mono font-black ${c.urgent ? 'text-red-600 text-base' : 'text-[#a87e34] text-xs'}">📞 ${escapeHtml(c.number)}</span>
                  </div>
                  <div class="text-[11px] text-slate-500 mt-1">${escapeHtml(c.desc)}</div>
                </a>
              `
              )
              .join('')}
          </div>
        </div>
      `;
    }

    const survivalEl = document.getElementById('citySurvivalGrid');
    if (survivalEl) {
      const profiles = window.GUIDE_DATA?.cityProfiles || {};
      survivalEl.innerHTML = Object.entries(profiles)
        .map(
          ([city, info]) => `
            <div class="washi-card p-4 space-y-2.5 text-xs">
              <div class="flex items-center justify-between border-b border-slate-100 pb-2">
                <h4 class="text-base font-black text-[#162238]">${info.emoji} ${escapeHtml(city)} 必備錦囊</h4>
                <span class="text-[11px] font-bold text-[#a87e34]">🌇 ${escapeHtml(info.sunset)} 日落</span>
              </div>
              <div><strong>🚃 交通神技：</strong><span class="text-slate-700">${escapeHtml(info.transitPass)}</span></div>
              <div><strong>🍽️ 必吃清單：</strong><span class="text-slate-700">${info.mustEat.map(escapeHtml).join(' · ')}</span></div>
              <div><strong>🎁 內行伴手禮：</strong><span class="text-slate-700">${info.souvenirs.map(escapeHtml).join(' · ')}</span></div>
              <div class="p-2.5 rounded-xl bg-[#fbf4e4]/70 text-[#6e4f19] font-medium">✨ ${escapeHtml(info.yearEndTip)}</div>
            </div>
          `
        )
        .join('');
    }
  }

  // =========================================================================
  // Tab 5: IG Webhook Dashboard
  // =========================================================================
  function renderInstagramTab() {
    const meta = appState.meta || {};
    document.getElementById('igAccountDisplay').textContent = meta.igHandle || '@2026_jp_';
    document.getElementById('webhookUrlDisplay').textContent = `${window.location.origin}${meta.webhookPath || '/api/webhooks/instagram'}`;
    document.getElementById('modelChainDisplay').textContent = (meta.modelChain || []).join(' → ');

    const cs = meta.cloudSyncStatus || {};
    const storageOk = Boolean(meta.storageMode && meta.storageMode !== 'ephemeral-local' && cs.lastSyncOk !== false);
    const storageText =
      meta.storageMode === 'ephemeral-local'
        ? '暫存磁碟（請設定 GITHUB_GIST_ID + GITHUB_TOKEN）'
        : cs.lastSyncOk === false
          ? `同步錯誤：${cs.lastError || '請檢查 Token 權限'}`
          : meta.storageMode === 'github-gist'
            ? '已連線 GitHub Gist（永久雲端 ✓）'
            : '已連線 Upstash Redis（永久雲端 ✓）';
    const checks = [
      { label: 'Meta X-Hub-Signature-256', ok: meta.hasMetaSecret, okText: '已啟用驗簽', warnText: '未設定密鑰' },
      { label: 'Instagram 自動私訊回覆', ok: meta.hasIgToken, okText: '已連線 Token', warnText: '模擬回覆模式' },
      { label: 'Gemini AI 解析引擎', ok: meta.hasGeminiKey, okText: '已連線 API Key', warnText: '本地示範模式' },
      {
        label: '行程資料永久儲存',
        ok: storageOk,
        okText: storageText,
        warnText: storageText
      }
    ];
    document.getElementById('igSecurityChecklist').innerHTML = checks
      .map(
        (c) => `
          <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#f7f6f1] border border-slate-200/70">
            <span class="font-bold text-[#141c2b]">${c.label}</span>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${c.ok ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}">${c.ok ? c.okText : c.warnText}</span>
          </div>
        `
      )
      .join('');

    const pendingItems = appState.items.filter((i) => i.status === 'pending');
    const pendingCard = document.getElementById('igPendingQueueCard');
    if (pendingCard) {
      pendingCard.classList.toggle('hidden', pendingItems.length === 0);
      document.getElementById('igPendingCountBadge').textContent = `${pendingItems.length} 筆待辨認`;
      document.getElementById('igPendingQueueList').innerHTML = pendingItems
        .map(
          (p) => `
            <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-white border border-amber-200">
              <div class="min-w-0 flex-1">
                <div class="text-xs font-extrabold text-[#141c2b] leading-snug break-words">${escapeHtml(p.title)}</div>
                <div class="text-[11px] text-slate-500 leading-snug break-all">${escapeHtml(p.reelUrl || p.errorMessage || '等待補跑解析')}</div>
              </div>
              <button type="button" data-action="analyze-pending" data-spot-id="${escapeHtml(p.id)}" class="btn-gold px-3 py-1.5 rounded-xl text-xs">⚡ 立即解析</button>
            </div>
          `
        )
        .join('');
    }

    const logList = document.getElementById('webhookLogList');
    if (!appState.recentWebhooks || appState.recentWebhooks.length === 0) {
      logList.innerHTML = `<div class="text-xs text-slate-400 py-6 text-center">尚無收件紀錄</div>`;
      return;
    }

    logList.innerHTML = appState.recentWebhooks
      .map((wh) => {
        const isOk = wh.status === 'analyzed';
        return `
          <div class="p-3.5 rounded-xl border ${isOk ? 'border-slate-200 bg-white' : 'border-amber-300 bg-amber-50/40'} space-y-1.5 text-xs">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="px-2 py-0.5 rounded-full text-[10px] font-black ${isOk ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}">${isOk ? '✓ 解析完成' : '🛡️ 暫存待辨認'}</span>
                <span class="font-bold text-[#141c2b]">${escapeHtml(wh.attachmentType || 'ig_reel')}</span>
                <span class="text-[11px] text-slate-500">${escapeHtml(wh.modelUsed || '-')}</span>
              </div>
              <span class="text-[10px] text-slate-400 font-mono">${formatDateTimeShort(wh.receivedAt)}</span>
            </div>
            ${wh.reelUrl ? `<div class="text-[11px] text-[#a87e34] break-all">${escapeHtml(wh.reelUrl)}</div>` : ''}
            ${wh.replyMessage ? `<div class="text-[11.5px] text-slate-700 bg-[#f6f5f0] rounded-lg px-2.5 py-1.5">${escapeHtml(wh.replyMessage)}</div>` : ''}
          </div>
        `;
      })
      .join('');
  }

  // =========================================================================
  // Bottom Sheets & Modals
  // =========================================================================
  function openQuickAddSheet() {
    const activeDay = appState.days.find((d) => d.id === appState.ui.activeDayId) || appState.days[0];
    if (!activeDay) return;
    document.getElementById('quickAddSheetTitle').textContent = `挑選景點加入 D${activeDay.dayNum}（${activeDay.subLabel}）`;
    document.getElementById('quickAddSheet').classList.remove('hidden');
    renderUnscheduledSidebar();
  }

  function openDayPickerSheet(spotId) {
    const spot = appState.items.find((i) => i.id === spotId);
    if (!spot) return;
    const { sameCityDays } = evaluateSpotForAllDays(spot);
    const bestDayId = sameCityDays[0]?.day?.id || '';

    document.getElementById('dayPickerTitle').textContent = `將「${spot.title}」排入哪一天？`;
    document.getElementById('dayPickerBody').innerHTML = appState.days
      .map((d) => {
        const isHere = spot.scheduledDayId === d.id;
        const isSameCity = d.city === spot.city;
        const isBest = d.id === bestDayId;
        return `
          <button
            type="button"
            data-action="pick-day-confirm"
            data-spot-id="${escapeHtml(spot.id)}"
            data-day-id="${escapeHtml(d.id)}"
            class="p-3 rounded-2xl border text-left transition ${
              isHere
                ? 'bg-[#162238] text-white border-[#c59b4e]'
                : isSameCity
                  ? 'bg-[#fffdf6] border-[#c59b4e] hover:bg-[#fbf4e4]'
                  : 'bg-white border-slate-200 hover:border-slate-400'
            }"
          >
            <div class="flex items-center justify-between gap-1">
              <span class="text-xs font-black ${isHere ? 'text-[#edd6a3]' : 'text-[#a87e34]'}">D${d.dayNum} · ${escapeHtml(d.shortDate)}</span>
              ${isBest ? `<span class="text-[9px] px-1.5 py-0.5 rounded-full bg-[#c59b4e] text-[#121a2a] font-black">👑 首選</span>` : isSameCity ? `<span class="text-[9px] font-bold text-[#a87e34]">同城</span>` : ''}
            </div>
            <div class="text-xs font-extrabold mt-0.5 leading-snug break-words">${escapeHtml(d.subLabel)}</div>
            <div class="text-[10px] mt-1 ${isHere ? 'text-slate-300' : 'text-slate-500'}">${isHere ? '✓ 目前排在此日' : `已排 ${d.spots.length} 站`}</div>
          </button>
        `;
      })
      .join('');
    document.getElementById('dayPickerSheet').classList.remove('hidden');
  }

  function openSpotDetailSheet(spotId) {
    const spot = appState.items.find((i) => i.id === spotId);
    if (!spot) return;

    const scheduledDay = spot.scheduledDayId ? appState.days.find((d) => d.id === spot.scheduledDayId) : null;
    document.getElementById('spotDetailBadge').textContent = `📍 ${spot.area || spot.city} · ${spot.category}${scheduledDay ? ` · 已排入 D${scheduledDay.dayNum}` : ''}`;
    document.getElementById('spotDetailTitle').textContent = spot.title;

    const tipsHtml = (spot.tips || [])
      .map((t) => `<li class="text-xs text-[#6e4f19] leading-relaxed">✦ ${escapeHtml(t)}</li>`)
      .join('');

    const adminMode = isAdmin();
    document.getElementById('spotDetailBody').innerHTML = `
      <!-- Top Action Bar -->
      <div class="grid grid-cols-2 ${adminMode ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-2">
        <a href="${buildGoogleMapsSpotUrl(spot)}" target="_blank" rel="noopener noreferrer" class="btn-indigo py-2.5 rounded-xl text-xs">${ico('navigation', 'w-3.5 h-3.5')}<span>Google 導航</span></a>
        <button type="button" data-action="open-taxi-card" data-spot-id="${escapeHtml(spot.id)}" class="btn-gold py-2.5 rounded-xl text-xs">${ico('car', 'w-3.5 h-3.5')}<span>司機大字卡</span></button>
        <button type="button" data-copy-addr="${escapeHtml(spot.address || spot.title)}" class="btn-soft py-2.5 rounded-xl text-xs">${ico('copy', 'w-3.5 h-3.5')}<span>複製地址</span></button>
        ${
          adminMode
            ? `<button type="button" data-action="toggle-visited-detail" data-spot-id="${escapeHtml(spot.id)}" class="inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-extrabold border transition active:scale-95 ${
                spot.visited ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-red-50 hover:text-red-700' : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-emerald-50 hover:text-emerald-700'
              }">${ico(spot.visited ? 'undo' : 'check-circle', 'w-3.5 h-3.5')}<span>${spot.visited ? '取消已打卡' : '標記已打卡'}</span></button>`
            : ''
        }
      </div>

      <!-- Full Guide Info -->
      <div class="p-3.5 rounded-2xl bg-[#f7f6f1] border border-slate-200/80 space-y-2 text-xs text-[#141c2b]">
        <div><strong>📍 詳細地址：</strong>${escapeHtml(spot.address || '-')}</div>
        <div><strong>🚇 交通方式：</strong>${escapeHtml(spot.transitTip || '-')}</div>
        <div><strong>🕒 營業時間：</strong>${escapeHtml(spot.openHours || '-')}</div>
        <div><strong>✨ 景點亮點：</strong>${escapeHtml(spot.note || '-')}</div>
        ${Number(spot.estimatedCostJpy) > 0 ? `<div><strong>💴 預估花費：</strong>${formatYen(spot.estimatedCostJpy)}（約 ${formatTwd(spot.estimatedCostJpy)}）</div>` : ''}
        ${spot.bookingRef ? `<div><strong>🎫 預約編號：</strong><span class="font-mono font-bold text-emerald-700">${escapeHtml(spot.bookingRef)}</span></div>` : ''}
        ${spot.userMemo ? `<div><strong>📝 行程備註：</strong>${escapeHtml(spot.userMemo)}</div>` : ''}
        ${spot.reelUrl ? `<div><strong>🎬 原始 Reels：</strong><a href="${escapeHtml(spot.reelUrl)}" target="_blank" rel="noopener" class="text-[#a87e34] font-bold underline">開啟 Instagram ↗</a></div>` : ''}
      </div>

      ${tipsHtml ? `<div class="p-3.5 rounded-2xl bg-[#fbf4e4]/75 border border-[#c59b4e]/35 space-y-1.5"><div class="text-xs font-black text-[#8a621c]">✨ 攻略小密技</div><ul class="space-y-1">${tipsHtml}</ul></div>` : ''}

      ${
        spot.trivia
          ? `<div class="p-3.5 rounded-2xl bg-indigo-50/80 border border-indigo-200/80 space-y-1"><div class="text-xs font-black text-indigo-800">💡 在地冷知識 & 旅途小故事</div><p class="text-xs text-indigo-950 leading-relaxed">${escapeHtml(spot.trivia)}</p></div>`
          : ''
      }

      ${
        adminMode
          ? `<div class="flex justify-end">
               <button type="button" data-action="enrich-spot" data-spot-id="${escapeHtml(spot.id)}" class="btn-soft px-3.5 py-2 rounded-xl text-xs">
                 ${ico('sparkles', 'w-3.5 h-3.5 text-[#a87e34]')}<span>${spot.trivia ? 'AI 重新搜尋攻略＆冷知識' : 'AI 補全攻略、小密技＆冷知識故事'}</span>
               </button>
             </div>`
          : ''
      }

      ${
        adminMode
          ? `<!-- Quick Editable Form (Admin Only) -->
            <form id="spotEditForm" data-edit-spot-id="${escapeHtml(spot.id)}" class="space-y-3 pt-2 border-t border-slate-100">
              <div class="text-xs font-black text-[#162238]">✏️ 調整排程參數、預算與訂位備忘</div>
              <div>
                <label class="block text-[11px] font-bold text-slate-500 mb-1">停留時長（點選快調）</label>
                <div class="flex flex-wrap items-center gap-1.5">
                  ${[0.5, 1, 1.5, 2, 2.5, 3]
                    .map(
                      (h) => `
                      <button type="button" data-quick-dur="${h}" class="quick-dur-btn px-3 py-1.5 rounded-xl text-xs font-extrabold ${
                        Number(spot.duration) === h ? 'bg-[#162238] text-[#edd6a3]' : 'bg-[#f4f3ee] text-slate-700'
                      }">${h}h</button>
                    `
                    )
                    .join('')}
                  <input id="editSpotDuration" type="number" step="0.5" min="0.5" max="10" value="${spot.duration}" class="w-16 px-2 py-1.5 rounded-xl border border-slate-200 text-xs font-black text-center" />
                </div>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label class="block text-[11px] font-bold text-slate-500 mb-1">鎖定開始時間（選填）</label>
                  <input id="editSpotCustomTime" type="time" value="${escapeHtml(spot.customStartTime || '')}" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold" />
                </div>
                <div>
                  <label class="block text-[11px] font-bold text-slate-500 mb-1">預估花費（日圓 ¥）</label>
                  <input id="editSpotCost" type="number" inputmode="numeric" min="0" step="100" value="${escapeHtml(spot.estimatedCostJpy || '')}" placeholder="例：2500" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold" />
                </div>
                <div>
                  <label class="block text-[11px] font-bold text-slate-500 mb-1">預約確認編號</label>
                  <input id="editSpotBookingRef" type="text" value="${escapeHtml(spot.bookingRef || '')}" placeholder="例：RES-8821" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
                </div>
              </div>

              <div>
                <label class="block text-[11px] font-bold text-slate-500 mb-1">個人旅遊筆記（會一併印在旅行書）</label>
                <textarea id="editSpotMemo" rows="2" placeholder="例：已預訂 18:00 靠窗席、記得帶護照免稅..." class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium">${escapeHtml(spot.userMemo || '')}</textarea>
              </div>

              <div class="flex items-center justify-between gap-2 pt-2">
                <button type="button" data-action="delete-spot" data-spot-id="${escapeHtml(spot.id)}" class="btn-chip btn-chip-danger">${ico('trash', 'w-3.5 h-3.5')}<span>刪除此景點</span></button>
                <button type="submit" class="btn-gold px-5 py-2.5 rounded-xl text-xs">${ico('check', 'w-3.5 h-3.5')}<span>儲存修改</span></button>
              </div>
            </form>`
          : `<div class="text-center text-[11px] text-slate-400 pt-2 border-t border-slate-100">🧳 旅行者唯讀模式 · 如需調整行程請通知管理者</div>`
      }
    `;

    document.getElementById('spotDetailSheet').classList.remove('hidden');
  }

  function openTaxiCard({ badge, jpPrompt, mainText, subText, speakText, copyTarget }) {
    document.getElementById('taxiCardBadge').textContent = badge || '🚕 給計程車司機看的大字卡';
    document.getElementById('taxiCardJpPrompt').textContent = jpPrompt || '運転手さん、こちらまでお願いします。';
    document.getElementById('taxiCardMainText').textContent = mainText || '';
    document.getElementById('taxiCardSubText').textContent = subText || '';
    appState.taxiCardCurrent = { speakText: speakText || mainText, copyText: copyTarget || subText || mainText };
    document.getElementById('taxiCardModal').classList.remove('hidden');
  }

  function openGuideModal(spotId) {
    const spot = appState.items.find((i) => i.id === spotId);
    if (!spot) return;
    const { sameCityDays, otherCityDays } = evaluateSpotForAllDays(spot);

    document.getElementById('guideModalTitle').textContent = `✨ 為「${spot.title}」配對最佳日期`;
    document.getElementById('guideModalSubtitle').textContent = `${spot.city} · 停留 ${spot.duration}h · 建議時段 ${spot.bestTime}`;

    const renderEvalCard = (ev, idx, isPrimary) => `
      <div class="rounded-2xl border ${isPrimary && idx === 0 ? 'border-[#c59b4e] bg-[#fffdf6]' : 'border-slate-200 bg-white'} p-3.5 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="px-2 py-0.5 rounded-md bg-[#162238] text-[#edd6a3] text-xs font-black">D${ev.day.dayNum}</span>
            <span class="text-xs sm:text-sm font-black text-[#141c2b]">${escapeHtml(ev.day.shortDate)} ${escapeHtml(ev.day.subLabel)}</span>
            ${isPrimary && idx === 0 ? `<span class="px-2 py-0.5 rounded-full bg-[#c59b4e] text-[#121a2a] text-[10px] font-black">👑 首選</span>` : ''}
            <span class="px-2 py-0.5 rounded-full border text-[10px] font-bold ${ev.paceClass}">${escapeHtml(ev.paceText)}</span>
          </div>
          <div class="flex items-center gap-2">
            <span class="text-sm font-black text-[#a87e34]">${ev.score}分</span>
            <button type="button" data-action="guide-assign" data-spot-id="${escapeHtml(spot.id)}" data-day-id="${escapeHtml(ev.day.id)}" class="${ev.alreadyHere ? 'bg-emerald-600 text-white' : 'btn-gold'} px-3 py-1.5 rounded-xl text-xs font-extrabold">${ev.alreadyHere ? '✓ 已排此日' : `排入 D${ev.day.dayNum}`}</button>
          </div>
        </div>
        <p class="text-xs text-slate-700 leading-relaxed">${escapeHtml(ev.reasonText)}</p>
        <div class="text-[11px] text-[#75541a] bg-[#fbf4e4]/80 rounded-xl px-2.5 py-1.5">🧭 ${escapeHtml(ev.contextTip)}</div>
      </div>
    `;

    document.getElementById('guideModalBody').innerHTML = `
      <div class="space-y-2.5">
        <h4 class="text-xs font-black text-[#162238]">🎯 同城市「${escapeHtml(spot.city)}」推薦排序（${sameCityDays.length} 天）</h4>
        ${sameCityDays.length > 0 ? sameCityDays.map((ev, i) => renderEvalCard(ev, i, true)).join('') : `<div class="p-3 rounded-xl bg-amber-50 text-xs text-amber-900">12 天主城市未含此地，請於下方選擇日期。</div>`}
      </div>
      ${
        otherCityDays.length > 0
          ? `<details class="rounded-2xl border border-slate-200 bg-[#f7f6f1] p-3"><summary class="cursor-pointer text-xs font-black text-[#162238]">📂 展開查看其他 ${otherCityDays.length} 天日期</summary><div class="space-y-2 mt-2.5">${otherCityDays.map((ev, i) => renderEvalCard(ev, i, false)).join('')}</div></details>`
          : ''
      }
    `;
    document.getElementById('guideModal').classList.remove('hidden');
  }

  function openInterleaveModal() {
    const select = document.getElementById('interleaveDaySelect');
    select.innerHTML = appState.days
      .map((d) => `<option value="${escapeHtml(d.id)}" ${d.id === appState.ui.activeDayId ? 'selected' : ''}>${escapeHtml(d.label)}</option>`)
      .join('');
    document.getElementById('interleaveForm').reset();
    select.value = appState.ui.activeDayId;
    document.getElementById('interleaveTimeInput').value = '12:30';
    document.getElementById('interleaveDurationInput').value = '1.5';
    document.getElementById('geocodeStatusText').textContent = '送出時若未手動定位，將自動查詢真實座標';
    document.getElementById('interleaveModal').classList.remove('hidden');
  }

  async function lookupNominatimCoords(query, city) {
    const statusEl = document.getElementById('geocodeStatusText');
    statusEl.textContent = '🔍 正在定位座標...';
    try {
      const res = await fetch(`/api/geocode?q=${encodeURIComponent(query)}&city=${encodeURIComponent(city || '')}`);
      const data = await res.json();
      if (data.ok && Number.isFinite(data.lat) && Number.isFinite(data.lng)) {
        document.getElementById('interleaveLatInput').value = data.lat.toFixed(6);
        document.getElementById('interleaveLngInput').value = data.lng.toFixed(6);
        statusEl.textContent = `✓ 已精準定位：${data.displayName}`;
        return { lat: data.lat, lng: data.lng, address: data.displayName };
      }
      statusEl.textContent = `⚠️ ${data.error || '查無精確座標，將改用城市中心'}`;
      return null;
    } catch {
      statusEl.textContent = '⚠️ 定位連線失敗，將改用城市中心';
      return null;
    }
  }

  async function handleInterleaveSubmit(e) {
    e.preventDefault();
    const dayId = document.getElementById('interleaveDaySelect').value;
    const customStartTime = document.getElementById('interleaveTimeInput').value;
    const title = document.getElementById('interleaveTitleInput').value.trim();
    const addressInput = document.getElementById('interleaveAddressInput').value.trim();
    const duration = Number(document.getElementById('interleaveDurationInput').value) || 1.5;
    const estimatedCostJpy = Number(document.getElementById('interleaveCostInput').value) || 0;
    const bookingRef = document.getElementById('interleaveBookingInput').value.trim();
    const note = document.getElementById('interleaveNoteInput').value.trim();
    let lat = parseFloat(document.getElementById('interleaveLatInput').value);
    let lng = parseFloat(document.getElementById('interleaveLngInput').value);

    const day = appState.days.find((d) => d.id === dayId);
    if (!day || !title) return;

    const btn = document.getElementById('btnSubmitInterleave');
    const shouldEnrich = document.getElementById('interleaveAiEnrichCheck')?.checked !== false;
    btn.disabled = true;
    btn.textContent = shouldEnrich ? '✨ AI 搜尋攻略與冷知識中...' : '定位插入中...';

    let enriched = null;
    if (shouldEnrich) {
      try {
        const enRes = await fetch('/api/admin/spots/enrich', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title,
            city: day.city,
            address: addressInput,
            date: day.date,
            customStartTime,
            note
          })
        });
        const enData = await enRes.json();
        if (enRes.ok && enData.ok && enData.enriched) {
          enriched = enData.enriched;
        }
      } catch {}
    }

    let resolvedAddress = addressInput || enriched?.address || '';
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      if (enriched && Number.isFinite(Number(enriched.lat)) && Number.isFinite(Number(enriched.lng))) {
        lat = Number(enriched.lat);
        lng = Number(enriched.lng);
      } else {
        const geo = await lookupNominatimCoords(resolvedAddress || title, day.city);
        if (geo) {
          lat = geo.lat;
          lng = geo.lng;
          if (!resolvedAddress) resolvedAddress = geo.address;
        } else {
          lat = day.lat;
          lng = day.lng;
        }
      }
    }

    const startMin = timeToMin(customStartTime);
    const bestTime = startMin < 720 ? '上午' : startMin < 990 ? '下午' : startMin < 1140 ? '傍晚' : '晚上';
    const newSpot = {
      id: `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      status: 'scheduled',
      scheduledDayId: day.id,
      title,
      city: day.city,
      area: enriched?.area || `${day.city}・自訂時段`,
      address: resolvedAddress || `${day.city}`,
      category: enriched?.category || '必訪景點',
      duration,
      bestTime,
      openHours: enriched?.openHours || `鎖定時段 ${customStartTime}`,
      transitTip: enriched?.transitTip || '已依座標自動計算前後站交通',
      tips:
        enriched?.tips && enriched.tips.length > 0
          ? enriched.tips
          : [note || `指定時段：${customStartTime}（停留 ${duration} 小時）`],
      trivia: enriched?.trivia || '',
      note: enriched?.note || note || `已鎖定 ${customStartTime} 穿插行程`,
      estimatedCostJpy,
      bookingRef,
      userMemo: note,
      lat,
      lng,
      customStartTime,
      source: enriched ? '手動穿插 · AI 補全攻略' : '手動穿插時段',
      reelUrl: '',
      createdAt: new Date().toISOString()
    };

    const tl = computeDayTimeline(day);
    let insertIdx = day.spots.length;
    for (let i = 0; i < tl.entries.length; i++) {
      if (startMin < tl.entries[i].startMin) {
        insertIdx = i;
        break;
      }
    }

    day.spots.splice(insertIdx, 0, newSpot);
    appState.items.unshift({ ...newSpot });
    appState.ui.activeDayId = day.id;

    btn.disabled = false;
    btn.textContent = '確認插入時間軸';
    document.getElementById('interleaveModal').classList.add('hidden');
    await persistState(
      enriched
        ? `✨ 已插入 D${day.dayNum} ${customStartTime}「${title}」，AI 已自動補齊攻略小密技與冷知識並收錄靈感箱！`
        : `📌 已於 D${day.dayNum} ${customStartTime} 插入「${title}」`
    );
    flagItineraryUpdated(`D${day.dayNum} ${customStartTime} 新增「${title}」`);
    switchTab('planner');
  }

  function renderVaultHotelEditorRows(hotels) {
    if (!Array.isArray(hotels) || hotels.length === 0) {
      return `<div class="p-4 rounded-2xl border border-dashed border-slate-300 bg-[#f7f6f1] text-center text-xs text-slate-500">目前尚無住宿資料，請點右上角「<strong>＋ 新增一筆住宿</strong>」開始建立。</div>`;
    }
    return hotels
      .map(
        (h, i) => `
        <div data-hotel-row="${i}" class="p-3.5 rounded-2xl bg-[#f7f6f1] border border-slate-200 space-y-2 text-xs">
          <div class="flex items-center justify-between gap-2">
            <span class="font-black text-[#162238]">🏨 住宿 #${i + 1}</span>
            <button type="button" data-remove-hotel-row="${i}" class="px-2 py-1 rounded-lg bg-red-50 text-red-600 font-bold text-[11px]">🗑️ 刪除此筆</button>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <div>
              <label class="block text-[10px] font-bold text-slate-500 mb-0.5">入住日期</label>
              <input data-vh="${i}" data-k="checkInDate" type="date" value="${escapeHtml(h.checkInDate || '')}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 font-bold" />
            </div>
            <div>
              <label class="block text-[10px] font-bold text-slate-500 mb-0.5">退房日期</label>
              <input data-vh="${i}" data-k="checkOutDate" type="date" value="${escapeHtml(h.checkOutDate || '')}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 font-bold" />
            </div>
            <div class="col-span-2 sm:col-span-1">
              <label class="block text-[10px] font-bold text-slate-500 mb-0.5">城市</label>
              <input data-vh="${i}" data-k="city" value="${escapeHtml(h.city || '')}" placeholder="例：札幌" class="w-full px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 font-bold" />
            </div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input data-vh="${i}" data-k="name" value="${escapeHtml(h.name || '')}" placeholder="飯店名稱 *" class="px-2.5 py-2 rounded-lg bg-white border border-slate-200 font-bold" />
            <input data-vh="${i}" data-k="roomType" value="${escapeHtml(h.roomType || '')}" placeholder="房型（例：禁菸雙人房含早餐）" class="px-2.5 py-2 rounded-lg bg-white border border-slate-200" />
          </div>
          <input data-vh="${i}" data-k="address" value="${escapeHtml(h.address || '')}" placeholder="完整地址（日文／英文優先，供司機卡與地圖導航用）" class="w-full px-2.5 py-2 rounded-lg bg-white border border-slate-200" />
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <input data-vh="${i}" data-k="phone" value="${escapeHtml(h.phone || '')}" placeholder="電話 (+81-...)" class="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200" />
            <input data-vh="${i}" data-k="bookingRef" value="${escapeHtml(h.bookingRef || '')}" placeholder="訂單編號 / PIN" class="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 font-mono" />
            <input data-vh="${i}" data-k="checkIn" value="${escapeHtml(h.checkIn || '15:00')}" placeholder="入住 15:00" class="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200" />
            <input data-vh="${i}" data-k="checkOut" value="${escapeHtml(h.checkOut || '11:00')}" placeholder="退房 11:00" class="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200" />
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input data-vh="${i}" data-k="platform" value="${escapeHtml(h.platform || '')}" placeholder="訂房平台（Agoda / Booking / 官網）" class="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200" />
            <input data-vh="${i}" data-k="note" value="${escapeHtml(h.note || '')}" placeholder="備註（金額／取消期限／接駁車）" class="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200" />
          </div>
        </div>
      `
      )
      .join('');
  }

  let vaultDraftHotels = [];

  function openVaultModal() {
    const flights = appState.tripMeta?.flights || [];
    vaultDraftHotels = JSON.parse(JSON.stringify(appState.tripMeta?.hotels || []));
    const passes = appState.tripMeta?.passes || [];

    document.getElementById('vaultEditBody').innerHTML = `
      <div class="space-y-2.5">
        <div class="text-xs font-black text-[#a87e34]">✈️ 來回航班</div>
        ${flights
          .map(
            (f, i) => `
            <div class="p-3 rounded-xl bg-[#f7f6f1] border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <input data-vf="${i}" data-k="code" value="${escapeHtml(f.code)}" placeholder="航班編號（例：BR198）" class="px-2.5 py-2 rounded-lg bg-white border border-slate-200 font-bold" />
              <input data-vf="${i}" data-k="time" value="${escapeHtml(f.time)}" placeholder="起降時間" class="px-2.5 py-2 rounded-lg bg-white border border-slate-200" />
              <input data-vf="${i}" data-k="route" value="${escapeHtml(f.route)}" placeholder="航線" class="px-2.5 py-2 rounded-lg bg-white border border-slate-200" />
              <input data-vf="${i}" data-k="note" value="${escapeHtml(f.note || '')}" placeholder="備註（航廈／行李）" class="px-2.5 py-2 rounded-lg bg-white border border-slate-200" />
            </div>
          `
          )
          .join('')}
      </div>

      <div class="space-y-2.5">
        <div class="flex items-center justify-between">
          <div class="text-xs font-black text-[#a87e34]">🏨 住宿飯店訂單管理</div>
          <button id="btnAddHotelRow" type="button" class="btn-gold px-3 py-1.5 rounded-xl text-[11px]">＋ 新增一筆住宿</button>
        </div>
        <div id="vaultHotelsContainer" class="space-y-2.5">${renderVaultHotelEditorRows(vaultDraftHotels)}</div>
      </div>

      <div class="space-y-2.5">
        <div class="text-xs font-black text-[#a87e34]">🎫 交通票券與備忘</div>
        ${passes
          .map(
            (p, i) => `
            <div class="p-3 rounded-xl bg-[#f7f6f1] border border-slate-200 space-y-2 text-xs">
              <input data-vp="${i}" data-k="name" value="${escapeHtml(p.name)}" class="w-full px-2.5 py-2 rounded-lg bg-white border border-slate-200 font-bold" />
              <input data-vp="${i}" data-k="detail" value="${escapeHtml(p.detail)}" class="w-full px-2.5 py-2 rounded-lg bg-white border border-slate-200" />
            </div>
          `
          )
          .join('')}
      </div>
    `;
    document.getElementById('vaultModal').classList.remove('hidden');
  }

  function syncDraftHotelsFromInputs() {
    document.querySelectorAll('[data-vh]').forEach((el) => {
      const idx = Number(el.dataset.vh);
      if (vaultDraftHotels[idx]) {
        vaultDraftHotels[idx][el.dataset.k] = el.value.trim();
      }
    });
  }

  function syncBookInputsFromState() {
    const titleInput = document.getElementById('bookTitleInput');
    const travInput = document.getElementById('bookTravelersInput');
    if (titleInput && !titleInput.value) titleInput.value = appState.tripMeta?.title || '2026 冬日日本 · 12 日雪國旅拾手帖';
    if (travInput && !travInput.value) travInput.value = appState.tripMeta?.travelers || '旅伴同行';
  }

  // =========================================================================
  // Admin Account Management Sheet (Traveler CRUD + Admin Password)
  // =========================================================================
  async function openAccountsSheet() {
    if (!isAdmin()) return;
    document.getElementById('accountsSheet')?.classList.remove('hidden');
    resetTravelerForm();
    try {
      const res = await fetch('/api/admin/users', { cache: 'no-store' });
      const data = await res.json();
      if (data.ok) {
        appState.adminUsers = data.users || [];
        renderAccountsSheet();
      }
    } catch {
      showToast('無法載入帳號清單', true);
    }
  }

  function resetTravelerForm() {
    document.getElementById('travEditId').value = '';
    document.getElementById('travUsername').value = '';
    document.getElementById('travRole').value = 'traveler';
    document.getElementById('travPassword').value = '';
    document.getElementById('travDisplayName').value = '';
    document.getElementById('travFlightSeat').value = '';
    document.getElementById('travRoomInfo').value = '';
    document.getElementById('travPassInfo').value = '';
    document.getElementById('travPersonalNote').value = '';
    document.getElementById('travFormHeading').textContent = '➕ 新增成員帳號';
  }

  function renderAccountsSheet() {
    const adminUser = appState.adminUsers.find((u) => u.id === appState.currentUser?.id) || appState.adminUsers.find((u) => u.role === 'admin');
    const allMembers = appState.adminUsers || [];

    const warnEl = document.getElementById('adminDefaultPassWarn');
    if (warnEl) warnEl.classList.toggle('hidden', !adminUser?.usingDefaultPassword);

    if (adminUser) {
      document.getElementById('adminUsernameInput').value = adminUser.username || 'admin';
      document.getElementById('adminDisplayNameInput').value = adminUser.displayName || '行程管理者';
    }

    const listEl = document.getElementById('travelerAccountsList');
    if (!listEl) return;
    if (allMembers.length === 0) {
      listEl.innerHTML = `<div class="p-4 rounded-2xl bg-[#f7f6f1] border border-dashed border-slate-300 text-center text-slate-500">尚未建立成員帳號</div>`;
      return;
    }

    listEl.innerHTML = allMembers
      .map((u) => {
        const isSelf = u.id === appState.currentUser?.id;
        const isAdm = u.role === 'admin';
        return `
          <div class="p-3.5 rounded-2xl bg-white border ${isAdm ? 'border-[#c59b4e]/60' : 'border-slate-200'} flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0 flex-1 space-y-1">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="px-2 py-0.5 rounded-full text-[10px] font-black ${isAdm ? 'bg-[#c59b4e] text-[#121a2a]' : 'bg-[#162238] text-[#edd6a3]'}">${isAdm ? '👑 管理者' : '🧳 旅行者'}</span>
                <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-mono font-bold">${escapeHtml(u.username)}</span>
                <span class="text-sm font-black text-[#141c2b]">${escapeHtml(u.displayName)}${isSelf ? '（目前登入）' : ''}</span>
              </div>
              <div class="text-[11px] text-slate-600 space-y-0.5">
                ${u.flightSeat ? `<div>✈️ ${escapeHtml(u.flightSeat)}</div>` : ''}
                ${u.roomInfo ? `<div>🏨 ${escapeHtml(u.roomInfo)}</div>` : ''}
                ${u.passInfo ? `<div>🎫 ${escapeHtml(u.passInfo)}</div>` : ''}
                ${u.personalNote ? `<div class="text-[#8a621c]">📝 ${escapeHtml(u.personalNote)}</div>` : ''}
              </div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" data-copy-invite="${escapeHtml(u.username)}" class="btn-soft px-2.5 py-1.5 rounded-xl text-[11px]">${ico('copy', 'w-3 h-3')}<span>複製</span></button>
              <button type="button" data-edit-traveler="${escapeHtml(u.id)}" class="btn-soft px-2.5 py-1.5 rounded-xl text-[11px]">${ico('edit', 'w-3 h-3')}<span>編輯</span></button>
              ${!isSelf ? `<button type="button" data-delete-traveler="${escapeHtml(u.id)}" class="btn-chip btn-chip-danger !min-h-[28px] !px-2.5 !text-[11px]">${ico('trash', 'w-3 h-3')}<span>刪除</span></button>` : ''}
            </div>
          </div>
        `;
      })
      .join('');
  }

  // =========================================================================
  // Master Render
  // =========================================================================
  function renderAll() {
    renderHeaderMeta();
    renderAnnouncementsBoard();
    renderLiveNowBanner();
    renderDaySelectorStrip();
    renderUnscheduledSidebar();
    renderActiveDayTimeline();
    render12DayOverview();
    renderInbox();
    renderInstagramTab();

    if (appState.ui.activeTab === 'guide') renderGuideAll();
    if (appState.ui.activeTab === 'book') window.TravelBook?.renderPreview(appState, computeDayTimeline);
    if (appState.ui.activeTab === 'planner' && (window.innerWidth >= 1024 || appState.ui.plannerMode === 'map')) {
      ensureMapInitialized();
      renderDayMap();
    }
    scheduleProactiveHealthScan();
  }

  // =========================================================================
  // Desktop Drag & Drop + Mobile Touch Grip Drag-to-Reorder
  // =========================================================================
  function clearDropIndicators() {
    document
      .querySelectorAll('.drag-over-zone, .drop-before, .drop-after, .drag-over-pill')
      .forEach((el) => el.classList.remove('drag-over-zone', 'drop-before', 'drop-after', 'drag-over-pill'));
  }

  function setDragActiveMode(active, label = '') {
    document.body.classList.toggle('is-dragging-spot', Boolean(active));
    const banner = document.getElementById('dragActiveBanner');
    const bannerTxt = document.getElementById('dragActiveBannerText');
    if (banner) banner.classList.toggle('hidden', !active);
    if (bannerTxt && label) bannerTxt.textContent = label;
  }

  function bindDragAndDrop() {
    document.addEventListener('dragstart', (e) => {
      if (!isAdmin()) {
        e.preventDefault();
        return;
      }
      if (e.target.closest('input, button, select, textarea, a')) {
        e.preventDefault();
        return;
      }
      const card = e.target.closest('[draggable="true"]');
      if (!card) return;
      const spotObj = appState.items.find((i) => i.id === card.dataset.spotId);
      appState.dragPayload = {
        type: card.dataset.dragType,
        spotId: card.dataset.spotId,
        sourceDayId: card.dataset.dayId || null
      };
      card.classList.add('dragging-item');
      setDragActiveMode(true, `拖曳「${spotObj?.title || '景點'}」· 放開排入位置，或拖至上方日期換日`);
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', card.dataset.spotId || '');
    });

    document.addEventListener('dragend', (e) => {
      const card = e.target.closest('[draggable="true"]');
      if (card) card.classList.remove('dragging-item');
      clearDropIndicators();
      setDragActiveMode(false);
      appState.dragPayload = null;
    });

    const timelineZone = document.getElementById('dayTimelineDropzone');
    timelineZone?.addEventListener('dragover', (e) => {
      e.preventDefault();
      timelineZone.classList.add('drag-over-zone');
      document.querySelectorAll('.timeline-item.drop-before, .timeline-item.drop-after').forEach((el) => el.classList.remove('drop-before', 'drop-after'));
      const targetItem = e.target.closest('.timeline-item');
      if (targetItem) {
        const rect = targetItem.getBoundingClientRect();
        targetItem.classList.add(e.clientY < rect.top + rect.height / 2 ? 'drop-before' : 'drop-after');
      }
    });
    timelineZone?.addEventListener('drop', (e) => {
      e.preventDefault();
      clearDropIndicators();
      setDragActiveMode(false);
      const spotId = appState.dragPayload?.spotId || e.dataTransfer.getData('text/plain');
      const day = appState.days.find((d) => d.id === appState.ui.activeDayId);
      if (!spotId || !day) return;
      const targetItem = e.target.closest('.timeline-item');
      let targetIdx = day.spots.length;
      if (targetItem) {
        const idx = Number(targetItem.dataset.index);
        const rect = targetItem.getBoundingClientRect();
        targetIdx = e.clientY < rect.top + rect.height / 2 ? idx : idx + 1;
      }
      reorderSpotByDrop(day.id, spotId, targetIdx);
    });

    const dayStrip = document.getElementById('daySelectorStrip');
    dayStrip?.addEventListener('dragover', (e) => {
      const pill = e.target.closest('[data-action="select-day"]');
      if (!pill) return;
      e.preventDefault();
      document.querySelectorAll('.day-pill.drag-over-pill').forEach((p) => p.classList.remove('drag-over-pill'));
      pill.classList.add('drag-over-pill');
    });
    dayStrip?.addEventListener('drop', (e) => {
      const pill = e.target.closest('[data-action="select-day"]');
      if (!pill) return;
      e.preventDefault();
      clearDropIndicators();
      setDragActiveMode(false);
      const spotId = appState.dragPayload?.spotId || e.dataTransfer.getData('text/plain');
      if (spotId && pill.dataset.dayId) assignSpotToDay(spotId, pill.dataset.dayId);
    });

    const overviewEl = document.getElementById('plannerOverviewView');
    overviewEl?.addEventListener('dragover', (e) => {
      const dayCard = e.target.closest('[data-overview-day-drop]');
      if (!dayCard) return;
      e.preventDefault();
      dayCard.classList.add('drag-over-zone');
    });
    overviewEl?.addEventListener('drop', (e) => {
      const dayCard = e.target.closest('[data-overview-day-drop]');
      if (!dayCard) return;
      e.preventDefault();
      clearDropIndicators();
      setDragActiveMode(false);
      const targetDayId = dayCard.dataset.overviewDayDrop;
      const spotId = appState.dragPayload?.spotId || e.dataTransfer.getData('text/plain');
      if (spotId && targetDayId) assignSpotToDay(spotId, targetDayId);
    });

    // ---- Smooth Mobile / iPhone Touch Drag-to-Reorder (via dedicated Left Grip Handle!) ----
    let touchDrag = null;

    function finishTouchDrag(commit) {
      if (!touchDrag) return;
      const { card, ghost, dayId, spotId, targetIdx, startIdx } = touchDrag;
      card?.classList.remove('dragging-item');
      ghost?.remove();
      clearDropIndicators();
      setDragActiveMode(false);
      touchDrag = null;
      if (commit && Number.isFinite(targetIdx) && targetIdx !== startIdx && targetIdx !== startIdx + 1) {
        window.TravelCopilot?.haptic(14);
        reorderSpotByDrop(dayId, spotId, targetIdx);
      }
    }

    document.addEventListener(
      'touchstart',
      (e) => {
        if (!isAdmin()) return;
        const handle = e.target.closest('[data-touch-drag-handle]');
        if (!handle) return;
        const card = handle.closest('.timeline-item');
        if (!card || !e.touches || e.touches.length !== 1) return;

        e.preventDefault();
        const touch = e.touches[0];
        const rect = card.getBoundingClientRect();
        const spotId = card.dataset.spotId;
        const dayId = card.dataset.dayId;
        const startIdx = Number(card.dataset.index);
        const spotObj = appState.items.find((i) => i.id === spotId);

        const ghost = document.createElement('div');
        ghost.className = 'touch-drag-ghost';
        ghost.style.width = `${Math.min(rect.width, window.innerWidth - 28)}px`;
        ghost.style.left = `${Math.max(14, rect.left)}px`;
        ghost.style.top = `${touch.clientY - 28}px`;
        ghost.innerHTML = `<div class="flex items-center gap-2 text-xs font-black"><span class="text-[#a87e34] shrink-0">${ico('grip', 'w-4 h-4')}</span><span class="leading-snug break-words">${escapeHtml(spotObj?.title || '拖曳排序中')}</span></div>`;
        document.body.appendChild(ghost);

        card.classList.add('dragging-item');
        setDragActiveMode(true, `拖曳「${spotObj?.title || '景點'}」· 上下移動手指，放開完成排序`);
        window.TravelCopilot?.haptic(12);

        touchDrag = {
          card,
          ghost,
          dayId,
          spotId,
          startIdx,
          targetIdx: startIdx
        };
      },
      { passive: false }
    );

    document.addEventListener(
      'touchmove',
      (e) => {
        if (!touchDrag || !e.touches || e.touches.length !== 1) return;
        e.preventDefault();
        const touch = e.touches[0];
        touchDrag.ghost.style.top = `${touch.clientY - 28}px`;

        // Auto-scroll main container gently when near viewport top/bottom
        const scroller = document.getElementById('appMainScroll');
        if (scroller) {
          if (touch.clientY < 115) scroller.scrollTop -= 12;
          else if (touch.clientY > window.innerHeight - 115) scroller.scrollTop += 12;
        }

        clearDropIndicators();
        const zone = document.getElementById('dayTimelineDropzone');
        zone?.classList.add('drag-over-zone');

        const cards = Array.from(document.querySelectorAll('#dayTimelineDropzone .timeline-item'));
        let bestIdx = cards.length;
        for (let i = 0; i < cards.length; i++) {
          const r = cards[i].getBoundingClientRect();
          if (touch.clientY < r.top + r.height / 2) {
            bestIdx = Number(cards[i].dataset.index);
            cards[i].classList.add('drop-before');
            break;
          } else if (i === cards.length - 1) {
            bestIdx = Number(cards[i].dataset.index) + 1;
            cards[i].classList.add('drop-after');
          }
        }
        touchDrag.targetIdx = bestIdx;
      },
      { passive: false }
    );

    document.addEventListener('touchend', () => finishTouchDrag(true));
    document.addEventListener('touchcancel', () => finishTouchDrag(false));
  }

  // =========================================================================
  // Web Push Notifications (iOS 16.4+ PWA & Desktop)
  // =========================================================================
  let swRegistration = null;
  let currentPushSubscription = null;
  let deferredInstallPrompt = null;
  const ONBOARD_DISMISS_KEY = 'reelstrip_onboard_dismissed_v1';

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    const nativeBtn = document.getElementById('btnOnboardNativeInstall');
    if (nativeBtn) nativeBtn.classList.remove('hidden');
  });

  async function maybeShowOnboardingPrompt() {
    if (localStorage.getItem(ONBOARD_DISMISS_KEY) === '1') return;

    const ios = isIosDevice();
    const standalone = isStandalonePwa();
    const supportsPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

    let alreadySubscribed = false;
    if (swRegistration?.pushManager) {
      try {
        currentPushSubscription = await swRegistration.pushManager.getSubscription();
        alreadySubscribed = Boolean(currentPushSubscription) && Notification?.permission === 'granted';
      } catch {}
    }

    // If already installed (or desktop) AND already subscribed to push, no need to prompt!
    if (alreadySubscribed && (standalone || !ios)) return;

    const modal = document.getElementById('onboardingPwaModal');
    const titleEl = document.getElementById('onboardTitle');
    const subEl = document.getElementById('onboardSubtitle');
    const installCard = document.getElementById('onboardInstallCard');
    const iosSteps = document.getElementById('onboardIosSteps');
    const nativeInstallBtn = document.getElementById('btnOnboardNativeInstall');
    const pushBtn = document.getElementById('btnOnboardEnablePush');
    const pushDesc = document.getElementById('onboardPushDesc');
    if (!modal) return;

    if (ios && !standalone) {
      // Stage 1 on iPhone Safari: guide to Add to Home Screen first
      titleEl.textContent = '📲 加入 iPhone 主畫面，開啟新行程通知';
      subEl.textContent = 'Apple 規定 iPhone 需先「加入主畫面」並從桌面圖示開啟，才能接收鎖屏推播通知！';
      installCard?.classList.remove('hidden');
      iosSteps?.classList.remove('hidden');
      nativeInstallBtn?.classList.add('hidden');
      pushDesc.textContent = '完成上方「加入主畫面」後，從桌面開啟「JP Travel」圖示，系統會立刻跳出按鈕讓您一鍵開啟通知！';
      pushBtn.disabled = true;
      pushBtn.innerHTML = '<span>📱</span><span>加入主畫面並從桌面打開後即可開啟</span>';
    } else if (standalone) {
      // Stage 2 on iPhone Home Screen App (or installed PWA): focus directly on 1-tap Push Subscribe!
      titleEl.textContent = '🔔 開啟新行程即時推播通知？';
      subEl.textContent = '您已成功加入主畫面！立即開啟通知，每次 AI 解析出新行程攻略就會第一時間推播到鎖定畫面。';
      installCard?.classList.add('hidden');
      pushDesc.textContent = '點下方按鈕並按「允許」，之後新景點與行程更新都能第一時間收到提醒！';
      pushBtn.disabled = !supportsPush || Notification?.permission === 'denied';
      pushBtn.innerHTML =
        Notification?.permission === 'denied'
          ? '<span>🔕</span><span>通知權限已被封鎖（請至系統設定開啟）</span>'
          : '<span>🔔</span><span>立即訂閱並開啟通知</span>';
    } else {
      // Android / Desktop browser
      titleEl.textContent = '📲 安裝到主畫面並開啟新行程通知';
      subEl.textContent = '可安裝成專屬 App 圖示，並開啟新行程解析完成自動推播通知！';
      if (deferredInstallPrompt) {
        installCard?.classList.remove('hidden');
        iosSteps?.classList.add('hidden');
        nativeInstallBtn?.classList.remove('hidden');
      } else {
        installCard?.classList.add('hidden');
      }
      pushDesc.textContent = '開啟通知後，每次 IG 小飛機或 AI 解析出新景點小卡都會立即跳出系統提醒！';
      pushBtn.disabled = !supportsPush || Notification?.permission === 'denied';
      pushBtn.innerHTML =
        Notification?.permission === 'denied'
          ? '<span>🔕</span><span>通知權限已被封鎖</span>'
          : '<span>🔔</span><span>立即訂閱並開啟通知</span>';
    }

    modal.classList.remove('hidden');
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    return Uint8Array.from([...rawData].map((char) => char.charCodeAt(0)));
  }

  function isIosDevice() {
    return /iPhone|iPad|iPod/i.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function isStandalonePwa() {
    return window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator.standalone === true;
  }

  let swMessageBound = false;

  async function syncCurrentDevicePushBinding() {
    if (!('serviceWorker' in navigator)) return;
    try {
      if (!swRegistration) {
        swRegistration = await navigator.serviceWorker.register('/sw.js');
      }
      if (!swMessageBound) {
        swMessageBound = true;
        navigator.serviceWorker.addEventListener('message', (event) => {
          if (event.data?.type === 'OPEN_TAB' && event.data.tab) {
            switchTab(event.data.tab);
            fetchState({ silent: false });
          } else if (event.data?.type === 'PUSH_RECEIVED') {
            playNotificationChime('announcement');
            const p = event.data.payload || {};
            if (p.title) {
              showToast(`${p.title}${p.body ? ` · ${p.body}` : ''}`);
            }
            fetchState({ silent: true });
          }
        });
      }
      if (swRegistration.pushManager) {
        currentPushSubscription = await swRegistration.pushManager.getSubscription();
        // Crucial: Always re-bind this device's existing PushSubscription to the CURRENTLY logged-in user/role!
        // Prevents stale admin role on a traveler's device (which caused travelers to miss announcements & get admin spot alerts!)
        if (currentPushSubscription && Notification?.permission === 'granted' && appState.currentUser) {
          await fetch('/api/push/subscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ subscription: currentPushSubscription })
          }).catch(() => {});
        }
      }
      updatePushSheetUI();
    } catch (err) {
      console.warn('[Push] SW sync failed:', err);
    }
  }

  async function initServiceWorkerAndPush() {
    await syncCurrentDevicePushBinding();
  }

  async function updatePushSheetUI() {
    const titleEl = document.getElementById('pushStatusTitle');
    const descEl = document.getElementById('pushStatusDesc');
    const iosBox = document.getElementById('iosInstallGuideBox');
    const toggleBtn = document.getElementById('btnTogglePushSubscribe');
    const dotEl = document.getElementById('headerPushStatusDot');
    if (!titleEl || !descEl || !toggleBtn) return;

    const ios = isIosDevice();
    const standalone = isStandalonePwa();
    const supportsPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

    let serverSubCount = appState.meta?.pushSubscriberCount || 0;
    try {
      const r = await fetch('/api/push/public-key');
      const d = await r.json();
      if (d.ok) serverSubCount = d.subscriberCount || 0;
    } catch {}

    if (swRegistration?.pushManager) {
      try {
        currentPushSubscription = await swRegistration.pushManager.getSubscription();
      } catch {}
    }

    const isSubscribed = Boolean(currentPushSubscription) && Notification?.permission === 'granted';
    dotEl?.classList.toggle('hidden', !isSubscribed);

    if (ios && !standalone) {
      iosBox?.classList.remove('hidden');
      titleEl.textContent = '📱 偵測到您正在使用 iPhone 瀏覽器';
      descEl.textContent = 'Apple 規定 iPhone 必須先將本網站「加入主畫面」成 App 圖示，從桌面開啟後就能啟用鎖屏 Web 推播通知！';
      toggleBtn.disabled = true;
      toggleBtn.innerHTML = '<span>📱</span><span>請先加入主畫面再開啟</span>';
      return;
    }

    iosBox?.classList.toggle('hidden', !ios);

    if (!supportsPush) {
      titleEl.textContent = '⚠️ 此瀏覽器環境不支援 Web 推播';
      descEl.textContent = '請使用 iPhone Safari（加入主畫面，需 iOS 16.4 以上）或 Chrome / Edge 桌面瀏覽器開啟。';
      toggleBtn.disabled = true;
      toggleBtn.innerHTML = '<span>⚠️</span><span>目前裝置不支援</span>';
      return;
    }

    if (Notification.permission === 'denied') {
      titleEl.textContent = '🔕 此裝置已封鎖通知權限';
      descEl.textContent = '請至手機「設定 → 通知 → JP Travel」或瀏覽器網址列鎖頭重新開啟通知權限。';
      toggleBtn.disabled = true;
      toggleBtn.innerHTML = '<span>🔕</span><span>通知權限已封鎖</span>';
      return;
    }

    toggleBtn.disabled = false;
    if (isSubscribed) {
      titleEl.textContent = isAdmin() ? '✅ 已開啟管理者推播通知！' : '✅ 已開啟旅伴行程公告通知！';
      descEl.textContent = isAdmin()
        ? '靈感箱收到新 IG Reels 並解析完成時，會通知您的手機（不會打擾旅伴）。'
        : '管理者發佈重要行程公告或手動推送行程更新時，您的手機會第一時間收到通知！';
      toggleBtn.className = 'btn-soft py-3 px-4 rounded-xl text-xs sm:text-sm';
      toggleBtn.innerHTML = `${ico('bell-off', 'w-4 h-4')}<span>關閉此裝置推播</span>`;
    } else {
      titleEl.textContent = '🔔 尚未開啟此裝置推播通知';
      descEl.textContent = isAdmin()
        ? '開啟後，只有管理者本人會收到 IG 小飛機／靈感箱新景點解析通知。'
        : '開啟後，管理者發佈重要集合公告或更新行程通知時，會即時推播到您的手機！';
      toggleBtn.className = 'btn-gold py-3 px-4 rounded-xl text-xs sm:text-sm';
      toggleBtn.innerHTML = `${ico('bell', 'w-4 h-4')}<span>開啟推播通知</span>`;
    }
  }

  async function togglePushSubscription() {
    const toggleBtn = document.getElementById('btnTogglePushSubscribe');
    if (!swRegistration) {
      swRegistration = await navigator.serviceWorker.register('/sw.js');
    }
    await navigator.serviceWorker.ready;

    toggleBtn.disabled = true;
    try {
      if (currentPushSubscription) {
        const ep = currentPushSubscription.endpoint;
        await currentPushSubscription.unsubscribe();
        await fetch('/api/push/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: ep })
        });
        currentPushSubscription = null;
        showToast('🔕 已關閉此裝置的新行程推播');
      } else {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
          showToast('未允許通知權限，請於系統設定開啟', true);
          return;
        }
        const keyRes = await fetch('/api/push/public-key');
        const keyData = await keyRes.json();
        if (!keyData.ok || !keyData.publicKey) {
          throw new Error(keyData.error || '無法取得推播公鑰');
        }
        const sub = await swRegistration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(keyData.publicKey)
        });
        const saveRes = await fetch('/api/push/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subscription: sub })
        });
        const saveData = await saveRes.json();
        if (!saveData.ok) throw new Error(saveData.error || '儲存訂閱失敗');
        currentPushSubscription = sub;
        showToast('✅ 已開啟推播！之後分析完成會自動通知您的手機');
      }
    } catch (err) {
      showToast(`推播設定失敗：${err.message}`, true);
    } finally {
      toggleBtn.disabled = false;
      await updatePushSheetUI();
    }
  }

  // =========================================================================
  // Snowfall & Music Box
  // =========================================================================
  function initSnowfall() {
    const canvas = document.getElementById('snowCanvas');
    const toggleBtn = document.getElementById('btnToggleSnow');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);
    let rafId = null;

    const flakeCount = window.innerWidth < 768 ? 28 : 54;
    const flakes = Array.from({ length: flakeCount }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 1.1 + Math.random() * 2.2,
      vx: -0.3 + Math.random() * 0.6,
      vy: 0.35 + Math.random() * 0.9,
      alpha: 0.22 + Math.random() * 0.42
    }));

    function tick() {
      if (!appState.ui.snowEnabled) {
        ctx.clearRect(0, 0, width, height);
        rafId = null;
        return;
      }
      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) {
        f.x += f.vx + Math.sin(f.y * 0.01) * 0.2;
        f.y += f.vy;
        if (f.y > height + 6) {
          f.y = -6;
          f.x = Math.random() * width;
        }
        if (f.x > width + 6) f.x = -6;
        if (f.x < -6) f.x = width + 6;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(176, 198, 224, ${f.alpha})`;
        ctx.fill();
      }
      rafId = requestAnimationFrame(tick);
    }

    function applySnowUI() {
      canvas.classList.toggle('snow-hidden', !appState.ui.snowEnabled);
      if (toggleBtn) toggleBtn.style.opacity = appState.ui.snowEnabled ? '1' : '0.45';
      if (appState.ui.snowEnabled && !rafId) rafId = requestAnimationFrame(tick);
      else if (!appState.ui.snowEnabled) ctx.clearRect(0, 0, width, height);
    }

    toggleBtn?.addEventListener('click', () => {
      appState.ui.snowEnabled = !appState.ui.snowEnabled;
      localStorage.setItem('reelstrip_snow', appState.ui.snowEnabled ? 'on' : 'off');
      applySnowUI();
      showToast(appState.ui.snowEnabled ? '❄️ 飄雪特效已開啟' : '飄雪特效已關閉');
    });

    window.addEventListener('resize', () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    });
    applySnowUI();
  }

  function initMusicBox() {
    const audio = document.getElementById('bgAudioPlayer');
    const drawer = document.getElementById('musicDrawer');
    const headerBtn = document.getElementById('btnHeaderMusicToggle');
    const headerIcon = document.getElementById('headerMusicIcon');
    const closeBtn = document.getElementById('btnCloseMusicDrawer');
    const titleEl = document.getElementById('musicTrackTitle');
    const metaEl = document.getElementById('musicTrackMeta');
    const timeEl = document.getElementById('musicTimeLabel');
    const progressEl = document.getElementById('musicProgressBar');
    const volumeEl = document.getElementById('musicVolumeSlider');
    const playBtn = document.getElementById('btnMusicPlay');
    const prevBtn = document.getElementById('btnMusicPrev');
    const nextBtn = document.getElementById('btnMusicNext');
    const uploadBtn = document.getElementById('btnUploadLocalAudio');
    const fileInput = document.getElementById('localAudioFileInput');
    const spinIcon = document.getElementById('musicSpinIcon');
    const pillsEl = document.getElementById('musicTrackPills');
    if (!audio) return;

    let playlist = [
      { title: '雪國初航 · Winter Nocturne', url: '/music/song1.mp3', source: '內建冬日曲目' },
      { title: '札幌星夜 · Champagne Snow', url: '/music/song2.mp3', source: '內建冬日曲目' },
      { title: '函館港灣 · Warm Hearth', url: '/music/song3.mp3', source: '內建冬日曲目' }
    ];
    let currentIndex = 0;

    const fmtSec = (sec) => {
      if (!Number.isFinite(sec) || sec < 0) return '0:00';
      return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
    };

    const updatePlayUI = () => {
      playBtn.innerHTML = audio.paused ? ico('play', 'w-4 h-4') : ico('pause', 'w-4 h-4');
      spinIcon?.classList.toggle('music-spinning', !audio.paused);
      headerIcon?.classList.toggle('music-spinning', !audio.paused);
    };

    const renderPills = () => {
      if (!pillsEl) return;
      pillsEl.innerHTML = playlist
        .map(
          (t, i) => `
            <button type="button" data-track-idx="${i}" class="px-2.5 py-1 rounded-lg text-[10px] font-bold leading-snug ${
              i === currentIndex ? 'bg-[#c59b4e] text-[#121a2a]' : 'bg-white/10 text-slate-300'
            }">${i + 1}. ${escapeHtml(t.title.split('·')[0].trim())}</button>
          `
        )
        .join('');
    };

    const loadTrack = (idx, autoPlay = false) => {
      if (playlist.length === 0) return;
      currentIndex = ((idx % playlist.length) + playlist.length) % playlist.length;
      const track = playlist[currentIndex];
      audio.src = track.url;
      titleEl.textContent = track.title;
      metaEl.textContent = `曲目 ${currentIndex + 1} / ${playlist.length} · ${track.source}`;
      progressEl.value = 0;
      timeEl.textContent = '0:00 / 0:00';
      renderPills();
      if (autoPlay) audio.play().catch(() => {});
      updatePlayUI();
    };

    audio.volume = Number(localStorage.getItem('reelstrip_music_vol')) || 0.55;
    volumeEl.value = String(audio.volume);

    fetch('/api/music')
      .then((r) => r.json())
      .then((data) => {
        if (data.ok && Array.isArray(data.tracks) && data.tracks.length > 0) playlist = data.tracks;
        loadTrack(0, false);
      })
      .catch(() => loadTrack(0, false));

    headerBtn?.addEventListener('click', () => drawer?.classList.toggle('hidden'));
    closeBtn?.addEventListener('click', () => drawer?.classList.add('hidden'));
    playBtn?.addEventListener('click', () => {
      if (!audio.src) loadTrack(0, false);
      if (audio.paused) audio.play().catch(() => {});
      else audio.pause();
      updatePlayUI();
    });
    prevBtn?.addEventListener('click', () => loadTrack(currentIndex - 1, true));
    nextBtn?.addEventListener('click', () => loadTrack(currentIndex + 1, true));
    pillsEl?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-track-idx]');
      if (b) loadTrack(Number(b.dataset.trackIdx), true);
    });
    audio.addEventListener('play', updatePlayUI);
    audio.addEventListener('pause', updatePlayUI);
    audio.addEventListener('ended', () => loadTrack(currentIndex + 1, true));
    audio.addEventListener('timeupdate', () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        progressEl.value = Math.round((audio.currentTime / audio.duration) * 100);
        timeEl.textContent = `${fmtSec(audio.currentTime)} / ${fmtSec(audio.duration)}`;
      }
    });
    progressEl?.addEventListener('input', () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        audio.currentTime = (Number(progressEl.value) / 100) * audio.duration;
      }
    });
    volumeEl?.addEventListener('input', () => {
      audio.volume = Number(volumeEl.value);
      localStorage.setItem('reelstrip_music_vol', String(audio.volume));
    });
    uploadBtn?.addEventListener('click', () => fileInput.click());
    fileInput?.addEventListener('change', () => {
      const files = Array.from(fileInput.files || []);
      if (files.length === 0) return;
      const start = playlist.length;
      files.forEach((f) => playlist.push({ title: f.name.replace(/\.[^.]+$/, ''), url: URL.createObjectURL(f), source: '本機音樂' }));
      loadTrack(start, true);
      showToast(`🎵 已加入 ${files.length} 首本機音樂`);
      fileInput.value = '';
    });
  }

  // =========================================================================
  // Event Binding
  // =========================================================================
  function bindEvents() {
    // Auth Login & Logout Controls
    document.getElementById('authLoginForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = document.getElementById('authUsernameInput').value.trim();
      const password = document.getElementById('authPasswordInput').value;
      const btn = document.getElementById('btnAuthLoginSubmit');
      const errEl = document.getElementById('authErrorMsg');
      errEl?.classList.add('hidden');
      btn.disabled = true;
      btn.innerHTML = '<span>⏳</span><span>驗證身分中...</span>';

      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || '帳號或密碼錯誤');
        }
        document.getElementById('authPasswordInput').value = '';
        await enterAuthenticatedApp(data.user);
        showToast(`✨ 歡迎回來，${data.user.displayName}！`);
      } catch (err) {
        if (errEl) {
          errEl.textContent = `⚠️ ${err.message}`;
          errEl.classList.remove('hidden');
        }
      } finally {
        btn.disabled = false;
        btn.innerHTML = `${ico('lock', 'w-4 h-4')}<span>驗證身分並進入手帖</span>`;
      }
    });

    document.getElementById('btnLogout')?.addEventListener('click', async () => {
      try {
        // Detach this device's push endpoint from the logged-out account so switching roles/accounts never leaks pushes!
        if (currentPushSubscription?.endpoint) {
          await fetch('/api/push/unsubscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint: currentPushSubscription.endpoint })
          }).catch(() => {});
        }
        await fetch('/api/auth/logout', { method: 'POST' });
      } catch {}
      appState.currentUser = null;
      appState.items = [];
      appState.days = [];
      showAuthGate('');
      showToast('已安全登出帳號');
    });

    // Theme Switcher inside Spotlight
    document.getElementById('themeSwitcherGroup')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-theme-choice]');
      if (!btn) return;
      applyVisualTheme(btn.dataset.themeChoice, true);
      window.TravelCopilot?.haptic(10);
      const names = { aurora: '✨ 琉璃雪金', midnight: '🌌 暗夜極光 OLED', sakura: '🌸 京都暖櫻' };
      showToast(`🎨 已切換視覺主題：${names[btn.dataset.themeChoice] || btn.dataset.themeChoice}`);
    });

    // Transit Leg Editor Modal (Edit Transport Mode, Minutes, Route Note + In-App Zero-Redirect Google Maps & AI Transfer Planner!)
    let selectedTransitMode = 'subway';
    let transitEditContext = { fromSpot: null, toSpot: null, day: null };
    let lastModalPlannedRoutes = [];

    const buildGoogleMapsEmbedUrl = (fromSpot, toSpot, mode) => {
      const origin = fromSpot?.address && fromSpot.address.length > 4 ? `${fromSpot.title} ${fromSpot.address}` : `${fromSpot?.title || ''} ${fromSpot?.city || 'Japan'}`;
      const dest = toSpot?.address && toSpot.address.length > 4 ? `${toSpot.title} ${toSpot.address}` : `${toSpot?.title || ''} ${toSpot?.city || 'Japan'}`;
      const gmMode = TRANSIT_MODE_META[mode]?.gmapMode || 'transit';
      const dirflg = gmMode === 'walking' ? 'w' : gmMode === 'driving' ? 'd' : 'r';
      return `https://maps.google.com/maps?saddr=${encodeURIComponent(origin)}&daddr=${encodeURIComponent(dest)}&dirflg=${dirflg}&output=embed&hl=zh-TW`;
    };

    const updateTransitModalGmapsHref = () => {
      const linkEl = document.getElementById('btnTransitOpenGmaps');
      if (!linkEl || !transitEditContext.fromSpot || !transitEditContext.toSpot) return;
      const virtualTo = { ...transitEditContext.toSpot, transitFromPrev: { mode: selectedTransitMode } };
      linkEl.href = buildGoogleMapsLegUrl(transitEditContext.fromSpot, virtualTo);
      const wrap = document.getElementById('transitModalInlineWrap');
      const iframe = document.getElementById('transitModalMapIframe');
      if (wrap && !wrap.classList.contains('hidden') && iframe) {
        iframe.src = buildGoogleMapsEmbedUrl(transitEditContext.fromSpot, transitEditContext.toSpot, selectedTransitMode);
      }
    };

    const applyTransitModeBtnStyles = () => {
      document.querySelectorAll('.transit-mode-btn').forEach((btn) => {
        const active = btn.dataset.transitMode === selectedTransitMode;
        btn.classList.toggle('bg-[#162238]', active);
        btn.classList.toggle('text-[#edd6a3]', active);
        btn.classList.toggle('border-[#c59b4e]', active);
        btn.classList.toggle('bg-[#f4f3ee]', !active);
        btn.classList.toggle('text-slate-700', !active);
        btn.classList.toggle('border-slate-200', !active);
      });
      updateTransitModalGmapsHref();
    };

    const openTransitEditModal = (dayId, spotId) => {
      if (!isAdmin()) return;
      const day = appState.days.find((d) => d.id === dayId);
      if (!day) return;
      const idx = (day.spots || []).findIndex((s) => s.id === spotId);
      if (idx <= 0) return;
      const prevSpot = day.spots[idx - 1];
      const curSpot = day.spots[idx];
      const est = estimateTransit(prevSpot, curSpot);
      transitEditContext = { fromSpot: prevSpot, toSpot: curSpot, day };
      lastModalPlannedRoutes = [];

      document.getElementById('transitEditDayId').value = dayId;
      document.getElementById('transitEditSpotId').value = spotId;
      const legTitle = document.getElementById('transitEditLegTitle');
      if (legTitle) legTitle.textContent = `${prevSpot.title} → ${curSpot.title}`;

      selectedTransitMode = curSpot.transitFromPrev?.mode || est.mode || 'subway';
      applyTransitModeBtnStyles();
      document.getElementById('transitEditMinutesInput').value = String(
        Number.isFinite(Number(curSpot.transitFromPrev?.minutes)) ? curSpot.transitFromPrev.minutes : est.minutes
      );
      document.getElementById('transitEditRouteInput').value = curSpot.transitFromPrev?.route ?? est.route ?? '';
      document.getElementById('transitModalInlineWrap')?.classList.add('hidden');
      const cardsBox = document.getElementById('transitModalPlanCards');
      if (cardsBox) cardsBox.innerHTML = '';
      const autoOpenChk = document.getElementById('transitAutoOpenGmapsCheck');
      if (autoOpenChk) autoOpenChk.checked = false;
      document.getElementById('transitEditModal')?.classList.remove('hidden');
    };

    const closeTransitEditModal = () => document.getElementById('transitEditModal')?.classList.add('hidden');
    document.getElementById('btnCloseTransitEdit')?.addEventListener('click', closeTransitEditModal);
    document.getElementById('transitEditModal')?.addEventListener('click', (e) => {
      if (e.target.id === 'transitEditModal') closeTransitEditModal();
    });
    document.getElementById('transitModeGrid')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.transit-mode-btn');
      if (!btn) return;
      selectedTransitMode = btn.dataset.transitMode || 'subway';
      applyTransitModeBtnStyles();
      const minEl = document.getElementById('transitEditMinutesInput');
      if (selectedTransitMode === 'none' && minEl) minEl.value = '0';
      else if (selectedTransitMode === 'same_venue' && minEl && Number(minEl.value) > 15) minEl.value = '5';
    });
    document.querySelectorAll('[data-transit-min-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = Number(btn.dataset.transitMinPreset);
        const minEl = document.getElementById('transitEditMinutesInput');
        if (minEl) minEl.value = String(val);
        if (val === 0) {
          selectedTransitMode = 'none';
          applyTransitModeBtnStyles();
        }
      });
    });

    document.getElementById('btnTransitEmbedGmaps')?.addEventListener('click', () => {
      if (!transitEditContext.fromSpot || !transitEditContext.toSpot) return;
      document.getElementById('transitModalInlineWrap')?.classList.remove('hidden');
      const iframe = document.getElementById('transitModalMapIframe');
      if (iframe) {
        iframe.src = buildGoogleMapsEmbedUrl(transitEditContext.fromSpot, transitEditContext.toSpot, selectedTransitMode);
      }
      updateTransitModalGmapsHref();
    });

    document.getElementById('btnTransitAiSuggest')?.addEventListener('click', async () => {
      if (!transitEditContext.fromSpot || !transitEditContext.toSpot) return;
      const btn = document.getElementById('btnTransitAiSuggest');
      btn.disabled = true;
      btn.innerHTML = '<span>⏳</span><span>站內查詢 Google 路線與轉乘中...</span>';
      try {
        const gmMode = TRANSIT_MODE_META[selectedTransitMode]?.gmapMode || 'transit';
        const origin = `${transitEditContext.fromSpot.title} ${transitEditContext.fromSpot.address || transitEditContext.fromSpot.city || ''}`.trim();
        const destination = `${transitEditContext.toSpot.title} ${transitEditContext.toSpot.address || transitEditContext.toSpot.city || ''}`.trim();
        const res = await fetch('/api/transit/plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            origin,
            destination,
            mode: gmMode,
            departureDate: transitEditContext.day?.date || '',
            city: transitEditContext.day?.city || '東京'
          })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || '查詢失敗');

        document.getElementById('transitModalInlineWrap')?.classList.remove('hidden');
        const iframe = document.getElementById('transitModalMapIframe');
        if (iframe && data.googleMapsEmbedUrl) iframe.src = data.googleMapsEmbedUrl;

        lastModalPlannedRoutes = Array.isArray(data.routes) ? data.routes : [];
        const cardsBox = document.getElementById('transitModalPlanCards');
        if (cardsBox) {
          cardsBox.innerHTML = lastModalPlannedRoutes
            .map(
              (r, idx) => `
                <button type="button" data-pick-modal-route="${idx}" class="w-full text-left p-2.5 rounded-xl border ${idx === 0 ? 'border-[#c59b4e] bg-[#fffdf6]' : 'border-slate-200 bg-white'} hover:border-[#c59b4e] transition space-y-1">
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-black text-[#141c2b] text-[11.5px]">${escapeHtml(r.title)}</span>
                    <span class="px-2 py-0.5 rounded-full bg-[#162238] text-[#edd6a3] text-[10px] font-black shrink-0">${r.totalMinutes} 分${r.fareText ? ` · ${escapeHtml(r.fareText.slice(0, 14))}` : ''}</span>
                  </div>
                  <div class="text-[10.5px] text-slate-600">${(r.steps || []).map((st) => `${st.line}(${st.minutes}分)`).join(' → ')}</div>
                </button>
              `
            )
            .join('');
        }
        if (lastModalPlannedRoutes[0]) {
          const top = lastModalPlannedRoutes[0];
          selectedTransitMode = top.recommendedMode || selectedTransitMode;
          applyTransitModeBtnStyles();
          document.getElementById('transitEditMinutesInput').value = String(top.totalMinutes);
          document.getElementById('transitEditRouteInput').value = top.summaryRouteNote || top.title || '';
          showToast(`✨ 已直接導入推薦轉乘：${top.totalMinutes} 分鐘（${top.summaryRouteNote}）`);
        }
      } catch (err) {
        showToast(err.message, true);
      } finally {
        btn.disabled = false;
        btn.innerHTML = `${ico('sparkles', 'w-3.5 h-3.5 text-[#a87e34]')}<span>站內查轉乘＆自動帶入</span>`;
      }
    });

    document.getElementById('transitModalPlanCards')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick-modal-route]');
      if (!b) return;
      const r = lastModalPlannedRoutes[Number(b.dataset.pickModalRoute)];
      if (!r) return;
      selectedTransitMode = r.recommendedMode || selectedTransitMode;
      applyTransitModeBtnStyles();
      document.getElementById('transitEditMinutesInput').value = String(r.totalMinutes);
      document.getElementById('transitEditRouteInput').value = r.summaryRouteNote || r.title || '';
      showToast(`已切換套用方案：${r.title}（${r.totalMinutes} 分）`);
    });

    // ---- Dedicated In-App Zero-Redirect Google Maps Transit Planner Panel ----
    let lastStandalonePlannedRoutes = [];

    const runInAppTransitPlanner = async (origin, destination, mode = 'transit') => {
      const area = document.getElementById('transitPlanResultArea');
      const iframe = document.getElementById('transitPlannerIframe');
      const extLink = document.getElementById('transitPlanExternalGmapsLink');
      const badge = document.getElementById('transitPlanSourceBadge');
      const box = document.getElementById('transitPlannerResults');
      const btn = document.getElementById('btnRunTransitPlan');

      if (!origin || !destination) return showToast('請輸入起點與終點', true);

      area?.classList.remove('hidden');
      const dirflg = mode === 'walking' ? 'w' : mode === 'driving' ? 'd' : 'r';
      if (iframe) {
        iframe.src = `https://maps.google.com/maps?saddr=${encodeURIComponent(origin)}&daddr=${encodeURIComponent(destination)}&dirflg=${dirflg}&output=embed&hl=zh-TW`;
      }
      if (extLink) {
        extLink.href = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}&travelmode=${mode}`;
      }
      if (box) {
        box.innerHTML = `<div class="washi-card p-6 text-center text-xs font-bold text-[#a87e34]">⏳ 正在整理日本逐段轉乘班次、車資與出口提醒...</div>`;
      }
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span>⏳</span><span>查詢轉乘中...</span>';
      }

      try {
        const activeDay = appState.days.find((d) => d.id === appState.ui.activeDayId);
        const res = await fetch('/api/transit/plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            origin,
            destination,
            mode,
            departureDate: activeDay?.date || '',
            city: activeDay?.city || ''
          })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || '查詢失敗');
        if (badge) badge.textContent = `📡 資料來源：${data.source || 'Google Maps ＋ AI 轉乘引擎'}`;
        if (iframe && data.googleMapsEmbedUrl) iframe.src = data.googleMapsEmbedUrl;
        if (extLink && data.googleMapsExternalUrl) extLink.href = data.googleMapsExternalUrl;

        lastStandalonePlannedRoutes = Array.isArray(data.routes) ? data.routes : [];
        const stepIcon = { walk: '🚶', subway: '🚇', shinkansen: '🚄', bus: '🚌', taxi: '🚕', flight: '✈️' };
        if (box) {
          box.innerHTML =
            lastStandalonePlannedRoutes.length > 0
              ? lastStandalonePlannedRoutes
                  .map(
                    (r, rIdx) => `
                      <div class="washi-card p-4 space-y-3 text-xs border-l-4 ${rIdx === 0 ? 'border-l-[#c59b4e]' : 'border-l-sky-500'}">
                        <div class="flex flex-wrap items-start justify-between gap-2">
                          <div class="space-y-1">
                            <div class="flex flex-wrap items-center gap-1.5">
                              <span class="px-2 py-0.5 rounded-full bg-[#162238] text-[#edd6a3] text-[10px] font-black">${rIdx === 0 ? '👑 推薦方案' : `備選方案 ${rIdx + 1}`}</span>
                              ${r.jrPassCovered ? '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">✓ 適用 JR Pass</span>' : ''}
                            </div>
                            <h4 class="text-sm font-black text-[#141c2b]">${escapeHtml(r.title)}</h4>
                          </div>
                          <div class="text-right shrink-0">
                            <div class="text-base font-black text-[#162238]">約 ${r.totalMinutes} 分鐘</div>
                            <div class="text-[11px] font-bold text-[#a87e34]">${escapeHtml(r.fareText || '')}${r.distanceText ? ` · ${escapeHtml(r.distanceText)}` : ''}</div>
                          </div>
                        </div>

                        <div class="space-y-2 border-l-2 border-dashed border-[#c59b4e]/60 pl-3 ml-1">
                          ${(r.steps || [])
                            .map(
                              (st) => `
                                <div class="p-2 rounded-xl bg-[#f7f6f1] border border-slate-200/70 space-y-0.5">
                                  <div class="flex items-center justify-between gap-2">
                                    <span class="font-black text-[#141c2b]">${stepIcon[st.type] || '🚃'} ${escapeHtml(st.line)}</span>
                                    <span class="font-mono font-bold text-[#a87e34] shrink-0">${st.minutes} 分</span>
                                  </div>
                                  ${st.from || st.to ? `<div class="text-[11px] font-bold text-slate-700">${escapeHtml(st.from)} → ${escapeHtml(st.to)}</div>` : ''}
                                  ${st.detail ? `<div class="text-[11px] text-slate-500">${escapeHtml(st.detail)}</div>` : ''}
                                </div>
                              `
                            )
                            .join('')}
                        </div>

                        ${
                          (r.tips || []).length > 0
                            ? `<div class="p-2.5 rounded-xl bg-[#fbf4e4]/80 text-[11px] text-[#75541a] font-medium space-y-0.5">${r.tips.map((t) => `<div>✦ ${escapeHtml(t)}</div>`).join('')}</div>`
                            : ''
                        }

                        ${
                          isAdmin()
                            ? `<div class="flex items-center justify-end gap-2 pt-1 border-t border-slate-100">
                                 <button type="button" data-apply-planned-route="${rIdx}" class="btn-gold px-3.5 py-2 rounded-xl text-xs">
                                   ${ico('download', 'w-3.5 h-3.5')}<span>一鍵導入行程通勤</span>
                                 </button>
                               </div>`
                            : ''
                        }
                      </div>
                    `
                  )
                  .join('')
              : `<div class="washi-card p-5 text-center text-xs text-slate-500">已於左側載入 Google Maps 路線地圖，可直接縮放檢視！</div>`;
        }
      } catch (err) {
        if (box) box.innerHTML = `<div class="washi-card p-4 text-xs font-bold text-red-600">⚠️ ${escapeHtml(err.message)}</div>`;
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = `${ico('route', 'w-4 h-4')}<span>站內查路線（免跳轉）</span>`;
        }
      }
    };

    document.getElementById('btnSwapTransitPlan')?.addEventListener('click', () => {
      const o = document.getElementById('transitPlanOriginInput');
      const d = document.getElementById('transitPlanDestInput');
      if (o && d) {
        const tmp = o.value;
        o.value = d.value;
        d.value = tmp;
      }
    });
    document.querySelectorAll('[data-quick-route]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [orig, dest] = (btn.dataset.quickRoute || '').split('|');
        document.getElementById('transitPlanOriginInput').value = orig || '';
        document.getElementById('transitPlanDestInput').value = dest || '';
        runInAppTransitPlanner(orig, dest, document.getElementById('transitPlanModeSelect')?.value || 'transit');
      });
    });
    document.getElementById('transitPlannerForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      runInAppTransitPlanner(
        document.getElementById('transitPlanOriginInput')?.value.trim(),
        document.getElementById('transitPlanDestInput')?.value.trim(),
        document.getElementById('transitPlanModeSelect')?.value || 'transit'
      );
    });
    document.getElementById('transitPlannerResults')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-apply-planned-route]');
      if (!btn || !isAdmin()) return;
      const r = lastStandalonePlannedRoutes[Number(btn.dataset.applyPlannedRoute)];
      if (!r) return;
      const spotId = document.getElementById('transitPlanApplySpotSelect')?.value;
      if (!spotId) {
        showToast('請先在上方下拉選單選擇要導入哪一段行程站點！', true);
        document.getElementById('transitPlanApplySpotSelect')?.focus();
        return;
      }
      const patchObj = {
        mode: r.recommendedMode || 'subway',
        minutes: r.totalMinutes,
        route: r.summaryRouteNote || r.title
      };
      const applyPatch = (obj) => {
        if (obj) obj.transitFromPrev = { ...patchObj };
      };
      applyPatch(appState.items.find((i) => i.id === spotId));
      appState.days.forEach((d) => applyPatch((d.spots || []).find((s) => s.id === spotId)));
      flagItineraryUpdated(`已導入轉乘路線：${patchObj.route}（${patchObj.minutes}分）`);
      persistState(`✅ 已將「${patchObj.route} · ${patchObj.minutes} 分鐘」導入行程時間軸！`);
      switchTab('planner');
    });

    document.getElementById('btnSpotOpenTransitPlanner')?.addEventListener('click', () => {
      document.getElementById('spotlightSheet')?.classList.add('hidden');
      switchTab('guide');
      switchGuidePanel('transit');
    });
    document.getElementById('btnResetTransitAuto')?.addEventListener('click', () => {
      const spotId = document.getElementById('transitEditSpotId').value;
      const clearOverride = (obj) => {
        if (obj) delete obj.transitFromPrev;
      };
      clearOverride(appState.items.find((i) => i.id === spotId));
      appState.days.forEach((d) => clearOverride((d.spots || []).find((s) => s.id === spotId)));
      closeTransitEditModal();
      persistState('↺ 已恢復此段通勤為系統自動估算');
    });
    document.getElementById('transitEditForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const spotId = document.getElementById('transitEditSpotId').value;
      const mins = selectedTransitMode === 'none' ? 0 : Math.max(0, Math.round(Number(document.getElementById('transitEditMinutesInput').value) || 0));
      const route = document.getElementById('transitEditRouteInput').value.trim();
      const autoOpenGmaps = Boolean(document.getElementById('transitAutoOpenGmapsCheck')?.checked);
      const patchObj = { mode: selectedTransitMode, minutes: mins, route };

      const applyPatch = (obj) => {
        if (obj) obj.transitFromPrev = { ...patchObj };
      };
      applyPatch(appState.items.find((i) => i.id === spotId));
      appState.days.forEach((d) => applyPatch((d.spots || []).find((s) => s.id === spotId)));

      const gmapUrl =
        autoOpenGmaps && transitEditContext.fromSpot && transitEditContext.toSpot
          ? buildGoogleMapsLegUrl(transitEditContext.fromSpot, { ...transitEditContext.toSpot, transitFromPrev: patchObj })
          : '';

      closeTransitEditModal();
      const modeName = TRANSIT_MODE_META[selectedTransitMode]?.name || '交通';
      flagItineraryUpdated(`已更新交通方式：${modeName} ${mins} 分鐘`);
      persistState(`✅ 已更新交通：${modeName} ${mins} 分鐘${route ? `（${route}）` : ''}`);
      if (gmapUrl) window.open(gmapUrl, '_blank', 'noopener');
    });

    // Deals & Coupons Shortcuts
    document.getElementById('btnSpotOpenDeals')?.addEventListener('click', () => {
      document.getElementById('spotlightSheet')?.classList.add('hidden');
      switchTab('guide');
      switchGuidePanel('deals');
    });
    document.getElementById('btnShowTaxFreeCouponCard')?.addEventListener('click', () => {
      openTaxiCard({
        badge: '🎟️ 賣場結帳免稅＋用券出示卡',
        jpPrompt: '給結帳店員看（免稅＋使用折價券）',
        mainText: '免税とこちらのクーポンを使いたいです。',
        subText: 'パスポートはこちらです。（我要辦免稅並使用這張折價券，這是我的護照！）',
        speakText: '免税とこちらのクーポンを使いたいです。パスポートはこちらです。',
        copyTarget: '免税とこちらのクーポンを使いたいです。'
      });
    });

    // Admin AI Executive Assistant Window (Natural Language -> Live Itinerary Mutations + 1-Tap Undo + Voice!)
    const renderAiAssistantChat = () => {
      const box = document.getElementById('aiAssistantMessages');
      if (!box) return;
      if (appState.assistantHistory.length === 0) {
        box.innerHTML = `
          <div class="chat-bubble-ai p-3.5 text-xs sm:text-[13px] leading-relaxed space-y-2 shadow-sm">
            <div class="flex items-center gap-1.5 text-[11px] font-black text-[#a87e34]">
              ${ico('sparkles', 'w-3.5 h-3.5')}<span>AI 私人行程總管助理 · 隨時待命</span>
            </div>
            <p>嗨！我是你的專屬行程助理，你只要像聊天一樣直接告訴我，我就會<strong>直接幫你改好行程並同步到雲端</strong>：</p>
            <ul class="space-y-1 text-slate-600 pl-3 list-disc">
              <li><strong>住宿調整：</strong>「1/2 當天已回台灣沒有住宿，幫我拿掉」「把札幌飯店備註加上已含早餐」</li>
              <li><strong>行程編排：</strong>「把〇〇移到 Day 5 晚上 19:00」「幫我在 Day 3 下午加個清酒博物館」</li>
              <li><strong>時間／航班／記帳：</strong>「Day 4 改成 08:30 出發」「去程航班改星宇 JX800」「記一筆 Day 4 湯咖哩 3600 日圓」</li>
            </ul>
            <p class="text-[11px] text-slate-400">🛡️ 每次修改都會附上「一鍵復原」按鈕，放心大膽交代給我吧！</p>
          </div>
        `;
        return;
      }

      box.innerHTML = appState.assistantHistory
        .map((m) => {
          if (m.role === 'user') {
            return `<div class="flex justify-end"><div class="chat-bubble-user px-3.5 py-2.5 text-xs sm:text-[13px] max-w-[85%] leading-relaxed">${escapeHtml(m.text)}</div></div>`;
          }
          const formatted = escapeHtml(m.text)
            .replace(/\*\*(.+?)\*\*/g, '<strong class="font-extrabold text-[#141c2b]">$1</strong>')
            .replace(/\n/g, '<br/>');
          const logsHtml =
            Array.isArray(m.executedLogs) && m.executedLogs.length > 0
              ? `<div class="mt-2.5 p-2.5 rounded-xl bg-emerald-50/90 border border-emerald-200 space-y-1.5 text-[11.5px] text-emerald-900">
                   <div class="flex items-center justify-between gap-2">
                     <span class="font-black inline-flex items-center gap-1">${ico('check-circle', 'w-3.5 h-3.5 text-emerald-600')}<span>已自動套用 ${m.executedLogs.length} 項調整</span></span>
                     ${
                       m.undoId && !m.undone
                         ? `<button type="button" data-assistant-undo="${escapeHtml(m.undoId)}" class="px-2 py-0.5 rounded-lg bg-white border border-emerald-300 text-emerald-800 hover:bg-red-50 hover:text-red-700 hover:border-red-200 font-extrabold text-[10.5px] inline-flex items-center gap-1 transition">${ico('undo', 'w-3 h-3')}<span>復原</span></button>`
                         : m.undone
                           ? `<span class="text-[10px] text-slate-400 font-bold">已復原</span>`
                           : ''
                     }
                   </div>
                   <ul class="space-y-0.5 pl-4 list-disc text-[11px] text-emerald-800">
                     ${m.executedLogs.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}
                   </ul>
                 </div>`
              : '';
          return `
            <div class="flex justify-start">
              <div class="chat-bubble-ai px-3.5 py-3 text-xs sm:text-[13px] max-w-[92%] leading-relaxed shadow-sm">
                <div class="flex items-center justify-between gap-2 mb-1">
                  <span class="text-[10px] font-black text-[#a87e34]">✨ AI 執行助理</span>
                  ${m.modelUsed ? `<span class="text-[9.5px] text-slate-400">${escapeHtml(m.modelUsed)}</span>` : ''}
                </div>
                <div>${formatted}</div>
                ${logsHtml}
              </div>
            </div>
          `;
        })
        .join('');
      box.scrollTop = box.scrollHeight;
    };

    const openAiAssistantSheet = () => {
      if (!isAdmin()) return;
      renderAiAssistantChat();
      document.getElementById('aiAssistantSheet')?.classList.remove('hidden');
      setTimeout(() => document.getElementById('aiAssistantInput')?.focus(), 140);
    };

    const sendAiAssistantCommand = async (rawText) => {
      const msg = String(rawText || '').trim();
      if (!msg || !isAdmin()) return;
      const inputEl = document.getElementById('aiAssistantInput');
      const sendBtn = document.getElementById('btnSendAiAssistant');

      const historyPayload = appState.assistantHistory.slice(-6).map((h) => ({ role: h.role, text: h.text }));
      appState.assistantHistory.push({ role: 'user', text: msg });
      appState.assistantHistory.push({ role: 'assistant', text: '正在檢視行程並為你處理中...' });
      if (inputEl) inputEl.value = '';
      if (sendBtn) sendBtn.disabled = true;
      renderAiAssistantChat();

      try {
        const res = await fetch('/api/admin/assistant/command', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: msg,
            history: historyPayload,
            activeDayId: appState.ui.activeDayId
          })
        });
        const data = await res.json();
        appState.assistantHistory.pop();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'AI 助理暫時無法執行');
        }
        appState.assistantHistory.push({
          role: 'assistant',
          text: data.reply || '已完成您的指示！',
          executedLogs: Array.isArray(data.executedLogs) ? data.executedLogs : [],
          undoId: data.undoId || '',
          undone: false,
          modelUsed: data.modelUsed || ''
        });
        if (data.state) applyServerState(data.state, { silent: true });
        if (Array.isArray(data.executedLogs) && data.executedLogs.length > 0) {
          flagItineraryUpdated(data.executedLogs[0]);
          showToast(`✨ AI 助理已完成 ${data.executedLogs.length} 項行程調整`);
        }
      } catch (err) {
        appState.assistantHistory.pop();
        appState.assistantHistory.push({ role: 'assistant', text: `⚠️ ${err.message}` });
      } finally {
        if (sendBtn) sendBtn.disabled = false;
        renderAiAssistantChat();
      }
    };

    document.getElementById('btnOpenAiAssistant')?.addEventListener('click', openAiAssistantSheet);
    document.getElementById('btnOpenAiAssistantFromGuide')?.addEventListener('click', openAiAssistantSheet);
    document.getElementById('btnCloseAiAssistant')?.addEventListener('click', () => {
      closeSheetSmooth('aiAssistantSheet');
    });
    document.getElementById('btnClearAiAssistant')?.addEventListener('click', () => {
      appState.assistantHistory = [];
      renderAiAssistantChat();
    });
    document.getElementById('aiAssistantQuickChips')?.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-ai-cmd]');
      if (!chip) return;
      const inp = document.getElementById('aiAssistantInput');
      if (inp) {
        inp.value = chip.dataset.aiCmd;
        inp.focus();
      }
    });
    document.getElementById('aiAssistantForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      sendAiAssistantCommand(document.getElementById('aiAssistantInput')?.value);
    });
    document.getElementById('aiAssistantMessages')?.addEventListener('click', async (e) => {
      const undoBtn = e.target.closest('[data-assistant-undo]');
      if (!undoBtn) return;
      const undoId = undoBtn.dataset.assistantUndo;
      undoBtn.disabled = true;
      try {
        const res = await fetch('/api/admin/assistant/undo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ undoId })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || '復原失敗');
        if (data.state) applyServerState(data.state, { silent: true });
        const msgObj = appState.assistantHistory.find((m) => m.undoId === undoId);
        if (msgObj) msgObj.undone = true;
        renderAiAssistantChat();
        showToast('↶ 已復原 AI 助理剛才的行程修改！');
      } catch (err) {
        showToast(err.message, true);
        undoBtn.disabled = false;
      }
    });

    // Optional Voice Input (Web Speech API zh-TW) for AI Assistant
    let voiceRec = null;
    document.getElementById('btnAiAssistantVoice')?.addEventListener('click', () => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        return showToast('此瀏覽器不支援網頁語音辨識，您可直接用手機鍵盤麥克風語音輸入喔！', true);
      }
      const btn = document.getElementById('btnAiAssistantVoice');
      if (voiceRec) {
        try { voiceRec.stop(); } catch {}
        voiceRec = null;
        btn?.classList.remove('!bg-red-100', '!border-red-300');
        return;
      }
      voiceRec = new SR();
      voiceRec.lang = 'zh-TW';
      voiceRec.interimResults = false;
      btn?.classList.add('!bg-red-100', '!border-red-300');
      showToast('🎤 請開始說話交代行程調整...');
      voiceRec.onresult = (ev) => {
        const text = ev.results?.[0]?.[0]?.transcript || '';
        const inp = document.getElementById('aiAssistantInput');
        if (inp && text) {
          inp.value = text;
          inp.focus();
        }
      };
      voiceRec.onerror = () => {
        showToast('語音辨識未成功，請再試一次', true);
      };
      voiceRec.onend = () => {
        voiceRec = null;
        btn?.classList.remove('!bg-red-100', '!border-red-300');
      };
      voiceRec.start();
    });

    // Admin Announcement Target Scope Toggle & Select All
    document.getElementById('annTargetScopeSelect')?.addEventListener('change', (e) => {
      document.getElementById('annTargetUsersWrap')?.classList.toggle('hidden', e.target.value !== 'selected');
    });
    document.getElementById('btnAnnSelectAllUsers')?.addEventListener('click', () => {
      document.querySelectorAll('.ann-user-chk').forEach((c) => (c.checked = true));
    });

    // Admin Announcement Sheet & Itinerary Update Push Prompt Controls
    document.getElementById('btnOpenAnnouncementSheet')?.addEventListener('click', () => openAnnouncementSheet());
    document.getElementById('btnCloseAnnouncementSheet')?.addEventListener('click', () => {
      document.getElementById('announcementSheet')?.classList.add('hidden');
    });
    document.getElementById('announcementSheet')?.addEventListener('click', (e) => {
      if (e.target.id === 'announcementSheet') document.getElementById('announcementSheet')?.classList.add('hidden');
    });
    document.getElementById('btnPromptDismissUpdate')?.addEventListener('click', () => {
      document.getElementById('itineraryUpdatePromptBar')?.classList.add('hidden');
      appState.pendingUpdateSummary = '';
    });
    document.getElementById('btnPromptSendUpdatePush')?.addEventListener('click', () => {
      document.getElementById('itineraryUpdatePromptBar')?.classList.add('hidden');
      openAnnouncementSheet(
        '🗓️ 行程已更新，請查看最新安排！',
        appState.pendingUpdateSummary || '管理者剛調整了行程時間與順序，打開 JP Travel即可查看最新路線。',
        'info'
      );
    });
    document.querySelectorAll('.ann-preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = btn.dataset.annPreset;
        if (p === 'update') {
          document.getElementById('annTitleInput').value = '🗓️ 行程時間已更新！';
          document.getElementById('annMessageInput').value = '管理者已更新最新每日行程與時間軸，請打開 JP Travel確認喔！';
          document.getElementById('annLevelSelect').value = 'info';
        } else if (p === 'meet') {
          document.getElementById('annTitleInput').value = '⏰ 集合時間提醒';
          document.getElementById('annMessageInput').value = '請大家準時於飯店大廳集合出發，記得帶護照、Suica 與暖暖包！';
          document.getElementById('annLevelSelect').value = 'urgent';
        } else if (p === 'weather') {
          document.getElementById('annTitleInput').value = '❄️ 今日氣溫與防滑提醒';
          document.getElementById('annMessageInput').value = '今日氣溫偏低且路面易結冰，出門記得穿防滑鞋、戴毛帽手套並備妥暖暖包。';
          document.getElementById('annLevelSelect').value = 'important';
        }
      });
    });
    document.getElementById('announcementForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('btnSubmitAnnouncement');
      const title = document.getElementById('annTitleInput').value.trim();
      const message = document.getElementById('annMessageInput').value.trim();
      const level = document.getElementById('annLevelSelect').value;
      const targetScope = document.getElementById('annTargetScopeSelect')?.value || 'travelers';
      const targetUserIds =
        targetScope === 'selected'
          ? Array.from(document.querySelectorAll('.ann-user-chk:checked')).map((c) => c.value)
          : [];
      const sendPush = document.getElementById('annSendPushCheck').checked;
      if (!title && !message) return;
      if (targetScope === 'selected' && targetUserIds.length === 0) {
        return showToast('請至少勾選 1 位要接收公告的成員', true);
      }

      btn.disabled = true;
      btn.textContent = '發佈與推播中...';
      try {
        const res = await fetch('/api/admin/announcements', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, message, level, targetScope, targetUserIds, sendPush })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || '發佈失敗');
        if (data.state) applyServerState(data.state, { silent: true });
        document.getElementById('announcementSheet')?.classList.add('hidden');
        document.getElementById('itineraryUpdatePromptBar')?.classList.add('hidden');
        const sent = data.pushResult?.sent || 0;
        if (sendPush && sent === 0) {
          showToast(`📢 公告已張貼在首頁（對象：${data.announcement.targetLabel}），但目前目標有 0 台裝置開啟推播，請提醒旅伴開啟推播！`, true);
        } else {
          showToast(sendPush ? `📢 公告已發佈（對象：${data.announcement.targetLabel}），並推播給 ${sent} 台裝置！` : `📢 公告已發佈給 ${data.announcement.targetLabel}！`);
        }
      } catch (err) {
        showToast(err.message, true);
      } finally {
        btn.disabled = false;
        btn.textContent = '📢 發佈公告並推播給旅伴';
      }
    });

    // Admin Account Management Sheet Events
    document.getElementById('btnOpenAccountsSheet')?.addEventListener('click', openAccountsSheet);
    document.getElementById('btnCloseAccountsSheet')?.addEventListener('click', () => document.getElementById('accountsSheet')?.classList.add('hidden'));
    document.getElementById('accountsSheet')?.addEventListener('click', (e) => {
      if (e.target.id === 'accountsSheet') document.getElementById('accountsSheet')?.classList.add('hidden');
    });
    document.getElementById('btnResetTravelerForm')?.addEventListener('click', resetTravelerForm);

    document.getElementById('travelerAccountForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = {
        id: document.getElementById('travEditId').value.trim(),
        username: document.getElementById('travUsername').value.trim(),
        role: document.getElementById('travRole')?.value || 'traveler',
        password: document.getElementById('travPassword').value,
        displayName: document.getElementById('travDisplayName').value.trim(),
        flightSeat: document.getElementById('travFlightSeat').value.trim(),
        roomInfo: document.getElementById('travRoomInfo').value.trim(),
        passInfo: document.getElementById('travPassInfo').value.trim(),
        personalNote: document.getElementById('travPersonalNote').value.trim()
      };
      try {
        const res = await fetch('/api/admin/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || '儲存失敗');
        appState.adminUsers = data.users || [];
        resetTravelerForm();
        renderAccountsSheet();
        const roleLabel = data.user.role === 'admin' ? '👑 管理者' : '🧳 旅行者';
        showToast(`✅ 已儲存 ${roleLabel}：${data.user.displayName}（${data.user.username}）`);
      } catch (err) {
        showToast(err.message, true);
      }
    });

    document.getElementById('adminPasswordForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const newUsername = document.getElementById('adminUsernameInput').value.trim();
      const displayName = document.getElementById('adminDisplayNameInput').value.trim();
      const newPassword = document.getElementById('adminNewPasswordInput').value;
      try {
        const res = await fetch('/api/admin/password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ newUsername, displayName, newPassword })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || '更新失敗');
        appState.adminUsers = data.users || [];
        applyRoleUI(data.user);
        document.getElementById('adminNewPasswordInput').value = '';
        renderAccountsSheet();
        showToast('🔐 已更新管理者帳號與密碼！');
      } catch (err) {
        showToast(err.message, true);
      }
    });

    document.getElementById('btnTravelerDayRoute')?.addEventListener('click', () => {
      const day = appState.days.find((d) => d.id === appState.ui.activeDayId);
      window.open(buildGoogleMapsDayRouteUrl(day), '_blank', 'noopener');
    });

    // Onboarding PWA & Push Prompt Events
    const closeOnboard = () => document.getElementById('onboardingPwaModal')?.classList.add('hidden');
    document.getElementById('btnCloseOnboarding')?.addEventListener('click', closeOnboard);
    document.getElementById('btnOnboardLater')?.addEventListener('click', closeOnboard);
    document.getElementById('btnOnboardNeverAgain')?.addEventListener('click', () => {
      localStorage.setItem(ONBOARD_DISMISS_KEY, '1');
      closeOnboard();
      showToast('已關閉首次提示，之後隨時可點右上角 🔔 開啟通知');
    });
    document.getElementById('onboardingPwaModal')?.addEventListener('click', (e) => {
      if (e.target.id === 'onboardingPwaModal') closeOnboard();
    });
    document.getElementById('btnOnboardNativeInstall')?.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      try {
        await deferredInstallPrompt.userChoice;
      } catch {}
      deferredInstallPrompt = null;
      document.getElementById('btnOnboardNativeInstall')?.classList.add('hidden');
    });
    document.getElementById('btnOnboardEnablePush')?.addEventListener('click', async () => {
      const btn = document.getElementById('btnOnboardEnablePush');
      btn.disabled = true;
      btn.innerHTML = '<span>⏳</span><span>正在啟用推播通知...</span>';
      try {
        if (!currentPushSubscription) {
          await togglePushSubscription();
        }
        if (currentPushSubscription) {
          localStorage.setItem(ONBOARD_DISMISS_KEY, '1');
          closeOnboard();
        }
      } finally {
        btn.disabled = false;
        btn.innerHTML = '<span>🔔</span><span>立即訂閱並開啟通知</span>';
      }
    });

    // Push Notification Sheet Controls
    document.getElementById('btnOpenPushSheet')?.addEventListener('click', () => {
      document.getElementById('pushSheet')?.classList.remove('hidden');
      updatePushSheetUI();
    });
    document.getElementById('btnClosePushSheet')?.addEventListener('click', () => {
      document.getElementById('pushSheet')?.classList.add('hidden');
    });
    document.getElementById('pushSheet')?.addEventListener('click', (e) => {
      if (e.target.id === 'pushSheet') document.getElementById('pushSheet')?.classList.add('hidden');
    });
    document.getElementById('btnTogglePushSubscribe')?.addEventListener('click', togglePushSubscription);
    document.getElementById('btnSendTestPush')?.addEventListener('click', async () => {
      const btn = document.getElementById('btnSendTestPush');
      btn.disabled = true;
      try {
        const res = await fetch('/api/push/test', { method: 'POST' });
        const data = await res.json();
        if (data.ok && data.sent > 0) {
          showToast(`📨 已發送測試推播給 ${data.sent} 台裝置！請查看手機通知`);
        } else if (data.ok && data.sent === 0) {
          showToast('目前尚無已訂閱的裝置，請先點左側「開啟新行程推播通知」', true);
        } else {
          showToast(data.error || '測試推播失敗', true);
        }
      } catch (err) {
        showToast(`發送失敗：${err.message}`, true);
      } finally {
        btn.disabled = false;
      }
    });

    // Primary Tabs (Desktop & Mobile Bottom Nav)
    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });
    document.querySelectorAll('[data-tab-jump]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tabJump));
    });
    document.getElementById('btnOpenQuickExport')?.addEventListener('click', () => switchTab('book'));

    // Live Now Radar & Time Simulation Controls
    document.getElementById('btnFocusNowSlot')?.addEventListener('click', () => {
      focusCurrentTimeSlot({ autoSwitchDay: true, scroll: true });
    });
    document.getElementById('btnToggleSimTime')?.addEventListener('click', () => {
      document.getElementById('simTimeControlBar')?.classList.toggle('hidden');
    });
    document.getElementById('btnApplySimTime')?.addEventListener('click', () => {
      const selDate = document.getElementById('simDateSelect')?.value || appState.days[0]?.date || '2026-12-22';
      const selTime = document.getElementById('simTimeInput')?.value || '10:15';
      appState.ui.simTimeEnabled = true;
      appState.ui.simDate = selDate;
      appState.ui.simTime = selTime;
      focusCurrentTimeSlot({ autoSwitchDay: true, scroll: true });
      showToast(`🎮 已切換模擬時間：${selDate} ${selTime}，自動定位至該時段！`);
    });
    document.getElementById('btnResetRealTime')?.addEventListener('click', () => {
      appState.ui.simTimeEnabled = false;
      document.getElementById('simTimeControlBar')?.classList.add('hidden');
      renderAll();
      showToast('⏱️ 已恢復真實日本時間（JST）');
    });

    // Planner View Modes (with Silky View Transition)
    document.getElementById('btnModeTimeline')?.addEventListener('click', () => {
      if (appState.ui.plannerMode === 'timeline') return;
      runSmoothTransition(() => {
        appState.ui.plannerMode = 'timeline';
        applyPlannerModeUI();
      }, { vtType: 'mode' });
    });
    document.getElementById('btnModeMap')?.addEventListener('click', () => {
      if (appState.ui.plannerMode === 'map') return;
      runSmoothTransition(() => {
        appState.ui.plannerMode = 'map';
        applyPlannerModeUI();
      }, { vtType: 'mode' });
    });
    document.getElementById('btnModeOverview')?.addEventListener('click', () => {
      if (appState.ui.plannerMode === 'overview') return;
      runSmoothTransition(() => {
        appState.ui.plannerMode = 'overview';
        applyPlannerModeUI();
      }, { vtType: 'mode' });
    });

    window.addEventListener('resize', () => {
      if (appState.ui.activeTab === 'planner') applyPlannerModeUI();
    });

    // Planner Day Controls
    document.getElementById('dayStartTimeInput')?.addEventListener('change', (e) => {
      const day = appState.days.find((d) => d.id === appState.ui.activeDayId);
      if (day) {
        day.startTime = e.target.value || '09:30';
        persistState(`已更新 D${day.dayNum} 出發時間：${day.startTime}`);
      }
    });
    document.getElementById('dayEndTimeInput')?.addEventListener('change', (e) => {
      const day = appState.days.find((d) => d.id === appState.ui.activeDayId);
      if (day) {
        day.endTime = e.target.value || '21:00';
        persistState(`已更新 D${day.dayNum} 結束上限：${day.endTime}`);
      }
    });
    document.getElementById('btnOpenQuickAddSheet')?.addEventListener('click', openQuickAddSheet);
    document.getElementById('btnOpenInterleave')?.addEventListener('click', openInterleaveModal);
    document.getElementById('btnReorderRoute')?.addEventListener('click', () => {
      const day = appState.days.find((d) => d.id === appState.ui.activeDayId);
      if (!day || day.spots.length <= 1) {
        showToast('當日至少需要 2 個景點才能順路重排');
        return;
      }
      reorderDaySpotsSmart(day);
      flagItineraryUpdated(`D${day.dayNum} 路線已順路重排`);
      persistState(`🔄 已完成 D${day.dayNum} 順路最佳化排序`);
    });
    document.getElementById('btnAskGuideForDay')?.addEventListener('click', () => {
      switchTab('guide');
      switchGuidePanel('ai');
      sendConciergeQuestion('請幫我健檢目前這一天的行程：會不會太趕、順不順路、冬季日落時間來得及嗎？並推薦順路美食或備案！');
    });
    document.getElementById('btnFitMapBounds')?.addEventListener('click', renderDayMap);
    document.getElementById('btnOpenGoogleDayRoute')?.addEventListener('click', () => {
      const day = appState.days.find((d) => d.id === appState.ui.activeDayId);
      window.open(buildGoogleMapsDayRouteUrl(day), '_blank', 'noopener');
    });

    // Inbox Controls
    document.getElementById('statusFilterGroup')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.status-filter-btn');
      if (!btn) return;
      appState.ui.statusFilter = btn.dataset.status;
      renderHeaderMeta();
      renderInbox();
    });
    document.getElementById('cityFilterSelect')?.addEventListener('change', (e) => {
      appState.ui.cityFilter = e.target.value;
      renderInbox();
    });
    const searchInputEl = document.getElementById('inboxSearchInput');
    const clearSearchBtn = document.getElementById('btnClearInboxSearch');
    searchInputEl?.addEventListener('input', (e) => {
      appState.ui.searchQuery = e.target.value;
      clearSearchBtn?.classList.toggle('hidden', !e.target.value);
      renderInbox();
    });
    clearSearchBtn?.addEventListener('click', () => {
      if (searchInputEl) searchInputEl.value = '';
      appState.ui.searchQuery = '';
      clearSearchBtn.classList.add('hidden');
      renderInbox();
      searchInputEl?.focus();
    });
    document.getElementById('btnSmartAutoSchedule')?.addEventListener('click', runSmartAutoScheduleAll);

    // Import Form
    document.getElementById('importForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const inputEl = document.getElementById('importInput');
      const btn = document.getElementById('btnImportSubmit');
      const val = inputEl.value.trim();
      if (!val) return showToast('請輸入 Reels 連結或旅遊筆記', true);

      btn.disabled = true;
      btn.innerHTML = '<span>⏳</span><span>AI 拆解中...</span>';
      try {
        const res = await fetch('/api/spots/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ input: val })
        });
        const data = await res.json();
        if (data.state) applyServerState(data.state, { silent: true });
        if (data.ok) {
          inputEl.value = '';
          showToast(`✨ 拆解完成！新增 ${data.spots.length} 張攻略小卡`);
        } else if (data.savedAsPending) {
          inputEl.value = '';
          showToast('🛡️ AI 繁忙中，已先存成待辨認小卡', true);
        } else {
          showToast(data.error || '解析失敗', true);
        }
      } catch (err) {
        showToast(`連線異常：${err.message}`, true);
      } finally {
        btn.disabled = false;
        btn.innerHTML = `${ico('sparkles', 'w-4 h-4')}<span>AI 拆解小卡</span>`;
      }
    });

    // Guide Sub-Nav
    document.getElementById('guideSubNav')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-guide-panel]');
      if (btn) switchGuidePanel(btn.dataset.guidePanel);
    });

    // AI Concierge Chat
    document.getElementById('conciergeForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      sendConciergeQuestion(document.getElementById('conciergeInput').value);
    });
    document.getElementById('conciergeQuickChips')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-quick-prompt]');
      if (!btn) return;
      const item = window.GUIDE_DATA?.quickPrompts?.[Number(btn.dataset.quickPrompt)];
      if (item) sendConciergeQuestion(item.text);
    });
    document.getElementById('btnClearChat')?.addEventListener('click', () => {
      appState.chatHistory = [];
      renderConciergeChat();
    });

    // Weather Refresh
    document.getElementById('btnRefreshWeather')?.addEventListener('click', () => {
      fetchLiveWeather().then(() => showToast('❄️ 已更新五城即時天氣'));
    });

    // Currency & Expense
    document.getElementById('calcJpyInput')?.addEventListener('input', updateCurrencyCalcFromJpy);
    document.getElementById('calcTwdInput')?.addEventListener('input', updateCurrencyCalcFromTwd);
    document.getElementById('currencyRateInput')?.addEventListener('input', (e) => {
      const r = Number(e.target.value);
      if (r > 0) {
        appState.tripMeta.currencyRate = r;
        updateCurrencyCalcFromJpy();
        renderMoneyPanel();
      }
    });
    document.querySelectorAll('.jpy-preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById('calcJpyInput').value = btn.dataset.jpyPreset;
        updateCurrencyCalcFromJpy();
      });
    });
    document.getElementById('expenseForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = document.getElementById('expenseTitleInput').value.trim();
      const amountJpy = Number(document.getElementById('expenseAmountInput').value);
      if (!title || !Number.isFinite(amountJpy) || amountJpy <= 0) return;
      appState.expenses.unshift({
        id: `exp_${Date.now().toString(36)}`,
        dayId: document.getElementById('expenseDaySelect').value,
        category: document.getElementById('expenseCatSelect').value,
        title,
        amountJpy,
        createdAt: new Date().toISOString()
      });
      document.getElementById('expenseTitleInput').value = '';
      document.getElementById('expenseAmountInput').value = '';
      persistState(`💴 已記帳：${title} ${formatYen(amountJpy)}`);
    });

    // Checklist Add (Admin updates shared list; Traveler updates personal isolated list)
    document.getElementById('checklistAddForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('checklistNewInput');
      const text = input.value.trim();
      if (!text) return;
      appState.checklist.unshift({
        id: `chk_${Date.now().toString(36)}`,
        category: isAdmin() ? '自訂備品' : '個人備品',
        text,
        checked: false
      });
      input.value = '';
      persistChecklistChange('🎒 已新增至打包清單');
    });

    // Vault Editor & Universal Multi-File AI Booking Import (PDFs, Multi-Images, Text/EML/HTML)
    let queuedBookingFiles = []; // [{ id, name, size, kind: 'image'|'pdf'|'text', mimeType, dataBase64, textContent, previewUrl, status, statusNote }]
    let selectedBookingTypeHint = 'auto';
    const closeHotelImport = () => document.getElementById('hotelAiImportModal')?.classList.add('hidden');

    const formatBytesShort = (bytes = 0) => {
      if (bytes < 1024) return `${bytes} B`;
      if (bytes < 1048576) return `${Math.round(bytes / 1024)} KB`;
      return `${(bytes / 1048576).toFixed(1)} MB`;
    };

    const renderQueuedBookingFiles = () => {
      const wrap = document.getElementById('bookingFilesQueueWrap');
      const listEl = document.getElementById('bookingFilesList');
      const countEl = document.getElementById('bookingFilesCount');
      const btnLabel = document.getElementById('hotelScreenshotBtnLabel');
      if (!wrap || !listEl) return;

      if (queuedBookingFiles.length === 0) {
        wrap.classList.add('hidden');
        if (btnLabel) btnLabel.textContent = '選擇或拖放多個檔案（支援 PDF、多張截圖、確認信）';
        return;
      }

      wrap.classList.remove('hidden');
      if (countEl) countEl.textContent = `已選取 ${queuedBookingFiles.length} 個檔案（點擊上方可繼續加選）`;
      if (btnLabel) btnLabel.textContent = `＋ 繼續加選更多 PDF 或圖片（目前 ${queuedBookingFiles.length} 份）`;

      listEl.innerHTML = queuedBookingFiles
        .map((f, idx) => {
          const thumbHtml =
            f.kind === 'image' && f.previewUrl
              ? `<img src="${f.previewUrl}" alt="" class="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0" />`
              : f.kind === 'pdf'
                ? `<div class="w-10 h-10 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-black text-[10px] flex items-center justify-center shrink-0">PDF</div>`
                : `<div class="w-10 h-10 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 font-black text-[10px] flex items-center justify-center shrink-0">TXT</div>`;

          const statusPill =
            f.status === 'processing'
              ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-black text-[10px] animate-pulse">解析中</span>`
              : f.status === 'done'
                ? `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-black text-[10px]">✓ ${escapeHtml(f.statusNote || '已匯入')}</span>`
                : f.status === 'error'
                  ? `<span class="px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-black text-[10px]">失敗</span>`
                  : `<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-bold text-[10px]">待解析</span>`;

          return `
            <div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-white border border-slate-200/90">
              <div class="flex items-center gap-2.5 min-w-0 flex-1">
                ${thumbHtml}
                <div class="min-w-0 flex-1">
                  <div class="text-[11.5px] font-extrabold text-[#141c2b] leading-snug break-all">${escapeHtml(f.name)}</div>
                  <div class="flex items-center gap-1.5 mt-0.5">
                    <span class="text-[10px] text-slate-400 font-mono">${formatBytesShort(f.size)}</span>
                    ${statusPill}
                  </div>
                </div>
              </div>
              <button type="button" data-remove-booking-file="${idx}" title="移除此檔案" class="w-7 h-7 rounded-full text-slate-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center shrink-0">${ico('x', 'w-3.5 h-3.5')}</button>
            </div>
          `;
        })
        .join('');
    };

    const readFileAsDataUrl = (file) =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error(`無法讀取檔案：${file.name}`));
        reader.readAsDataURL(file);
      });

    const readFileAsText = (file) =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error(`無法讀取文字檔：${file.name}`));
        reader.readAsText(file, 'utf-8');
      });

    const compressImageFileToJpeg = (file) =>
      new Promise((resolve, reject) => {
        readFileAsDataUrl(file)
          .then((dataUrl) => {
            const img = new Image();
            img.onload = () => {
              const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
              const canvas = document.createElement('canvas');
              canvas.width = Math.max(1, Math.round(img.width * scale));
              canvas.height = Math.max(1, Math.round(img.height * scale));
              canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
              resolve(canvas.toDataURL('image/jpeg', 0.84));
            };
            img.onerror = () => resolve(dataUrl);
            img.src = dataUrl;
          })
          .catch(reject);
      });

    const addFilesToBookingQueue = async (fileList) => {
      const incoming = Array.from(fileList || []);
      if (incoming.length === 0) return;

      for (const file of incoming) {
        if (queuedBookingFiles.length >= 15) {
          showToast('單次最多可同時排入 15 個檔案', true);
          break;
        }
        const nameLower = (file.name || '').toLowerCase();
        const isPdf = file.type === 'application/pdf' || nameLower.endsWith('.pdf');
        const isImage = file.type.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|heic|heif)$/i.test(nameLower);
        const isText = file.type.startsWith('text/') || /\.(txt|html|htm|eml|md|csv)$/i.test(nameLower);

        if (!isPdf && !isImage && !isText) {
          showToast(`不支援的檔案格式：${file.name}（請使用圖片、PDF 或文字檔）`, true);
          continue;
        }
        if (isPdf && file.size > 14 * 1024 * 1024) {
          showToast(`PDF「${file.name}」超過 14MB，請壓縮後再上傳`, true);
          continue;
        }

        try {
          if (isImage) {
            const jpegDataUrl = await compressImageFileToJpeg(file);
            queuedBookingFiles.push({
              id: `bf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
              name: file.name,
              size: file.size,
              kind: 'image',
              mimeType: 'image/jpeg',
              dataBase64: jpegDataUrl,
              textContent: '',
              previewUrl: jpegDataUrl,
              status: 'pending',
              statusNote: ''
            });
          } else if (isPdf) {
            const pdfDataUrl = await readFileAsDataUrl(file);
            queuedBookingFiles.push({
              id: `bf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
              name: file.name,
              size: file.size,
              kind: 'pdf',
              mimeType: 'application/pdf',
              dataBase64: pdfDataUrl,
              textContent: '',
              previewUrl: '',
              status: 'pending',
              statusNote: ''
            });
          } else {
            const txt = await readFileAsText(file);
            queuedBookingFiles.push({
              id: `bf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
              name: file.name,
              size: file.size,
              kind: 'text',
              mimeType: 'text/plain',
              dataBase64: '',
              textContent: txt,
              previewUrl: '',
              status: 'pending',
              statusNote: ''
            });
          }
        } catch (err) {
          showToast(err.message || `讀取 ${file.name} 失敗`, true);
        }
      }
      renderQueuedBookingFiles();
    };

    const openUniversalBookingImport = (presetHint = 'auto') => {
      queuedBookingFiles = [];
      selectedBookingTypeHint = presetHint;
      document.getElementById('hotelRawTextInput').value = '';
      document.getElementById('hotelScreenshotPreviewWrap')?.classList.add('hidden');
      document.getElementById('bookingImportProgressWrap')?.classList.add('hidden');
      renderQueuedBookingFiles();
      document.querySelectorAll('.booking-hint-btn').forEach((b) => {
        const active = b.dataset.bookingHint === selectedBookingTypeHint;
        b.classList.toggle('bg-[#162238]', active);
        b.classList.toggle('text-[#edd6a3]', active);
        b.classList.toggle('font-extrabold', active);
        b.classList.toggle('bg-[#f4f3ee]', !active);
        b.classList.toggle('text-slate-700', !active);
        b.classList.toggle('font-bold', !active);
      });
      document.getElementById('hotelAiImportModal')?.classList.remove('hidden');
    };

    document.getElementById('btnOpenHotelAiImport')?.addEventListener('click', () => openUniversalBookingImport('auto'));
    document.getElementById('btnOpenBookingAiFromInbox')?.addEventListener('click', () => openUniversalBookingImport('auto'));
    document.getElementById('btnOpenBookingAiFromInterleave')?.addEventListener('click', () => {
      document.getElementById('interleaveModal')?.classList.add('hidden');
      openUniversalBookingImport('auto');
    });
    document.getElementById('bookingTypeHintGroup')?.addEventListener('click', (e) => {
      const b = e.target.closest('.booking-hint-btn');
      if (!b) return;
      selectedBookingTypeHint = b.dataset.bookingHint || 'auto';
      document.querySelectorAll('.booking-hint-btn').forEach((btn) => {
        const active = btn === b;
        btn.classList.toggle('bg-[#162238]', active);
        btn.classList.toggle('text-[#edd6a3]', active);
        btn.classList.toggle('font-extrabold', active);
        btn.classList.toggle('bg-[#f4f3ee]', !active);
        btn.classList.toggle('text-slate-700', !active);
        btn.classList.toggle('font-bold', !active);
      });
    });
    document.getElementById('btnCloseHotelAiImport')?.addEventListener('click', closeHotelImport);
    document.getElementById('hotelAiImportModal')?.addEventListener('click', (e) => {
      if (e.target.id === 'hotelAiImportModal') closeHotelImport();
    });

    const pickDropBtn = document.getElementById('btnPickHotelScreenshot');
    pickDropBtn?.addEventListener('click', () => {
      document.getElementById('hotelScreenshotInput')?.click();
    });
    pickDropBtn?.addEventListener('dragover', (e) => {
      e.preventDefault();
      pickDropBtn.classList.add('!border-[#c59b4e]', '!bg-[#fbf4e4]', 'scale-[1.01]');
    });
    pickDropBtn?.addEventListener('dragleave', () => {
      pickDropBtn.classList.remove('!border-[#c59b4e]', '!bg-[#fbf4e4]', 'scale-[1.01]');
    });
    pickDropBtn?.addEventListener('drop', (e) => {
      e.preventDefault();
      pickDropBtn.classList.remove('!border-[#c59b4e]', '!bg-[#fbf4e4]', 'scale-[1.01]');
      if (e.dataTransfer?.files?.length) {
        addFilesToBookingQueue(e.dataTransfer.files);
      }
    });

    document.getElementById('hotelScreenshotInput')?.addEventListener('change', (e) => {
      addFilesToBookingQueue(e.target.files);
      e.target.value = '';
    });

    document.getElementById('btnClearBookingFiles')?.addEventListener('click', () => {
      queuedBookingFiles = [];
      renderQueuedBookingFiles();
    });

    document.getElementById('bookingFilesList')?.addEventListener('click', (e) => {
      const rem = e.target.closest('[data-remove-booking-file]');
      if (!rem) return;
      queuedBookingFiles.splice(Number(rem.dataset.removeBookingFile), 1);
      renderQueuedBookingFiles();
    });

    document.getElementById('hotelAiImportForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const rawText = document.getElementById('hotelRawTextInput').value.trim();
      const addToTimeline = document.getElementById('hotelAddToTimelineCheck').checked;
      if (queuedBookingFiles.length === 0 && !rawText) {
        return showToast('請選取至少 1 份 PDF／圖片／文字檔，或貼上訂單確認文字', true);
      }

      const btn = document.getElementById('btnSubmitHotelAiImport');
      const progWrap = document.getElementById('bookingImportProgressWrap');
      const progText = document.getElementById('bookingImportProgressText');
      const progBar = document.getElementById('bookingImportProgressBar');

      // Group files smartly: each PDF in its own crisp batch (avoids timeout/truncation), and up to 3 images/text per batch!
      const batches = [];
      const nonPdfBatch = [];
      for (const f of queuedBookingFiles) {
        if (f.kind === 'pdf') {
          batches.push([f]);
        } else {
          nonPdfBatch.push(f);
          if (nonPdfBatch.length === 3) {
            batches.push([...nonPdfBatch]);
            nonPdfBatch.length = 0;
          }
        }
      }
      if (nonPdfBatch.length > 0) batches.push(nonPdfBatch);
      if (batches.length === 0) batches.push([]); // rawText-only batch

      btn.disabled = true;
      btn.innerHTML = '<span>⏳</span><span>AI 批次解析中...</span>';
      progWrap?.classList.remove('hidden');

      const allImported = [];
      let failedBatches = 0;
      let latestState = null;

      try {
        for (let bIdx = 0; bIdx < batches.length; bIdx++) {
          const batchFiles = batches[bIdx];
          const batchLabel = batchFiles.length > 0 ? batchFiles.map((f) => f.name).join('、') : '確認信文字';
          if (progText) {
            progText.textContent = `⏳ 正在解析第 ${bIdx + 1} / ${batches.length} 批：${batchLabel.slice(0, 38)}`;
          }
          if (progBar) {
            progBar.style.width = `${Math.round(((bIdx + 0.25) / batches.length) * 100)}%`;
          }
          batchFiles.forEach((f) => {
            f.status = 'processing';
          });
          renderQueuedBookingFiles();

          try {
            const res = await fetch('/api/admin/bookings/import-ai', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                files: batchFiles.map((f) => ({
                  name: f.name,
                  mimeType: f.mimeType,
                  dataBase64: f.dataBase64,
                  textContent: f.textContent
                })),
                rawText: bIdx === 0 ? rawText : '',
                bookingTypeHint: selectedBookingTypeHint,
                addToTimeline
              })
            });
            const data = await res.json();
            if (!res.ok || !data.ok) throw new Error(data.error || '解析失敗');
            if (data.state) latestState = data.state;
            const got = Array.isArray(data.bookings) ? data.bookings : [];
            allImported.push(...got);
            batchFiles.forEach((f) => {
              f.status = 'done';
              f.statusNote = `${got.length} 筆`;
            });
          } catch (err) {
            failedBatches += 1;
            batchFiles.forEach((f) => {
              f.status = 'error';
              f.statusNote = err.message;
            });
          }

          if (progBar) {
            progBar.style.width = `${Math.round(((bIdx + 1) / batches.length) * 100)}%`;
          }
          renderQueuedBookingFiles();
        }

        if (latestState) applyServerState(latestState, { silent: true });

        if (allImported.length > 0) {
          const summary = allImported
            .slice(0, 4)
            .map((b) => `[${b.typeLabel}] ${b.title}${b.scheduledDayNum ? ` (D${b.scheduledDayNum})` : ''}`)
            .join('、');
          const more = allImported.length > 4 ? ` 等共 ${allImported.length} 筆` : '';
          flagItineraryUpdated(`AI 批次匯入 ${allImported.length} 筆預訂`);
          if (failedBatches === 0) {
            closeHotelImport();
            showToast(`✨ AI 批次匯入成功！共 ${allImported.length} 筆：${summary}${more}`);
          } else {
            showToast(`✨ 已匯入 ${allImported.length} 筆（另有 ${failedBatches} 批失敗，請查看清單標示）`, true);
          }
        } else {
          showToast('未能從上傳檔案辨識出訂單內容，請確認截圖／PDF 清晰度或貼上文字重試', true);
        }
      } finally {
        btn.disabled = false;
        btn.innerHTML = `${ico('sparkles', 'w-4 h-4')}<span>AI 萬用辨識並一鍵匯入</span>`;
      }
    });

    document.getElementById('btnEditVault')?.addEventListener('click', openVaultModal);
    document.getElementById('btnCloseVaultModal')?.addEventListener('click', () => document.getElementById('vaultModal').classList.add('hidden'));
    document.getElementById('btnCancelVault')?.addEventListener('click', () => document.getElementById('vaultModal').classList.add('hidden'));
    document.getElementById('vaultEditForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      document.querySelectorAll('[data-vf]').forEach((el) => {
        const f = appState.tripMeta.flights[Number(el.dataset.vf)];
        if (f) f[el.dataset.k] = el.value.trim();
      });
      syncDraftHotelsFromInputs();
      appState.tripMeta.hotels = vaultDraftHotels
        .filter((h) => h.name || h.city || h.address)
        .map((h) => ({
          ...h,
          id: h.id || `htl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          dates: formatHotelDatesLabel(h.checkInDate, h.checkOutDate, h.dates)
        }))
        .sort((a, b) => String(a.checkInDate || '9999').localeCompare(String(b.checkInDate || '9999')));
      document.querySelectorAll('[data-vp]').forEach((el) => {
        const p = appState.tripMeta.passes[Number(el.dataset.vp)];
        if (p) p[el.dataset.k] = el.value.trim();
      });
      document.getElementById('vaultModal').classList.add('hidden');
      flagItineraryUpdated('已更新航班／住宿訂單資訊');
      persistState('✅ 已更新航班、住宿與票券卡夾');
    });

    // Travel Book Studio Controls
    ['bookTitleInput', 'bookTravelersInput', 'bookThemeSelect', 'optBookVault', 'optBookWeather', 'optBookBudget', 'optBookPhrases', 'optBookChecklist', 'optBookBackup'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', () => {
        appState.tripMeta.title = document.getElementById('bookTitleInput')?.value.trim() || appState.tripMeta.title;
        appState.tripMeta.travelers = document.getElementById('bookTravelersInput')?.value.trim() || appState.tripMeta.travelers;
        window.TravelBook?.renderPreview(appState, computeDayTimeline);
      });
    });
    document.getElementById('btnExportPrintPdf')?.addEventListener('click', () => {
      window.TravelBook?.renderPreview(appState, computeDayTimeline);
      setTimeout(() => window.TravelBook?.printPdf(), 120);
    });
    document.getElementById('btnExportOfflineHtml')?.addEventListener('click', () => {
      window.TravelBook?.downloadOfflineHtml(appState, computeDayTimeline);
      showToast('📱 已下載離線電子旅行書（2026-Japan-Travel-Book.html）');
    });
    document.getElementById('btnExportMarkdown')?.addEventListener('click', () => {
      const md = window.TravelBook?.buildMarkdown(appState, computeDayTimeline);
      copyText(md, '📝 已複製完整旅行書 Markdown，可直接貼到 Notion / 備忘錄');
    });
    document.getElementById('btnDownloadJsonBackup')?.addEventListener('click', () => {
      const backup = {
        exportedAt: new Date().toISOString(),
        items: appState.items,
        days: appState.days,
        tripMeta: appState.tripMeta,
        checklist: appState.checklist,
        expenses: appState.expenses
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `2026-Japan-Trip-Backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('💾 已下載完整行程 JSON 備份檔');
    });
    document.getElementById('btnTriggerJsonRestore')?.addEventListener('click', () => {
      document.getElementById('jsonRestoreFileInput')?.click();
    });
    document.getElementById('jsonRestoreFileInput')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || ''));
          if (!Array.isArray(parsed.days) || parsed.days.length !== 12) {
            throw new Error('備份檔格式不正確（找不到 12 天行程）');
          }
          appState.items = Array.isArray(parsed.items) ? parsed.items : appState.items;
          appState.days = parsed.days;
          if (parsed.tripMeta) appState.tripMeta = { ...appState.tripMeta, ...parsed.tripMeta };
          if (Array.isArray(parsed.checklist)) appState.checklist = parsed.checklist;
          if (Array.isArray(parsed.expenses)) appState.expenses = parsed.expenses;
          persistState('📂 已成功還原備份並同步回伺服器！');
        } catch (err) {
          showToast(`還原失敗：${err.message}`, true);
        } finally {
          e.target.value = '';
        }
      };
      reader.readAsText(file, 'utf8');
    });

    // Sheet Close Buttons & Backdrop Click
    const sheetCloseMap = [
      ['btnCloseQuickAddSheet', 'quickAddSheet'],
      ['btnCloseDayPicker', 'dayPickerSheet'],
      ['btnCloseSpotDetail', 'spotDetailSheet'],
      ['btnCloseTaxiCard', 'taxiCardModal'],
      ['btnCloseGuideModal', 'guideModal'],
      ['btnCloseInterleaveModal', 'interleaveModal'],
      ['btnCancelInterleave', 'interleaveModal']
    ];
    sheetCloseMap.forEach(([btnId, sheetId]) => {
      document.getElementById(btnId)?.addEventListener('click', () => closeSheetSmooth(sheetId));
    });
    ['quickAddSheet', 'dayPickerSheet', 'spotDetailSheet', 'taxiCardModal', 'guideModal', 'interleaveModal', 'vaultModal', 'tripOptimizerSheet', 'aiAssistantSheet', 'spotlightSheet', 'accountsSheet', 'announcementSheet', 'pushSheet'].forEach((id) => {
      document.getElementById(id)?.addEventListener('click', (e) => {
        if (e.target.id === id) closeSheetSmooth(id);
      });
    });

    // Taxi Card Buttons
    document.getElementById('btnSpeakTaxiCard')?.addEventListener('click', () => speakJapanese(appState.taxiCardCurrent.speakText));
    document.getElementById('btnCopyTaxiCard')?.addEventListener('click', () => copyText(appState.taxiCardCurrent.copyText, '📋 已複製日文地址'));

    // Interleave Form
    document.getElementById('interleaveForm')?.addEventListener('submit', handleInterleaveSubmit);
    document.getElementById('btnGeocodeLookup')?.addEventListener('click', () => {
      const day = appState.days.find((d) => d.id === document.getElementById('interleaveDaySelect').value);
      const q = document.getElementById('interleaveAddressInput').value.trim() || document.getElementById('interleaveTitleInput').value.trim();
      if (!q) return showToast('請先輸入名稱或地址', true);
      lookupNominatimCoords(q, day?.city || '');
    });

    // IG Tab Controls
    document.getElementById('btnCopyWebhookUrl')?.addEventListener('click', () => {
      copyText(document.getElementById('webhookUrlDisplay').textContent, '已複製 Webhook 網址');
    });
    const simPresets = {
      omotesando: { url: 'https://www.instagram.com/reel/WinterOmotesando2026/', caption: '東京表參道冬季香檳金點燈攻略！原宿天橋拍全景超美，順路逛 GINZA SIX 與職人手沖咖啡' },
      otaru: { url: 'https://www.instagram.com/reel/SapporoOtaruSnow2026/', caption: '札幌出發 33 分鐘直達小樽運河雪景！必吃 LeTAO 雙層起司蛋糕與二條市場海鮮丼' },
      gala: { url: 'https://www.instagram.com/reel/GalaYuzawaPowderSnow/', caption: '越後湯澤 GALA 湯澤粉雪攻略！搭纜車上展望台拍滿山雪景，車站還可喝清酒' },
      aomori: { url: 'https://www.instagram.com/reel/AomoriNebutaApple2026/', caption: '青森車站走路 2 分鐘逛睡魔之家 WA RASSE＋A-FACTORY 喝現榨青森蘋果汁' }
    };
    document.querySelectorAll('.sim-preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = simPresets[btn.dataset.preset];
        if (p) {
          document.getElementById('simReelUrl').value = p.url;
          document.getElementById('simReelCaption').value = p.caption;
        }
      });
    });

    async function triggerIgSimulation(mode) {
      const btnA = document.getElementById('btnSimulateAnalyze');
      const btnB = document.getElementById('btnSimulateRateLimit');
      btnA.disabled = true;
      btnB.disabled = true;
      try {
        const res = await fetch('/api/webhooks/instagram/simulate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode,
            reelUrl: document.getElementById('simReelUrl').value.trim(),
            caption: document.getElementById('simReelCaption').value.trim()
          })
        });
        const data = await res.json();
        if (data.state) applyServerState(data.state, { silent: true });
        showToast(mode === 'rate_limit' ? '🛡️ 已模擬 429 暫存保護' : '✈️ 模擬小飛機傳送與 AI 解析完成！');
      } catch (err) {
        showToast(`模擬失敗：${err.message}`, true);
      } finally {
        btnA.disabled = false;
        btnB.disabled = false;
      }
    }
    document.getElementById('btnSimulateAnalyze')?.addEventListener('click', () => triggerIgSimulation('analyze'));
    document.getElementById('btnSimulateRateLimit')?.addEventListener('click', () => triggerIgSimulation('rate_limit'));
    document.getElementById('btnJumpToInboxFromIg')?.addEventListener('click', () => switchTab('inbox'));
    document.getElementById('btnRefreshState')?.addEventListener('click', () => fetchState({ silent: false }).then(() => showToast('🔄 已同步最新雲端狀態')));
    document.getElementById('btnSubscribeIgAccount')?.addEventListener('click', async () => {
      const btn = document.getElementById('btnSubscribeIgAccount');
      const resEl = document.getElementById('igSubscribeResult');
      btn.disabled = true;
      resEl.textContent = '📡 正在呼叫 Meta Graph API...';
      try {
        const res = await fetch('/api/webhooks/instagram/subscribe-account', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ igAccountId: document.getElementById('manualIgAccountIdInput')?.value.trim() || '' })
        });
        const data = await res.json();
        resEl.textContent = data.ok ? `✅ 已啟用 ${data.username}（ID: ${data.igAccountId}）訂閱！` : `⚠️ ${data.error || '訂閱失敗'}`;
        showToast(data.ok ? '✅ IG Webhook 訂閱成功' : data.error || '訂閱失敗', !data.ok);
      } catch (err) {
        resEl.textContent = `⚠️ ${err.message}`;
      } finally {
        btn.disabled = false;
      }
    });

    // Global Delegated Submit (Spot Edit Form inside Detail Sheet)
    document.addEventListener('submit', (e) => {
      const form = e.target.closest('#spotEditForm');
      if (!form) return;
      e.preventDefault();
      const spotId = form.dataset.editSpotId;
      const duration = Number(document.getElementById('editSpotDuration')?.value) || 1.5;
      const customStartTime = document.getElementById('editSpotCustomTime')?.value || '';
      const estimatedCostJpy = Number(document.getElementById('editSpotCost')?.value) || 0;
      const bookingRef = document.getElementById('editSpotBookingRef')?.value.trim() || '';
      const userMemo = document.getElementById('editSpotMemo')?.value.trim() || '';

      const applyPatch = (obj) => {
        if (!obj) return;
        obj.duration = duration;
        obj.customStartTime = customStartTime;
        obj.estimatedCostJpy = estimatedCostJpy;
        obj.bookingRef = bookingRef;
        obj.userMemo = userMemo;
      };
      applyPatch(appState.items.find((i) => i.id === spotId));
      appState.days.forEach((d) => applyPatch(d.spots.find((s) => s.id === spotId)));

      document.getElementById('spotDetailSheet').classList.add('hidden');
      persistState('✅ 已更新景點設定與筆記');
    });

    // Global Delegated Clicks
    document.addEventListener('click', async (e) => {
      // Quick duration pills inside Spot Edit
      const durBtn = e.target.closest('[data-quick-dur]');
      if (durBtn) {
        const input = document.getElementById('editSpotDuration');
        if (input) input.value = durBtn.dataset.quickDur;
        document.querySelectorAll('.quick-dur-btn').forEach((b) => {
          const active = b === durBtn;
          b.className = active
            ? 'quick-dur-btn px-3 py-1.5 rounded-xl text-xs font-extrabold bg-[#162238] text-[#edd6a3]'
            : 'quick-dur-btn px-3 py-1.5 rounded-xl text-xs font-extrabold bg-[#f4f3ee] text-slate-700';
        });
        return;
      }

      // Copy Address button
      const copyBtn = e.target.closest('[data-copy-addr]');
      if (copyBtn) {
        copyText(copyBtn.dataset.copyAddr, '📋 已複製地址');
        return;
      }

      // Speak Japanese button
      const speakBtn = e.target.closest('[data-speak-jp]');
      if (speakBtn) {
        speakJapanese(speakBtn.dataset.speakJp);
        return;
      }

      // Show Phrase Fullscreen
      const phraseCardBtn = e.target.closest('[data-phrase-jp]');
      if (phraseCardBtn) {
        openTaxiCard({
          badge: '🗣️ 給日本店員／站務員看',
          jpPrompt: phraseCardBtn.dataset.phraseZh,
          mainText: phraseCardBtn.dataset.phraseJp,
          subText: '可以直接按下方「日語語音念出來」播放給對方聽！',
          speakText: phraseCardBtn.dataset.phraseJp,
          copyTarget: phraseCardBtn.dataset.phraseJp
        });
        return;
      }

      // Phrase Category filter
      const pCatBtn = e.target.closest('[data-phrase-cat]');
      if (pCatBtn) {
        appState.ui.phraseCategory = pCatBtn.dataset.phraseCat;
        renderPhrasesPanel();
        return;
      }

      // Deals / Coupons Category filter & JP Show Card
      const dCatBtn = e.target.closest('[data-deals-cat]');
      if (dCatBtn) {
        appState.ui.dealsCategory = dCatBtn.dataset.dealsCat;
        renderDealsPanel();
        return;
      }
      const cpJpBtn = e.target.closest('[data-coupon-jp]');
      if (cpJpBtn) {
        openTaxiCard({
          badge: `🎟️ ${cpJpBtn.dataset.couponStore || '日本賣場折扣'}`,
          jpPrompt: '給結帳店員看（免稅＋使用折價券）',
          mainText: cpJpBtn.dataset.couponJp,
          subText: 'パスポートはこちらです。（護照在這裡，請協助免稅與套用優惠券！）',
          speakText: `${cpJpBtn.dataset.couponJp} パスポートはこちらです。`,
          copyTarget: cpJpBtn.dataset.couponJp
        });
        return;
      }

      // Hotel Taxi Card
      const hotelTaxiBtn = e.target.closest('[data-hotel-taxi-name]');
      if (hotelTaxiBtn) {
        openTaxiCard({
          badge: '🏨 飯店司機大字卡',
          jpPrompt: '運転手さん、こちらのホテルまでお願いします。',
          mainText: hotelTaxiBtn.dataset.hotelTaxiName,
          subText: hotelTaxiBtn.dataset.hotelTaxiAddr,
          speakText: `運転手さん、${hotelTaxiBtn.dataset.hotelTaxiName}までお願いします。`,
          copyTarget: hotelTaxiBtn.dataset.hotelTaxiAddr
        });
        return;
      }

      // Vault Hotel Dynamic Add / Remove Rows
      if (e.target.closest('#btnAddHotelRow')) {
        syncDraftHotelsFromInputs();
        vaultDraftHotels.push({
          id: `htl_${Date.now().toString(36)}`,
          city: '',
          checkInDate: '2026-12-22',
          checkOutDate: '2026-12-24',
          dates: '12/22–12/24（2 晚）',
          name: '',
          address: '',
          phone: '',
          bookingRef: '',
          roomType: '',
          platform: '',
          note: '',
          checkIn: '15:00',
          checkOut: '11:00'
        });
        const box = document.getElementById('vaultHotelsContainer');
        if (box) box.innerHTML = renderVaultHotelEditorRows(vaultDraftHotels);
        return;
      }

      const remHotelBtn = e.target.closest('[data-remove-hotel-row]');
      if (remHotelBtn) {
        syncDraftHotelsFromInputs();
        vaultDraftHotels.splice(Number(remHotelBtn.dataset.removeHotelRow), 1);
        const box = document.getElementById('vaultHotelsContainer');
        if (box) box.innerHTML = renderVaultHotelEditorRows(vaultDraftHotels);
        return;
      }

      // Delete Announcement (Admin Only)
      const delAnnBtn = e.target.closest('[data-delete-ann]');
      if (delAnnBtn && isAdmin()) {
        try {
          const res = await fetch(`/api/admin/announcements/${encodeURIComponent(delAnnBtn.dataset.deleteAnn)}`, { method: 'DELETE' });
          const data = await res.json();
          if (data.state) applyServerState(data.state, { silent: true });
          showToast('已移除該則公告');
        } catch (err) {
          showToast(err.message, true);
        }
        return;
      }

      // Admin Account Management Row Buttons
      const editTravBtn = e.target.closest('[data-edit-traveler]');
      if (editTravBtn && isAdmin()) {
        const u = appState.adminUsers.find((x) => x.id === editTravBtn.dataset.editTraveler);
        if (u) {
          document.getElementById('travEditId').value = u.id;
          document.getElementById('travUsername').value = u.username;
          document.getElementById('travRole').value = u.role === 'admin' ? 'admin' : 'traveler';
          document.getElementById('travPassword').value = '';
          document.getElementById('travDisplayName').value = u.displayName || '';
          document.getElementById('travFlightSeat').value = u.flightSeat || '';
          document.getElementById('travRoomInfo').value = u.roomInfo || '';
          document.getElementById('travPassInfo').value = u.passInfo || '';
          document.getElementById('travPersonalNote').value = u.personalNote || '';
          document.getElementById('travFormHeading').textContent = `✏️ 編輯成員：${u.displayName}（${u.username}）`;
        }
        return;
      }

      const delTravBtn = e.target.closest('[data-delete-traveler]');
      if (delTravBtn && isAdmin()) {
        try {
          const res = await fetch(`/api/admin/users/${encodeURIComponent(delTravBtn.dataset.deleteTraveler)}`, { method: 'DELETE' });
          const data = await res.json();
          if (!res.ok || !data.ok) throw new Error(data.error || '刪除失敗');
          appState.adminUsers = data.users || [];
          renderAccountsSheet();
          showToast('已移除該旅行者帳號');
        } catch (err) {
          showToast(err.message, true);
        }
        return;
      }

      const copyInviteBtn = e.target.closest('[data-copy-invite]');
      if (copyInviteBtn) {
        const uname = copyInviteBtn.dataset.copyInvite;
        copyText(`❄️ JP Travel · 2026 冬日日本專屬行程\n網址：${window.location.origin}\n您的登入帳號：${uname}\n（請向管理者確認您的專屬密碼）`, '📋 已複製旅伴登入邀請資訊');
        return;
      }

      // Delete Checklist item
      const delChk = e.target.closest('[data-delete-check]');
      if (delChk) {
        appState.checklist = appState.checklist.filter((c) => c.id !== delChk.dataset.deleteCheck);
        persistChecklistChange('已移除打包項目');
        return;
      }

      // Data-action router
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const { action, spotId, dayId, expenseId } = btn.dataset;

      if (action === 'quick-add') {
        assignSpotToDay(spotId, dayId);
        renderUnscheduledSidebar();
      } else if (action === 'pick-day-confirm') {
        assignSpotToDay(spotId, dayId);
        appState.ui.activeDayId = dayId;
        document.getElementById('dayPickerSheet').classList.add('hidden');
        document.getElementById('spotDetailSheet').classList.add('hidden');
      } else if (action === 'open-day-picker') {
        openDayPickerSheet(spotId);
      } else if (action === 'open-spot-detail') {
        openSpotDetailSheet(spotId);
      } else if (action === 'open-taxi-card') {
        const sp = appState.items.find((i) => i.id === spotId);
        if (sp) {
          openTaxiCard({
            badge: '🚕 計程車司機導航大字卡',
            jpPrompt: '運転手さん、こちらまでお願いします。',
            mainText: sp.title,
            subText: sp.address || sp.area || sp.city,
            speakText: `運転手さん、${sp.title}までお願いします。`,
            copyTarget: sp.address || sp.title
          });
        }
      } else if (action === 'toggle-visited') {
        toggleSpotVisited(spotId);
      } else if (action === 'toggle-visited-detail') {
        toggleSpotVisited(spotId);
        openSpotDetailSheet(spotId);
      } else if (action === 'delete-spot') {
        document.getElementById('spotDetailSheet').classList.add('hidden');
        deleteSpotCompletely(spotId);
      } else if (action === 'delete-expense') {
        appState.expenses = appState.expenses.filter((ex) => ex.id !== expenseId);
        persistState('已刪除該筆記帳');
      } else if (action === 'unschedule-spot') {
        unscheduleSpot(spotId);
      } else if (action === 'move-up') {
        moveSpotInDay(dayId, spotId, -1);
      } else if (action === 'move-down') {
        moveSpotInDay(dayId, spotId, 1);
      } else if (action === 'open-guide') {
        openGuideModal(spotId);
      } else if (action === 'guide-assign') {
        assignSpotToDay(spotId, dayId);
        appState.ui.activeDayId = dayId;
        document.getElementById('guideModal').classList.add('hidden');
      } else if (action === 'select-day') {
        const prevIdx = appState.days.findIndex((d) => d.id === appState.ui.activeDayId);
        const nextIdx = appState.days.findIndex((d) => d.id === dayId);
        const dirType = nextIdx >= prevIdx ? 'day-next' : 'day-prev';
        runSmoothTransition(() => {
          appState.ui.activeDayId = dayId;
          renderDaySelectorStrip();
          renderUnscheduledSidebar();
          renderActiveDayTimeline();
          renderDayMap();
        }, { vtType: dirType });
        document.querySelector(`#daySelectorStrip [data-day-id="${dayId}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      } else if (action === 'open-single-day') {
        runSmoothTransition(() => {
          appState.ui.activeDayId = dayId;
          appState.ui.plannerMode = 'timeline';
          applyPlannerModeUI();
          renderAll();
        }, { vtType: 'mode' });
      } else if (action === 'focus-map-spot') {
        if (window.innerWidth < 1024) {
          appState.ui.plannerMode = 'map';
          applyPlannerModeUI();
        }
        setTimeout(() => {
          const marker = mapMarkersById[spotId];
          if (marker && leafletMap) {
            leafletMap.flyTo(marker.getLatLng(), 15, { duration: 0.6 });
            marker.openPopup();
          }
        }, 120);
      } else if (action === 'edit-transit') {
        openTransitEditModal(dayId, spotId);
      } else if (action === 'plan-leg-inapp') {
        const day = appState.days.find((d) => d.id === dayId);
        const idx = (day?.spots || []).findIndex((s) => s.id === spotId);
        if (day && idx > 0) {
          const prevSp = day.spots[idx - 1];
          const curSp = day.spots[idx];
          const orig = `${prevSp.title} ${prevSp.address || prevSp.city || ''}`.trim();
          const dest = `${curSp.title} ${curSp.address || curSp.city || ''}`.trim();
          const gmMode = TRANSIT_MODE_META[curSp.transitFromPrev?.mode]?.gmapMode || 'transit';
          switchTab('guide');
          switchGuidePanel('transit');
          document.getElementById('transitPlanOriginInput').value = orig;
          document.getElementById('transitPlanDestInput').value = dest;
          const mSel = document.getElementById('transitPlanModeSelect');
          if (mSel) mSel.value = gmMode;
          const aSel = document.getElementById('transitPlanApplySpotSelect');
          if (aSel) aSel.value = curSp.id;
          runInAppTransitPlanner(orig, dest, gmMode);
        }
      } else if (action === 'enrich-spot') {
        const sp = appState.items.find((i) => i.id === spotId);
        if (!sp || !isAdmin()) return;
        btn.disabled = true;
        btn.innerHTML = '<span>⏳</span><span>AI 搜尋攻略與冷知識中...</span>';
        try {
          const day = sp.scheduledDayId ? appState.days.find((d) => d.id === sp.scheduledDayId) : null;
          const res = await fetch('/api/admin/spots/enrich', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              spotId: sp.id,
              title: sp.title,
              city: sp.city || day?.city || '東京',
              address: sp.address || '',
              date: day?.date || '',
              customStartTime: sp.customStartTime || '',
              note: sp.userMemo || sp.note || '',
              category: sp.category || ''
            })
          });
          const data = await res.json();
          if (!res.ok || !data.ok) throw new Error(data.error || 'AI 補全失敗');
          if (data.state) applyServerState(data.state, { silent: true });
          openSpotDetailSheet(spotId);
          showToast(`✨ AI 已為「${sp.title}」補齊交通、小密技與冷知識小故事！`);
        } catch (err) {
          showToast(err.message, true);
          btn.disabled = false;
        }
      } else if (action === 'analyze-pending') {
        btn.disabled = true;
        btn.textContent = '⏳ Gemini 解析中...';
        try {
          const res = await fetch(`/api/spots/analyze-pending/${encodeURIComponent(spotId)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({})
          });
          const data = await res.json();
          if (data.state) applyServerState(data.state, { silent: true });
          showToast(data.ok ? `✨ 成功拆解出 ${data.spots.length} 張小卡！` : data.error || '解析失敗', !data.ok);
        } catch (err) {
          showToast(`解析失敗：${err.message}`, true);
        }
      }
    });

    // Global Delegated Checkbox Toggle (Checklist)
    document.addEventListener('change', (e) => {
      const chk = e.target.closest('[data-toggle-check]');
      if (!chk) return;
      const item = appState.checklist.find((c) => c.id === chk.dataset.toggleCheck);
      if (item) {
        item.checked = chk.checked;
        persistChecklistChange();
      }
    });
  }

  // =========================================================================
  // Bootstrap (Auth Gate First — Zero Data Leak Before Login)
  // =========================================================================
  async function enterAuthenticatedApp(user) {
    applyRoleUI(user);
    document.getElementById('authGateScreen')?.classList.add('hidden');
    document.getElementById('appShell')?.classList.remove('hidden');

    if (!appState.appBooted) {
      appState.appBooted = true;
      initMusicBox();

      appState.clockTimerId = setInterval(() => {
        if (!appState.currentUser) return;
        renderLiveNowBanner();
        if (appState.ui.activeTab === 'planner' && appState.ui.plannerMode === 'timeline') {
          renderActiveDayTimeline();
        }
      }, 30000);

      appState.pollTimerId = setInterval(() => {
        if (!appState.currentUser) return;
        fetchState({ silent: true });
      }, 8000);
    }

    // Always re-sync existing device PushSubscription to the currently logged-in user/role on EVERY login!
    syncCurrentDevicePushBinding();

    const urlTab = new URLSearchParams(window.location.search).get('tab');
    if (urlTab && ['planner', 'inbox', 'guide', 'book', 'instagram'].includes(urlTab)) {
      switchTab(urlTab);
    } else {
      switchTab('planner');
    }

    await fetchState({ silent: false });
    const initialMoment = analyzeLiveTripMoment();
    if (initialMoment.todayDay) {
      focusCurrentTimeSlot({ autoSwitchDay: true, scroll: true });
    } else {
      applyPlannerModeUI();
    }
    updateCurrencyCalcFromJpy();
    fetchLiveWeather();
    fetchLiveExchangeRate();

    if (user.role === 'admin' && user.usingDefaultPassword) {
      showToast('🔐 提醒：您正使用預設密碼，建議點右上角「👥 帳號」更改管理者密碼！');
    }

    // Prompt first-time users to Add to Home Screen & Enable Push Notifications
    setTimeout(() => {
      maybeShowOnboardingPrompt();
    }, 700);
  }

  // =========================================================================
  // Proactive Audio Engine: Airport 3-Tone Boarding Chime + Crisp Notification Chime
  // Dual-engine (Web Audio API + In-Memory PCM WAV fallback) for instant autoplay without any button!
  // =========================================================================
  const BOARDING_CHIME_KEY = 'jptravel_boarding_chime';
  let boardingAudioCtx = null;
  let boardingWavUrl = null;
  let lastChimePlayedAt = 0;
  let lastNotifySoundAt = 0;
  let pendingChimeUnlockCleanup = null;

  function isBoardingChimeEnabled() {
    return localStorage.getItem(BOARDING_CHIME_KEY) !== 'off';
  }

  function updateBoardingChimeMenuUI() {
    const label = document.getElementById('boardingChimeLabel');
    if (label) {
      label.textContent = isBoardingChimeEnabled() ? '登機與通知音效：開' : '登機與通知音效：關';
    }
  }

  function clearPendingChimeUnlock() {
    if (typeof pendingChimeUnlockCleanup === 'function') {
      pendingChimeUnlockCleanup();
      pendingChimeUnlockCleanup = null;
    }
  }

  function getOrCreateBoardingAudioCtx() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!boardingAudioCtx || boardingAudioCtx.state === 'closed') {
      boardingAudioCtx = new AudioCtx();
    }
    return boardingAudioCtx;
  }

  // Build an in-memory 16-bit PCM WAV Blob URL of the exact F5 → A5 → C6 airport boarding chime
  // Used as HTML5 <audio> autoplay fallback whenever browser suspends Web Audio API on cold entry
  function getBoardingChimeWavUrl() {
    if (boardingWavUrl) return boardingWavUrl;
    try {
      const sampleRate = 22050;
      const durationSec = 2.65;
      const totalSamples = Math.floor(sampleRate * durationSec);
      const buffer = new ArrayBuffer(44 + totalSamples * 2);
      const view = new DataView(buffer);
      const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
      writeStr(0, 'RIFF');
      view.setUint32(4, 36 + totalSamples * 2, true);
      writeStr(8, 'WAVE');
      writeStr(12, 'fmt ');
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeStr(36, 'data');
      view.setUint32(40, totalSamples * 2, true);

      const notes = [
        { freq: 698.46, start: 0.02, decay: 1.35, gain: 0.34 },
        { freq: 880.00, start: 0.36, decay: 1.40, gain: 0.36 },
        { freq: 1046.50, start: 0.70, decay: 1.90, gain: 0.42 }
      ];
      const echoLag = Math.floor(sampleRate * 0.165);
      const raw = new Float32Array(totalSamples);
      for (let i = 0; i < totalSamples; i++) {
        const t = i / sampleRate;
        let sample = 0;
        for (const n of notes) {
          const dt = t - n.start;
          if (dt < 0) continue;
          const attack = Math.min(1, dt / 0.008);
          const env = Math.exp(-dt * (3.6 / n.decay));
          const env2 = Math.exp(-dt * (7.2 / n.decay));
          const fundamental = Math.sin(2 * Math.PI * n.freq * dt) * 0.74 + Math.sin(2 * Math.PI * (n.freq + 0.65) * dt) * 0.18;
          const harmonic2 = Math.sin(2 * Math.PI * n.freq * 2 * dt) * 0.18 * env2;
          sample += (fundamental * env + harmonic2) * attack * n.gain;
        }
        raw[i] = sample;
      }
      for (let i = 0; i < totalSamples; i++) {
        const wet = i >= echoLag ? raw[i - echoLag] * 0.24 : 0;
        const clamped = Math.max(-0.95, Math.min(0.95, raw[i] + wet));
        view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
      }
      boardingWavUrl = URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
      return boardingWavUrl;
    } catch {
      return null;
    }
  }

  function synthesizeThreeToneAirportChime(ctx) {
    const now = ctx.currentTime + 0.02;

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.34, now);

    const hpFilter = ctx.createBiquadFilter();
    hpFilter.type = 'highpass';
    hpFilter.frequency.setValueAtTime(190, now);

    const lpFilter = ctx.createBiquadFilter();
    lpFilter.type = 'lowpass';
    lpFilter.frequency.setValueAtTime(4300, now);
    lpFilter.Q.setValueAtTime(0.7, now);

    const delay1 = ctx.createDelay(1.0);
    delay1.delayTime.setValueAtTime(0.165, now);
    const delay1Gain = ctx.createGain();
    delay1Gain.gain.setValueAtTime(0.22, now);

    const delay2 = ctx.createDelay(1.0);
    delay2.delayTime.setValueAtTime(0.34, now);
    const delay2Gain = ctx.createGain();
    delay2Gain.gain.setValueAtTime(0.11, now);

    const echoTone = ctx.createBiquadFilter();
    echoTone.type = 'lowpass';
    echoTone.frequency.setValueAtTime(2200, now);

    masterGain.connect(hpFilter);
    hpFilter.connect(lpFilter);
    lpFilter.connect(ctx.destination);

    lpFilter.connect(delay1);
    delay1.connect(echoTone);
    echoTone.connect(delay1Gain);
    delay1Gain.connect(ctx.destination);

    delay1.connect(delay2);
    delay2.connect(delay2Gain);
    delay2Gain.connect(ctx.destination);

    const notes = [
      { freq: 698.46, offset: 0.00, decay: 1.50, peak: 0.78 },
      { freq: 880.00, offset: 0.34, decay: 1.55, peak: 0.84 },
      { freq: 1046.50, offset: 0.68, decay: 2.35, peak: 0.94 }
    ];

    notes.forEach(({ freq, offset, decay, peak }) => {
      const start = now + offset;
      const stopAt = start + decay + 0.12;

      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(freq, start);
      gain1.gain.setValueAtTime(0.0001, start);
      gain1.gain.linearRampToValueAtTime(peak * 0.72, start + 0.008);
      gain1.gain.exponentialRampToValueAtTime(0.0008, start + decay);
      osc1.connect(gain1);
      gain1.connect(masterGain);
      osc1.start(start);
      osc1.stop(stopAt);

      const oscShimmer = ctx.createOscillator();
      const gainShimmer = ctx.createGain();
      oscShimmer.type = 'sine';
      oscShimmer.frequency.setValueAtTime(freq + 0.65, start);
      gainShimmer.gain.setValueAtTime(0.0001, start);
      gainShimmer.gain.linearRampToValueAtTime(peak * 0.18, start + 0.015);
      gainShimmer.gain.exponentialRampToValueAtTime(0.0006, start + decay * 0.9);
      oscShimmer.connect(gainShimmer);
      gainShimmer.connect(masterGain);
      oscShimmer.start(start);
      oscShimmer.stop(stopAt);

      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq * 2, start);
      gain2.gain.setValueAtTime(0.0001, start);
      gain2.gain.linearRampToValueAtTime(peak * 0.2, start + 0.006);
      gain2.gain.exponentialRampToValueAtTime(0.0005, start + Math.min(decay * 0.48, 0.95));
      osc2.connect(gain2);
      gain2.connect(masterGain);
      osc2.start(start);
      osc2.stop(start + Math.min(decay * 0.55, 1.05));

      const osc3 = ctx.createOscillator();
      const gain3 = ctx.createGain();
      osc3.type = 'triangle';
      osc3.frequency.setValueAtTime(freq * 3, start);
      gain3.gain.setValueAtTime(0.0001, start);
      gain3.gain.linearRampToValueAtTime(peak * 0.055, start + 0.003);
      gain3.gain.exponentialRampToValueAtTime(0.0004, start + 0.22);
      osc3.connect(gain3);
      gain3.connect(masterGain);
      osc3.start(start);
      osc3.stop(start + 0.26);
    });
  }

  // Crisp, refined notification sound for in-app Toast, new announcements, GPS arrival & foreground Web Push
  function playNotificationChime(variant = 'default') {
    if (!isBoardingChimeEnabled()) return;
    const nowMs = Date.now();
    // Never overlap notification beep on top of an active 3-tone airport boarding chime
    if (nowMs - lastChimePlayedAt < 2200) return;
    if (nowMs - lastNotifySoundAt < 650) return;

    try {
      const ctx = getOrCreateBoardingAudioCtx();
      if (!ctx) return;
      const fire = () => {
        if (ctx.state !== 'running') return;
        lastNotifySoundAt = Date.now();
        const t0 = ctx.currentTime + 0.01;
        const master = ctx.createGain();
        master.gain.setValueAtTime(variant === 'announcement' ? 0.26 : 0.18, t0);
        master.connect(ctx.destination);

        const seq =
          variant === 'alert'
            ? [
                { f: 523.25, o: 0.00, d: 0.26 },
                { f: 392.00, o: 0.11, d: 0.38 }
              ]
            : variant === 'announcement'
              ? [
                  { f: 783.99, o: 0.00, d: 0.34 },
                  { f: 987.77, o: 0.11, d: 0.36 },
                  { f: 1174.66, o: 0.22, d: 0.62 }
                ]
              : [
                  { f: 880.00, o: 0.00, d: 0.24 },
                  { f: 1318.51, o: 0.09, d: 0.42 }
                ];

        seq.forEach(({ f, o, d }) => {
          const st = t0 + o;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, st);
          g.gain.setValueAtTime(0.0001, st);
          g.gain.linearRampToValueAtTime(0.68, st + 0.008);
          g.gain.exponentialRampToValueAtTime(0.0008, st + d);
          osc.connect(g);
          g.connect(master);
          osc.start(st);
          osc.stop(st + d + 0.04);

          const ov = ctx.createOscillator();
          const og = ctx.createGain();
          ov.type = 'sine';
          ov.frequency.setValueAtTime(f * 2, st);
          og.gain.setValueAtTime(0.0001, st);
          og.gain.linearRampToValueAtTime(0.14, st + 0.005);
          og.gain.exponentialRampToValueAtTime(0.0005, st + d * 0.55);
          ov.connect(og);
          og.connect(master);
          ov.start(st);
          ov.stop(st + d * 0.6);
        });
      };

      if (ctx.state === 'running') {
        fire();
      } else {
        ctx.resume().then(fire).catch(() => {});
      }
    } catch {}
  }
  window.playJpTravelNotifyChime = playNotificationChime;

  function armSilentAudioUnlockFallback() {
    if (pendingChimeUnlockCleanup || !isBoardingChimeEnabled()) return;
    const onFirstGesture = (e) => {
      if (e.target && e.target.closest && e.target.closest('#btnToggleBoardingChime')) return;
      if (!isBoardingChimeEnabled()) {
        clearPendingChimeUnlock();
        return;
      }
      playAirportBoardingChime({ force: false, armUnlockIfBlocked: false });
    };
    const events = ['pointerdown', 'touchend', 'click', 'keydown'];
    events.forEach((evt) => window.addEventListener(evt, onFirstGesture, { capture: true }));
    pendingChimeUnlockCleanup = () => {
      events.forEach((evt) => window.removeEventListener(evt, onFirstGesture, { capture: true }));
    };
  }

  function tryPlayWavAutoplayFallback(armUnlockIfBlocked) {
    const wavUrl = getBoardingChimeWavUrl();
    if (!wavUrl) {
      if (armUnlockIfBlocked) armSilentAudioUnlockFallback();
      return;
    }
    try {
      const audioEl = new Audio(wavUrl);
      audioEl.volume = 0.72;
      const playPromise = audioEl.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            clearPendingChimeUnlock();
            lastChimePlayedAt = Date.now();
          })
          .catch(() => {
            if (armUnlockIfBlocked) armSilentAudioUnlockFallback();
          });
      }
    } catch {
      if (armUnlockIfBlocked) armSilentAudioUnlockFallback();
    }
  }

  function playAirportBoardingChime({ force = false, armUnlockIfBlocked = true } = {}) {
    if (!force && !isBoardingChimeEnabled()) return;
    const nowMs = Date.now();
    if (!force && nowMs - lastChimePlayedAt < 900) return;

    try {
      const ctx = getOrCreateBoardingAudioCtx();
      if (!ctx) {
        tryPlayWavAutoplayFallback(armUnlockIfBlocked);
        return;
      }

      const triggerSynth = () => {
        if (ctx.state !== 'running') {
          tryPlayWavAutoplayFallback(armUnlockIfBlocked);
          return;
        }
        clearPendingChimeUnlock();
        lastChimePlayedAt = Date.now();
        synthesizeThreeToneAirportChime(ctx);
      };

      if (ctx.state === 'running') {
        triggerSynth();
      } else {
        const resumePromise = ctx.resume();
        if (resumePromise && typeof resumePromise.then === 'function') {
          let settled = false;
          resumePromise
            .then(() => {
              settled = true;
              triggerSynth();
            })
            .catch(() => {
              settled = true;
              tryPlayWavAutoplayFallback(armUnlockIfBlocked);
            });
          setTimeout(() => {
            if (!settled && ctx.state !== 'running') {
              tryPlayWavAutoplayFallback(armUnlockIfBlocked);
            }
          }, 120);
        } else {
          tryPlayWavAutoplayFallback(armUnlockIfBlocked);
        }
      }
    } catch {
      tryPlayWavAutoplayFallback(armUnlockIfBlocked);
    }
  }

  // =========================================================================
  // Cinematic Opening Splash: Monoline Airplane Takeoff → 6 Live-Drawn Local Japanese Landmarks
  // =========================================================================
  let introExitTimer = null;
  let introExitAt = 0;
  let introHideTimer = null;
  let introFlightRaf = null;

  const INTRO_PANORAMA_SCENES = [
    { id: 'introScene-karuizawa', label: '01 · 輕井澤 KARUIZAWA', triggerCamX: 160 },
    { id: 'introScene-yuzawa', label: '02 · 越後湯澤 YUZAWA', triggerCamX: 540 },
    { id: 'introScene-sapporo', label: '03 · 札幌 SAPPORO', triggerCamX: 920 },
    { id: 'introScene-hakodate', label: '04 · 函館 HAKODATE', triggerCamX: 1300 },
    { id: 'introScene-aomori', label: '05 · 青森 AOMORI', triggerCamX: 1680 },
    { id: 'introScene-tokyo', label: '06 · 東京 TOKYO · ARRIVED', triggerCamX: 2050, isFinal: true }
  ];

  function scheduleIntroExit(delayMs) {
    clearTimeout(introExitTimer);
    introExitAt = Date.now() + delayMs;
    introExitTimer = setTimeout(() => {
      dismissJapanIntroSplash();
    }, delayMs);
  }

  function stopIntroFlightRaf() {
    if (introFlightRaf) {
      cancelAnimationFrame(introFlightRaf);
      introFlightRaf = null;
    }
  }

  function prepareIntroSceneStrokes(resetHidden = true) {
    INTRO_PANORAMA_SCENES.forEach((sc) => {
      const group = document.getElementById(sc.id);
      if (!group) return;
      group.classList.remove('is-active');
      group.querySelectorAll('.scene-line').forEach((el) => {
        let len = 360;
        try {
          if (typeof el.getTotalLength === 'function') {
            len = Math.ceil(el.getTotalLength()) + 4;
          }
        } catch {}
        el.style.transition = 'none';
        el.style.strokeDasharray = `${len}`;
        el.style.strokeDashoffset = resetHidden ? `${len}` : '0';
      });
    });
  }

  function activateIntroScene(sceneId) {
    const group = document.getElementById(sceneId);
    if (!group || group.classList.contains('is-active')) return;
    group.querySelectorAll('.scene-line').forEach((el, idx) => {
      const delay = Math.min(idx * 45, 220);
      el.style.transition = `stroke-dashoffset 0.86s cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms, opacity 0.42s ease ${delay}ms`;
      el.style.strokeDashoffset = '0';
    });
    group.classList.add('is-active');
  }

  function dismissJapanIntroSplash() {
    const splash = document.getElementById('japanIntroSplash');
    if (!splash || splash.classList.contains('intro-hidden')) return;
    stopIntroFlightRaf();
    clearTimeout(introExitTimer);
    clearTimeout(introHideTimer);
    splash.classList.add('intro-exiting');
    introHideTimer = setTimeout(() => {
      splash.classList.add('intro-hidden');
      splash.classList.remove('is-playing', 'intro-exiting');
    }, 660);
  }

  function playJapanIntroSplash({ isReplay = false } = {}) {
    const splash = document.getElementById('japanIntroSplash');
    if (!splash) return;
    stopIntroFlightRaf();
    clearTimeout(introExitTimer);
    clearTimeout(introHideTimer);

    const panoTrack = document.getElementById('introPanoramaTrack');
    const planeGroup = document.getElementById('introPlaneGroup');
    const contrailPath = document.getElementById('introContrailPath');
    const statusEl = document.getElementById('introLiveLegStatus');
    const tokyoAura = document.getElementById('introTokyoAura');

    tokyoAura?.classList.remove('is-lit');
    contrailPath?.classList.remove('is-visible');
    if (statusEl) statusEl.textContent = 'BOARDING · 班機起飛準備';

    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    prepareIntroSceneStrokes(!reducedMotion);

    splash.classList.remove('intro-hidden', 'intro-exiting', 'is-playing');
    void splash.offsetWidth;
    splash.classList.add('is-playing');

    // Proactively ring the ceremonial 3-tone airport boarding chime immediately on entry
    playAirportBoardingChime({ force: false, armUnlockIfBlocked: !isReplay });

    if (reducedMotion || !panoTrack || !planeGroup) {
      if (panoTrack) panoTrack.setAttribute('transform', 'translate(-2270, 0)');
      INTRO_PANORAMA_SCENES.forEach((sc) => activateIntroScene(sc.id));
      planeGroup?.setAttribute('transform', 'translate(290, 62) rotate(-12) scale(0.95)');
      tokyoAura?.classList.add('is-lit');
      if (statusEl) statusEl.textContent = '06 · 東京 TOKYO · ARRIVED';
      scheduleIntroExit(1500);
      return;
    }

    panoTrack.setAttribute('transform', 'translate(0, 0)');
    planeGroup.setAttribute('transform', 'translate(115, 248) rotate(0) scale(1)');

    const DRAW_MS = 780;     // Phase 1: Monoline airplane draws on runway
    const TAKEOFF_MS = 620;  // Phase 2: Acceleration, nose-up lift off runway into sky
    const CRUISE_MS = 3550;  // Phase 3: Scenic panoramic flyover across all 6 live-drawn Japanese landmarks
    const FINALE_MS = 820;   // Phase 4: Tokyo Tower illumination glow & gentle flyby exit
    const MAX_CAM_X = 2270;  // Centers Tokyo Tower (x=2480) directly at viewport midpoint (x=210)

    const activatedScenes = new Set();
    const startTime = performance.now();

    const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
    const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;

    const tick = (now) => {
      const elapsed = now - startTime;

      // Phase 1: Airplane draws itself cleanly on tarmac
      if (elapsed < DRAW_MS) {
        introFlightRaf = requestAnimationFrame(tick);
        return;
      }

      // Phase 2: Runway acceleration & graceful climb into sky
      if (elapsed < DRAW_MS + TAKEOFF_MS) {
        const t = Math.min(1, (elapsed - DRAW_MS) / TAKEOFF_MS);
        const climb = easeInOutSine(t);
        const px = 115 + climb * 95;
        const py = 248 - Math.pow(t, 1.55) * 176;
        const pitch = -Math.sin(t * Math.PI) * 24 - (1 - t) * 2;
        const camX = easeOutCubic(t) * 210;

        panoTrack.setAttribute('transform', `translate(${(-camX).toFixed(1)}, 0)`);
        planeGroup.setAttribute('transform', `translate(${px.toFixed(1)}, ${py.toFixed(1)}) rotate(${pitch.toFixed(1)}) scale(${(1 + t * 0.06).toFixed(3)})`);

        if (contrailPath) {
          contrailPath.classList.add('is-visible');
          const cStartX = Math.max(8, 115 - camX * 0.7);
          const ctrlX = (cStartX + px) * 0.56;
          contrailPath.setAttribute('d', `M ${cStartX.toFixed(1)} 248 Q ${ctrlX.toFixed(1)} 246 ${(px - 18).toFixed(1)} ${(py + 3).toFixed(1)}`);
        }
        if (statusEl && t > 0.1) statusEl.textContent = 'TAKEOFF · 起飛前往輕井澤';

        for (const sc of INTRO_PANORAMA_SCENES) {
          if (!activatedScenes.has(sc.id) && camX >= sc.triggerCamX) {
            activatedScenes.add(sc.id);
            activateIntroScene(sc.id);
            if (statusEl) statusEl.textContent = sc.label;
          }
        }

        introFlightRaf = requestAnimationFrame(tick);
        return;
      }

      // Phase 3: Panoramic 6-landmark flyover (輕井澤 → 越後湯澤 → 札幌 → 函館 → 青森 → 東京)
      const cruiseElapsed = elapsed - DRAW_MS - TAKEOFF_MS;
      if (cruiseElapsed <= CRUISE_MS) {
        const t = Math.min(1, cruiseElapsed / CRUISE_MS);
        // Smooth velocity curve: brisk continuous glide with silky deceleration as Tokyo enters center frame
        const camCurve = 0.55 * easeInOutSine(t) + 0.45 * t;
        const camX = 210 + camCurve * (MAX_CAM_X - 210);

        const bob = Math.sin(t * Math.PI * 5) * 6.5;
        const px = 210 + Math.sin(t * Math.PI * 2) * 8;
        const py = 72 + bob;
        const pitch = Math.cos(t * Math.PI * 5) * 4.5;

        panoTrack.setAttribute('transform', `translate(${(-camX).toFixed(1)}, 0)`);
        planeGroup.setAttribute('transform', `translate(${px.toFixed(1)}, ${py.toFixed(1)}) rotate(${pitch.toFixed(1)}) scale(1.06)`);

        if (contrailPath) {
          const tailX = px - 19;
          const tailY = py;
          const midY = 72 + Math.sin((t - 0.08) * Math.PI * 5) * 6.5;
          contrailPath.setAttribute('d', `M 20 ${(74 - bob * 0.4).toFixed(1)} Q ${(tailX * 0.55).toFixed(1)} ${midY.toFixed(1)} ${tailX.toFixed(1)} ${tailY.toFixed(1)}`);
        }

        for (const sc of INTRO_PANORAMA_SCENES) {
          if (!activatedScenes.has(sc.id) && (camX >= sc.triggerCamX || t >= 0.96)) {
            activatedScenes.add(sc.id);
            activateIntroScene(sc.id);
            if (statusEl) statusEl.textContent = sc.label;
            if (sc.isFinal) {
              tokyoAura?.classList.add('is-lit');
            }
          }
        }

        introFlightRaf = requestAnimationFrame(tick);
        return;
      }

      // Phase 4: Triumphant Tokyo Tower Flyby & Illumination Finale
      const finElapsed = cruiseElapsed - CRUISE_MS;
      const ft = Math.min(1, finElapsed / FINALE_MS);
      const fe = easeOutCubic(ft);
      const px = 210 + fe * 175;
      const py = 72 - fe * 34;
      const pitch = -fe * 16;

      panoTrack.setAttribute('transform', `translate(${-MAX_CAM_X}, 0)`);
      planeGroup.setAttribute('transform', `translate(${px.toFixed(1)}, ${py.toFixed(1)}) rotate(${pitch.toFixed(1)}) scale(${(1.06 - fe * 0.16).toFixed(3)})`);
      if (contrailPath) {
        contrailPath.setAttribute('d', `M ${(60 + fe * 140).toFixed(1)} 74 Q ${(px * 0.65).toFixed(1)} ${(72 - fe * 10).toFixed(1)} ${(px - 18).toFixed(1)} ${(py + 2).toFixed(1)}`);
      }

      if (ft < 1) {
        introFlightRaf = requestAnimationFrame(tick);
      } else {
        introFlightRaf = null;
      }
    };

    introFlightRaf = requestAnimationFrame(tick);
    scheduleIntroExit(DRAW_MS + TAKEOFF_MS + CRUISE_MS + FINALE_MS + 180);
  }

  function initHeaderMoreMenuAndIosSafeTop() {
    const toggleBtn = document.getElementById('btnToggleHeaderMenu');
    const menuEl = document.getElementById('headerMoreMenu');

    const closeMenu = () => {
      if (!menuEl) return;
      menuEl.classList.add('hidden');
      toggleBtn?.setAttribute('aria-expanded', 'false');
    };

    toggleBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!menuEl) return;
      const isHidden = menuEl.classList.toggle('hidden');
      toggleBtn.setAttribute('aria-expanded', String(!isHidden));
    });

    menuEl?.addEventListener('click', (e) => {
      if (e.target.closest('button')) {
        // Let the button's own click handler run, then close the popover cleanly
        setTimeout(closeMenu, 0);
      }
    });

    document.addEventListener('click', (e) => {
      if (!menuEl || menuEl.classList.contains('hidden')) return;
      if (!menuEl.contains(e.target) && !toggleBtn?.contains(e.target)) {
        closeMenu();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeMenu();
    });

    if (window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches) {
      document.body.classList.add('ios-pwa');
    }
  }

  // =========================================================================
  // Proactive Itinerary Optimizer & Smart Lossless Deduplication
  // =========================================================================
  const optimizerState = {
    lastSignature: '',
    scanTimer: null,
    report: null,
    aiSummary: '',
    aiRecommendations: [],
    lastUndoId: '',
    isLoadingAi: false
  };

  function computeItinerarySignature() {
    const daySig = (appState.days || [])
      .map((d) => `${d.id}:${d.startTime}:${d.endTime}:${(d.spots || []).map((s) => `${s.id}@${s.customStartTime || ''}`).join(',')}`)
      .join('|');
    const itemSig = (appState.items || []).map((i) => `${i.id}:${i.status}:${i.title}`).join(',');
    return `${daySig}#${itemSig}`;
  }

  function scheduleProactiveHealthScan(force = false) {
    if (!isAdmin() || !appState.currentUser) return;
    const sig = computeItinerarySignature();
    if (!force && sig === optimizerState.lastSignature && optimizerState.report) {
      renderProactiveOptimizerBar();
      return;
    }
    clearTimeout(optimizerState.scanTimer);
    optimizerState.scanTimer = setTimeout(async () => {
      try {
        const res = await fetch('/api/admin/optimize/health', { cache: 'no-store' });
        const data = await res.json();
        if (data.ok && data.report) {
          optimizerState.lastSignature = sig;
          optimizerState.report = data.report;
          renderProactiveOptimizerBar();
          if (!document.getElementById('tripOptimizerSheet')?.classList.contains('hidden')) {
            renderTripOptimizerSheet();
          }
        }
      } catch {}
    }, force ? 0 : 280);
  }

  function renderProactiveOptimizerBar() {
    const bar = document.getElementById('proactiveOptimizerBar');
    if (!bar || !isAdmin()) return;
    const r = optimizerState.report;
    if (!r) return;

    const pill = document.getElementById('proactiveScorePill');
    const head = document.getElementById('proactiveHeadline');
    const sub = document.getElementById('proactiveSubline');
    const dedupBtn = document.getElementById('btnQuickDedupInline');

    const score = Number(r.healthScore ?? 100);
    if (pill) {
      pill.textContent = `${score} 分`;
      pill.className = `px-2.5 py-1 rounded-full border font-bold text-[11px] tabular-nums shrink-0 ${
        score >= 90
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
          : score >= 75
            ? 'bg-amber-50 text-amber-800 border-amber-200'
            : 'bg-rose-50 text-rose-700 border-rose-200'
      }`;
    }

    const dupGroups = r.duplicateGroups || [];
    const recs = r.recommendations || [];
    if (dedupBtn) {
      dedupBtn.classList.toggle('hidden', dupGroups.length === 0);
      if (dupGroups.length > 0) {
        dedupBtn.innerHTML = `${ico('trash', 'w-3.5 h-3.5')}<span>一鍵去重 (${r.duplicateCount || dupGroups.length})</span>`;
      }
    }

    if (head && sub) {
      if (dupGroups.length > 0) {
        head.textContent = `偵測到 ${dupGroups.length} 組重複景點${recs.length > 1 ? `，另有 ${recs.length - 1} 項主動優化推薦` : ''}`;
        sub.textContent = `點擊「一鍵去重」無損合併重複卡片，或點「主動優化推薦」看完整路線建議`;
      } else if (recs.length > 0) {
        head.textContent = recs[0].title;
        sub.textContent = recs.length > 1 ? `共有 ${recs.length} 項主動行程優化建議可一鍵套用，支援即時復原` : recs[0].impact || '點擊右側一鍵套用優化';
      } else {
        head.textContent = `12 天行程動線健康（無重複景點 · 共 ${r.totalScheduled} 站已排）`;
        sub.textContent = r.unscheduledCount > 0 ? `靈感箱還有 ${r.unscheduledCount} 筆收藏 · 可點右側請 AI 深度主動推薦排法` : '點右側可隨時請 AI 行程總監主動推薦更順路玩法與冬日避雷';
      }
    }
  }

  function renderTripOptimizerSheet() {
    const r = optimizerState.report;
    const scoreEl = document.getElementById('optimizerScoreBadge');
    const summaryEl = document.getElementById('optimizerSummaryText');
    const dupBadge = document.getElementById('optimizerDupCountBadge');
    const dupBox = document.getElementById('optimizerDuplicatesBox');
    const recBadge = document.getElementById('optimizerRecCountBadge');
    const recList = document.getElementById('optimizerRecsList');
    const applyAllBtn = document.getElementById('btnApplyAllOptimizerRecs');
    const dedupAllBtn = document.getElementById('btnRunDedupAll');

    if (!r) return;

    if (scoreEl) scoreEl.textContent = `健康度 ${r.healthScore} 分`;
    if (summaryEl) {
      summaryEl.textContent =
        optimizerState.aiSummary ||
        (r.recommendations.length > 0
          ? `掃描完成：發現 ${r.duplicateGroups.length} 組重複景點、${r.recommendations.length} 項可優化動線／時段建議，皆支援一鍵套用與復原。`
          : '目前 12 天行程無重複景點且動線良好！點右側「AI 深度主動推薦」取得進階冬日玩法與美食銜接建議。');
    }

    // Section 1: Duplicates
    const groups = r.duplicateGroups || [];
    if (dupBadge) dupBadge.textContent = groups.length > 0 ? `${groups.length} 組（可清 ${r.duplicateCount} 筆）` : '0 組';
    if (dedupAllBtn) {
      dedupAllBtn.disabled = groups.length === 0;
      dedupAllBtn.classList.toggle('opacity-50', groups.length === 0);
    }

    if (dupBox) {
      if (groups.length === 0) {
        dupBox.innerHTML = `
          <div class="p-3.5 rounded-2xl bg-emerald-50/80 border border-emerald-200/80 text-emerald-800 font-semibold flex items-center gap-2">
            <span>✅</span>
            <span>目前行程時間軸與待排靈感箱皆無重複景點，非常乾淨！</span>
          </div>
        `;
      } else {
        dupBox.innerHTML = groups
          .map(
            (g) => `
            <div class="p-3.5 rounded-2xl bg-white border border-rose-200/80 space-y-2 shadow-sm">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10.5px] font-bold">${escapeHtml(g.reason)}</span>
                <button type="button" data-dedup-group="${escapeHtml(g.groupId)}" class="btn-indigo px-3 py-1 rounded-xl text-[11px]">合併去重此組</button>
              </div>
              <div class="space-y-1 text-[11.5px]">
                <div class="flex flex-wrap items-center gap-1.5 text-emerald-800 font-bold">
                  <span class="px-1.5 py-0.5 rounded bg-emerald-100 text-[10px] shrink-0">保留</span>
                  <span class="leading-snug break-words">${escapeHtml(g.keep.title)}</span>
                  <span class="text-[10.5px] text-slate-500 shrink-0">（${escapeHtml(g.keep.where)}）</span>
                </div>
                ${g.remove
                  .map(
                    (rem) => `
                  <div class="flex flex-wrap items-center gap-1.5 text-rose-700">
                    <span class="px-1.5 py-0.5 rounded bg-rose-100 text-[10px] font-bold shrink-0">合併移除</span>
                    <span class="line-through leading-snug break-words">${escapeHtml(rem.title)}</span>
                    <span class="text-[10.5px] text-slate-500 shrink-0">（${escapeHtml(rem.where)}）</span>
                  </div>
                `
                  )
                  .join('')}
              </div>
            </div>
          `
          )
          .join('');
      }
    }

    // Section 2: Combined Recommendations (Deterministic + AI Proactive)
    const combined = [...(r.recommendations || []), ...(optimizerState.aiRecommendations || [])];
    const actionableDeterministic = (r.recommendations || []).filter((x) => Array.isArray(x.actions) && x.actions.length > 0);
    if (applyAllBtn) {
      applyAllBtn.classList.toggle('hidden', actionableDeterministic.length < 2);
    }
    if (recBadge) recBadge.textContent = `${combined.length} 項建議`;

    if (recList) {
      if (combined.length === 0) {
        recList.innerHTML = `
          <div class="p-6 rounded-2xl bg-[#f5f5f7] border border-slate-200/80 text-center space-y-2">
            <div class="text-2xl">✨</div>
            <div class="font-bold text-[#1d1d1f]">基礎動線與時段檢核全數過關！</div>
            <p class="text-[11.5px] text-[#6e6e73]">點上方「✨ AI 深度主動推薦」，讓 AI 行程總監依 12 月冬季日落、跨年營業與順路美食主動為您提出升級建議。</p>
          </div>
        `;
      } else {
        const badgeStyle = (rec) => {
          if (rec.source === 'ai') return 'bg-indigo-50 text-indigo-700 border-indigo-200';
          if (rec.priority === 'high') return 'bg-rose-50 text-rose-700 border-rose-200';
          if (rec.priority === 'medium') return 'bg-amber-50 text-amber-800 border-amber-200';
          return 'bg-sky-50 text-sky-700 border-sky-200';
        };

        recList.innerHTML = combined
          .map(
            (rec, idx) => `
            <div class="p-4 rounded-2xl bg-white border border-slate-200/85 space-y-2 shadow-sm">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="px-2 py-0.5 rounded-full border text-[10.5px] font-bold ${badgeStyle(rec)}">${rec.source === 'ai' ? '🤖 ' : ''}${escapeHtml(rec.badge)}</span>
                  ${rec.dayId ? `<span class="px-2 py-0.5 rounded-full bg-[#f5f5f7] text-[#424245] text-[10.5px] font-bold uppercase">${escapeHtml(rec.dayId.replace('day-', 'Day '))}</span>` : ''}
                </div>
                <div class="flex items-center gap-1.5">
                  ${rec.dayId ? `<button type="button" data-opt-jump-day="${escapeHtml(rec.dayId)}" class="btn-soft px-2.5 py-1 rounded-xl text-[11px]">查看該日</button>` : ''}
                  ${
                    Array.isArray(rec.actions) && rec.actions.length > 0
                      ? `<button type="button" data-opt-apply-idx="${idx}" class="btn-indigo px-3 py-1.5 rounded-xl text-[11px]">${escapeHtml(rec.actionLabel || '一鍵套用')}</button>`
                      : ''
                  }
                </div>
              </div>
              <div class="text-[13px] font-bold text-[#1d1d1f] leading-snug">${escapeHtml(rec.title)}</div>
              <p class="text-[11.5px] text-[#424245] leading-relaxed">${escapeHtml(rec.reason)}</p>
              ${rec.impact ? `<div class="text-[11px] font-semibold text-emerald-700">✓ ${escapeHtml(rec.impact)}</div>` : ''}
            </div>
          `
          )
          .join('');
      }
    }
  }

  function showOptimizerUndoBar(text, undoId) {
    const bar = document.getElementById('optimizerUndoBar');
    const txt = document.getElementById('optimizerUndoText');
    optimizerState.lastUndoId = undoId || '';
    if (bar && txt && undoId) {
      txt.textContent = text;
      bar.classList.remove('hidden');
    }
  }

  async function runDeduplicationAction(groupIds = null) {
    try {
      const res = await fetch('/api/admin/deduplicate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groupIds })
      });
      const data = await res.json();
      if (!data.ok) {
        showToast(data.error || '去重執行失敗', true);
        return;
      }
      if (data.state) {
        applyServerState(data.state, { silent: true });
      }
      if (data.report) {
        optimizerState.report = data.report;
        optimizerState.lastSignature = computeItinerarySignature();
        renderProactiveOptimizerBar();
        renderTripOptimizerSheet();
      }
      if (data.removedCount === 0) {
        showToast('✅ 檢查完成，目前沒有發現重複景點！');
        return;
      }
      const msg = `🧹 已無損合併並移除 ${data.removedCount} 筆重複景點（共 ${data.mergedGroups} 組）`;
      showOptimizerUndoBar(msg, data.undoId);
      showToast(msg, false, data.undoId ? { label: '↶ 復原', onClick: () => undoOptimizerMutation(data.undoId) } : null);
    } catch (err) {
      showToast(`去重連線失敗：${err.message}`, true);
    }
  }

  async function applyOptimizerActions(actions, label = '優化建議') {
    if (!Array.isArray(actions) || actions.length === 0) return;
    try {
      const res = await fetch('/api/admin/optimize/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actions })
      });
      const data = await res.json();
      if (!data.ok) {
        showToast(data.error || '套用優化失敗', true);
        return;
      }
      if (data.state) {
        applyServerState(data.state, { silent: true });
      }
      if (data.report) {
        optimizerState.report = data.report;
        optimizerState.lastSignature = computeItinerarySignature();
        // Drop applied AI recs if all matched
        renderProactiveOptimizerBar();
        renderTripOptimizerSheet();
      }
      const summary = data.executedLogs?.length ? data.executedLogs[0] : `已套用：${label}`;
      showOptimizerUndoBar(`✓ ${summary}`, data.undoId);
      showToast(`✨ ${summary}`, false, data.undoId ? { label: '↶ 復原', onClick: () => undoOptimizerMutation(data.undoId) } : null);
    } catch (err) {
      showToast(`套用優化失敗：${err.message}`, true);
    }
  }

  async function undoOptimizerMutation(undoId) {
    const id = undoId || optimizerState.lastUndoId;
    if (!id) return;
    try {
      const res = await fetch('/api/admin/assistant/undo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ undoId: id })
      });
      const data = await res.json();
      if (!data.ok) {
        showToast(data.error || '無法復原', true);
        return;
      }
      optimizerState.lastUndoId = '';
      document.getElementById('optimizerUndoBar')?.classList.add('hidden');
      if (data.state) applyServerState(data.state, { silent: true });
      scheduleProactiveHealthScan(true);
      showToast('↶ 已復原剛剛的行程優化變更');
    } catch (err) {
      showToast(`復原失敗：${err.message}`, true);
    }
  }

  async function runAiProactiveRecommend() {
    if (optimizerState.isLoadingAi) return;
    const btn = document.getElementById('btnRunAiProactiveRecommend');
    optimizerState.isLoadingAi = true;
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `${ico('sparkles', 'w-3.5 h-3.5')}<span>AI 深度分析中...</span>`;
    }
    try {
      const res = await fetch('/api/admin/optimize/recommend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (data.ok) {
        if (data.report) optimizerState.report = data.report;
        optimizerState.aiSummary = data.aiSummary || '';
        optimizerState.aiRecommendations = Array.isArray(data.aiRecommendations) ? data.aiRecommendations : [];
        optimizerState.lastSignature = computeItinerarySignature();
        renderProactiveOptimizerBar();
        renderTripOptimizerSheet();
        showToast(`✨ AI 已產出 ${optimizerState.aiRecommendations.length} 項進階主動優化建議`);
      } else {
        showToast(data.error || 'AI 優化推薦失敗', true);
      }
    } catch (err) {
      showToast(`連線失敗：${err.message}`, true);
    } finally {
      optimizerState.isLoadingAi = false;
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `${ico('sparkles', 'w-3.5 h-3.5')}<span>AI 深度主動推薦</span>`;
      }
    }
  }

  async function openTripOptimizerSheet({ autoRunAi = false } = {}) {
    if (!isAdmin()) return;
    document.getElementById('tripOptimizerSheet')?.classList.remove('hidden');
    document.getElementById('optimizerUndoBar')?.classList.add('hidden');
    try {
      const res = await fetch('/api/admin/optimize/health', { cache: 'no-store' });
      const data = await res.json();
      if (data.ok && data.report) {
        optimizerState.report = data.report;
        optimizerState.lastSignature = computeItinerarySignature();
        renderProactiveOptimizerBar();
        renderTripOptimizerSheet();
      }
    } catch {}
    if (autoRunAi && optimizerState.aiRecommendations.length === 0) {
      runAiProactiveRecommend();
    }
  }

  function initTripOptimizerEvents() {
    document.getElementById('btnOpenTripOptimizer')?.addEventListener('click', () => openTripOptimizerSheet({ autoRunAi: false }));
    document.getElementById('btnOpenTripOptimizerFromMenu')?.addEventListener('click', () => openTripOptimizerSheet({ autoRunAi: false }));
    document.getElementById('btnDedupInbox')?.addEventListener('click', () => openTripOptimizerSheet({ autoRunAi: false }));
    document.getElementById('btnQuickDedupInline')?.addEventListener('click', () => runDeduplicationAction(null));
    document.getElementById('btnCloseTripOptimizer')?.addEventListener('click', () => {
      closeSheetSmooth('tripOptimizerSheet');
    });
    document.getElementById('btnRunDedupAll')?.addEventListener('click', () => runDeduplicationAction(null));
    document.getElementById('btnRunAiProactiveRecommend')?.addEventListener('click', () => runAiProactiveRecommend());
    document.getElementById('btnOptimizerUndo')?.addEventListener('click', () => undoOptimizerMutation());
    document.getElementById('btnApplyAllOptimizerRecs')?.addEventListener('click', () => {
      const actions = (optimizerState.report?.recommendations || [])
        .flatMap((r) => (Array.isArray(r.actions) ? r.actions : []));
      if (actions.length > 0) applyOptimizerActions(actions, '全部基礎優化修正');
    });

    document.getElementById('optimizerDuplicatesBox')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-dedup-group]');
      if (!btn) return;
      runDeduplicationAction([btn.dataset.dedupGroup]);
    });

    document.getElementById('optimizerRecsList')?.addEventListener('click', (e) => {
      const jumpBtn = e.target.closest('[data-opt-jump-day]');
      if (jumpBtn) {
        const dayId = jumpBtn.dataset.optJumpDay;
        document.getElementById('tripOptimizerSheet')?.classList.add('hidden');
        appState.ui.activeDayId = dayId;
        switchTab('planner');
        renderAll();
        return;
      }
      const applyBtn = e.target.closest('[data-opt-apply-idx]');
      if (applyBtn) {
        const idx = Number(applyBtn.dataset.optApplyIdx);
        const combined = [...(optimizerState.report?.recommendations || []), ...(optimizerState.aiRecommendations || [])];
        const rec = combined[idx];
        if (rec && Array.isArray(rec.actions) && rec.actions.length > 0) {
          applyBtn.disabled = true;
          applyBtn.textContent = '套用中...';
          applyOptimizerActions(rec.actions, rec.title).then(() => {
            if (rec.source === 'ai') {
              optimizerState.aiRecommendations = optimizerState.aiRecommendations.filter((x) => x.id !== rec.id);
              renderTripOptimizerSheet();
            }
          });
        }
      }
    });
  }

  async function init() {
    initHeaderMoreMenuAndIosSafeTop();
    initTripOptimizerEvents();
    updateBoardingChimeMenuUI();
    playJapanIntroSplash({ isReplay: false });
    document.getElementById('btnSkipIntro')?.addEventListener('click', dismissJapanIntroSplash);
    document.getElementById('btnToggleBoardingChime')?.addEventListener('click', () => {
      const nextEnabled = !isBoardingChimeEnabled();
      localStorage.setItem(BOARDING_CHIME_KEY, nextEnabled ? 'on' : 'off');
      updateBoardingChimeMenuUI();
      if (nextEnabled) {
        playAirportBoardingChime({ force: true, armUnlockIfBlocked: false });
        showToast('已開啟機場登機三音階與通知提示音效');
      } else {
        clearPendingChimeUnlock();
        showToast('已關閉登機與通知音效');
      }
    });
    document.getElementById('btnReplayIntro')?.addEventListener('click', () => playJapanIntroSplash({ isReplay: true }));
    document.getElementById('btnReplayIntroAuth')?.addEventListener('click', () => playJapanIntroSplash({ isReplay: true }));
    document.getElementById('btnReplayIntroFooter')?.addEventListener('click', () => playJapanIntroSplash({ isReplay: true }));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') dismissJapanIntroSplash();
    });

    applyVisualTheme(localStorage.getItem('reelstrip_theme') || 'aurora', false);
    window.TravelCopilot?.init({
      getState: () => appState,
      showToast,
      switchTab,
      switchGuidePanel,
      openTaxiCard,
      openSpotDetail: openSpotDetailSheet,
      toggleVisited: toggleSpotVisited,
      selectDayWithAnimation: (nextDayId, direction) => {
        appState.ui.activeDayId = nextDayId;
        renderDaySelectorStrip();
        renderUnscheduledSidebar();
        renderActiveDayTimeline();
        renderDayMap();
        window.TravelCopilot?.updateGpsUiAndProximity();
        const col = document.getElementById('plannerTimelineColumn');
        if (col) {
          col.classList.remove('day-slide-next', 'day-slide-prev');
          void col.offsetWidth;
          col.classList.add(direction === 'prev' ? 'day-slide-prev' : 'day-slide-next');
        }
        document.querySelector(`#daySelectorStrip [data-day-id="${nextDayId}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      },
      onGpsUpdated: () => {
        if (appState.ui.activeTab === 'planner') {
          renderActiveDayTimeline();
          renderDayMap();
        }
      }
    });

    bindEvents();
    bindDragAndDrop();
    initSnowfall();

    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      const data = await res.json();
      if (data.ok && data.authenticated && data.user) {
        await enterAuthenticatedApp(data.user);
        return;
      }
    } catch {}

    showAuthGate('');
  }

  document.addEventListener('DOMContentLoaded', init);
})();
