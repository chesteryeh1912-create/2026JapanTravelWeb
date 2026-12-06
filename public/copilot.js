(() => {
  'use strict';

  const gpsState = {
    active: false,
    simulated: false,
    watchId: null,
    lat: null,
    lng: null,
    accuracy: null,
    heading: null,
    nearestSpot: null,
    nearestDistKm: null,
    arrivedSpotId: null,
    celebratedSpotIds: new Set(),
    visionMode: 'menu'
  };

  let bridge = null;

  function esc(str = '') {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function haptic(ms = 12) {
    try {
      if (navigator.vibrate) navigator.vibrate(ms);
    } catch {}
  }

  function haversineKm(lat1, lng1, lat2, lng2) {
    const a1 = Number(lat1);
    const o1 = Number(lng1);
    const a2 = Number(lat2);
    const o2 = Number(lng2);
    if (![a1, o1, a2, o2].every(Number.isFinite)) return Infinity;
    const R = 6371;
    const dLat = ((a2 - a1) * Math.PI) / 180;
    const dLng = ((o2 - o1) * Math.PI) / 180;
    const sinLat = Math.sin(dLat / 2);
    const sinLng = Math.sin(dLng / 2);
    const a = sinLat * sinLat + Math.cos((a1 * Math.PI) / 180) * Math.cos((a2 * Math.PI) / 180) * sinLng * sinLng;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function computeBearingDeg(lat1, lng1, lat2, lng2) {
    const p1 = (lat1 * Math.PI) / 180;
    const p2 = (lat2 * Math.PI) / 180;
    const dl = ((lng2 - lng1) * Math.PI) / 180;
    const y = Math.sin(dl) * Math.cos(p2);
    const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  }

  function bearingToZh(deg) {
    const dirs = ['正北', '東北', '正東', '東南', '正南', '西南', '正西', '西北'];
    return dirs[Math.round(deg / 45) % 8];
  }

  function formatDistanceBadge(km) {
    if (!Number.isFinite(km)) return null;
    if (km < 1) {
      const m = Math.max(5, Math.round(km * 1000));
      const walkMin = Math.max(1, Math.round(m / 75));
      return {
        shortText: `${m}m · 步${walkMin}分`,
        fullText: `距您 ${m} 公尺（步行約 ${walkMin} 分鐘）`,
        isClose: m <= 120
      };
    }
    if (km < 50) {
      return {
        shortText: `${km.toFixed(1)}km`,
        fullText: `距您 ${km.toFixed(1)} 公里`,
        isClose: false
      };
    }
    return {
      shortText: `${Math.round(km)}km`,
      fullText: `距您約 ${Math.round(km).toLocaleString('zh-TW')} 公里（尚未抵達當地）`,
      isClose: false
    };
  }

  function getLiveDistanceForSpot(spot) {
    if (!gpsState.active || !Number.isFinite(gpsState.lat) || !Number.isFinite(gpsState.lng)) return null;
    if (!Number.isFinite(Number(spot?.lat)) || !Number.isFinite(Number(spot?.lng))) return null;
    const km = haversineKm(gpsState.lat, gpsState.lng, Number(spot.lat), Number(spot.lng));
    return formatDistanceBadge(km);
  }

  // =========================================================================
  // Confetti Celebration Canvas (Triggered on Spot Check-in & Arrival!)
  // =========================================================================
  function launchConfetti() {
    const canvas = document.getElementById('confettiCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const colors = ['#c59b4e', '#edd6a3', '#c94a3d', '#1b7a5e', '#3b82f6', '#ffffff'];
    const particles = Array.from({ length: 75 }, () => ({
      x: canvas.width / 2 + (Math.random() - 0.5) * 140,
      y: canvas.height * 0.38,
      vx: (Math.random() - 0.5) * 11,
      vy: -5 - Math.random() * 9,
      size: 5 + Math.random() * 6,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.25,
      color: colors[Math.floor(Math.random() * colors.length)],
      life: 1
    }));

    let frames = 0;
    function step() {
      frames += 1;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let alive = 0;
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.32;
        p.rot += p.vrot;
        p.life -= 0.015;
        if (p.life > 0 && p.y < canvas.height + 20) {
          alive += 1;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.life);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
          ctx.restore();
        }
      }
      if (alive > 0 && frames < 110) requestAnimationFrame(step);
      else ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    haptic(25);
    requestAnimationFrame(step);
  }

  // =========================================================================
  // Dynamic Ambient Sky & Golden Hour Countdown
  // =========================================================================
  function applyAmbientSkyTheme(nowInfo, activeDay) {
    const hero = document.getElementById('activeDayHeroCard');
    if (!hero || !nowInfo) return;
    hero.classList.remove('sky-dawn', 'sky-day', 'sky-sunset', 'sky-night');
    const h = nowInfo.hour;
    if (h >= 5 && h < 9) hero.classList.add('sky-dawn');
    else if (h >= 9 && h < 15) hero.classList.add('sky-day');
    else if (h >= 15 && h < 18) hero.classList.add('sky-sunset');
    else hero.classList.add('sky-night');

    // Append golden-hour countdown inside weather pill if within 2 hours of winter sunset
    const weatherPill = document.getElementById('activeDayWeatherPill');
    if (weatherPill && activeDay) {
      const profile = window.GUIDE_DATA?.cityProfiles?.[activeDay.city];
      if (profile?.sunset) {
        const [sh, sm] = profile.sunset.split(':').map(Number);
        const sunsetMin = sh * 60 + sm;
        const diff = sunsetMin - nowInfo.minutesOfDay;
        if (diff > 0 && diff <= 120) {
          const existing = weatherPill.querySelector('[data-golden-alert]');
          if (!existing) {
            const div = document.createElement('div');
            div.dataset.goldenAlert = '1';
            div.className = 'text-[9.5px] font-black text-amber-200 mt-0.5 animate-pulse';
            div.textContent = `📸 距藍調日落 ${diff} 分`;
            weatherPill.appendChild(div);
          }
        }
      }
    }
  }

  // =========================================================================
  // Live GPS Watch + Proximity Detection + Compass
  // =========================================================================
  function updateGpsUiAndProximity() {
    const strip = document.getElementById('gpsLiveStrip');
    const btnLabel = document.getElementById('gpsBtnLabel');
    const titleEl = document.getElementById('gpsNearestTitle');
    const metaEl = document.getElementById('gpsNearestMeta');
    const arrowEl = document.getElementById('gpsCompassArrow');
    const arrivalBox = document.getElementById('gpsArrivalAlert');
    const arrivalText = document.getElementById('gpsArrivalText');

    if (btnLabel) btnLabel.textContent = gpsState.active ? '追蹤中' : 'GPS';
    if (!strip) return;
    strip.classList.toggle('hidden', !gpsState.active);
    if (!gpsState.active || !bridge) return;

    if (!Number.isFinite(gpsState.lat) || !Number.isFinite(gpsState.lng)) {
      if (titleEl) titleEl.textContent = '📡 正在連線衛星取得您的 GPS 位置...';
      return;
    }

    const state = bridge.getState();
    const activeDay = state.days.find((d) => d.id === state.ui.activeDayId) || state.days[0];
    const pool =
      activeDay && activeDay.spots.length > 0
        ? activeDay.spots
        : (state.items || []).filter((i) => Number.isFinite(Number(i.lat)) && Number.isFinite(Number(i.lng)));

    let bestSpot = null;
    let bestKm = Infinity;
    for (const s of pool) {
      const km = haversineKm(gpsState.lat, gpsState.lng, Number(s.lat), Number(s.lng));
      if (km < bestKm) {
        bestKm = km;
        bestSpot = s;
      }
    }

    gpsState.nearestSpot = bestSpot;
    gpsState.nearestDistKm = bestKm;

    if (bestSpot && Number.isFinite(bestKm)) {
      const distInfo = formatDistanceBadge(bestKm);
      const bearing = computeBearingDeg(gpsState.lat, gpsState.lng, Number(bestSpot.lat), Number(bestSpot.lng));
      const relAngle = gpsState.heading !== null ? (bearing - gpsState.heading + 360) % 360 : bearing;

      if (arrowEl) {
        arrowEl.textContent = '➤';
        arrowEl.style.transform = `rotate(${Math.round(relAngle - 90)}deg)`;
      }

      if (titleEl) {
        titleEl.textContent = `${gpsState.simulated ? '✨ [模擬定位] ' : '📡 '}最近景點：${bestSpot.title}`;
      }
      if (metaEl) {
        metaEl.textContent = `${distInfo.fullText} · 方位：${bearingToZh(bearing)}（${Math.round(bearing)}°）`;
      }

      // Proximity Arrival Detection (< 120 meters!)
      if (bestKm <= 0.12) {
        gpsState.arrivedSpotId = bestSpot.id;
        arrivalBox?.classList.remove('hidden');
        if (arrivalText) {
          arrivalText.textContent = `🎯 您已抵達「${bestSpot.title}」（距離僅 ${Math.round(bestKm * 1000)}m）！`;
        }
        const checkinBtn = document.getElementById('btnArrivalCheckin');
        if (checkinBtn) {
          checkinBtn.textContent = bestSpot.visited ? '↩ 取消打卡' : '✅ 打卡';
        }
        if (!gpsState.celebratedSpotIds.has(bestSpot.id)) {
          gpsState.celebratedSpotIds.add(bestSpot.id);
          window.playJpTravelNotifyChime?.('announcement');
          bridge.showToast(`🎯 已抵達「${bestSpot.title}」附近！可查看攻略或打卡`);
        }
      } else {
        gpsState.arrivedSpotId = null;
        arrivalBox?.classList.add('hidden');
      }
    } else if (titleEl) {
      titleEl.textContent = `📡 GPS 已鎖定 (${gpsState.lat.toFixed(4)}, ${gpsState.lng.toFixed(4)})`;
    }

    bridge.onGpsUpdated();
  }

  function startGpsRadar() {
    if (!navigator.geolocation) {
      bridge?.showToast('此瀏覽器不支援 GPS 定位，已啟用模擬定位供體驗', true);
      teleportDemoNearSpot();
      return;
    }

    gpsState.active = true;
    gpsState.simulated = false;
    updateGpsUiAndProximity();

    if (gpsState.watchId !== null) {
      navigator.geolocation.clearWatch(gpsState.watchId);
    }

    gpsState.watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (gpsState.simulated) return;
        gpsState.lat = pos.coords.latitude;
        gpsState.lng = pos.coords.longitude;
        gpsState.accuracy = pos.coords.accuracy;
        if (Number.isFinite(pos.coords.heading)) gpsState.heading = pos.coords.heading;
        updateGpsUiAndProximity();
      },
      (err) => {
        bridge?.showToast(`無法取得 GPS（${err.message}），可點「✨ 模擬人在日本」先體驗！`, true);
        const metaEl = document.getElementById('gpsNearestMeta');
        if (metaEl) metaEl.textContent = '無法存取定位權限，可點右側「✨ 模擬人在日本」體驗即時距離與到站雷達！';
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 12000 }
    );

    // Optional compass heading listener
    if (window.DeviceOrientationEvent && !window._compassBound) {
      window._compassBound = true;
      window.addEventListener('deviceorientation', (ev) => {
        if (!gpsState.active) return;
        const h = ev.webkitCompassHeading ?? (ev.alpha !== null ? 360 - ev.alpha : null);
        if (Number.isFinite(h)) {
          gpsState.heading = h;
          if (gpsState.nearestSpot && Number.isFinite(gpsState.lat)) {
            const bearing = computeBearingDeg(gpsState.lat, gpsState.lng, Number(gpsState.nearestSpot.lat), Number(gpsState.nearestSpot.lng));
            const arrowEl = document.getElementById('gpsCompassArrow');
            if (arrowEl) arrowEl.style.transform = `rotate(${Math.round(((bearing - h + 360) % 360) - 90)}deg)`;
          }
        }
      });
    }
  }

  function stopGpsRadar() {
    if (gpsState.watchId !== null) {
      navigator.geolocation.clearWatch(gpsState.watchId);
      gpsState.watchId = null;
    }
    gpsState.active = false;
    gpsState.simulated = false;
    gpsState.lat = null;
    gpsState.lng = null;
    updateGpsUiAndProximity();
    bridge?.onGpsUpdated();
    bridge?.showToast('已關閉即時 GPS 雷達');
  }

  function teleportDemoNearSpot() {
    if (!bridge) return;
    const state = bridge.getState();
    const activeDay = state.days.find((d) => d.id === state.ui.activeDayId) || state.days[0];
    const target = activeDay?.spots?.[0] || state.items.find((i) => Number.isFinite(Number(i.lat)));
    if (!target) return;

    gpsState.active = true;
    gpsState.simulated = true;
    // Place user ~65 meters away from the target spot so arrival radar + distances trigger!
    gpsState.lat = Number(target.lat) - 0.00045;
    gpsState.lng = Number(target.lng) - 0.00035;
    gpsState.accuracy = 15;
    updateGpsUiAndProximity();
    bridge.showToast(`✨ 已模擬定位在「${target.title}」旁約 65 公尺處！`);
  }

  // =========================================================================
  // Swipe Left / Right Gesture to Switch Days Smoothly on Mobile!
  // =========================================================================
  function bindDaySwipeGesture() {
    const zone = document.getElementById('plannerTimelineColumn');
    if (!zone) return;
    let startX = 0;
    let startY = 0;
    let tracking = false;

    zone.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length !== 1 || e.target.closest('input, button, a, select')) return;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        tracking = true;
      },
      { passive: true }
    );

    zone.addEventListener(
      'touchend',
      (e) => {
        if (!tracking || !bridge) return;
        tracking = false;
        const endX = e.changedTouches[0].clientX;
        const endY = e.changedTouches[0].clientY;
        const dx = endX - startX;
        const dy = endY - startY;
        if (Math.abs(dx) > 68 && Math.abs(dx) > Math.abs(dy) * 1.65) {
          const state = bridge.getState();
          const idx = state.days.findIndex((d) => d.id === state.ui.activeDayId);
          if (idx < 0) return;
          const nextIdx = dx < 0 ? idx + 1 : idx - 1;
          if (nextIdx >= 0 && nextIdx < state.days.length) {
            haptic(10);
            bridge.selectDayWithAnimation(state.days[nextIdx].id, dx < 0 ? 'next' : 'prev');
          }
        }
      },
      { passive: true }
    );
  }

  // =========================================================================
  // AI Camera Vision (Compress Photo on Canvas -> /api/concierge/vision)
  // =========================================================================
  function compressImageToBase64(file, maxDim = 1024) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('讀取照片失敗'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('圖片格式不支援'));
        img.onload = () => {
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  }

  async function handleVisionFileSelected(file) {
    if (!file || !bridge) return;
    const previewWrap = document.getElementById('visionPreviewWrap');
    const previewImg = document.getElementById('visionPreviewImg');
    const resultBox = document.getElementById('visionResultBox');

    try {
      const dataUrl = await compressImageToBase64(file, 1024);
      if (previewImg) previewImg.src = dataUrl;
      previewWrap?.classList.remove('hidden');
      if (resultBox) {
        resultBox.classList.remove('hidden');
        resultBox.innerHTML = `<div class="flex items-center gap-2 text-[#a87e34] font-bold"><span>✨</span><span>Gemini AI 正在辨識日文菜單／標示並整理必點推薦...</span></div>`;
      }

      const state = bridge.getState();
      const res = await fetch('/api/concierge/vision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType: 'image/jpeg',
          mode: gpsState.visionMode,
          question: document.getElementById('visionExtraQuestion')?.value.trim() || '',
          activeDayId: state.ui.activeDayId
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || '辨識失敗');

      const formatted = esc(data.reply)
        .replace(/\*\*(.+?)\*\*/g, '<strong class="font-extrabold text-[#141c2b]">$1</strong>')
        .replace(/\n/g, '<br/>');

      resultBox.innerHTML = `
        <div class="flex items-center justify-between text-[10px] font-black text-[#a87e34]">
          <span>📷 GEMINI 視覺導遊解析完成</span>
          <span class="text-slate-400 font-normal">${esc(data.modelUsed || '')}</span>
        </div>
        <div class="text-[#141c2b]">${formatted}</div>
        ${
          data.japaneseOrderPhrase
            ? `<div class="p-3 rounded-xl bg-[#fbf4e4] border border-[#c59b4e]/50 space-y-2">
                <div class="text-[10px] font-black text-[#8a621c]">🗣️ 可直接指給店員看或朗讀</div>
                <div class="text-sm font-black text-[#162238]">${esc(data.japaneseOrderPhrase)}</div>
                <button type="button" data-speak-jp="${esc(data.japaneseOrderPhrase)}" class="btn-gold px-3.5 py-2 rounded-xl text-xs">🔊 唸出日文給店員聽</button>
              </div>`
            : ''
        }
      `;
      haptic(18);
    } catch (err) {
      if (resultBox) {
        resultBox.classList.remove('hidden');
        resultBox.innerHTML = `<div class="text-red-600 font-bold">⚠️ ${esc(err.message)}</div>`;
      }
    }
  }

  // =========================================================================
  // Japanese Eki-Stamp Passport (雪國集章護照)
  // =========================================================================
  function renderStampPassport() {
    const panel = document.getElementById('stampPassportPanel');
    if (!panel || !bridge) return;
    const state = bridge.getState();
    const allSpots = state.days.flatMap((d) => d.spots || []);
    const visitedSpots = allSpots.filter((s) => s.visited);
    const total = allSpots.length;
    const pct = total > 0 ? Math.round((visitedSpots.length / total) * 100) : 0;

    const cities = [
      { city: '東京', kanji: '東', sub: '東京・大宮' },
      { city: '越後湯澤', kanji: '雪', sub: '越後湯澤' },
      { city: '札幌', kanji: '札', sub: '札幌・小樽' },
      { city: '函館', kanji: '函', sub: '函館港灣' },
      { city: '青森', kanji: '青', sub: '青森海灣' }
    ];

    const stampsHtml = cities
      .map((c) => {
        const citySpots = allSpots.filter((s) => s.city === c.city);
        const cityVisited = citySpots.filter((s) => s.visited).length;
        const stamped = cityVisited > 0;
        return `
          <div class="flex flex-col items-center gap-1.5 p-3 rounded-2xl bg-[#fbfaf6] border border-slate-200/80">
            <div class="eki-stamp ${stamped ? 'stamped' : 'opacity-40 text-slate-400'} w-16 h-16 flex flex-col items-center justify-center">
              <span class="font-serif-editorial text-2xl font-black leading-none">${c.kanji}</span>
              <span class="text-[8px] font-black mt-0.5">${stamped ? '制覇' : '未集'}</span>
            </div>
            <div class="text-xs font-black text-[#162238]">${esc(c.city)}</div>
            <div class="text-[10px] font-bold ${stamped ? 'text-[#c94a3d]' : 'text-slate-400'}">${cityVisited} / ${citySpots.length} 站</div>
          </div>
        `;
      })
      .join('');

    panel.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <span class="text-[10px] font-black tracking-widest uppercase text-[#a87e34]">EKI-STAMP PASSPORT</span>
          <h3 class="text-base sm:text-lg font-black font-serif-editorial text-[#162238]">🏆 2026 冬日日本・雪國駅スタンプ集章護照</h3>
          <p class="text-xs text-slate-500 mt-0.5">在時間軸幫景點按「打卡」就會蓋下專屬日本車站紅章並放煙火慶祝！</p>
        </div>
        <div class="text-right">
          <div class="text-xl font-black text-[#c94a3d]">${visitedSpots.length} / ${total}</div>
          <div class="text-[10px] font-bold text-slate-500">完成度 ${pct}%</div>
        </div>
      </div>

      <div class="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
        <div class="h-full bg-gradient-to-r from-[#c59b4e] via-[#c94a3d] to-[#1b7a5e] transition-all duration-500" style="width:${pct}%"></div>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-5 gap-2.5">${stampsHtml}</div>
    `;
  }

  // =========================================================================
  // Spotlight Quick-Action Hub Helpers
  // =========================================================================
  function openBackToTonightHotelTaxiCard() {
    if (!bridge) return;
    const state = bridge.getState();
    const activeDay = state.days.find((d) => d.id === state.ui.activeDayId) || state.days[0];
    if (activeDay?.noHotel) {
      bridge.showToast(`D${activeDay.dayNum}（${activeDay.shortDate}）已標記為無住宿（例如返程日）`, true);
      return;
    }
    const hotels = state.tripMeta?.hotels || [];
    const matchedHotel =
      hotels.find((h) => activeDay?.date && h.checkInDate && h.checkOutDate && activeDay.date >= h.checkInDate && activeDay.date < h.checkOutDate) ||
      hotels.find((h) => !h.checkInDate && !h.checkOutDate && activeDay && ((h.city || '').includes(activeDay.city) || activeDay.city.includes(h.city || ''))) ||
      null;

    if (!matchedHotel) {
      bridge.showToast('請先在「導遊 → 票券／飯店」填入您的住宿飯店資訊', true);
      return;
    }

    document.getElementById('spotlightSheet')?.classList.add('hidden');
    bridge.openTaxiCard({
      badge: `🚕 載我回今晚飯店（${matchedHotel.city}）`,
      jpPrompt: '運転手さん、こちらのホテルまでお願いします。',
      mainText: matchedHotel.name,
      subText: matchedHotel.address,
      speakText: `運転手さん、${matchedHotel.name}までお願いします。`,
      copyTarget: matchedHotel.address
    });
  }

  function openNearbyGoogleSearch(japaneseQuery) {
    if (!bridge) return;
    const state = bridge.getState();
    const activeDay = state.days.find((d) => d.id === state.ui.activeDayId) || state.days[0];
    let url = '';
    if (gpsState.active && Number.isFinite(gpsState.lat) && Number.isFinite(gpsState.lng)) {
      url = `https://www.google.com/maps/search/${encodeURIComponent(japaneseQuery)}/@${gpsState.lat},${gpsState.lng},16z`;
    } else if (activeDay && Number.isFinite(Number(activeDay.lat))) {
      url = `https://www.google.com/maps/search/${encodeURIComponent(`${activeDay.city} ${japaneseQuery}`)}/@${activeDay.lat},${activeDay.lng},15z`;
    } else {
      url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(japaneseQuery)}`;
    }
    window.open(url, '_blank', 'noopener');
  }

  function bindCopilotEvents() {
    // Spotlight Hub Open/Close
    const closeSpot = () => document.getElementById('spotlightSheet')?.classList.add('hidden');
    document.getElementById('btnOpenSpotlight')?.addEventListener('click', () => {
      haptic(10);
      document.getElementById('spotlightSheet')?.classList.remove('hidden');
    });
    document.getElementById('btnCloseSpotlight')?.addEventListener('click', closeSpot);
    document.getElementById('spotlightSheet')?.addEventListener('click', (e) => {
      if (e.target.id === 'spotlightSheet') closeSpot();
    });

    // Spotlight Core Actions
    document.getElementById('btnSpotBackToHotel')?.addEventListener('click', openBackToTonightHotelTaxiCard);
    document.getElementById('btnSpotOpenVision')?.addEventListener('click', () => {
      closeSpot();
      bridge?.switchTab('guide');
      bridge?.switchGuidePanel('vision');
    });
    document.getElementById('btnSpotGpsToggle')?.addEventListener('click', () => {
      closeSpot();
      bridge?.switchTab('planner');
      if (gpsState.active) stopGpsRadar();
      else startGpsRadar();
    });
    document.getElementById('btnSpotNearestSpot')?.addEventListener('click', () => {
      closeSpot();
      bridge?.switchTab('planner');
      if (!gpsState.active) startGpsRadar();
      if (gpsState.nearestSpot) {
        bridge?.openSpotDetail(gpsState.nearestSpot.id);
      } else {
        bridge?.showToast('📡 已啟動 GPS 雷達，定位完成後會立刻標出最近景點！');
      }
    });

    // Nearby 500m Quick Buttons
    document.querySelectorAll('[data-nearby-q]').forEach((btn) => {
      btn.addEventListener('click', () => openNearbyGoogleSearch(btn.dataset.nearbyQ));
    });

    // GPS Radar Controls inside Live Banner
    document.getElementById('btnToggleGpsRadar')?.addEventListener('click', () => {
      haptic(12);
      if (gpsState.active) stopGpsRadar();
      else startGpsRadar();
    });
    document.getElementById('btnGpsStop')?.addEventListener('click', stopGpsRadar);
    document.getElementById('btnGpsTeleportDemo')?.addEventListener('click', teleportDemoNearSpot);
    document.getElementById('btnArrivalCheckin')?.addEventListener('click', () => {
      if (gpsState.arrivedSpotId) {
        bridge?.toggleVisited(gpsState.arrivedSpotId);
      }
    });
    document.getElementById('btnArrivalOpenGuide')?.addEventListener('click', () => {
      if (gpsState.arrivedSpotId) {
        bridge?.openSpotDetail(gpsState.arrivedSpotId);
      }
    });

    // AI Camera Vision Controls
    document.getElementById('visionModeGroup')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-vision-mode]');
      if (!btn) return;
      gpsState.visionMode = btn.dataset.visionMode;
      document.querySelectorAll('.vision-mode-btn').forEach((b) => {
        const active = b === btn;
        b.className = active
          ? 'vision-mode-btn py-2.5 px-2 rounded-xl text-xs font-extrabold bg-[#162238] text-[#edd6a3]'
          : 'vision-mode-btn py-2.5 px-2 rounded-xl text-xs font-extrabold bg-[#f4f3ee] text-slate-700';
      });
    });
    document.getElementById('btnVisionTakePhoto')?.addEventListener('click', () => {
      document.getElementById('visionCameraInput')?.click();
    });
    document.getElementById('btnVisionPickAlbum')?.addEventListener('click', () => {
      document.getElementById('visionAlbumInput')?.click();
    });
    document.getElementById('visionCameraInput')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (f) handleVisionFileSelected(f);
      e.target.value = '';
    });
    document.getElementById('visionAlbumInput')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (f) handleVisionFileSelected(f);
      e.target.value = '';
    });
  }

  window.TravelCopilot = {
    init(appBridge) {
      bridge = appBridge;
      bindCopilotEvents();
      bindDaySwipeGesture();
    },
    getGpsState: () => gpsState,
    getLiveDistanceForSpot,
    updateGpsUiAndProximity,
    applyAmbientSkyTheme,
    renderStampPassport,
    launchConfetti,
    haptic
  };
})();
