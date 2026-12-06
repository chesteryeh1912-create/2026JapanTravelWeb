'use strict';

const CITY_SUNSET_MIN = {
  '東京': 16 * 60 + 32,
  '越後湯澤': 16 * 60 + 33,
  '札幌': 16 * 60 + 4,
  '函館': 16 * 60 + 11,
  '青森': 16 * 60 + 15
};

function haversineKm(lat1, lng1, lat2, lng2) {
  const a1 = Number(lat1);
  const o1 = Number(lng1);
  const a2 = Number(lat2);
  const o2 = Number(lng2);
  if (![a1, o1, a2, o2].every(Number.isFinite)) return 9999;
  const R = 6371;
  const dLat = ((a2 - a1) * Math.PI) / 180;
  const dLng = ((o2 - o1) * Math.PI) / 180;
  const sinA = Math.sin(dLat / 2);
  const sinB = Math.sin(dLng / 2);
  const c =
    sinA * sinA +
    Math.cos((a1 * Math.PI) / 180) * Math.cos((a2 * Math.PI) / 180) * sinB * sinB;
  return 2 * R * Math.atan2(Math.sqrt(c), Math.sqrt(1 - c));
}

function toMin(hhmm, fallback = 570) {
  if (!hhmm || typeof hhmm !== 'string' || !hhmm.includes(':')) return fallback;
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return fallback;
  return h * 60 + m;
}

function fmtMin(totalMin) {
  const safe = Math.max(0, Math.round(totalMin));
  const h = Math.floor(safe / 60) % 24;
  const m = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function normalizeUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  try {
    const u = new URL(raw);
    return `${u.hostname.replace(/^www\./, '').toLowerCase()}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return raw.toLowerCase().replace(/[?#].*$/, '').replace(/\/+$/, '');
  }
}

function normalizeSpotTitle(title) {
  return String(title || '')
    .normalize('NFKC')
    // Strip common booking prefixes
    .replace(/^[🏨✈️🚄🧳🎢🍽️🎿📍⛩️🛍️🌃☕]+\s*/u, '')
    .replace(/^(入住|退房|飯店|酒店|航班|車票|行李|門票|訂位|活動|預約)[:：\s-]*/i, '')
    // Strip decorative punctuation and spaces
    .replace(/[\s\-_·・•/／|｜()（）[\]【】「」『』,，.。!！?？~～:：'’"“”]+/g, '')
    .toLowerCase()
    .trim();
}

function diceSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const mapA = new Map();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    mapA.set(bg, (mapA.get(bg) || 0) + 1);
  }
  let matches = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const cnt = mapA.get(bg) || 0;
    if (cnt > 0) {
      matches++;
      mapA.set(bg, cnt - 1);
    }
  }
  return (2 * matches) / (a.length - 1 + (b.length - 1));
}

// Protect distinct procedural steps inside airports/stations (e.g., Arrival vs JR Pass Pickup vs Boarding)
function isProceduralTransferStep(title) {
  return /入境|出境|登機|報到|領取|換票|寄放|寄送|取件|轉乘|搭車|出發|抵達|check.?in|check.?out|辦理入住|退房/i.test(
    String(title || '')
  );
}

function isTransferHubSpot(spot) {
  const txt = `${spot?.title || ''} ${spot?.area || ''} ${spot?.address || ''}`;
  return /機場|airport|新幹線|shinkansen|航班|jr\s*pass|大宮站|東京站|新千歲|成田|羽田|新青森|新函館/i.test(txt);
}

function scoreSpotRichness(occ) {
  const s = occ.spot || {};
  let score = 0;
  if (occ.location === 'day') score += 120;
  if (s.visited) score += 45;
  if (s.customStartTime) score += 28;
  if (s.bookingRef) score += 26;
  if (s.bookingType) score += 16;
  if (s.reelUrl) score += 15;
  if (s.transitFromPrev) score += 10;
  if (Array.isArray(s.tips)) score += Math.min(20, s.tips.length * 4);
  if (s.trivia) score += 10;
  if (s.userMemo) score += 8;
  if (Number(s.estimatedCostJpy) > 0) score += 6;
  if (s.note && s.note.length > 10) score += 4;
  return score;
}

function detectDuplicateReason(occA, occB) {
  const a = occA.spot;
  const b = occB.spot;

  // 1. Exact same ID appearing twice in schedule (same day or two different days)
  if (a.id && b.id && a.id === b.id && occA.location === 'day' && occB.location === 'day') {
    return '同一景點被重複排入多個時段';
  }

  // 2. Same non-empty bookingRef + same bookingType (ignore if one is check-in and other is check-out)
  if (a.bookingRef && b.bookingRef && a.bookingRef === b.bookingRef && a.bookingType === b.bookingType) {
    const aOut = /退房|check.?out/i.test(a.title || '');
    const bOut = /退房|check.?out/i.test(b.title || '');
    if (aOut === bOut) return '相同訂單編號重複匯入';
  }

  // 3. Same IG Reel URL (non-empty) — only if title also looks related or identical (a single reel can spawn multiple distinct spots!)
  const urlA = normalizeUrl(a.reelUrl);
  const urlB = normalizeUrl(b.reelUrl);
  const normA = normalizeSpotTitle(a.title);
  const normB = normalizeSpotTitle(b.title);

  // 4. Exact same normalized title
  if (normA.length >= 2 && normA === normB) {
    // Allow distinct hotel check-in vs different dates if same hotel booked twice? Only merge if same date or one is in inbox
    if (a.bookingType === 'hotel' && b.bookingType === 'hotel' && occA.location === 'day' && occB.location === 'day' && occA.dayId !== occB.dayId) {
      return null;
    }
    return '景點名稱完全相同';
  }

  // Protect distinct airport/station procedural steps from fuzzy matching
  if (isProceduralTransferStep(a.title) || isProceduralTransferStep(b.title)) {
    return null;
  }

  // 5. Same city + strong name similarity / containment
  const sameCity = !a.city || !b.city || a.city === b.city;
  if (sameCity && normA.length >= 3 && normB.length >= 3) {
    const sim = diceSimilarity(normA, normB);
    const shorter = normA.length <= normB.length ? normA : normB;
    const longer = normA.length <= normB.length ? normB : normA;
    const isContained = shorter.length >= 4 && longer.includes(shorter) && shorter.length / longer.length >= 0.55;

    if (urlA && urlB && urlA === urlB && (sim >= 0.5 || isContained)) {
      return '相同 Reels 來源且景點高度重疊';
    }
    if (sim >= 0.76 || isContained) {
      return '同城市名稱高度相似（疑似重複景點）';
    }

    // 6. Very close GPS (< 80m) + same category + moderate name overlap
    const distKm = haversineKm(a.lat, a.lng, b.lat, b.lng);
    if (distKm <= 0.08 && a.category === b.category && sim >= 0.38) {
      return '極近座標同類型重複景點';
    }
  }

  return null;
}

/**
 * Finds all duplicate spot groups across scheduled days and unscheduled inbox items.
 * Note: A scheduled spot's same-ID mirror inside state.items[] is normal storage sync and NOT treated as a duplicate.
 */
function findDuplicateSpotGroups(state) {
  const occurrences = [];
  const scheduledIds = new Set();

  (state.days || []).forEach((day) => {
    (day.spots || []).forEach((spot, idx) => {
      scheduledIds.add(spot.id);
      occurrences.push({
        key: `day:${day.id}:${idx}:${spot.id}`,
        location: 'day',
        dayId: day.id,
        dayNum: day.dayNum,
        dayDate: day.date,
        where: `D${day.dayNum} ${day.subLabel || day.city}`,
        index: idx,
        spot
      });
    });
  });

  // Unscheduled items in inbox (or duplicate items in state.items whose ID is NOT the scheduled mirror)
  const seenItemIds = new Set();
  (state.items || []).forEach((item, idx) => {
    if (scheduledIds.has(item.id) && !seenItemIds.has(item.id)) {
      seenItemIds.add(item.id);
      return; // Normal mirror of scheduled spot
    }
    seenItemIds.add(item.id);
    occurrences.push({
      key: `inbox:${idx}:${item.id}`,
      location: 'inbox',
      dayId: null,
      dayNum: null,
      dayDate: null,
      where: item.status === 'pending' ? '待辨認佇列' : '待排靈感箱',
      index: idx,
      spot: item
    });
  });

  // Union-Find clustering
  const n = occurrences.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const reasons = new Map();

  function find(x) {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  }

  function union(i, j, reason) {
    const ri = find(i);
    const rj = find(j);
    if (ri !== rj) {
      parent[rj] = ri;
      if (!reasons.has(ri)) reasons.set(ri, reason);
    }
  }

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const reason = detectDuplicateReason(occurrences[i], occurrences[j]);
      if (reason) {
        union(i, j, reason);
      }
    }
  }

  const clusters = new Map();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    if (!clusters.has(root)) clusters.set(root, []);
    clusters.get(root).push(occurrences[i]);
  }

  const groups = [];
  let seq = 1;
  for (const [root, members] of clusters.entries()) {
    if (members.length < 2) continue;
    members.sort((a, b) => {
      const diff = scoreSpotRichness(b) - scoreSpotRichness(a);
      if (diff !== 0) return diff;
      if (a.dayNum && b.dayNum) return a.dayNum - b.dayNum;
      return 0;
    });
    const keep = members[0];
    const remove = members.slice(1);
    groups.push({
      groupId: `dup_${seq++}`,
      reason: reasons.get(root) || '重複景點',
      keep: {
        key: keep.key,
        id: keep.spot.id,
        title: keep.spot.title,
        city: keep.spot.city || '',
        category: keep.spot.category || '',
        location: keep.location,
        dayId: keep.dayId,
        dayNum: keep.dayNum,
        where: keep.where
      },
      remove: remove.map((r) => ({
        key: r.key,
        id: r.spot.id,
        title: r.spot.title,
        city: r.spot.city || '',
        category: r.spot.category || '',
        location: r.location,
        dayId: r.dayId,
        dayNum: r.dayNum,
        where: r.where
      }))
    });
  }

  return groups;
}

function mergeSpotMetadata(target, donor) {
  if (!target || !donor) return;
  if (!target.reelUrl && donor.reelUrl) target.reelUrl = donor.reelUrl;
  if (!target.bookingRef && donor.bookingRef) target.bookingRef = donor.bookingRef;
  if (!target.trivia && donor.trivia) target.trivia = donor.trivia;
  if (!target.userMemo && donor.userMemo) target.userMemo = donor.userMemo;
  if ((!target.estimatedCostJpy || Number(target.estimatedCostJpy) === 0) && Number(donor.estimatedCostJpy) > 0) {
    target.estimatedCostJpy = Number(donor.estimatedCostJpy);
  }
  if (!target.transitFromPrev && donor.transitFromPrev) target.transitFromPrev = donor.transitFromPrev;
  if ((!target.address || target.address.length < 4) && donor.address && donor.address.length >= 4) {
    target.address = donor.address;
  }
  if (donor.visited) target.visited = true;

  const existingTips = Array.isArray(target.tips) ? target.tips : [];
  const donorTips = Array.isArray(donor.tips) ? donor.tips : [];
  if (donorTips.length > 0) {
    const merged = [...existingTips];
    for (const tip of donorTips) {
      if (tip && !merged.includes(tip) && merged.length < 5) merged.push(tip);
    }
    target.tips = merged;
  }
}

/**
 * Applies lossless deduplication to state (mutates state in place).
 * If groupIds is provided (non-empty array), only removes those groups; otherwise cleans all detected groups.
 */
function applyDeduplication(state, groupIds = null) {
  const allGroups = findDuplicateSpotGroups(state);
  const selected =
    Array.isArray(groupIds) && groupIds.length > 0
      ? allGroups.filter((g) => groupIds.includes(g.groupId))
      : allGroups;

  if (selected.length === 0) {
    return { removedCount: 0, mergedGroups: 0, logs: [] };
  }

  const removeDayKeys = new Set();
  const removeInboxIds = new Set();
  const logs = [];
  let removedCount = 0;

  for (const g of selected) {
    // Locate live keep spot object(s)
    const keepDayObj =
      g.keep.location === 'day'
        ? (state.days || []).find((d) => d.id === g.keep.dayId)?.spots?.find((s) => s.id === g.keep.id)
        : null;
    const keepItemObj = (state.items || []).find((i) => i.id === g.keep.id) || null;

    for (const r of g.remove) {
      let donor = null;
      if (r.location === 'day') {
        const d = (state.days || []).find((day) => day.id === r.dayId);
        if (d) {
          // Identify exact occurrence by index/id via key
          removeDayKeys.add(r.key);
          donor = (d.spots || []).find((s) => s.id === r.id);
        }
        // If donor has a different ID from keep, also drop its mirror from state.items
        if (r.id !== g.keep.id) {
          removeInboxIds.add(r.id);
        }
      } else {
        removeInboxIds.add(r.id);
        donor = (state.items || []).find((i) => i.id === r.id);
      }

      if (donor) {
        if (keepDayObj) mergeSpotMetadata(keepDayObj, donor);
        if (keepItemObj) mergeSpotMetadata(keepItemObj, donor);
      }
      removedCount++;
    }

    const removedWhere = g.remove.map((r) => `${r.title}（${r.where}）`).join('、');
    logs.push(`已保留「${g.keep.title}」（${g.keep.where}），合併移除重複：${removedWhere}`);
  }

  // Filter removed scheduled day occurrences by exact key `day:${day.id}:${idx}:${spot.id}`
  (state.days || []).forEach((day) => {
    day.spots = (day.spots || []).filter((spot, idx) => !removeDayKeys.has(`day:${day.id}:${idx}:${spot.id}`));
  });

  // Remove duplicate inbox items (also deduplicate exact same ID appearing twice inside state.items[])
  const keptScheduledIds = new Set();
  (state.days || []).forEach((d) => (d.spots || []).forEach((s) => keptScheduledIds.add(s.id)));

  const seenFinalItemIds = new Set();
  state.items = (state.items || []).filter((item) => {
    if (removeInboxIds.has(item.id) && !keptScheduledIds.has(item.id)) return false;
    if (seenFinalItemIds.has(item.id)) return false;
    seenFinalItemIds.add(item.id);
    return true;
  });

  return {
    removedCount,
    mergedGroups: selected.length,
    logs
  };
}

function estimateRouteKm(day, spots) {
  if (!Array.isArray(spots) || spots.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < spots.length; i++) {
    const a = spots[i - 1];
    const b = spots[i];
    const d = haversineKm(a.lat || day.lat, a.lng || day.lng, b.lat || day.lat, b.lng || day.lng);
    if (d < 500) total += d;
  }
  return total;
}

function computeOptimizedDaySpots(day) {
  const spots = Array.isArray(day.spots) ? [...day.spots] : [];
  if (spots.length <= 2) return spots;
  const locked = spots
    .filter((s) => Boolean(s.customStartTime))
    .sort((a, b) => toMin(a.customStartTime) - toMin(b.customStartTime));
  const free = spots.filter((s) => !s.customStartTime);
  if (free.length <= 1) return [...locked, ...free];

  const orderedFree = [];
  let curLat = locked.length > 0 ? Number(locked[0].lat) || day.lat : day.lat;
  let curLng = locked.length > 0 ? Number(locked[0].lng) || day.lng : day.lng;
  const pool = [...free];

  while (pool.length > 0) {
    let bestIdx = 0;
    let bestDist = Infinity;
    pool.forEach((s, idx) => {
      const d = haversineKm(curLat, curLng, Number(s.lat) || day.lat, Number(s.lng) || day.lng);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    const [picked] = pool.splice(bestIdx, 1);
    orderedFree.push(picked);
    curLat = Number(picked.lat) || curLat;
    curLng = Number(picked.lng) || curLng;
  }
  return [...locked, ...orderedFree];
}

function estimateDayFinishMin(day) {
  const spots = day.spots || [];
  let cursor = toMin(day.startTime || '09:30', 570);
  const timeline = [];
  for (let i = 0; i < spots.length; i++) {
    const s = spots[i];
    if (i > 0) {
      let transitMin = 15;
      if (s.transitFromPrev && Number.isFinite(Number(s.transitFromPrev.minutes))) {
        transitMin = Number(s.transitFromPrev.minutes);
      } else {
        const prev = spots[i - 1];
        const dist = haversineKm(prev.lat, prev.lng, s.lat, s.lng);
        if (dist <= 0.35) transitMin = 5;
        else if (dist <= 1.2) transitMin = Math.round(dist * 14);
        else if (dist <= 15) transitMin = Math.min(40, Math.max(12, Math.round(dist * 3.5 + 8)));
        else transitMin = 45;
      }
      cursor += transitMin;
    }
    if (s.customStartTime) {
      const fixed = toMin(s.customStartTime, cursor);
      if (fixed > cursor) cursor = fixed;
    }
    const startMin = cursor;
    const durMin = Math.round((Number(s.duration) || 1.5) * 60);
    const endMin = startMin + durMin;
    timeline.push({ spot: s, startMin, endMin });
    cursor = endMin;
  }
  return {
    finishMin: cursor,
    endLimitMin: toMin(day.endTime || '21:00', 1260),
    timeline
  };
}

/**
 * Proactive deterministic itinerary health scanner & actionable optimization recommender.
 */
function analyzeItineraryHealth(state) {
  const days = Array.isArray(state.days) ? state.days : [];
  const items = Array.isArray(state.items) ? state.items : [];
  const duplicateGroups = findDuplicateSpotGroups(state);
  const recommendations = [];
  let deductions = 0;

  // 1. Duplicate spots
  const totalDupRemovals = duplicateGroups.reduce((acc, g) => acc + g.remove.length, 0);
  if (duplicateGroups.length > 0) {
    deductions += Math.min(25, duplicateGroups.length * 8);
    recommendations.push({
      id: 'rec_dedup_all',
      type: 'duplicate',
      priority: 'high',
      badge: '去除重複',
      title: `偵測到 ${duplicateGroups.length} 組重複景點（可清出 ${totalDupRemovals} 筆多餘紀錄）`,
      reason: duplicateGroups
        .slice(0, 3)
        .map((g) => `「${g.keep.title}」同時出現在 ${g.keep.where} 與 ${g.remove.map((r) => r.where).join('／')}`)
        .join('；'),
      impact: '保留資訊最完整的一筆並合併攻略筆記，不遺失任何資料',
      actionLabel: '一鍵合併去重',
      actions: [{ type: 'deduplicate_spots' }]
    });
  }

  // 2. Wrong-city spots placed on mismatched day
  for (const day of days) {
    for (const spot of day.spots || []) {
      if (spot.city && day.city && spot.city !== day.city && !isTransferHubSpot(spot)) {
        const matchingDays = days
          .filter((d) => d.city === spot.city)
          .sort((a, b) => (a.spots?.length || 0) - (b.spots?.length || 0));
        const targetDay = matchingDays[0];
        if (targetDay) {
          deductions += 8;
          recommendations.push({
            id: `rec_city_${spot.id}`,
            type: 'wrong_city',
            priority: 'high',
            badge: '跨城修正',
            dayId: day.id,
            title: `D${day.dayNum}（${day.city}）出現「${spot.city}」景點：${spot.title}`,
            reason: `這天主要在${day.city}活動，把${spot.city}景點排在這天會產生跨城移動衝突。建議改移至較寬鬆的 D${targetDay.dayNum}（${targetDay.shortDate} ${targetDay.subLabel}，目前 ${targetDay.spots?.length || 0} 站）。`,
            impact: '修正跨城動線錯誤，避免行程卡死',
            actionLabel: `移至 D${targetDay.dayNum} ${targetDay.city}`,
            actions: [{ type: 'move_spot', spotId: spot.id, targetDayId: targetDay.id }]
          });
        }
      }
    }
  }

  // 3. Route backtracking detection per day
  for (const day of days) {
    const spots = day.spots || [];
    if (spots.length >= 3) {
      const currentKm = estimateRouteKm(day, spots);
      const optimized = computeOptimizedDaySpots(day);
      const optKm = estimateRouteKm(day, optimized);
      const savedKm = currentKm - optKm;
      const orderChanged = optimized.some((s, i) => s.id !== spots[i]?.id);
      if (orderChanged && savedKm >= 1.5) {
        deductions += 6;
        recommendations.push({
          id: `rec_route_${day.id}`,
          type: 'route_backtrack',
          priority: 'medium',
          badge: '順路省時',
          dayId: day.id,
          title: `D${day.dayNum}（${day.subLabel}）路線可省下約 ${savedKm.toFixed(1)} 公里折返`,
          reason: `目前動線總距約 ${currentKm.toFixed(1)} km，調整順序後可縮短至 ${optKm.toFixed(1)} km（鎖定時間的訂位／班次會完整保留）。`,
          impact: `少走約 ${savedKm.toFixed(1)} km 回頭路，雪地移動更輕鬆`,
          actionLabel: `一鍵順路重排 D${day.dayNum}`,
          actions: [{ type: 'optimize_day_route', dayId: day.id }]
        });
      }
    }
  }

  // 4. Winter sunset, night-view timing, overtime & year-end alerts
  for (const day of days) {
    const spots = day.spots || [];
    if (spots.length === 0) continue;
    const { finishMin, endLimitMin, timeline } = estimateDayFinishMin(day);
    const sunsetMin = CITY_SUNSET_MIN[day.city] || 16 * 60 + 25;

    if (finishMin > endLimitMin + 20) {
      const overMin = finishMin - endLimitMin;
      const flexibleSpot = [...spots].reverse().find((s) => !s.customStartTime && !s.bookingType);
      const lighterSameCity = days
        .filter((d) => d.id !== day.id && d.city === day.city && (d.spots?.length || 0) < spots.length - 1)
        .sort((a, b) => (a.spots?.length || 0) - (b.spots?.length || 0))[0];

      deductions += 7;
      recommendations.push({
        id: `rec_overtime_${day.id}`,
        type: 'overtime',
        priority: 'high',
        badge: '行程超時',
        dayId: day.id,
        title: `D${day.dayNum}（${day.shortDate}）預計結束 ${fmtMin(finishMin)}，超出上限 ${overMin} 分鐘`,
        reason: lighterSameCity && flexibleSpot
          ? `這天排了 ${spots.length} 站偏緊湊，建議把彈性站點「${flexibleSpot.title}」移至同城較空鬆的 D${lighterSameCity.dayNum}（目前 ${lighterSameCity.spots?.length || 0} 站）。`
          : `冬日天黑早且雪地步行較慢，建議提早出發時間或將最後一站改排隔天。`,
        impact: '讓每天都能從容吃晚餐休息，不趕車不疲累',
        actionLabel:
          lighterSameCity && flexibleSpot
            ? `將「${flexibleSpot.title.slice(0, 10)}」移至 D${lighterSameCity.dayNum}`
            : `提早 D${day.dayNum} 出發至 08:30`,
        actions:
          lighterSameCity && flexibleSpot
            ? [{ type: 'move_spot', spotId: flexibleSpot.id, targetDayId: lighterSameCity.id }]
            : [{ type: 'set_day_settings', dayId: day.id, startTime: '08:30' }]
      });
    }

    // Night-view spot scheduled too early in morning
    for (const entry of timeline) {
      const isNightSpot =
        entry.spot.category === '夜景體驗' ||
        /夜景|點燈|燈飾|燈樹|illumination|聖誕市集/i.test(entry.spot.title || '');
      if (isNightSpot && entry.endMin < sunsetMin - 30 && !entry.spot.customStartTime) {
        deductions += 4;
        const targetStart = fmtMin(sunsetMin - 20);
        recommendations.push({
          id: `rec_night_${day.id}_${entry.spot.id}`,
          type: 'sunset_timing',
          priority: 'medium',
          badge: '日落點燈',
          dayId: day.id,
          title: `D${day.dayNum}「${entry.spot.title}」排在 ${fmtMin(entry.startMin)} 尚未天黑`,
          reason: `${day.city} 12 月底約 ${fmtMin(sunsetMin)} 日落，夜景／燈飾建議安排在 ${targetStart} 後上山或點燈最震撼！`,
          impact: '精準卡位黃金藍調與百萬點燈時段',
          actionLabel: `鎖定時段為 ${targetStart}`,
          actions: [{ type: 'update_spot', spotId: entry.spot.id, patch: { customStartTime: targetStart } }]
        });
        break;
      }
    }

    // Year-end 12/31 & 01/01 business hour warning
    if (day.date === '2026-12-31') {
      const lateShop = timeline.find(
        (e) => (e.spot.category === '購物逛街' || /百貨|大丸|三越|伊勢丹|PARCO|LUMINE/i.test(e.spot.title || '')) && e.endMin > 18 * 60
      );
      if (lateShop) {
        deductions += 3;
        recommendations.push({
          id: `rec_nye_${lateShop.spot.id}`,
          type: 'yearend_alert',
          priority: 'medium',
          badge: '跨年營業提醒',
          dayId: day.id,
          title: `12/31 除夕提醒：「${lateShop.spot.title}」可能提早於 18:00 打烊`,
          reason: `日本百貨與商場在 12/31 多半 18:00 提前打烊，目前排到 ${fmtMin(lateShop.endMin)} 可能吃閉門羹，建議改排上午／早午場。`,
          impact: '避開日本年末年始提早打烊雷區',
          actionLabel: '鎖定為 11:00 先逛',
          actions: [{ type: 'update_spot', spotId: lateShop.spot.id, patch: { customStartTime: '11:00' } }]
        });
      }
    }
  }

  // 5. Proactive gap-filling recommendations from unscheduled inbox ("want" items matching empty/light days)
  const wantItems = items.filter((i) => i.status === 'want');
  if (wantItems.length > 0) {
    const usedSuggestionSpotIds = new Set();
    for (const day of days) {
      if ((day.spots?.length || 0) <= 1 && day.date !== '2027-01-02') {
        const match = wantItems.find((w) => w.city === day.city && !usedSuggestionSpotIds.has(w.id));
        if (match) {
          usedSuggestionSpotIds.add(match.id);
          recommendations.push({
            id: `rec_fill_${day.id}_${match.id}`,
            type: 'pacing_gap',
            priority: 'low',
            badge: '補排靈感',
            dayId: day.id,
            title: `D${day.dayNum}（${day.shortDate} ${day.subLabel}）目前僅 ${day.spots?.length || 0} 站，推薦排入「${match.title}」`,
            reason: `靈感箱中有一筆同城（${match.city}）想去景點尚未排入：${match.note || match.area || match.category}（約 ${match.duration || 1.5}h，最適時段：${match.bestTime || '全天'}）。`,
            impact: '把收藏靈感直接化為順路行程，不錯過想去的點',
            actionLabel: `一鍵加入 D${day.dayNum}`,
            actions: [{ type: 'move_spot', spotId: match.id, targetDayId: day.id }]
          });
        }
      }
    }
  }

  const totalScheduled = days.reduce((acc, d) => acc + (d.spots?.length || 0), 0);
  const healthScore = Math.max(40, Math.min(100, 100 - deductions));

  return {
    healthScore,
    totalScheduled,
    unscheduledCount: wantItems.length,
    duplicateCount: totalDupRemovals,
    duplicateGroups,
    recommendations
  };
}

module.exports = {
  normalizeSpotTitle,
  findDuplicateSpotGroups,
  applyDeduplication,
  analyzeItineraryHealth
};
