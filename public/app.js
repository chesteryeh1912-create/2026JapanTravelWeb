(() => {
  'use strict';

  // =========================================================================
  // Application State
  // =========================================================================
  const appState = {
    version: 0,
    updatedAt: null,
    items: [],
    days: [],
    recentWebhooks: [],
    meta: {
      igHandle: '@2026_jp_',
      hasGeminiKey: false,
      hasMetaSecret: false,
      hasIgToken: false,
      webhookPath: '/api/webhooks/instagram',
      modelChain: ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite']
    },
    ui: {
      activeTab: 'inbox', // inbox | planner | instagram
      plannerMode: 'single', // single | overview
      activeDayId: 'day-1',
      statusFilter: 'all', // all | want | pending | scheduled
      cityFilter: 'all',
      searchQuery: '',
      snowEnabled: localStorage.getItem('reelstrip_snow') !== 'off'
    },
    syncing: false,
    saving: false,
    lastLocalMutationTs: 0,
    dragPayload: null
  };

  let leafletMap = null;
  let mapLayerGroup = null;
  let mapMarkersById = {};

  // =========================================================================
  // Helpers: Time, Math (Haversine), Escaping, Toast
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
    const a =
      sinLat * sinLat +
      Math.cos((a1 * Math.PI) / 180) * Math.cos((a2 * Math.PI) / 180) * sinLng * sinLng;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  function estimateTransit(fromSpot, toSpot) {
    const km = haversineKm(fromSpot.lat, fromSpot.lng, toSpot.lat, toSpot.lng);
    if (km <= 0.8) {
      const mins = Math.max(3, Math.round(km * 14));
      return {
        km,
        minutes: mins,
        mode: 'walk',
        label: `步行約 ${mins} 分鐘（${km.toFixed(2)} km）`
      };
    }
    const mins = Math.min(50, Math.max(15, Math.round(12 + km * 3.8)));
    return {
      km,
      minutes: mins,
      mode: 'transit',
      label: `搭車緩衝約 ${mins} 分鐘（直線 ${km.toFixed(1)} km）`
    };
  }

  function showToast(message, isError = false, action = null) {
    const container = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = 'toast-item flex items-center justify-between gap-3';
    if (isError) {
      el.style.borderLeftColor = '#ef4444';
    }

    const msgSpan = document.createElement('span');
    msgSpan.textContent = message;
    el.appendChild(msgSpan);

    let removed = false;
    const dismiss = () => {
      if (removed) return;
      removed = true;
      el.style.opacity = '0';
      el.style.transform = 'translateX(20px)';
      el.style.transition = 'all 0.25s ease';
      setTimeout(() => el.remove(), 260);
    };

    if (action && typeof action.onClick === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = action.label || '復原';
      btn.className = 'px-2.5 py-1 rounded-lg bg-[#c8a662] text-[#14161a] text-xs font-extrabold whitespace-nowrap hover:brightness-110 transition';
      btn.addEventListener('click', () => {
        action.onClick();
        dismiss();
      });
      el.appendChild(btn);
    }

    container.appendChild(el);
    setTimeout(dismiss, action ? 6000 : 3800);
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

  // =========================================================================
  // Timeline Calculation & Route Reordering Engine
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
      if (s.customStartTime && /^\d{1,2}:\d{2}$/.test(s.customStartTime)) {
        locked.push(s);
      } else {
        flexible.push(s);
      }
    });

    locked.sort((a, b) => timeToMin(a.customStartTime) - timeToMin(b.customStartTime));

    // Group flexible spots by bestTime (上午 → 下午 → 傍晚 → 晚上)
    const buckets = [0, 1, 2, 3].map(() => []);
    flexible.forEach((s) => {
      const rank = bestTimeOrder[s.bestTime] ?? 1;
      buckets[rank].push(s);
    });

    // Nearest Neighbor within each time bucket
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

    // Re-interleave locked customStartTime spots into the chronological sequence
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
  // Private Tour Guide Recommendation Engine (Full 12-Day Evaluation)
  // =========================================================================
  function getDayContextualTip(day) {
    const tipsByDayNum = {
      1: 'Day 1 剛抵達東京・大宮，建議優先寄放行李，將重心放在車站沿線或輕量散步行程。',
      2: 'Day 2 停留東京・大宮完整日，適合集中走訪同區景點，晚間保留體力準備隔天北上雪國。',
      3: 'Day 3 越後湯澤雪國轉換日，安排車站周邊或 GALA 接駁動線最流暢不拖行李。',
      4: 'Day 4 適逢 12/25 聖誕夜札幌！特別適合安排大通公園聖誕市集與薄野雪夜暖胃美食。',
      5: 'Day 5 札幌完整深度日，可從容排入小樽半日漫遊或二條市場＋市區名店。',
      6: 'Day 6 函館初抵日，推薦串聯金森紅磚倉庫與函館山百萬夜景，傍晚 15:30 上山最佳。',
      7: 'Day 7 函館慢旅日，適合補齊朝市海鮮、元町斜坡與咖啡廳，節奏最為愜意。',
      8: 'Day 8 青森雪國轉場日，JR 青森站海灣圈景點步行皆可達，最省交通轉乘時間。',
      9: 'Day 9 回到東京進入收尾採買期，適合補齊心願清單餐廳與大型選物商場。',
      10: 'Day 10 跨年東京日（12/31），傍晚起部分百貨提早打烊，建議把購物排在白天、夜景與跨年氛圍排晚上。',
      11: 'Day 11 元旦東京日（01/01），適合安排初詣參拜、戶外散步與新年福袋商場，留意餐廳公休。',
      12: 'Day 12 返程壓軸日，務必預留前往成田／羽田機場交通與最後退稅打包時間，建議排市區輕鬆點位。'
    };
    return tipsByDayNum[day.dayNum] || '建議搭配同區景點串聯以節省交通往返。';
  }

  function evaluateSpotForAllDays(spot) {
    const spotDurationMin = Math.round((Number(spot.duration) || 1.5) * 60);

    const evaluations = appState.days.map((day) => {
      const sameCity = day.city === spot.city;
      const timeline = computeDayTimeline(day);
      const endLimit = timeline.endMinLimit;
      const existingSpots = day.spots || [];

      // Find nearest existing spot on this day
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

      // Scoring (0 - 100)
      let score = sameCity ? 72 : 18;

      // Proximity bonus
      if (existingSpots.length > 0) {
        if (nearestDistKm <= 1.2) score += 18;
        else if (nearestDistKm <= 3.5) score += 12;
        else if (nearestDistKm <= 8) score += 6;
        else if (nearestDistKm > 20) score -= 8;
      } else {
        // Empty day in the right city is a clean canvas
        score += 10;
      }

      // Pace / slack bonus or overtime penalty
      if (willOvertime) {
        score -= 22;
      } else if (remainingSlackMin >= 150) {
        score += 9;
      } else if (remainingSlackMin >= 45) {
        score += 5;
      } else {
        score -= 4;
      }

      // Contextual day bonuses
      if (spot.category === '購物逛街' && [9, 10, 11].includes(day.dayNum)) score += 6;
      if (spot.bestTime === '晚上' && day.dayNum === 12) score -= 14;
      if (spot.category === '夜景體驗' && day.dayNum === 12) score -= 12;
      if (day.dayNum === 4 && /聖誕|燈|大通/.test(spot.title)) score += 10;
      if (day.dayNum === 1 && /大宮|淺草/.test(spot.area + spot.title)) score += 5;

      score = Math.max(5, Math.min(99, Math.round(score)));

      // Pace badge
      let paceText = '節奏從容';
      let paceClass = 'bg-emerald-50 text-emerald-800 border-emerald-200';
      if (willOvertime) {
        paceText = `會超時 ${projectedFinishMin - endLimit} 分鐘`;
        paceClass = 'bg-red-50 text-red-700 border-red-200';
      } else if (remainingSlackMin < 60) {
        paceText = '節奏偏趕';
        paceClass = 'bg-amber-50 text-amber-800 border-amber-200';
      } else if (existingSpots.length >= 3) {
        paceText = '節奏充實適中';
        paceClass = 'bg-blue-50 text-blue-800 border-blue-200';
      }

      // Build detailed personal tour guide narrative
      const reasonParts = [];
      if (existingSpots.length > 0 && nearestSpot) {
        const moveText = nearestTransit.mode === 'walk'
          ? `步行約 ${nearestTransit.minutes} 分鐘`
          : `搭車約 ${nearestTransit.minutes} 分鐘`;
        reasonParts.push(
          `可與同日「${nearestSpot.title}」順遊，Haversine 直線距離 ${nearestDistKm.toFixed(1)} km（預估${moveText}）。`
        );
      } else {
        reasonParts.push(
          `此日目前尚無排程，距離當日核心據點直線約 ${nearestDistKm.toFixed(1)} km，可作為今日主打主軸。`
        );
      }

      reasonParts.push(
        existingSpots.length > 0
          ? `目前排至 ${timeline.finishLabel}（已排 ${existingSpots.length} 站），加入此站預計至 ${minToTime(projectedFinishMin)}（上限 ${day.endTime}），${paceText}。`
          : `若 ${day.startTime} 出發，安排此站預計至 ${minToTime(projectedFinishMin)}，還有充足彈性串聯周邊美食。`
      );

      const alreadyHere = existingSpots.some((s) => s.id === spot.id);

      return {
        day,
        sameCity,
        score,
        alreadyHere,
        nearestSpot,
        nearestDistKm,
        nearestTransit,
        currentFinishLabel: timeline.finishLabel,
        projectedFinishLabel: minToTime(projectedFinishMin),
        willOvertime,
        paceText,
        paceClass,
        reasonText: reasonParts.join(' '),
        contextTip: getDayContextualTip(day)
      };
    });

    const sameCityDays = evaluations
      .filter((e) => e.sameCity)
      .sort((a, b) => b.score - a.score || a.day.dayNum - b.day.dayNum);

    const otherCityDays = evaluations
      .filter((e) => !e.sameCity)
      .sort((a, b) => a.day.dayNum - b.day.dayNum);

    return { sameCityDays, otherCityDays };
  }

  // =========================================================================
  // State Sync & Persistence
  // =========================================================================
  function syncItemsWithDays() {
    // Ensure every spot inside days[] is reflected in items[] with status 'scheduled'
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

    // If a custom spot exists in days[] but not in items[], add it to items[]
    scheduledMap.forEach(({ dayId, spot }, id) => {
      if (!appState.items.some((i) => i.id === id)) {
        appState.items.unshift({ ...spot, status: 'scheduled', scheduledDayId: dayId });
      }
    });
  }

  function applyServerState(data, { silent = false } = {}) {
    if (!data) return;
    const prevItemIds = new Set(appState.items.map((i) => i.id));

    appState.version = data.version || appState.version;
    appState.updatedAt = data.updatedAt || new Date().toISOString();
    appState.items = Array.isArray(data.items) ? data.items : [];
    appState.days = Array.isArray(data.days) ? data.days : [];
    appState.recentWebhooks = Array.isArray(data.recentWebhooks) ? data.recentWebhooks : [];
    if (data.meta) appState.meta = data.meta;

    syncItemsWithDays();
    renderAll();

    if (!silent && prevItemIds.size > 0) {
      const newlyArrived = appState.items.filter((i) => !prevItemIds.has(i.id));
      if (newlyArrived.length > 0) {
        showToast(`✈️ 同步收到 ${newlyArrived.length} 張新小卡：${newlyArrived[0].title}`);
      }
    }
  }

  async function fetchState({ silent = false } = {}) {
    if (appState.saving) return;
    // Skip polling override right after a local mutation
    if (silent && Date.now() - appState.lastLocalMutationTs < 3500) return;

    try {
      const res = await fetch('/api/state', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (!silent || data.version !== appState.version) {
        applyServerState(data, { silent });
      }
      const syncText = document.getElementById('syncText');
      if (syncText) {
        syncText.textContent = `已同步 ${formatDateTimeShort(new Date().toISOString()).slice(6)} · 每 8 秒更新`;
      }
    } catch (err) {
      console.warn('[Sync] Failed to poll state:', err);
    }
  }

  async function persistState(toastMsg = '') {
    syncItemsWithDays();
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
          recentWebhooks: appState.recentWebhooks
        })
      });
      if (res.ok) {
        const saved = await res.json();
        appState.version = saved.version || appState.version;
        appState.updatedAt = saved.updatedAt;
      }
      if (toastMsg) showToast(toastMsg);
    } catch (err) {
      showToast('儲存同步失敗，請稍後再試', true);
    } finally {
      appState.saving = false;
    }
  }

  // =========================================================================
  // Core Mutations (Assign, Remove, Delete, Move, Auto-Schedule)
  // =========================================================================
  function assignSpotToDay(spotId, targetDayId, insertIndex = null) {
    const item = appState.items.find((i) => i.id === spotId);
    const targetDay = appState.days.find((d) => d.id === targetDayId);
    if (!item || !targetDay) return;

    // Remove from any other day first
    appState.days.forEach((d) => {
      d.spots = d.spots.filter((s) => s.id !== spotId);
    });

    const spotCopy = { ...item, status: 'scheduled', scheduledDayId: targetDayId };
    if (insertIndex !== null && insertIndex >= 0 && insertIndex <= targetDay.spots.length) {
      targetDay.spots.splice(insertIndex, 0, spotCopy);
    } else {
      targetDay.spots.push(spotCopy);
    }

    persistState(`已將「${item.title}」排入 D${targetDay.dayNum}（${targetDay.subLabel}）`);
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
    persistState(`已將「${removedTitle}」移回靈感收集箱`);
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
    persistState(`已將「${moved.title}」調整至 D${day.dayNum} 第 ${nextIdx + 1} 站`);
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
      showToast('目前沒有待排的「想去」小卡可供自動排程');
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

    persistState(`✨ 一鍵智慧排程完成！已為 ${wantItems.length} 張小卡配對同城市最佳日期並完成順路排序`);
  }

  // =========================================================================
  // Render: Header Badges & Tab Switching
  // =========================================================================
  function renderHeaderMeta() {
    const wantOrPending = appState.items.filter((i) => i.status !== 'scheduled').length;
    const pendingCount = appState.items.filter((i) => i.status === 'pending').length;
    const scheduledCount = appState.days.reduce((acc, d) => acc + d.spots.length, 0);

    document.getElementById('badgeInboxCount').textContent = appState.items.length;
    document.getElementById('badgeScheduledCount').textContent = scheduledCount;
    document.getElementById('badgePendingDot').classList.toggle('hidden', pendingCount === 0);
    document.getElementById('headerIgHandle').textContent = appState.meta.igHandle || '@2026_jp_';

    // Update status filter counts
    const counts = {
      all: appState.items.length,
      want: appState.items.filter((i) => i.status === 'want').length,
      pending: pendingCount,
      scheduled: appState.items.filter((i) => i.status === 'scheduled').length
    };
    const labels = { all: '全部', want: '想去', pending: '待辨認', scheduled: '已排入' };
    document.querySelectorAll('.status-filter-btn').forEach((btn) => {
      const key = btn.dataset.status;
      btn.textContent = `${labels[key]} (${counts[key]})`;
      const isActive = appState.ui.statusFilter === key;
      btn.className = isActive
        ? 'status-filter-btn px-3 py-1.5 rounded-lg text-xs font-bold bg-[#14161a] text-[#e5cfa0]'
        : 'status-filter-btn px-3 py-1.5 rounded-lg text-xs font-bold text-gray-700 hover:text-black';
    });
  }

  function switchTab(tabName) {
    appState.ui.activeTab = tabName;
    ['inbox', 'planner', 'instagram'].forEach((name) => {
      document.getElementById(`tab-${name}`).classList.toggle('hidden', name !== tabName);
    });
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    if (tabName === 'planner') {
      setTimeout(() => {
        ensureMapInitialized();
        renderDayMap();
        if (leafletMap) leafletMap.invalidateSize();
      }, 60);
    }
  }

  // =========================================================================
  // Render: Tab 1 — 靈感收集箱
  // =========================================================================
  function getCategoryBadgeStyle(cat) {
    const map = {
      '必訪景點': 'bg-slate-900 text-[#e5cfa0]',
      '美食咖啡': 'bg-amber-100 text-amber-900 border border-amber-300',
      '購物逛街': 'bg-rose-50 text-rose-900 border border-rose-200',
      '夜景體驗': 'bg-indigo-950 text-indigo-100'
    };
    return map[cat] || 'bg-gray-100 text-gray-800';
  }

  function renderInbox() {
    const grid = document.getElementById('inboxGrid');
    const q = appState.ui.searchQuery.trim().toLowerCase();

    const filtered = appState.items.filter((item) => {
      if (appState.ui.statusFilter !== 'all' && item.status !== appState.ui.statusFilter) return false;
      if (appState.ui.cityFilter !== 'all' && item.city !== appState.ui.cityFilter) return false;
      if (q) {
        const hay = [
          item.title,
          item.city,
          item.area,
          item.address,
          item.note,
          item.transitTip,
          item.openHours,
          ...(item.tips || [])
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      grid.innerHTML = `
        <div class="col-span-full boutique-card p-10 text-center space-y-2">
          <div class="text-3xl">❄️</div>
          <div class="text-base font-bold text-[#14161a]">目前篩選條件下沒有靈感小卡</div>
          <p class="text-xs text-gray-500">可以在上方貼上 IG Reels 連結或筆記，或到「IG 小飛機收件」點模擬測試立即體驗！</p>
        </div>
      `;
      return;
    }

    grid.innerHTML = filtered
      .map((item) => {
        const isPending = item.status === 'pending';
        const isScheduled = item.status === 'scheduled';
        const scheduledDay = isScheduled ? appState.days.find((d) => d.id === item.scheduledDayId) : null;
        const matchingDays = appState.days.filter((d) => d.city === item.city);

        const tipsHtml = (item.tips || [])
          .map(
            (t) => `
              <li class="flex items-start gap-2 text-[13px] text-[#14161a] leading-relaxed">
                <span class="text-[#b6924e] font-extrabold mt-0.5">✦</span>
                <span>${escapeHtml(t)}</span>
              </li>
            `
          )
          .join('');

        const quickAddButtons = !isPending
          ? matchingDays
              .map((d) => {
                const isHere = item.scheduledDayId === d.id;
                return `
                  <button
                    type="button"
                    data-action="quick-add"
                    data-spot-id="${escapeHtml(item.id)}"
                    data-day-id="${escapeHtml(d.id)}"
                    class="px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                      isHere
                        ? 'bg-[#14161a] text-[#e5cfa0] border border-[#c8a662]'
                        : 'bg-gray-100 hover:bg-[#14161a] hover:text-[#e5cfa0] text-[#14161a] border border-gray-200'
                    }"
                    title="排入 ${escapeHtml(d.label)}"
                  >${isHere ? `✓ D${d.dayNum}` : `+ D${d.dayNum}`}</button>
                `;
              })
              .join('')
          : '';

        return `
          <article class="boutique-card ${isPending ? 'pending-card' : ''} p-5 flex flex-col justify-between gap-4">
            <div class="space-y-3">
              <!-- Card Top Header -->
              <div class="flex items-start justify-between gap-2">
                <div class="flex flex-wrap items-center gap-1.5">
                  ${
                    isPending
                      ? `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300">⏳ 待辨認的 Reel</span>`
                      : isScheduled && scheduledDay
                        ? `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-100 text-emerald-900 border border-emerald-300">✓ 已排入 D${scheduledDay.dayNum}</span>`
                        : `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-[#faf4e6] text-[#8a6827] border border-[#c8a662]/50">★ 想去靈感</span>`
                  }
                  <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold ${getCategoryBadgeStyle(item.category)}">${escapeHtml(item.category)}</span>
                  <span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-gray-100 text-[#14161a]">${escapeHtml(item.bestTime)} · ${item.duration}h</span>
                </div>
                <button
                  type="button"
                  data-action="delete-spot"
                  data-spot-id="${escapeHtml(item.id)}"
                  title="刪除此小卡"
                  class="w-7 h-7 rounded-full text-gray-400 hover:text-red-600 hover:bg-red-50 font-bold text-base flex items-center justify-center shrink-0 transition"
                >×</button>
              </div>

              <!-- Title & Area -->
              <div>
                <div class="text-xs font-extrabold tracking-wide text-[#9a7734] mb-0.5">
                  📍 ${escapeHtml(item.area || item.city)}
                </div>
                <h3 class="text-[17px] font-extrabold text-[#14161a] leading-snug">${escapeHtml(item.title)}</h3>
                <p class="text-[13.5px] font-medium text-[#2d323b] mt-1 leading-relaxed">${escapeHtml(item.note)}</p>
              </div>

              ${
                isPending && item.errorMessage
                  ? `<div class="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900 font-medium">🛡️ ${escapeHtml(item.errorMessage)}</div>`
                  : ''
              }

              <!-- Structured Readable Details Box -->
              <div class="rounded-xl bg-[#f8f9fb] border border-gray-200 p-3 space-y-2 text-[13px] text-[#14161a]">
                <div class="flex items-start gap-2">
                  <span class="font-bold text-gray-500 shrink-0 w-16">詳細地址</span>
                  <span class="font-medium text-[#14161a] break-words">${escapeHtml(item.address)}</span>
                </div>
                <div class="flex items-start gap-2">
                  <span class="font-bold text-gray-500 shrink-0 w-16">營業時間</span>
                  <span class="font-medium text-[#14161a]">${escapeHtml(item.openHours)}</span>
                </div>
                <div class="flex items-start gap-2">
                  <span class="font-bold text-gray-500 shrink-0 w-16">交通方式</span>
                  <span class="font-semibold text-[#14161a]">${escapeHtml(item.transitTip)}</span>
                </div>
              </div>

              <!-- Reels Key Tips -->
              <div class="space-y-1.5">
                <div class="text-xs font-extrabold text-[#14161a] tracking-wide flex items-center gap-1.5">
                  <span class="w-1.5 h-4 rounded-full bg-[#c8a662] inline-block"></span>
                  <span>Reels 重點攻略</span>
                </div>
                <ul class="space-y-1.5 pl-0.5">${tipsHtml}</ul>
              </div>
            </div>

            <!-- Footer Actions -->
            <div class="pt-3 border-t border-gray-200 space-y-2.5">
              ${
                isPending
                  ? `
                    <button
                      type="button"
                      data-action="analyze-pending"
                      data-spot-id="${escapeHtml(item.id)}"
                      class="w-full btn-champagne py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5"
                    >
                      <span>⚡</span>
                      <span>現在分析攻略（呼叫 Gemini 解析）</span>
                    </button>
                  `
                  : `
                    <div class="flex items-center justify-between gap-2">
                      <div class="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          data-action="open-guide"
                          data-spot-id="${escapeHtml(item.id)}"
                          class="btn-champagne px-3.5 py-2 rounded-xl text-xs flex items-center gap-1"
                        >
                          <span>✨</span>
                          <span>推薦</span>
                        </button>
                        ${
                          isScheduled
                            ? `<button
                                type="button"
                                data-action="unschedule-spot"
                                data-spot-id="${escapeHtml(item.id)}"
                                class="px-2.5 py-2 rounded-xl text-xs font-bold border border-gray-300 text-gray-700 hover:bg-amber-50 hover:border-amber-300 transition"
                                title="退出當日排程，移回想去靈感"
                              >↩ 移回</button>`
                            : ''
                        }
                      </div>
                      <div class="flex flex-wrap items-center justify-end gap-1.5">
                        ${quickAddButtons}
                      </div>
                    </div>
                  `
              }

              <div class="flex items-center justify-between text-[11px] text-gray-500">
                <span>${escapeHtml(item.source || '旅拾手帖')}</span>
                ${
                  item.reelUrl
                    ? `<a href="${escapeHtml(item.reelUrl)}" target="_blank" rel="noopener noreferrer" class="text-[#9a7734] hover:underline font-semibold">查看原始 Reels ↗</a>`
                    : ''
                }
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  // =========================================================================
  // Render: Tab 2 — 排行程（單日專注雙欄 + 12 天總覽）
  // =========================================================================
  function renderDaySelectorStrip() {
    const strip = document.getElementById('daySelectorStrip');
    strip.innerHTML = appState.days
      .map((day) => {
        const isActive = day.id === appState.ui.activeDayId;
        const tl = computeDayTimeline(day);
        return `
          <button
            type="button"
            data-action="select-day"
            data-day-id="${escapeHtml(day.id)}"
            class="day-pill ${isActive ? 'active' : ''} px-3 py-2 rounded-xl text-left shrink-0 min-w-[116px] relative"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-extrabold ${isActive ? 'text-[#e5cfa0]' : 'text-[#9a7734]'}">D${day.dayNum}</span>
              <span class="text-[11px] ${isActive ? 'text-gray-300' : 'text-gray-500'}">${escapeHtml(day.shortDate)}</span>
            </div>
            <div class="text-xs font-bold mt-0.5 truncate">${escapeHtml(day.subLabel)}</div>
            <div class="flex items-center justify-between mt-1 text-[10px] ${isActive ? 'text-gray-300' : 'text-gray-500'}">
              <span>${day.spots.length} 站</span>
              ${tl.isOvertime ? '<span class="text-red-400 font-bold">⚠️ 超時</span>' : `<span>${tl.finishLabel}</span>`}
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
      .sort((a, b) => {
        const aMatch = a.city === activeDay.city ? 0 : 1;
        const bMatch = b.city === activeDay.city ? 0 : 1;
        return aMatch - bMatch;
      });

    document.getElementById('unscheduledCountBadge').textContent = candidates.length;
    document.getElementById('unscheduledHint').textContent = `已置頂「${activeDay.city}」同城小卡 · 可拖曳至右側`;

    if (candidates.length === 0) {
      listEl.innerHTML = `
        <div class="text-center py-8 px-3 rounded-xl bg-gray-50 border border-dashed border-gray-300 space-y-1.5">
          <div class="text-xl">✨</div>
          <div class="text-xs font-bold text-[#14161a]">所有「想去」小卡都已排入行程！</div>
          <p class="text-[11px] text-gray-500">可回到靈感收集箱匯入更多 Reels，或直接點右側「＋ 穿插時段」。</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = candidates
      .map((spot) => {
        const sameCity = spot.city === activeDay.city;
        return `
          <div
            draggable="true"
            data-drag-type="spot"
            data-spot-id="${escapeHtml(spot.id)}"
            class="draggable-card rounded-xl border ${
              sameCity ? 'border-[#c8a662] bg-[#fffdf7]' : 'border-gray-200 bg-white'
            } p-3 space-y-2 hover:shadow-md transition"
          >
            <div class="flex items-start justify-between gap-1.5">
              <div class="min-w-0">
                <div class="flex items-center gap-1.5 flex-wrap">
                  ${
                    sameCity
                      ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-[#14161a] text-[#e5cfa0] font-bold">同城 · ${escapeHtml(spot.city)}</span>`
                      : `<span class="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 font-bold">${escapeHtml(spot.city)}</span>`
                  }
                  <span class="text-[10px] text-gray-500 font-semibold">${escapeHtml(spot.bestTime)} · ${spot.duration}h</span>
                </div>
                <div class="text-xs font-extrabold text-[#14161a] mt-1 leading-snug">${escapeHtml(spot.title)}</div>
                <div class="text-[11px] text-gray-600 mt-0.5 line-clamp-2">${escapeHtml(spot.note)}</div>
              </div>
              <button
                type="button"
                data-action="delete-spot"
                data-spot-id="${escapeHtml(spot.id)}"
                class="text-gray-400 hover:text-red-600 text-sm font-bold px-1"
                title="刪除"
              >×</button>
            </div>

            <div class="flex items-center justify-between gap-1.5 pt-1 border-t border-gray-100">
              <button
                type="button"
                data-action="open-guide"
                data-spot-id="${escapeHtml(spot.id)}"
                class="px-2 py-1 rounded-lg text-[11px] font-bold bg-[#faf4e6] text-[#8a6827] hover:bg-[#f2e4c4]"
              >✨ 推薦</button>
              <button
                type="button"
                data-action="quick-add"
                data-spot-id="${escapeHtml(spot.id)}"
                data-day-id="${escapeHtml(activeDay.id)}"
                class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#14161a] text-[#e5cfa0] hover:bg-[#272b35]"
              >+ 加入 D${activeDay.dayNum}</button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderActiveDayTimeline() {
    const day = appState.days.find((d) => d.id === appState.ui.activeDayId) || appState.days[0];
    if (!day) return;

    const tl = computeDayTimeline(day);
    document.getElementById('activeDayTag').textContent = `D${day.dayNum}`;
    document.getElementById('activeDayTitle').textContent = `${day.shortDate} ${day.subLabel}（${day.city}）`;
    document.getElementById('activeDayMeta').textContent = getDayContextualTip(day);

    const startInput = document.getElementById('dayStartTimeInput');
    const endInput = document.getElementById('dayEndTimeInput');
    startInput.value = day.startTime || '09:30';
    endInput.value = day.endTime || '21:00';

    document.getElementById('dayScheduleSummary').textContent =
      day.spots.length > 0
        ? `共 ${day.spots.length} 站 · 預估至 ${tl.finishLabel} · 移動 ${tl.totalKm.toFixed(1)} km`
        : '尚無排程 · 從左側拖入小卡或穿插時段';

    const warnBanner = document.getElementById('overtimeWarningBanner');
    if (tl.isOvertime) {
      warnBanner.classList.remove('hidden');
      document.getElementById('overtimeWarningText').textContent =
        `當日行程預計至 ${tl.finishLabel}，已超過設定的結束上限（${day.endTime}）共 ${tl.overtimeMinutes} 分鐘！建議縮短停留時長、點「🔄 順路重排」或移出部分景點。`;
    } else {
      warnBanner.classList.add('hidden');
    }

    const dropzone = document.getElementById('dayTimelineDropzone');
    if (tl.entries.length === 0) {
      dropzone.innerHTML = `
        <div class="h-[360px] rounded-2xl border-2 border-dashed border-gray-300 bg-gray-50/70 flex flex-col items-center justify-center text-center p-6 space-y-2">
          <div class="text-3xl">🗓️</div>
          <div class="text-sm font-extrabold text-[#14161a]">將左側小卡拖曳到此處，排入 D${day.dayNum} 時間軸</div>
          <p class="text-xs text-gray-500 max-w-sm">系統將依相鄰兩站經緯度自動計算步行／搭車移動緩衝，並同步在右側 ArcGIS 街道地圖繪製路線與數字圖釘。</p>
        </div>
      `;
      return;
    }

    dropzone.innerHTML = tl.entries
      .map((entry, idx) => {
        const s = entry.spot;
        const isLocked = Boolean(s.customStartTime);

        const transitHtml = entry.transit
          ? `
            <div class="flex items-center gap-2 py-1 pl-4 text-[11px] text-gray-600">
              <div class="w-0.5 h-5 bg-[#c8a662]/70"></div>
              <span class="px-2.5 py-0.5 rounded-full ${
                entry.transit.mode === 'walk'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-slate-100 text-slate-700 border border-slate-200'
              } font-semibold">
                ${entry.transit.mode === 'walk' ? '🚶' : '🚃'} ${escapeHtml(entry.transit.label)}
              </span>
              ${
                entry.gapMinutes >= 15
                  ? `<span class="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-semibold">☕ 彈性空檔 ${entry.gapMinutes} 分鐘</span>`
                  : ''
              }
            </div>
          `
          : '';

        const conflictHtml = entry.hasTimeConflict
          ? `<div class="mt-1.5 text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1">⚠️ 指定時間（${escapeHtml(s.customStartTime)}）與前一站結束時間重疊，建議調整順序或縮短前站停留。</div>`
          : '';

        return `
          ${transitHtml}
          <div
            draggable="true"
            data-drag-type="timeline-spot"
            data-spot-id="${escapeHtml(s.id)}"
            data-day-id="${escapeHtml(day.id)}"
            data-index="${idx}"
            class="draggable-card timeline-item rounded-xl border ${
              isLocked ? 'border-[#c8a662] bg-[#fffdf8]' : 'border-gray-200 bg-white'
            } p-3.5 hover:border-[#c8a662] transition shadow-sm"
          >
            <div class="flex items-start gap-2.5">
              <!-- Drag Handle + Numbered Pin Badge -->
              <div class="flex flex-col items-center gap-1 shrink-0 pt-0.5">
                <button
                  type="button"
                  data-action="focus-map-spot"
                  data-spot-id="${escapeHtml(s.id)}"
                  title="在地圖上定位此站"
                  class="w-7 h-7 rounded-full ${
                    isLocked ? 'bg-[#c8a662] text-[#14161a]' : 'bg-[#14161a] text-[#e5cfa0]'
                  } font-extrabold text-xs flex items-center justify-center shadow hover:scale-105 transition"
                >${idx + 1}</button>
                <span class="text-gray-400 text-[11px] leading-none select-none cursor-grab" title="按住拖曳調整順序或拖回左側收集箱">⋮⋮</span>
              </div>

              <!-- Spot Main Info -->
              <div class="flex-1 min-w-0">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="px-2 py-0.5 rounded-md bg-[#14161a] text-[#e5cfa0] text-xs font-extrabold font-mono">
                      ${entry.startLabel}–${entry.endLabel}
                    </span>
                    ${
                      isLocked
                        ? `<span class="px-2 py-0.5 rounded-md bg-[#faf4e6] text-[#8a6827] border border-[#c8a662]/50 text-[10px] font-bold">📌 指定穿插時段</span>`
                        : ''
                    }
                    <span class="text-[11px] font-bold text-gray-500">${escapeHtml(s.area || s.city)}</span>
                  </div>

                  <!-- Controls: Up / Down / Unschedule / Delete -->
                  <div class="flex items-center gap-1">
                    <button
                      type="button"
                      data-action="move-up"
                      data-day-id="${escapeHtml(day.id)}"
                      data-spot-id="${escapeHtml(s.id)}"
                      ${idx === 0 ? 'disabled' : ''}
                      class="w-6 h-6 rounded border border-gray-200 hover:bg-gray-100 text-xs font-bold disabled:opacity-30"
                      title="上移"
                    >↑</button>
                    <button
                      type="button"
                      data-action="move-down"
                      data-day-id="${escapeHtml(day.id)}"
                      data-spot-id="${escapeHtml(s.id)}"
                      ${idx === tl.entries.length - 1 ? 'disabled' : ''}
                      class="w-6 h-6 rounded border border-gray-200 hover:bg-gray-100 text-xs font-bold disabled:opacity-30"
                      title="下移"
                    >↓</button>
                    <button
                      type="button"
                      data-action="unschedule-spot"
                      data-spot-id="${escapeHtml(s.id)}"
                      class="px-2 h-6 rounded border border-gray-200 hover:bg-amber-50 hover:border-amber-300 text-[11px] font-bold text-gray-700"
                      title="移回靈感收集箱"
                    >↩ 移回收集箱</button>
                    <button
                      type="button"
                      data-action="delete-spot"
                      data-spot-id="${escapeHtml(s.id)}"
                      class="w-6 h-6 rounded hover:bg-red-50 text-gray-400 hover:text-red-600 font-bold text-sm"
                      title="刪除"
                    >×</button>
                  </div>
                </div>

                <h4 class="text-[15px] font-extrabold text-[#14161a] mt-1">${escapeHtml(s.title)}</h4>
                <p class="text-xs text-gray-700 mt-0.5">${escapeHtml(s.address)} · ${escapeHtml(s.transitTip)}</p>
                ${
                  s.tips && s.tips[0]
                    ? `<p class="text-xs text-[#6f531d] bg-[#faf4e6]/70 rounded-lg px-2.5 py-1.5 mt-1.5 font-medium">✦ ${escapeHtml(s.tips[0])}</p>`
                    : ''
                }
                ${conflictHtml}

                <!-- Inline Duration & Custom Start Time Tweaker -->
                <div class="flex flex-wrap items-center gap-3 mt-2 pt-2 border-t border-gray-100 text-[11px] text-gray-600">
                  <label class="flex items-center gap-1">
                    <span>停留</span>
                    <input
                      type="number"
                      step="0.5"
                      min="0.5"
                      max="8"
                      value="${s.duration}"
                      data-action="edit-duration"
                      data-day-id="${escapeHtml(day.id)}"
                      data-spot-id="${escapeHtml(s.id)}"
                      class="w-14 px-1.5 py-0.5 rounded border border-gray-300 text-[#14161a] font-bold text-center"
                    />
                    <span>小時</span>
                  </label>
                  <label class="flex items-center gap-1">
                    <span>指定開始</span>
                    <input
                      type="time"
                      value="${escapeHtml(s.customStartTime || '')}"
                      data-action="edit-custom-time"
                      data-day-id="${escapeHtml(day.id)}"
                      data-spot-id="${escapeHtml(s.id)}"
                      class="px-1.5 py-0.5 rounded border border-gray-300 text-[#14161a] font-bold"
                    />
                  </label>
                  ${
                    isLocked
                      ? `<button type="button" data-action="clear-custom-time" data-day-id="${escapeHtml(day.id)}" data-spot-id="${escapeHtml(s.id)}" class="text-gray-500 hover:text-black underline">取消鎖定</button>`
                      : ''
                  }
                </div>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function render12DayOverview() {
    const container = document.getElementById('plannerOverviewView');
    container.innerHTML = appState.days
      .map((day) => {
        const tl = computeDayTimeline(day);
        const spotsHtml =
          tl.entries.length === 0
            ? `<div class="text-xs text-gray-400 py-6 text-center border border-dashed border-gray-200 rounded-xl">尚未排入景點（可拖曳他日小卡至此）</div>`
            : tl.entries
                .map(
                  (e, i) => `
                  <div
                    draggable="true"
                    data-drag-type="overview-spot"
                    data-spot-id="${escapeHtml(e.spot.id)}"
                    data-day-id="${escapeHtml(day.id)}"
                    data-index="${i}"
                    class="draggable-card overview-spot-item flex items-center gap-2 p-2 rounded-lg bg-[#f8f9fb] border border-gray-200 hover:border-[#c8a662] text-xs transition"
                  >
                    <span class="text-gray-400 text-[10px] select-none cursor-grab" title="拖曳調整順序或跨日移動">⋮⋮</span>
                    <span class="w-5 h-5 rounded-full bg-[#14161a] text-[#e5cfa0] font-bold text-[10px] flex items-center justify-center shrink-0">${i + 1}</span>
                    <div class="min-w-0 flex-1">
                      <div class="font-mono text-[11px] font-bold text-[#9a7734]">${e.startLabel}–${e.endLabel}</div>
                      <div class="font-bold text-[#14161a] truncate">${escapeHtml(e.spot.title)}</div>
                    </div>
                    <div class="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        data-action="move-up"
                        data-day-id="${escapeHtml(day.id)}"
                        data-spot-id="${escapeHtml(e.spot.id)}"
                        ${i === 0 ? 'disabled' : ''}
                        class="w-5 h-5 rounded border border-gray-200 bg-white hover:bg-gray-100 text-[10px] font-bold disabled:opacity-30"
                        title="上移"
                      >↑</button>
                      <button
                        type="button"
                        data-action="move-down"
                        data-day-id="${escapeHtml(day.id)}"
                        data-spot-id="${escapeHtml(e.spot.id)}"
                        ${i === tl.entries.length - 1 ? 'disabled' : ''}
                        class="w-5 h-5 rounded border border-gray-200 bg-white hover:bg-gray-100 text-[10px] font-bold disabled:opacity-30"
                        title="下移"
                      >↓</button>
                      <button
                        type="button"
                        data-action="unschedule-spot"
                        data-spot-id="${escapeHtml(e.spot.id)}"
                        class="w-5 h-5 rounded border border-gray-200 bg-white hover:bg-amber-50 hover:border-amber-300 text-[10px] font-bold text-gray-700"
                        title="移回靈感收集箱"
                      >↩</button>
                      <button
                        type="button"
                        data-action="delete-spot"
                        data-spot-id="${escapeHtml(e.spot.id)}"
                        class="w-5 h-5 rounded hover:bg-red-50 text-gray-400 hover:text-red-600 text-xs font-bold"
                        title="刪除此小卡"
                      >×</button>
                    </div>
                  </div>
                `
                )
                .join('');

        return `
          <div
            data-overview-day-drop="${escapeHtml(day.id)}"
            class="boutique-card overflow-hidden flex flex-col"
          >
            <div class="bg-obsidian text-white px-4 py-3 flex items-center justify-between border-b border-champagne">
              <div>
                <div class="flex items-center gap-2">
                  <span class="px-1.5 py-0.5 rounded bg-[#c8a662] text-[#14161a] text-[11px] font-extrabold">D${day.dayNum}</span>
                  <span class="text-sm font-bold">${escapeHtml(day.shortDate)} ${escapeHtml(day.subLabel)}</span>
                </div>
                <div class="text-[11px] text-gray-400 mt-0.5">${day.startTime}–${day.endTime} · ${day.spots.length} 站 ${tl.isOvertime ? '· ⚠️ 超時' : ''}</div>
              </div>
              <button
                type="button"
                data-action="open-single-day"
                data-day-id="${escapeHtml(day.id)}"
                class="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-[#c8a662] hover:text-[#14161a] text-[#e5cfa0] text-[11px] font-bold transition"
              >專注編輯 →</button>
            </div>
            <div class="p-3.5 space-y-2 flex-1">
              ${spotsHtml}
            </div>
          </div>
        `;
      })
      .join('');
  }

  // =========================================================================
  // Leaflet + ArcGIS World Street Map
  // =========================================================================
  function ensureMapInitialized() {
    if (leafletMap || typeof L === 'undefined') return;
    const mapEl = document.getElementById('dayMap');
    if (!mapEl) return;

    leafletMap = L.map('dayMap', {
      zoomControl: true,
      scrollWheelZoom: true
    }).setView([35.6812, 139.7671], 12);

    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Tiles &copy; Esri &mdash; ArcGIS World Street Map',
        maxZoom: 18
      }
    ).addTo(leafletMap);

    mapLayerGroup = L.layerGroup().addTo(leafletMap);
  }

  function renderDayMap() {
    if (!leafletMap || !mapLayerGroup) return;
    mapLayerGroup.clearLayers();
    mapMarkersById = {};

    const day = appState.days.find((d) => d.id === appState.ui.activeDayId) || appState.days[0];
    if (!day) return;

    const tl = computeDayTimeline(day);
    document.getElementById('mapTotalDistance').textContent =
      tl.entries.length > 1 ? `當日直線總計 ${tl.totalKm.toFixed(1)} km` : `${day.city} 據點`;

    if (tl.entries.length === 0) {
      leafletMap.setView([day.lat, day.lng], 12);
      const centerPin = L.circleMarker([day.lat, day.lng], {
        radius: 8,
        color: '#14161a',
        fillColor: '#c8a662',
        fillOpacity: 0.9,
        weight: 2
      }).bindPopup(`<strong>${escapeHtml(day.label)}</strong><br/>當日城市中心據點`);
      centerPin.addTo(mapLayerGroup);
      return;
    }

    const latLngs = [];
    tl.entries.forEach((entry, idx) => {
      const s = entry.spot;
      const lat = Number(s.lat);
      const lng = Number(s.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      latLngs.push([lat, lng]);
      const icon = L.divIcon({
        className: 'custom-div-icon',
        html: `<div class="luxury-map-pin ${s.customStartTime ? 'is-custom' : ''}">${idx + 1}</div>`,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
        popupAnchor: [0, -16]
      });

      const marker = L.marker([lat, lng], { icon }).bindPopup(`
        <div style="min-width:210px; font-family:'Noto Sans TC',sans-serif;">
          <div style="font-size:11px;font-weight:800;color:#9a7734;">第 ${idx + 1} 站 · ${entry.startLabel}–${entry.endLabel}</div>
          <div style="font-size:14px;font-weight:800;color:#14161a;margin:2px 0;">${escapeHtml(s.title)}</div>
          <div style="font-size:11px;color:#4b5563;margin-bottom:4px;">${escapeHtml(s.address)}</div>
          <div style="font-size:11px;color:#14161a;background:#faf4e6;padding:4px 6px;border-radius:6px;">🚇 ${escapeHtml(s.transitTip)}</div>
        </div>
      `);
      marker.addTo(mapLayerGroup);
      mapMarkersById[s.id] = marker;
    });

    if (latLngs.length >= 2) {
      L.polyline(latLngs, {
        color: '#14161a',
        weight: 3.5,
        opacity: 0.85,
        dashArray: '8, 8'
      }).addTo(mapLayerGroup);

      L.polyline(latLngs, {
        color: '#c8a662',
        weight: 2,
        opacity: 0.9,
        dashArray: '8, 8',
        dashOffset: '4'
      }).addTo(mapLayerGroup);
    }

    if (latLngs.length === 1) {
      leafletMap.setView(latLngs[0], 14);
    } else if (latLngs.length > 1) {
      leafletMap.fitBounds(L.latLngBounds(latLngs), { padding: [36, 36], maxZoom: 15 });
    }
  }

  // =========================================================================
  // Render: Tab 3 — IG 小飛機收件
  // =========================================================================
  function renderInstagramTab() {
    const meta = appState.meta || {};
    document.getElementById('igAccountDisplay').textContent = meta.igHandle || '@2026_jp_';
    const fullWebhookUrl = `${window.location.origin}${meta.webhookPath || '/api/webhooks/instagram'}`;
    document.getElementById('webhookUrlDisplay').textContent = fullWebhookUrl;
    document.getElementById('modelChainDisplay').textContent = (meta.modelChain || []).join(' → ');

    const checks = [
      {
        label: 'Meta X-Hub-Signature-256 簽章驗證',
        ok: meta.hasMetaSecret,
        okText: '已啟用 HMAC-SHA256 嚴格驗簽',
        warnText: '未設定 META_APP_SECRET（本機開發模式）'
      },
      {
        label: 'Instagram 自動私訊回覆（Graph v21.0）',
        ok: meta.hasIgToken,
        okText: '已連線 IG_ACCESS_TOKEN',
        warnText: '未設定 IG_ACCESS_TOKEN（將記錄模擬回覆）'
      },
      {
        label: 'Gemini AI 解析引擎（@google/genai）',
        ok: meta.hasGeminiKey,
        okText: '已連線 GEMINI_API_KEY',
        warnText: '未設定 GEMINI_API_KEY（啟用本地智慧示範解析器）'
      }
    ];

    document.getElementById('igSecurityChecklist').innerHTML = checks
      .map(
        (c) => `
          <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-gray-50 border border-gray-200">
            <span class="font-bold text-[#14161a]">${c.label}</span>
            <span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${
              c.ok ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'
            }">${c.ok ? c.okText : c.warnText}</span>
          </div>
        `
      )
      .join('');

    const logList = document.getElementById('webhookLogList');

    // Render Pending Protection Queue inside Tab 3
    const pendingItems = appState.items.filter((i) => i.status === 'pending');
    const pendingCard = document.getElementById('igPendingQueueCard');
    const pendingList = document.getElementById('igPendingQueueList');
    const pendingBadge = document.getElementById('igPendingCountBadge');
    if (pendingCard && pendingList && pendingBadge) {
      pendingCard.classList.toggle('hidden', pendingItems.length === 0);
      pendingBadge.textContent = `${pendingItems.length} 筆待辨認`;
      pendingList.innerHTML = pendingItems
        .map(
          (p) => `
            <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-white border border-amber-200">
              <div class="min-w-0 flex-1">
                <div class="text-xs font-extrabold text-[#14161a] truncate">${escapeHtml(p.title)}</div>
                <div class="text-[11px] text-gray-600 truncate">${escapeHtml(p.reelUrl || p.errorMessage || '等待補跑解析')}</div>
              </div>
              <button
                type="button"
                data-action="analyze-pending"
                data-spot-id="${escapeHtml(p.id)}"
                class="btn-champagne px-3 py-1.5 rounded-lg text-xs whitespace-nowrap"
              >⚡ 立即解析攻略</button>
            </div>
          `
        )
        .join('');
    }

    if (!appState.recentWebhooks || appState.recentWebhooks.length === 0) {
      logList.innerHTML = `<div class="text-xs text-gray-500 py-6 text-center">尚無收件紀錄，點擊上方「模擬小飛機傳送」立即測試！</div>`;
      return;
    }

    logList.innerHTML = appState.recentWebhooks
      .map((wh) => {
        const isOk = wh.status === 'analyzed';
        return `
          <div class="p-3.5 rounded-xl border ${
            isOk ? 'border-gray-200 bg-white' : 'border-amber-300 bg-amber-50/40'
          } space-y-1.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                  isOk ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'
                }">${isOk ? '✓ AI 解析完成' : '🛡️ 暫存待辨認'}</span>
                <span class="text-xs font-bold text-[#14161a]">${escapeHtml(wh.attachmentType || 'ig_reel')}</span>
                <span class="text-[11px] text-gray-500">模型：${escapeHtml(wh.modelUsed || '-')}</span>
              </div>
              <span class="text-[11px] text-gray-500 font-mono">${formatDateTimeShort(wh.receivedAt)}</span>
            </div>
            ${
              wh.reelUrl
                ? `<div class="text-xs text-[#9a7734] break-all">${escapeHtml(wh.reelUrl)}</div>`
                : ''
            }
            ${
              wh.replyMessage
                ? `<div class="text-xs text-[#14161a] bg-gray-100 rounded-lg px-3 py-2"><strong>IG 自動私訊回覆：</strong>${escapeHtml(wh.replyMessage)}</div>`
                : ''
            }
          </div>
        `;
      })
      .join('');
  }

  // =========================================================================
  // Modal: 私人訂製導遊推薦（完整列出全部同城市天數 + 其他城市折疊區）
  // =========================================================================
  function openGuideModal(spotId) {
    const spot = appState.items.find((i) => i.id === spotId);
    if (!spot) return;

    const { sameCityDays, otherCityDays } = evaluateSpotForAllDays(spot);

    document.getElementById('guideModalTitle').textContent = `✨ 為「${spot.title}」配對最佳日期`;
    document.getElementById('guideModalSubtitle').textContent =
      `所屬城市：${spot.city}（${spot.area}） · 建議停留 ${spot.duration} 小時 · 最佳時段：${spot.bestTime} · 完整評估全 12 天絕不截斷`;

    const renderEvalCard = (ev, idx, isPrimarySection) => `
      <div class="rounded-xl border ${
        isPrimarySection && idx === 0
          ? 'border-[#c8a662] bg-[#fffdf6] shadow-md'
          : 'border-gray-200 bg-white'
      } p-4 space-y-2.5">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <span class="px-2 py-0.5 rounded bg-[#14161a] text-[#e5cfa0] text-xs font-extrabold">D${ev.day.dayNum}</span>
              <span class="text-sm font-extrabold text-[#14161a]">${escapeHtml(ev.day.label)}</span>
              ${
                isPrimarySection && idx === 0
                  ? `<span class="px-2 py-0.5 rounded-full bg-[#c8a662] text-[#14161a] text-[10px] font-extrabold">👑 導遊首選</span>`
                  : ''
              }
              <span class="px-2 py-0.5 rounded-full border text-[10px] font-bold ${ev.paceClass}">${escapeHtml(ev.paceText)}</span>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <div class="text-right">
              <div class="text-[10px] text-gray-500 font-bold">契合評分</div>
              <div class="text-base font-black text-[#9a7734]">${ev.score}<span class="text-[11px] font-normal text-gray-400">/100</span></div>
            </div>
            <button
              type="button"
              data-action="guide-assign"
              data-spot-id="${escapeHtml(spot.id)}"
              data-day-id="${escapeHtml(ev.day.id)}"
              class="${ev.alreadyHere ? 'bg-emerald-600 text-white' : 'btn-champagne'} px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap"
            >${ev.alreadyHere ? '✓ 已在此日' : `排入 D${ev.day.dayNum}`}</button>
          </div>
        </div>

        <p class="text-xs text-[#14161a] leading-relaxed font-medium">${escapeHtml(ev.reasonText)}</p>
        <div class="text-[11px] text-[#6f531d] bg-[#faf4e6]/80 rounded-lg px-3 py-1.5">
          🧭 <strong>導遊情境提醒：</strong>${escapeHtml(ev.contextTip)}
        </div>
      </div>
    `;

    const sameCityHtml =
      sameCityDays.length > 0
        ? sameCityDays.map((ev, i) => renderEvalCard(ev, i, true)).join('')
        : `<div class="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">本次 12 天行程未包含「${escapeHtml(spot.city)}」，請於下方折疊區手動選擇想安排的日期。</div>`;

    const otherCityHtml = otherCityDays.map((ev, i) => renderEvalCard(ev, i, false)).join('');

    document.getElementById('guideModalBody').innerHTML = `
      <div class="space-y-3">
        <div class="flex items-center justify-between">
          <h4 class="text-sm font-extrabold text-[#14161a]">
            🎯 同城市「${escapeHtml(spot.city)}」完整評分排序（共 ${sameCityDays.length} 天）
          </h4>
          <span class="text-[11px] text-gray-500">依同區距離、時間節奏與行程情境綜合評分</span>
        </div>
        <div class="space-y-2.5">${sameCityHtml}</div>
      </div>

      ${
        otherCityDays.length > 0
          ? `
            <details class="rounded-xl border border-gray-200 bg-gray-50 p-3.5">
              <summary class="cursor-pointer text-xs font-extrabold text-[#14161a] select-none">
                📂 其他城市手動選擇（展開查看其餘 ${otherCityDays.length} 天日期）
              </summary>
              <div class="space-y-2.5 mt-3">${otherCityHtml}</div>
            </details>
          `
          : ''
      }
    `;

    document.getElementById('guideModal').classList.remove('hidden');
  }

  function closeGuideModal() {
    document.getElementById('guideModal').classList.add('hidden');
  }

  // =========================================================================
  // Modal: 手動穿插指定時段＋OpenStreetMap Nominatim 真實定位
  // =========================================================================
  function openInterleaveModal() {
    const select = document.getElementById('interleaveDaySelect');
    select.innerHTML = appState.days
      .map(
        (d) =>
          `<option value="${escapeHtml(d.id)}" ${d.id === appState.ui.activeDayId ? 'selected' : ''}>${escapeHtml(d.label)}</option>`
      )
      .join('');

    document.getElementById('interleaveForm').reset();
    select.value = appState.ui.activeDayId;
    document.getElementById('interleaveTimeInput').value = '12:30';
    document.getElementById('interleaveDurationInput').value = '1.5';
    document.getElementById('interleaveLatInput').value = '';
    document.getElementById('interleaveLngInput').value = '';
    document.getElementById('geocodeStatusText').textContent =
      '送出時若尚未手動定位，將自動查詢 OpenStreetMap Nominatim 真實座標並重算前後站距離';
    document.getElementById('geocodeStatusText').className = 'text-[11px] text-gray-500 mt-1.5';
    document.getElementById('interleaveModal').classList.remove('hidden');
  }

  function closeInterleaveModal() {
    document.getElementById('interleaveModal').classList.add('hidden');
  }

  async function lookupNominatimCoords(query, city) {
    const statusEl = document.getElementById('geocodeStatusText');
    statusEl.textContent = '🔍 正在查詢 OpenStreetMap Nominatim 座標...';
    statusEl.className = 'text-[11px] text-[#9a7734] font-semibold mt-1.5';

    try {
      const res = await fetch(`/api/geocode?q=${encodeURIComponent(query)}&city=${encodeURIComponent(city || '')}`);
      const data = await res.json();
      if (data.ok && Number.isFinite(data.lat) && Number.isFinite(data.lng)) {
        document.getElementById('interleaveLatInput').value = data.lat.toFixed(6);
        document.getElementById('interleaveLngInput').value = data.lng.toFixed(6);
        statusEl.textContent = `✓ 已精準定位：${data.displayName} (${data.lat.toFixed(4)}, ${data.lng.toFixed(4)})`;
        statusEl.className = 'text-[11px] text-emerald-700 font-semibold mt-1.5';
        return { lat: data.lat, lng: data.lng, address: data.displayName };
      }
      statusEl.textContent = `⚠️ ${data.error || '查無精確座標，將使用當日城市預估座標'}`;
      statusEl.className = 'text-[11px] text-amber-700 font-semibold mt-1.5';
      return null;
    } catch (err) {
      statusEl.textContent = '⚠️ 無法連線定位服務，將使用當日城市預估座標';
      statusEl.className = 'text-[11px] text-amber-700 font-semibold mt-1.5';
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
    const note = document.getElementById('interleaveNoteInput').value.trim();
    let lat = parseFloat(document.getElementById('interleaveLatInput').value);
    let lng = parseFloat(document.getElementById('interleaveLngInput').value);

    const day = appState.days.find((d) => d.id === dayId);
    if (!day || !title) return;

    const btn = document.getElementById('btnSubmitInterleave');
    btn.disabled = true;
    btn.textContent = '定位與插入中...';

    let resolvedAddress = addressInput;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      const geo = await lookupNominatimCoords(addressInput || title, day.city);
      if (geo) {
        lat = geo.lat;
        lng = geo.lng;
        if (!resolvedAddress) resolvedAddress = geo.address;
      } else {
        lat = day.lat;
        lng = day.lng;
      }
    }

    const startMin = timeToMin(customStartTime);
    const bestTime =
      startMin < 12 * 60 ? '上午' : startMin < 16 * 60 + 30 ? '下午' : startMin < 19 * 60 ? '傍晚' : '晚上';

    const newSpot = {
      id: `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      status: 'scheduled',
      scheduledDayId: day.id,
      title,
      city: day.city,
      area: `${day.city}・自訂時段`,
      address: resolvedAddress || `${day.city}（手動穿插定位）`,
      category: '必訪景點',
      duration,
      bestTime,
      openHours: `指定時段 ${customStartTime} 開始`,
      transitTip: '已依真實座標自動估算前後站移動時間',
      tips: [note || `手動穿插指定時段：${customStartTime}（停留 ${duration} 小時）`],
      note: note || `已鎖定 ${customStartTime} 穿插行程`,
      lat,
      lng,
      customStartTime,
      source: '手動穿插指定時段',
      reelUrl: '',
      createdAt: new Date().toISOString()
    };

    // Find chronological insertion index based on current timeline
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
    btn.textContent = '確認插入時間軸並標記地圖';
    closeInterleaveModal();

    await persistState(`📌 已於 D${day.dayNum} ${customStartTime} 插入「${title}」並更新地圖座標`);
    switchTab('planner');
  }

  // =========================================================================
  // Master Render
  // =========================================================================
  function renderAll() {
    renderHeaderMeta();
    renderInbox();
    renderDaySelectorStrip();
    renderUnscheduledSidebar();
    renderActiveDayTimeline();
    render12DayOverview();
    renderInstagramTab();
    if (appState.ui.activeTab === 'planner' && appState.ui.plannerMode === 'single') {
      ensureMapInitialized();
      renderDayMap();
    }
  }

  // =========================================================================
  // Drag & Drop Wiring (Bidirectional + Visual Insertion Line + Day Pills)
  // =========================================================================
  function clearDropIndicators() {
    document
      .querySelectorAll('.drag-over-zone, .drop-before, .drop-after, .drag-over-pill')
      .forEach((el) => el.classList.remove('drag-over-zone', 'drop-before', 'drop-after', 'drag-over-pill'));
  }

  function bindDragAndDrop() {
    document.addEventListener('dragstart', (e) => {
      // Do not hijack dragging when interacting with inputs or buttons inside cards
      if (e.target.closest('input, button, select, textarea, a')) {
        e.preventDefault();
        return;
      }
      const card = e.target.closest('[draggable="true"]');
      if (!card) return;
      appState.dragPayload = {
        type: card.dataset.dragType,
        spotId: card.dataset.spotId,
        sourceDayId: card.dataset.dayId || null
      };
      card.classList.add('dragging-item');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', card.dataset.spotId || '');
    });

    document.addEventListener('dragend', (e) => {
      const card = e.target.closest('[draggable="true"]');
      if (card) card.classList.remove('dragging-item');
      clearDropIndicators();
      appState.dragPayload = null;
    });

    // 1. Drop on Single Day Timeline (with live insertion indicator line)
    const timelineZone = document.getElementById('dayTimelineDropzone');
    timelineZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      timelineZone.classList.add('drag-over-zone');
      document.querySelectorAll('.timeline-item.drop-before, .timeline-item.drop-after').forEach((el) => {
        el.classList.remove('drop-before', 'drop-after');
      });
      const targetItem = e.target.closest('.timeline-item');
      if (targetItem) {
        const rect = targetItem.getBoundingClientRect();
        targetItem.classList.add(e.clientY < rect.top + rect.height / 2 ? 'drop-before' : 'drop-after');
      }
    });
    timelineZone.addEventListener('dragleave', (e) => {
      if (!timelineZone.contains(e.relatedTarget)) {
        timelineZone.classList.remove('drag-over-zone');
        document.querySelectorAll('.timeline-item.drop-before, .timeline-item.drop-after').forEach((el) => {
          el.classList.remove('drop-before', 'drop-after');
        });
      }
    });
    timelineZone.addEventListener('drop', (e) => {
      e.preventDefault();
      clearDropIndicators();
      const spotId = appState.dragPayload?.spotId || e.dataTransfer.getData('text/plain');
      if (!spotId) return;

      const targetItem = e.target.closest('.timeline-item');
      const day = appState.days.find((d) => d.id === appState.ui.activeDayId);
      if (!day) return;

      let targetIdx = day.spots.length;
      if (targetItem) {
        const idx = Number(targetItem.dataset.index);
        const rect = targetItem.getBoundingClientRect();
        targetIdx = e.clientY < rect.top + rect.height / 2 ? idx : idx + 1;
      }
      reorderSpotByDrop(day.id, spotId, targetIdx);
    });

    // 2. Drop scheduled card back onto Left Unscheduled Sidebar to return to inbox
    const unscheduledZone = document.getElementById('unscheduledList');
    unscheduledZone.addEventListener('dragover', (e) => {
      if (appState.dragPayload?.type === 'timeline-spot' || appState.dragPayload?.type === 'overview-spot') {
        e.preventDefault();
        unscheduledZone.classList.add('drag-over-zone');
      }
    });
    unscheduledZone.addEventListener('dragleave', (e) => {
      if (!unscheduledZone.contains(e.relatedTarget)) {
        unscheduledZone.classList.remove('drag-over-zone');
      }
    });
    unscheduledZone.addEventListener('drop', (e) => {
      e.preventDefault();
      clearDropIndicators();
      const spotId = appState.dragPayload?.spotId || e.dataTransfer.getData('text/plain');
      if (spotId && (appState.dragPayload?.type === 'timeline-spot' || appState.dragPayload?.type === 'overview-spot')) {
        unscheduleSpot(spotId);
      }
    });

    // 3. Drop onto D1-D12 Horizontal Selector Pills to move directly to another day
    const dayStrip = document.getElementById('daySelectorStrip');
    dayStrip.addEventListener('dragover', (e) => {
      const pill = e.target.closest('[data-action="select-day"]');
      if (!pill) return;
      e.preventDefault();
      document.querySelectorAll('.day-pill.drag-over-pill').forEach((p) => p.classList.remove('drag-over-pill'));
      pill.classList.add('drag-over-pill');
    });
    dayStrip.addEventListener('dragleave', (e) => {
      if (!dayStrip.contains(e.relatedTarget)) {
        document.querySelectorAll('.day-pill.drag-over-pill').forEach((p) => p.classList.remove('drag-over-pill'));
      }
    });
    dayStrip.addEventListener('drop', (e) => {
      const pill = e.target.closest('[data-action="select-day"]');
      if (!pill) return;
      e.preventDefault();
      clearDropIndicators();
      const targetDayId = pill.dataset.dayId;
      const spotId = appState.dragPayload?.spotId || e.dataTransfer.getData('text/plain');
      if (spotId && targetDayId) {
        assignSpotToDay(spotId, targetDayId);
      }
    });

    // 4. Drop on 12-Day Overview Cards (supports cross-day move & precise in-day reorder)
    const overviewEl = document.getElementById('plannerOverviewView');
    overviewEl.addEventListener('dragover', (e) => {
      const dayCard = e.target.closest('[data-overview-day-drop]');
      if (!dayCard) return;
      e.preventDefault();
      dayCard.classList.add('drag-over-zone');
      document.querySelectorAll('.overview-spot-item.drop-before, .overview-spot-item.drop-after').forEach((el) => {
        el.classList.remove('drop-before', 'drop-after');
      });
      const targetRow = e.target.closest('.overview-spot-item');
      if (targetRow) {
        const rect = targetRow.getBoundingClientRect();
        targetRow.classList.add(e.clientY < rect.top + rect.height / 2 ? 'drop-before' : 'drop-after');
      }
    });
    overviewEl.addEventListener('dragleave', (e) => {
      const dayCard = e.target.closest('[data-overview-day-drop]');
      if (dayCard && !dayCard.contains(e.relatedTarget)) {
        dayCard.classList.remove('drag-over-zone');
      }
    });
    overviewEl.addEventListener('drop', (e) => {
      const dayCard = e.target.closest('[data-overview-day-drop]');
      if (!dayCard) return;
      e.preventDefault();
      clearDropIndicators();
      const targetDayId = dayCard.dataset.overviewDayDrop;
      const spotId = appState.dragPayload?.spotId || e.dataTransfer.getData('text/plain');
      if (!spotId || !targetDayId) return;

      const day = appState.days.find((d) => d.id === targetDayId);
      if (!day) return;

      const targetRow = e.target.closest('.overview-spot-item');
      let targetIdx = day.spots.length;
      if (targetRow) {
        const idx = Number(targetRow.dataset.index);
        const rect = targetRow.getBoundingClientRect();
        targetIdx = e.clientY < rect.top + rect.height / 2 ? idx : idx + 1;
      }
      reorderSpotByDrop(targetDayId, spotId, targetIdx);
    });
  }

  // =========================================================================
  // Snowfall Canvas Animation
  // =========================================================================
  function initSnowfall() {
    const canvas = document.getElementById('snowCanvas');
    const ctx = canvas.getContext('2d');
    const toggleBtn = document.getElementById('btnToggleSnow');

    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);
    let rafId = null;

    const flakes = Array.from({ length: 62 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 1.1 + Math.random() * 2.6,
      vx: -0.35 + Math.random() * 0.7,
      vy: 0.4 + Math.random() * 1.05,
      alpha: 0.24 + Math.random() * 0.48
    }));

    function tick() {
      if (!appState.ui.snowEnabled) {
        ctx.clearRect(0, 0, width, height);
        rafId = null;
        return;
      }
      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) {
        f.x += f.vx + Math.sin(f.y * 0.01) * 0.22;
        f.y += f.vy;
        if (f.y > height + 6) {
          f.y = -6;
          f.x = Math.random() * width;
        }
        if (f.x > width + 6) f.x = -6;
        if (f.x < -6) f.x = width + 6;

        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(210, 224, 245, ${f.alpha})`;
        ctx.fill();
      }
      rafId = requestAnimationFrame(tick);
    }

    function applySnowUI() {
      canvas.classList.toggle('snow-hidden', !appState.ui.snowEnabled);
      toggleBtn.textContent = appState.ui.snowEnabled ? '❄️ 飄雪：開' : '❄️ 飄雪：關';
      if (appState.ui.snowEnabled && !rafId) {
        rafId = requestAnimationFrame(tick);
      } else if (!appState.ui.snowEnabled) {
        ctx.clearRect(0, 0, width, height);
      }
    }

    toggleBtn.addEventListener('click', () => {
      appState.ui.snowEnabled = !appState.ui.snowEnabled;
      localStorage.setItem('reelstrip_snow', appState.ui.snowEnabled ? 'on' : 'off');
      applySnowUI();
    });

    window.addEventListener('resize', () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    });

    applySnowUI();
  }

  // =========================================================================
  // HTML5 <audio> Winter Music Box (Preloads song1/2/3 + Local MP3/M4A)
  // =========================================================================
  function initMusicBox() {
    const audio = document.getElementById('bgAudioPlayer');
    const titleEl = document.getElementById('musicTrackTitle');
    const metaEl = document.getElementById('musicTrackMeta');
    const timeEl = document.getElementById('musicTimeLabel');
    const progressEl = document.getElementById('musicProgressBar');
    const volumeEl = document.getElementById('musicVolumeSlider');
    const playBtn = document.getElementById('btnMusicPlay');
    const miniPlayBtn = document.getElementById('btnMusicMiniPlay');
    const prevBtn = document.getElementById('btnMusicPrev');
    const nextBtn = document.getElementById('btnMusicNext');
    const uploadBtn = document.getElementById('btnUploadLocalAudio');
    const fileInput = document.getElementById('localAudioFileInput');
    const collapseBtn = document.getElementById('btnToggleMusicCollapse');
    const bodyEl = document.getElementById('musicBoxBody');
    const boxEl = document.getElementById('musicBox');
    const spinIcon = document.getElementById('musicSpinIcon');
    const pillsEl = document.getElementById('musicTrackPills');

    let playlist = [
      { title: '雪國初航 · Winter Nocturne', url: '/music/song1.mp3', source: '內建冬日曲目' },
      { title: '札幌星夜 · Champagne Snow', url: '/music/song2.mp3', source: '內建冬日曲目' },
      { title: '函館港灣 · Warm Hearth', url: '/music/song3.mp3', source: '內建冬日曲目' }
    ];
    let currentIndex = 0;
    let collapsed = localStorage.getItem('reelstrip_music_collapsed') === '1';

    function fmtSec(sec) {
      if (!Number.isFinite(sec) || sec < 0) return '0:00';
      const m = Math.floor(sec / 60);
      const s = Math.floor(sec % 60);
      return `${m}:${String(s).padStart(2, '0')}`;
    }

    function updatePlayButtons() {
      const icon = audio.paused ? '▶' : '⏸';
      playBtn.textContent = icon;
      miniPlayBtn.textContent = icon;
      if (spinIcon) spinIcon.classList.toggle('music-spinning', !audio.paused);
    }

    function renderTrackPills() {
      if (!pillsEl) return;
      pillsEl.innerHTML = playlist
        .map(
          (t, i) => `
            <button
              type="button"
              data-track-idx="${i}"
              title="${escapeHtml(t.title)}"
              class="px-2 py-0.5 rounded-md text-[10px] font-bold transition truncate max-w-[86px] ${
                i === currentIndex
                  ? 'bg-[#c8a662] text-[#14161a]'
                  : 'bg-white/10 text-gray-300 hover:bg-white/20'
              }"
            >${i + 1}. ${escapeHtml(t.title.split('·')[0].trim())}</button>
          `
        )
        .join('');
    }

    function applyCollapseUI() {
      bodyEl.classList.toggle('hidden', collapsed);
      miniPlayBtn.classList.toggle('hidden', !collapsed);
      collapseBtn.textContent = collapsed ? '▴' : '▾';
      boxEl.style.width = collapsed ? '248px' : '310px';
    }

    function loadTrack(idx, autoPlay = false) {
      if (playlist.length === 0) return;
      currentIndex = ((idx % playlist.length) + playlist.length) % playlist.length;
      const track = playlist[currentIndex];
      audio.src = track.url;
      titleEl.textContent = track.title;
      metaEl.textContent = `曲目 ${currentIndex + 1} / ${playlist.length} · ${track.source}`;
      progressEl.value = 0;
      timeEl.textContent = '0:00 / 0:00';
      renderTrackPills();
      if (autoPlay) {
        audio.play().catch(() => {
          showToast('請點擊播放按鈕以開始背景音樂');
        });
      }
      updatePlayButtons();
    }

    const savedVol = parseFloat(localStorage.getItem('reelstrip_music_vol'));
    if (Number.isFinite(savedVol) && savedVol >= 0 && savedVol <= 1) {
      volumeEl.value = String(savedVol);
    }
    audio.volume = Number(volumeEl.value) || 0.55;
    applyCollapseUI();

    // Fetch dynamic server track list
    fetch('/api/music')
      .then((r) => r.json())
      .then((data) => {
        if (data.ok && Array.isArray(data.tracks) && data.tracks.length > 0) {
          playlist = data.tracks;
        }
        loadTrack(0, false);
      })
      .catch(() => loadTrack(0, false));

    function togglePlay() {
      if (!audio.src) loadTrack(0, false);
      if (audio.paused) {
        audio.play().catch((err) => showToast(`播放失敗：${err.message}`, true));
      } else {
        audio.pause();
      }
      updatePlayButtons();
    }

    playBtn.addEventListener('click', togglePlay);
    miniPlayBtn.addEventListener('click', togglePlay);
    prevBtn.addEventListener('click', () => loadTrack(currentIndex - 1, true));
    nextBtn.addEventListener('click', () => loadTrack(currentIndex + 1, true));

    if (pillsEl) {
      pillsEl.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-track-idx]');
        if (btn) loadTrack(Number(btn.dataset.trackIdx), true);
      });
    }

    audio.addEventListener('play', updatePlayButtons);
    audio.addEventListener('pause', updatePlayButtons);
    audio.addEventListener('ended', () => loadTrack(currentIndex + 1, true));
    audio.addEventListener('error', () => {
      if (playlist.length > 1) {
        showToast('目前音軌無法解碼，已自動切換下一首', true);
        loadTrack(currentIndex + 1, false);
      }
    });

    audio.addEventListener('timeupdate', () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        progressEl.value = Math.round((audio.currentTime / audio.duration) * 100);
        timeEl.textContent = `${fmtSec(audio.currentTime)} / ${fmtSec(audio.duration)}`;
      }
    });

    progressEl.addEventListener('input', () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        audio.currentTime = (Number(progressEl.value) / 100) * audio.duration;
      }
    });

    volumeEl.addEventListener('input', () => {
      audio.volume = Number(volumeEl.value);
      localStorage.setItem('reelstrip_music_vol', String(audio.volume));
    });

    uploadBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      const files = Array.from(fileInput.files || []);
      if (files.length === 0) return;
      const startNewIdx = playlist.length;
      files.forEach((f) => {
        playlist.push({
          title: f.name.replace(/\.[^.]+$/, ''),
          url: URL.createObjectURL(f),
          source: '本地自選音樂'
        });
      });
      loadTrack(startNewIdx, true);
      showToast(`🎵 已加入 ${files.length} 首本地音樂並開始播放`);
      fileInput.value = '';
    });

    collapseBtn.addEventListener('click', () => {
      collapsed = !collapsed;
      localStorage.setItem('reelstrip_music_collapsed', collapsed ? '1' : '0');
      applyCollapseUI();
    });
  }

  // =========================================================================
  // Event Binding
  // =========================================================================
  function bindEvents() {
    // Top Tab Switching
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Status Filters
    document.getElementById('statusFilterGroup').addEventListener('click', (e) => {
      const btn = e.target.closest('.status-filter-btn');
      if (!btn) return;
      appState.ui.statusFilter = btn.dataset.status;
      renderHeaderMeta();
      renderInbox();
    });

    // City Filter & Search
    document.getElementById('cityFilterSelect').addEventListener('change', (e) => {
      appState.ui.cityFilter = e.target.value;
      renderInbox();
    });
    document.getElementById('inboxSearchInput').addEventListener('input', (e) => {
      appState.ui.searchQuery = e.target.value;
      renderInbox();
    });

    // Smart Auto-Schedule All
    document.getElementById('btnSmartAutoSchedule').addEventListener('click', runSmartAutoScheduleAll);

    // Import URL / Travel Notes Form
    document.getElementById('importForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const inputEl = document.getElementById('importInput');
      const btn = document.getElementById('btnImportSubmit');
      const val = inputEl.value.trim();
      if (!val) {
        showToast('請輸入 Instagram Reels 連結或旅遊筆記', true);
        return;
      }

      btn.disabled = true;
      btn.innerHTML = '<span>⏳</span><span>AI 解析攻略中...</span>';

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
          showToast(`✨ 解析完成！新增 ${data.spots.length} 張小卡（模型：${data.modelUsed}）`);
        } else if (data.savedAsPending) {
          inputEl.value = '';
          showToast('🛡️ AI 暫時繁忙，已安全保存為「待辨認小卡」稍後可一鍵重跑', true);
        } else {
          showToast(data.error || '解析失敗', true);
        }
      } catch (err) {
        showToast(`連線異常：${err.message}`, true);
      } finally {
        btn.disabled = false;
        btn.innerHTML = '<span>✨</span><span>AI 拆解景點小卡</span>';
      }
    });

    // Planner Mode Toggle (Single vs 12-Day Overview)
    document.getElementById('btnModeSingle').addEventListener('click', () => {
      appState.ui.plannerMode = 'single';
      document.getElementById('btnModeSingle').className = 'px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#14161a] text-[#e5cfa0]';
      document.getElementById('btnModeOverview').className = 'px-3.5 py-1.5 rounded-lg text-xs font-bold text-gray-700 hover:text-black';
      document.getElementById('plannerSingleView').classList.remove('hidden');
      document.getElementById('plannerOverviewView').classList.add('hidden');
      setTimeout(() => {
        ensureMapInitialized();
        renderDayMap();
        if (leafletMap) leafletMap.invalidateSize();
      }, 60);
    });

    document.getElementById('btnModeOverview').addEventListener('click', () => {
      appState.ui.plannerMode = 'overview';
      document.getElementById('btnModeOverview').className = 'px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#14161a] text-[#e5cfa0]';
      document.getElementById('btnModeSingle').className = 'px-3.5 py-1.5 rounded-lg text-xs font-bold text-gray-700 hover:text-black';
      document.getElementById('plannerSingleView').classList.add('hidden');
      document.getElementById('plannerOverviewView').classList.remove('hidden');
      render12DayOverview();
    });

    // Day Start / End Time Changes
    document.getElementById('dayStartTimeInput').addEventListener('change', (e) => {
      const day = appState.days.find((d) => d.id === appState.ui.activeDayId);
      if (day) {
        day.startTime = e.target.value || '09:30';
        persistState(`已更新 D${day.dayNum} 出發時間為 ${day.startTime}`);
      }
    });
    document.getElementById('dayEndTimeInput').addEventListener('change', (e) => {
      const day = appState.days.find((d) => d.id === appState.ui.activeDayId);
      if (day) {
        day.endTime = e.target.value || '21:00';
        persistState(`已更新 D${day.dayNum} 結束上限為 ${day.endTime}`);
      }
    });

    // Reorder Route Button
    document.getElementById('btnReorderRoute').addEventListener('click', () => {
      const day = appState.days.find((d) => d.id === appState.ui.activeDayId);
      if (!day || day.spots.length <= 1) {
        showToast('當日至少需有 2 個景點才能順路重排');
        return;
      }
      reorderDaySpotsSmart(day);
      persistState(`🔄 已依最佳時段（上午→晚上）與最近鄰距離完成 D${day.dayNum} 順路重排`);
    });

    // Fit Map Bounds
    document.getElementById('btnFitMapBounds').addEventListener('click', renderDayMap);

    // Interleave Modal Controls
    document.getElementById('btnOpenInterleave').addEventListener('click', openInterleaveModal);
    document.getElementById('btnCloseInterleaveModal').addEventListener('click', closeInterleaveModal);
    document.getElementById('btnCancelInterleave').addEventListener('click', closeInterleaveModal);
    document.getElementById('interleaveForm').addEventListener('submit', handleInterleaveSubmit);
    document.getElementById('btnGeocodeLookup').addEventListener('click', () => {
      const dayId = document.getElementById('interleaveDaySelect').value;
      const day = appState.days.find((d) => d.id === dayId);
      const q =
        document.getElementById('interleaveAddressInput').value.trim() ||
        document.getElementById('interleaveTitleInput').value.trim();
      if (!q) {
        showToast('請先輸入景點名稱或地址再定位', true);
        return;
      }
      lookupNominatimCoords(q, day?.city || '');
    });

    // Guide Modal Close
    document.getElementById('btnCloseGuideModal').addEventListener('click', closeGuideModal);
    document.getElementById('guideModal').addEventListener('click', (e) => {
      if (e.target.id === 'guideModal') closeGuideModal();
    });
    document.getElementById('interleaveModal').addEventListener('click', (e) => {
      if (e.target.id === 'interleaveModal') closeInterleaveModal();
    });

    // Tab 3: IG Simulator & Copy Webhook URL
    document.getElementById('btnCopyWebhookUrl').addEventListener('click', () => {
      const url = document.getElementById('webhookUrlDisplay').textContent;
      navigator.clipboard?.writeText(url).then(() => showToast('已複製 Meta Webhook URL'));
    });

    const simPresets = {
      omotesando: {
        url: 'https://www.instagram.com/reel/WinterOmotesando2026/',
        caption: '東京表參道冬季香檳金點燈攻略！原宿天橋拍全景超美，順路逛 GINZA SIX 與職人手沖咖啡'
      },
      otaru: {
        url: 'https://www.instagram.com/reel/SapporoOtaruSnow2026/',
        caption: '札幌出發 33 分鐘直達小樽運河雪景！傍晚煤氣燈超浪漫，必吃 LeTAO 雙層起司蛋糕與二條市場海鮮丼'
      },
      gala: {
        url: 'https://www.instagram.com/reel/GalaYuzawaPowderSnow/',
        caption: '越後湯澤 GALA 湯澤粉雪攻略！不滑雪也能搭纜車上展望台拍滿山雪景，車站還可喝清酒'
      },
      aomori: {
        url: 'https://www.instagram.com/reel/AomoriNebutaApple2026/',
        caption: '青森車站走路 2 分鐘逛睡魔之家 WA RASSE＋A-FACTORY 喝現榨青森蘋果汁買伴手禮'
      }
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
      const reelUrl = document.getElementById('simReelUrl').value.trim();
      const caption = document.getElementById('simReelCaption').value.trim();
      const btnA = document.getElementById('btnSimulateAnalyze');
      const btnB = document.getElementById('btnSimulateRateLimit');
      btnA.disabled = true;
      btnB.disabled = true;

      try {
        const res = await fetch('/api/webhooks/instagram/simulate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode, reelUrl, caption })
        });
        const data = await res.json();
        if (data.state) applyServerState(data.state, { silent: true });
        if (mode === 'rate_limit') {
          showToast('🛡️ 已模擬 429 限流：Reels 已安全保留為「待辨認小卡」並記錄 IG 自動回覆通知');
        } else {
          const count = data.result?.spots?.length || 1;
          showToast(`✈️ 模擬 IG 小飛機成功！已解析 ${count} 張小卡並自動回覆私訊`);
        }
      } catch (err) {
        showToast(`模擬失敗：${err.message}`, true);
      } finally {
        btnA.disabled = false;
        btnB.disabled = false;
      }
    }

    document.getElementById('btnSimulateAnalyze').addEventListener('click', () => triggerIgSimulation('analyze'));
    document.getElementById('btnSimulateRateLimit').addEventListener('click', () => triggerIgSimulation('rate_limit'));
    document.getElementById('btnJumpToInboxFromIg')?.addEventListener('click', () => switchTab('inbox'));
    document.getElementById('btnSubscribeIgAccount')?.addEventListener('click', async () => {
      const btn = document.getElementById('btnSubscribeIgAccount');
      const resultEl = document.getElementById('igSubscribeResult');
      btn.disabled = true;
      resultEl.textContent = '📡 正在呼叫 Meta Graph API 啟用 messages 訂閱...';
      resultEl.className = 'text-[11px] text-[#9a7734] font-semibold leading-relaxed';
      try {
        const igAccountId = document.getElementById('manualIgAccountIdInput')?.value.trim() || '';
        const res = await fetch('/api/webhooks/instagram/subscribe-account', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ igAccountId })
        });
        const data = await res.json();
        if (data.ok) {
          resultEl.textContent = `✅ 已成功為 ${data.username}（ID: ${data.igAccountId}）啟用 messages Webhook 訂閱！現在可以再傳一則 IG 小飛機實測！`;
          resultEl.className = 'text-[11px] text-emerald-700 font-bold leading-relaxed';
          showToast(`✅ ${data.username} 已完成 IG Webhook 帳號訂閱`);
        } else {
          resultEl.textContent = `⚠️ 啟用失敗：${data.error || '未知錯誤'}`;
          resultEl.className = 'text-[11px] text-red-600 font-semibold leading-relaxed';
          showToast(data.error || '訂閱失敗', true);
        }
      } catch (err) {
        resultEl.textContent = `⚠️ 連線錯誤：${err.message}`;
        resultEl.className = 'text-[11px] text-red-600 font-semibold leading-relaxed';
      } finally {
        btn.disabled = false;
      }
    });
    document.getElementById('btnRefreshState').addEventListener('click', () => {
      fetchState({ silent: false }).then(() => showToast('已與伺服器完成最新狀態同步'));
    });

    // Global Delegated Click Actions
    document.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      const spotId = btn.dataset.spotId;
      const dayId = btn.dataset.dayId;

      if (action === 'quick-add') {
        assignSpotToDay(spotId, dayId);
      } else if (action === 'delete-spot') {
        deleteSpotCompletely(spotId);
      } else if (action === 'unschedule-spot') {
        unscheduleSpot(spotId);
      } else if (action === 'move-up') {
        moveSpotInDay(dayId, spotId, -1);
      } else if (action === 'move-down') {
        moveSpotInDay(dayId, spotId, 1);
      } else if (action === 'clear-custom-time') {
        const day = appState.days.find((d) => d.id === dayId);
        const sp = day?.spots.find((s) => s.id === spotId);
        if (sp) {
          sp.customStartTime = '';
          persistState('已取消指定時間鎖定');
        }
      } else if (action === 'open-guide') {
        openGuideModal(spotId);
      } else if (action === 'guide-assign') {
        assignSpotToDay(spotId, dayId);
        appState.ui.activeDayId = dayId;
        closeGuideModal();
      } else if (action === 'select-day') {
        appState.ui.activeDayId = dayId;
        renderDaySelectorStrip();
        renderUnscheduledSidebar();
        renderActiveDayTimeline();
        renderDayMap();
      } else if (action === 'open-single-day') {
        appState.ui.activeDayId = dayId;
        document.getElementById('btnModeSingle').click();
        renderAll();
      } else if (action === 'focus-map-spot') {
        const marker = mapMarkersById[spotId];
        if (marker && leafletMap) {
          leafletMap.flyTo(marker.getLatLng(), 15, { duration: 0.6 });
          marker.openPopup();
        }
      } else if (action === 'analyze-pending') {
        btn.disabled = true;
        btn.textContent = '⏳ Gemini AI 解析攻略中...';
        try {
          const res = await fetch(`/api/spots/analyze-pending/${encodeURIComponent(spotId)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({})
          });
          const data = await res.json();
          if (data.state) applyServerState(data.state, { silent: true });
          if (data.ok) {
            showToast(`✨ 待辨認小卡解析成功！已轉換為 ${data.spots.length} 張精品攻略小卡`);
          } else {
            showToast(data.error || '解析失敗，已保留待辨認小卡', true);
          }
        } catch (err) {
          showToast(`解析請求失敗：${err.message}`, true);
        }
      }
    });

    // Delegated Input Changes (Duration & Custom Start Time inside Timeline)
    document.addEventListener('change', (e) => {
      const input = e.target.closest('[data-action]');
      if (!input) return;
      const action = input.dataset.action;
      if (action !== 'edit-duration' && action !== 'edit-custom-time') return;

      const day = appState.days.find((d) => d.id === input.dataset.dayId);
      const sp = day?.spots.find((s) => s.id === input.dataset.spotId);
      if (!sp) return;

      if (action === 'edit-duration') {
        const val = Number(input.value);
        if (Number.isFinite(val) && val >= 0.5 && val <= 10) {
          sp.duration = val;
          persistState();
        }
      } else if (action === 'edit-custom-time') {
        sp.customStartTime = input.value || '';
        persistState();
      }
    });
  }

  // =========================================================================
  // Bootstrap
  // =========================================================================
  async function init() {
    bindEvents();
    bindDragAndDrop();
    initSnowfall();
    initMusicBox();

    await fetchState({ silent: false });

    // Poll every 8 seconds for newly imported IG Webhook cards
    setInterval(() => {
      fetchState({ silent: true });
    }, 8000);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
