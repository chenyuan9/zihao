(function () {
  'use strict';

  var STORAGE_KEY = 'magisk_seasonal_effect';
  var LEGACY_STORAGE_KEY = 'magisk_seasonal_snow';
  var VALID_SEASONS = { spring: true, summer: true, autumn: true, winter: true };

  var SEASON_META = {
    spring: {
      onLabel: '关闭春季飘樱特效',
      offLabel: '开启春季飘樱特效',
      onTitle: '关闭春樱飘落',
      offTitle: '开启春樱飘落',
      icon:
        '<svg class="seasonal-toggle__icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M12 12 C10.4 9.2 10.6 5.2 12 3.2 C13.4 5.2 13.6 9.2 12 12 Z"></path>' +
        '<path d="M12 12 C14.4 10 18.2 9.4 20.4 10.2 C18.8 12.1 15.2 13 12 12 Z"></path>' +
        '<path d="M12 12 C14.5 13.7 16.5 17 16.4 19.4 C14.1 18.4 12.1 15.2 12 12 Z"></path>' +
        '<path d="M12 12 C11.9 15.2 9.9 18.4 7.6 19.4 C7.5 17 9.5 13.7 12 12 Z"></path>' +
        '<path d="M12 12 C8.8 13 5.2 12.1 3.6 10.2 C5.8 9.4 9.6 10 12 12 Z"></path>' +
        '<circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"></circle>' +
        '</svg>'
    },
    summer: {
      onLabel: '关闭夏季流萤特效',
      offLabel: '开启夏季流萤特效',
      onTitle: '关闭夏夜流萤',
      offTitle: '开启夏夜流萤',
      icon:
        '<svg class="seasonal-toggle__icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M12 3.2 L13.8 8.8 L19.4 10.6 L13.8 12.4 L12 18 L10.2 12.4 L4.6 10.6 L10.2 8.8 Z"></path>' +
        '<circle cx="17.8" cy="17.6" r="1.25" fill="currentColor" stroke="none"></circle>' +
        '<circle cx="6.2" cy="17.2" r="0.9" fill="currentColor" stroke="none"></circle>' +
        '</svg>'
    },
    autumn: {
      onLabel: '关闭秋季落叶特效',
      offLabel: '开启秋季落叶特效',
      onTitle: '关闭秋叶飘落',
      offTitle: '开启秋叶飘落',
      icon:
        '<svg class="seasonal-toggle__icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M12 16.2 C7.2 15.6 4.2 12.2 4.6 7.8 C7.4 7.6 10.2 8.6 11.4 10.8 C11.7 8.4 12.3 8.4 12.6 10.8 C13.8 8.6 16.6 7.6 19.4 7.8 C19.8 12.2 16.8 15.6 12 16.2 Z"></path>' +
        '<path d="M12 16.2 L12 20.8"></path>' +
        '<path d="M12 16.2 L8.8 11.8"></path>' +
        '<path d="M12 16.2 L15.2 11.8"></path>' +
        '</svg>'
    },
    winter: {
      onLabel: '关闭冬季飘雪特效',
      offLabel: '开启冬季飘雪特效',
      onTitle: '关闭冬季飘雪',
      offTitle: '开启冬季飘雪',
      icon:
        '<svg class="seasonal-toggle__icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<line x1="12" y1="2.5" x2="12" y2="21.5"></line>' +
        '<line x1="4.2" y1="7" x2="19.8" y2="17"></line>' +
        '<line x1="19.8" y1="7" x2="4.2" y2="17"></line>' +
        '<polyline points="9.5 4.8 12 7 14.5 4.8"></polyline>' +
        '<polyline points="9.5 19.2 12 17 14.5 19.2"></polyline>' +
        '<polyline points="5.6 10.4 8.2 9.4 7.6 6.7"></polyline>' +
        '<polyline points="18.4 13.6 15.8 14.6 16.4 17.3"></polyline>' +
        '<polyline points="16.4 6.7 15.8 9.4 18.4 10.4"></polyline>' +
        '<polyline points="7.6 17.3 8.2 14.6 5.6 13.6"></polyline>' +
        '</svg>'
    }
  };

  function getScriptMode() {
    var el = document.querySelector('script[data-seasonal-mode]');
    return el ? (el.getAttribute('data-seasonal-mode') || 'auto').toLowerCase().trim() : 'auto';
  }

  function getQuerySeason() {
    try {
      var params = new URLSearchParams(window.location.search);
      var s = (params.get('season') || '').toLowerCase().trim();
      return VALID_SEASONS[s] ? s : null;
    } catch (e) {
      return null;
    }
  }

  function getSeasonByMonth(now) {
    var m = now.getMonth() + 1;
    if (m >= 3 && m <= 5) return 'spring';
    if (m >= 6 && m <= 8) return 'summer';
    if (m >= 9 && m <= 11) return 'autumn';
    return 'winter';
  }

  function resolveSeason(mode, querySeason) {
    if (mode === 'off') return null;
    if (querySeason) return querySeason;
    if (VALID_SEASONS[mode]) return mode;
    return getSeasonByMonth(new Date());
  }

  function getPref() {
    try {
      var val = window.localStorage.getItem(STORAGE_KEY);
      if (val === 'on' || val === 'off') return val;
      var legacy = window.localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacy === 'on' || legacy === 'off') return legacy;
      return null;
    } catch (e) {
      return null;
    }
  }

  function setPref(val) {
    try {
      window.localStorage.setItem(STORAGE_KEY, val);
    } catch (e) {}
  }

  function isDarkTheme() {
    return document.documentElement.classList.contains('theme--dark');
  }

  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function initSeasonalEffects() {
    var mode = getScriptMode();
    var querySeason = getQuerySeason();
    var season = resolveSeason(mode, querySeason);
    if (!season) return;

    var meta = SEASON_META[season];
    var pref = getPref();
    var active = querySeason
      ? true
      : pref === 'on'
        ? true
        : pref === 'off'
          ? false
          : !prefersReducedMotion();

    var canvas = null;
    var ctx = null;
    var rafId = null;
    var width = 0;
    var height = 0;
    var dpr = 1;
    var particles = [];
    var surfaces = [];
    var targetCache = new WeakMap();
    var lastTime = 0;
    var surfacesDirty = true;
    var resizeObserver = null;

    function markSurfacesDirty() {
      surfacesDirty = true;
    }

    function teardownResizeObserver() {
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
    }

    function setupResizeObserver() {
      teardownResizeObserver();
      if (typeof window.ResizeObserver !== 'function') return;
      if (season === 'summer') return;
      resizeObserver = new window.ResizeObserver(markSurfacesDirty);
      var mainEl = document.querySelector('main.wrapper__main');
      if (mainEl) resizeObserver.observe(mainEl);
      var playerEl = document.getElementById('mplayer');
      if (playerEl) resizeObserver.observe(playerEl);
    }

    /* Minimalist frosted toggle button at bottom-right */
    var toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'seasonal-toggle';
    toggleBtn.setAttribute('data-season', season);
    toggleBtn.innerHTML = meta.icon;

    function updateToggleUI() {
      toggleBtn.classList.toggle('is-active', active);
      toggleBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
      toggleBtn.setAttribute('aria-label', active ? meta.onLabel : meta.offLabel);
      toggleBtn.title = active ? meta.onTitle : meta.offTitle;

      document.body.classList.toggle('is-seasonal-' + season, active);
      if (season === 'winter') {
        document.body.classList.toggle('is-seasonal-snow', active);
      }
    }

    /* ==================== Surface Tracking ==================== */
    function buildInitialDrift(bins, maxBase, cornerBins) {
      var arr = new Float32Array(bins);
      var p1 = Math.random() * Math.PI * 2;
      var p2 = Math.random() * Math.PI * 2;
      for (var i = 0; i < bins; i += 1) {
        var t = bins > 1 ? i / (bins - 1) : 0.5;
        var wave =
          0.56 +
          0.26 * Math.sin(t * Math.PI * 5.2 + p1) +
          0.18 * Math.sin(t * Math.PI * 11.4 + p2);
        var h = Math.max(0.8, maxBase * wave);
        var edge = 1;
        if (i < cornerBins) edge = i / cornerBins;
        else if (i > bins - 1 - cornerBins) edge = (bins - 1 - i) / cornerBins;
        edge = edge * edge * (3 - 2 * edge);
        arr[i] = h * edge;
      }
      return arr;
    }

    function getSurfaceState(el, kind, rect) {
      var state = targetCache.get(el);
      if (season === 'winter') {
        var box = rect || el.getBoundingClientRect();
        var binWidth = 4;
        var bins = Math.max(12, Math.round(box.width / binWidth));
        var cornerPx = kind === 'player' ? 16 : 12;
        var cornerBins = Math.max(2, Math.min(Math.floor(bins / 4), Math.round(cornerPx / binWidth)));
        var maxH = kind === 'player' ? 7.5 : 8.5;

        if (!state || Math.abs(state.bins - bins) > 3) {
          state = {
            bins: bins,
            binWidth: binWidth,
            cornerBins: cornerBins,
            maxH: maxH,
            heights: buildInitialDrift(bins, kind === 'player' ? 3.2 : 3.6, cornerBins)
          };
          targetCache.set(el, state);
        }
        return state;
      }

      if (!state) {
        state = {
          rested: [],
          maxRested: season === 'spring' ? (kind === 'player' ? 5 : 6) : (kind === 'player' ? 3 : 4)
        };
        targetCache.set(el, state);
      }
      return state;
    }

    function collectSurfaces() {
      surfaces = [];
      if (season === 'summer') {
        surfacesDirty = false;
        return;
      }
      var candidates = [];
      var player = document.getElementById('mplayer');
      if (player) candidates.push({ el: player, kind: 'player' });

      var thumbs = document.querySelectorAll('.post__thumbnail');
      for (var i = 0; i < thumbs.length && i < 3; i += 1) {
        candidates.push({ el: thumbs[i], kind: 'thumb' });
      }

      for (var j = 0; j < candidates.length; j += 1) {
        var item = candidates[j];
        var rect = item.el.getBoundingClientRect();
        if (rect.width < 60 || rect.height < 20) continue;
        if (rect.bottom < -20 || rect.top > height + 40) continue;
        surfaces.push({
          el: item.el,
          kind: item.kind,
          rect: rect,
          state: getSurfaceState(item.el, item.kind, rect)
        });
      }
      surfacesDirty = false;
    }

    /* ==================== Winter: Snow & Drifts ==================== */
    function createSnowflake(startTop) {
      var r = 1.05 + Math.random() * 1.75;
      return {
        x: Math.random() * (width || window.innerWidth),
        y: startTop ? -6 - Math.random() * 60 : Math.random() * (height || window.innerHeight),
        r: r,
        vy: 0.28 + (r / 2.8) * 0.52 + Math.random() * 0.16,
        vx: (Math.random() - 0.5) * 0.16,
        swayAmp: 0.14 + Math.random() * 0.28,
        swayFreq: 0.008 + Math.random() * 0.014,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.26 + Math.random() * 0.42
      };
    }

    function relaxDrift(state) {
      var h = state.heights;
      var n = h.length;
      var cb = state.cornerBins;
      for (var i = 1; i < n - 1; i += 1) {
        var diffL = h[i] - h[i - 1];
        if (diffL > 1.2) {
          var moveL = (diffL - 1.2) * 0.25;
          h[i] -= moveL;
          h[i - 1] += moveL;
        }
        var diffR = h[i] - h[i + 1];
        if (diffR > 1.2) {
          var moveR = (diffR - 1.2) * 0.25;
          h[i] -= moveR;
          h[i + 1] += moveR;
        }
      }
      for (var k = 0; k < cb; k += 1) {
        var factor = k / cb;
        var cap = state.maxH * (factor * factor * (3 - 2 * factor));
        if (h[k] > cap) h[k] = cap;
        if (h[n - 1 - k] > cap) h[n - 1 - k] = cap;
      }
    }

    function depositSnow(surface, x, radius) {
      var rect = surface.rect;
      var state = surface.state;
      var rel = (x - rect.left) / rect.width;
      if (rel <= 0.02 || rel >= 0.98) return;
      var idx = Math.floor(rel * (state.bins - 1));
      var add = 0.22 + radius * 0.1;
      for (var d = -2; d <= 2; d += 1) {
        var pos = idx + d;
        if (pos < 0 || pos >= state.bins) continue;
        var w = d === 0 ? 1 : Math.abs(d) === 1 ? 0.55 : 0.22;
        state.heights[pos] = Math.min(state.maxH, state.heights[pos] + add * w);
      }
      relaxDrift(state);
    }

    function drawDrift(surface, dark) {
      var rect = surface.rect;
      var state = surface.state;
      var h = state.heights;
      var n = h.length;
      if (n < 4) return;

      var inset = surface.kind === 'player' ? 8 : 4;
      var left = rect.left + inset;
      var span = Math.max(20, rect.width - inset * 2);
      var baseY = rect.top + 0.5;
      var step = span / (n - 1);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(left, baseY);

      var prevX = left;
      var prevY = baseY - h[0];
      ctx.lineTo(prevX, prevY);

      for (var i = 1; i < n; i += 1) {
        var cx = left + i * step;
        var cy = baseY - h[i];
        var midX = (prevX + cx) * 0.5;
        var midY = (prevY + cy) * 0.5;
        ctx.quadraticCurveTo(prevX, prevY, midX, midY);
        prevX = cx;
        prevY = cy;
      }
      ctx.lineTo(left + span, baseY - h[n - 1]);
      ctx.lineTo(left + span, baseY);
      ctx.closePath();

      var grad = ctx.createLinearGradient(0, baseY - state.maxH, 0, baseY + 1);
      if (dark) {
        grad.addColorStop(0, 'rgba(218, 234, 246, 0.34)');
        grad.addColorStop(1, 'rgba(182, 206, 224, 0.14)');
      } else {
        grad.addColorStop(0, 'rgba(212, 230, 245, 0.82)');
        grad.addColorStop(1, 'rgba(235, 244, 250, 0.42)');
      }
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      prevX = left;
      prevY = baseY - h[0];
      ctx.moveTo(prevX, prevY);
      for (var j = 1; j < n; j += 1) {
        var sx = left + j * step;
        var sy = baseY - h[j];
        var mx = (prevX + sx) * 0.5;
        var my = (prevY + sy) * 0.5;
        ctx.quadraticCurveTo(prevX, prevY, mx, my);
        prevX = sx;
        prevY = sy;
      }
      ctx.lineTo(left + span, baseY - h[n - 1]);
      ctx.strokeStyle = dark ? 'rgba(196, 220, 238, 0.48)' : 'rgba(128, 166, 198, 0.52)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    function updateAndDrawWinter(dt, dark) {
      for (var s = 0; s < surfaces.length; s += 1) {
        drawDrift(surfaces[s], dark);
      }

      for (var i = 0; i < particles.length; i += 1) {
        var f = particles[i];
        f.phase += f.swayFreq * dt;
        f.x += (f.vx + Math.sin(f.phase) * f.swayAmp) * dt;
        f.y += f.vy * dt;

        var landed = false;
        for (var k = 0; k < surfaces.length; k += 1) {
          var surf = surfaces[k];
          var r = surf.rect;
          if (f.x >= r.left + 8 && f.x <= r.right - 8 && f.y >= r.top - 4 && f.y <= r.top + 3) {
            depositSnow(surf, f.x, f.r);
            landed = true;
            break;
          }
        }

        if (landed || f.y > height + 8) {
          particles[i] = createSnowflake(true);
          continue;
        }
        if (f.x < -8) f.x = width + 6;
        else if (f.x > width + 8) f.x = -6;

        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        if (dark) {
          ctx.fillStyle = 'rgba(220, 236, 248, ' + f.alpha.toFixed(2) + ')';
        } else {
          ctx.fillStyle = 'rgba(124, 162, 194, ' + (f.alpha * 0.85).toFixed(2) + ')';
        }
        ctx.fill();
      }
    }

    /* ==================== Spring: Sakura Petals ==================== */
    var SAKURA_LIGHT = [
      [232, 166, 184],
      [240, 188, 202],
      [219, 146, 168]
    ];
    var SAKURA_DARK = [
      [246, 198, 212],
      [238, 178, 196],
      [252, 222, 232]
    ];

    function createPetal(startTop) {
      var size = 4.2 + Math.random() * 3.4;
      var w = width || window.innerWidth;
      var h = height || window.innerHeight;
      return {
        x: startTop ? Math.random() * (w + 140) - 100 : Math.random() * w,
        y: startTop ? -12 - Math.random() * 80 : Math.random() * h,
        size: size,
        vy: 0.42 + (size / 7.6) * 0.44 + Math.random() * 0.18,
        vx: 0.22 + Math.random() * 0.34,
        swayAmp: 0.32 + Math.random() * 0.38,
        swayFreq: 0.011 + Math.random() * 0.014,
        phase: Math.random() * Math.PI * 2,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.026,
        flip: Math.random() * Math.PI * 2,
        flipSpeed: 0.018 + Math.random() * 0.022,
        colorIdx: Math.floor(Math.random() * 3),
        alpha: 0.42 + Math.random() * 0.32
      };
    }

    function drawSakuraPetal(x, y, size, rot, scaleY, colorIdx, alpha, dark) {
      var palette = dark ? SAKURA_DARK : SAKURA_LIGHT;
      var c = palette[colorIdx % palette.length];
      var s = size;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.scale(1, scaleY);

      ctx.beginPath();
      ctx.moveTo(0, s * 0.92);
      ctx.bezierCurveTo(-s * 0.78, s * 0.45, -s * 0.76, -s * 0.58, -s * 0.16, -s * 0.95);
      ctx.lineTo(0, -s * 0.62);
      ctx.lineTo(s * 0.16, -s * 0.95);
      ctx.bezierCurveTo(s * 0.76, -s * 0.58, s * 0.78, s * 0.45, 0, s * 0.92);
      ctx.closePath();

      ctx.fillStyle = 'rgba(' + c[0] + ', ' + c[1] + ', ' + c[2] + ', ' + alpha.toFixed(2) + ')';
      ctx.fill();

      ctx.strokeStyle = dark
        ? 'rgba(255, 232, 240, ' + (alpha * 0.42).toFixed(2) + ')'
        : 'rgba(196, 118, 142, ' + (alpha * 0.42).toFixed(2) + ')';
      ctx.lineWidth = 0.6;
      ctx.stroke();
      ctx.restore();
    }

    function settleOnSurface(surface, particle) {
      var rect = surface.rect;
      var state = surface.state;
      var rel = (particle.x - rect.left) / rect.width;
      if (rel < 0.06 || rel > 0.94) return false;
      if (state.rested.length >= state.maxRested) {
        state.rested.shift();
      }
      state.rested.push({
        relX: rel,
        offsetY: -1.5 - Math.random() * 1.8,
        size: particle.size * 0.92,
        rot: (Math.random() - 0.5) * 0.9 + (season === 'spring' ? Math.PI * 0.5 : 0),
        colorIdx: particle.colorIdx,
        shape: particle.shape || 0,
        alpha: Math.min(0.75, particle.alpha + 0.08),
        age: 0,
        ttl: 460 + Math.random() * 360
      });
      return true;
    }

    function updateAndDrawSpring(dt, dark) {
      /* 1. Draw gently settled petals along tracked card/player top rims */
      for (var s = 0; s < surfaces.length; s += 1) {
        var surf = surfaces[s];
        var rested = surf.state.rested;
        for (var j = rested.length - 1; j >= 0; j -= 1) {
          var rp = rested[j];
          rp.age += dt;
          if (rp.age >= rp.ttl) {
            rested.splice(j, 1);
            continue;
          }
          var fade = rp.age > rp.ttl - 90 ? (rp.ttl - rp.age) / 90 : 1;
          var rx = surf.rect.left + rp.relX * surf.rect.width;
          var ry = surf.rect.top + rp.offsetY;
          drawSakuraPetal(rx, ry, rp.size, rp.rot, 0.58, rp.colorIdx, rp.alpha * fade, dark);
        }
      }

      /* 2. Drifting petals */
      for (var i = 0; i < particles.length; i += 1) {
        var p = particles[i];
        p.phase += p.swayFreq * dt;
        p.rot += p.rotSpeed * dt;
        p.flip += p.flipSpeed * dt;
        p.x += (p.vx + Math.sin(p.phase) * p.swayAmp) * dt;
        p.y += p.vy * dt;

        var landed = false;
        if (Math.random() < 0.055) {
          for (var k = 0; k < surfaces.length; k += 1) {
            var sf = surfaces[k];
            var r = sf.rect;
            if (p.x >= r.left + 12 && p.x <= r.right - 12 && p.y >= r.top - 4 && p.y <= r.top + 3) {
              landed = settleOnSurface(sf, p);
              if (landed) break;
            }
          }
        }

        if (landed || p.y > height + 16 || p.x > width + 40) {
          particles[i] = createPetal(true);
          continue;
        }
        if (p.x < -40) p.x = width + 18;

        var scaleY = 0.36 + 0.64 * Math.abs(Math.cos(p.flip));
        drawSakuraPetal(p.x, p.y, p.size, p.rot, scaleY, p.colorIdx, p.alpha, dark);
      }
    }

    /* ==================== Summer: Fireflies ==================== */
    function createFirefly() {
      var w = width || window.innerWidth;
      var h = height || window.innerHeight;
      var r = 1.4 + Math.random() * 1.4;
      return {
        x: Math.random() * w,
        y: Math.random() * h,
        r: r,
        vx: (Math.random() - 0.5) * 0.22,
        vy: -0.06 + (Math.random() - 0.5) * 0.18,
        driftPhaseX: Math.random() * Math.PI * 2,
        driftPhaseY: Math.random() * Math.PI * 2,
        driftFreqX: 0.005 + Math.random() * 0.007,
        driftFreqY: 0.004 + Math.random() * 0.007,
        driftAmp: 0.18 + Math.random() * 0.24,
        glowPhase: Math.random() * Math.PI * 2,
        glowFreq: 0.012 + Math.random() * 0.016,
        hueShift: Math.random()
      };
    }

    function updateAndDrawSummer(dt, dark) {
      for (var i = 0; i < particles.length; i += 1) {
        var f = particles[i];
        f.driftPhaseX += f.driftFreqX * dt;
        f.driftPhaseY += f.driftFreqY * dt;
        f.glowPhase += f.glowFreq * dt;

        f.x += (f.vx + Math.sin(f.driftPhaseX) * f.driftAmp) * dt;
        f.y += (f.vy + Math.cos(f.driftPhaseY) * f.driftAmp * 0.85) * dt;

        if (f.x < -16) f.x = width + 14;
        else if (f.x > width + 16) f.x = -14;
        if (f.y < -16) f.y = height + 14;
        else if (f.y > height + 16) f.y = -14;

        var pulse = Math.pow(0.5 + 0.5 * Math.sin(f.glowPhase), 2.3);
        var alpha = 0.08 + pulse * (dark ? 0.78 : 0.62);
        var haloR = f.r * (dark ? 5.6 : 4.6) * (0.72 + pulse * 0.52);

        var grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, haloR);
        if (dark) {
          var gR = Math.round(218 + f.hueShift * 26);
          var gG = Math.round(238 + f.hueShift * 12);
          grad.addColorStop(0, 'rgba(252, 255, 214, ' + alpha.toFixed(2) + ')');
          grad.addColorStop(0.28, 'rgba(' + gR + ', ' + gG + ', 124, ' + (alpha * 0.52).toFixed(2) + ')');
          grad.addColorStop(1, 'rgba(' + gR + ', ' + gG + ', 124, 0)');
        } else {
          var lR = Math.round(184 + f.hueShift * 20);
          var lG = Math.round(174 + f.hueShift * 20);
          grad.addColorStop(0, 'rgba(' + lR + ', ' + lG + ', 52, ' + alpha.toFixed(2) + ')');
          grad.addColorStop(0.35, 'rgba(214, 210, 88, ' + (alpha * 0.44).toFixed(2) + ')');
          grad.addColorStop(1, 'rgba(214, 210, 88, 0)');
        }

        ctx.beginPath();
        ctx.arc(f.x, f.y, haloR, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r * (0.75 + pulse * 0.35), 0, Math.PI * 2);
        ctx.fillStyle = dark
          ? 'rgba(255, 255, 224, ' + Math.min(0.95, alpha + 0.12).toFixed(2) + ')'
          : 'rgba(176, 166, 46, ' + Math.min(0.84, alpha + 0.08).toFixed(2) + ')';
        ctx.fill();
      }
    }

    /* ==================== Autumn: Ginkgo & Maple Leaves ==================== */
    var AUTUMN_LIGHT = [
      [212, 166, 74],  // ginkgo gold
      [200, 122, 64],  // warm amber
      [182, 90, 68],   // muted russet
      [194, 146, 82]   // soft ochre
    ];
    var AUTUMN_DARK = [
      [230, 188, 102],
      [222, 146, 88],
      [212, 114, 90],
      [216, 170, 108]
    ];

    function createAutumnLeaf(startTop) {
      var size = 5.4 + Math.random() * 4.2;
      var w = width || window.innerWidth;
      var h = height || window.innerHeight;
      var shape = Math.random() < 0.58 ? 0 : 1; // 0: ginkgo fan, 1: slender autumn leaf
      return {
        x: Math.random() * w,
        y: startTop ? -18 - Math.random() * 90 : Math.random() * h,
        size: size,
        vy: 0.36 + (size / 9.6) * 0.38 + Math.random() * 0.16,
        vx: (Math.random() - 0.35) * 0.24,
        swayAmp: 0.45 + Math.random() * 0.55,
        swayFreq: 0.009 + Math.random() * 0.011,
        phase: Math.random() * Math.PI * 2,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.018,
        flip: Math.random() * Math.PI * 2,
        flipSpeed: 0.012 + Math.random() * 0.016,
        shape: shape,
        colorIdx: shape === 0 ? (Math.random() < 0.72 ? 0 : 3) : 1 + Math.floor(Math.random() * 3),
        alpha: 0.44 + Math.random() * 0.3
      };
    }

    function drawAutumnLeaf(x, y, size, rot, scaleY, shape, colorIdx, alpha, dark) {
      var palette = dark ? AUTUMN_DARK : AUTUMN_LIGHT;
      var c = palette[colorIdx % palette.length];
      var s = size;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.scale(1, scaleY);

      ctx.fillStyle = 'rgba(' + c[0] + ', ' + c[1] + ', ' + c[2] + ', ' + alpha.toFixed(2) + ')';
      ctx.strokeStyle = dark
        ? 'rgba(250, 224, 178, ' + (alpha * 0.42).toFixed(2) + ')'
        : 'rgba(132, 74, 42, ' + (alpha * 0.42).toFixed(2) + ')';
      ctx.lineWidth = 0.65;

      if (shape === 0) {
        /* Minimalist bilobed ginkgo leaf */
        ctx.beginPath();
        ctx.moveTo(0, s * 0.78);
        ctx.bezierCurveTo(-s * 0.95, s * 0.48, -s * 1.12, -s * 0.32, -s * 0.78, -s * 0.78);
        ctx.quadraticCurveTo(-s * 0.35, -s * 0.96, -s * 0.07, -s * 0.66);
        ctx.lineTo(0, -s * 0.38);
        ctx.lineTo(s * 0.07, -s * 0.66);
        ctx.quadraticCurveTo(s * 0.35, -s * 0.96, s * 0.78, -s * 0.78);
        ctx.bezierCurveTo(s * 1.12, -s * 0.32, s * 0.95, s * 0.48, 0, s * 0.78);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        /* Delicate stem */
        ctx.beginPath();
        ctx.moveTo(0, s * 0.78);
        ctx.lineTo(0, s * 1.28);
        ctx.stroke();
      } else {
        /* Graceful tapered autumn leaf with midrib */
        ctx.beginPath();
        ctx.moveTo(0, s * 1.05);
        ctx.bezierCurveTo(-s * 0.68, s * 0.42, -s * 0.56, -s * 0.46, 0, -s * 1.05);
        ctx.bezierCurveTo(s * 0.56, -s * 0.46, s * 0.68, s * 0.42, 0, s * 1.05);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(0, s * 1.25);
        ctx.lineTo(0, -s * 0.72);
        ctx.stroke();
      }

      ctx.restore();
    }

    function updateAndDrawAutumn(dt, dark) {
      /* 1. Draw gently rested leaves along tracked card/player top rims */
      for (var s = 0; s < surfaces.length; s += 1) {
        var surf = surfaces[s];
        var rested = surf.state.rested;
        for (var j = rested.length - 1; j >= 0; j -= 1) {
          var rl = rested[j];
          rl.age += dt;
          if (rl.age >= rl.ttl) {
            rested.splice(j, 1);
            continue;
          }
          var fade = rl.age > rl.ttl - 100 ? (rl.ttl - rl.age) / 100 : 1;
          var rx = surf.rect.left + rl.relX * surf.rect.width;
          var ry = surf.rect.top + rl.offsetY;
          drawAutumnLeaf(rx, ry, rl.size, rl.rot, 0.52, rl.shape, rl.colorIdx, rl.alpha * fade, dark);
        }
      }

      /* 2. Gliding autumn leaves */
      for (var i = 0; i < particles.length; i += 1) {
        var l = particles[i];
        l.phase += l.swayFreq * dt;
        l.flip += l.flipSpeed * dt;
        var swayVel = Math.sin(l.phase) * l.swayAmp;
        l.x += (l.vx + swayVel) * dt;
        l.y += (l.vy + Math.abs(Math.cos(l.phase)) * 0.12) * dt;
        l.rot += (l.rotSpeed + Math.cos(l.phase) * 0.012) * dt;

        var landed = false;
        if (Math.random() < 0.045) {
          for (var k = 0; k < surfaces.length; k += 1) {
            var sf = surfaces[k];
            var r = sf.rect;
            if (l.x >= r.left + 14 && l.x <= r.right - 14 && l.y >= r.top - 4 && l.y <= r.top + 3) {
              landed = settleOnSurface(sf, l);
              if (landed) break;
            }
          }
        }

        if (landed || l.y > height + 20) {
          particles[i] = createAutumnLeaf(true);
          continue;
        }
        if (l.x < -30) l.x = width + 20;
        else if (l.x > width + 30) l.x = -20;

        var scaleY = 0.42 + 0.58 * Math.abs(Math.cos(l.flip));
        drawAutumnLeaf(l.x, l.y, l.size, l.rot, scaleY, l.shape, l.colorIdx, l.alpha, dark);
      }
    }

    /* ==================== Particle Pool & Main Loop ==================== */
    function getTargetCount() {
      var mobile = width < 768;
      if (season === 'spring') return mobile ? 14 : 24;
      if (season === 'summer') return mobile ? 12 : 20;
      if (season === 'autumn') return mobile ? 11 : 18;
      return mobile ? 22 : 38;
    }

    function spawnParticle(startTop) {
      if (season === 'spring') return createPetal(startTop);
      if (season === 'summer') return createFirefly();
      if (season === 'autumn') return createAutumnLeaf(startTop);
      return createSnowflake(startTop);
    }

    function resize() {
      if (!canvas) return;
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      var targetCount = getTargetCount();
      while (particles.length < targetCount) particles.push(spawnParticle(false));
      if (particles.length > targetCount) particles.length = targetCount;
      markSurfacesDirty();
    }

    function frame(ts) {
      if (!active || !ctx) {
        rafId = null;
        return;
      }
      if (document.hidden) {
        lastTime = 0;
        rafId = null;
        return;
      }

      var dt = lastTime ? Math.min(34, ts - lastTime) / 16.6667 : 1;
      lastTime = ts;

      ctx.clearRect(0, 0, width, height);
      if (surfacesDirty) {
        collectSurfaces();
      }

      var dark = isDarkTheme();
      if (season === 'spring') updateAndDrawSpring(dt, dark);
      else if (season === 'summer') updateAndDrawSummer(dt, dark);
      else if (season === 'autumn') updateAndDrawAutumn(dt, dark);
      else updateAndDrawWinter(dt, dark);

      rafId = window.requestAnimationFrame(frame);
    }

    function scheduleLoop() {
      if (!active || !ctx || document.hidden || rafId) return;
      lastTime = 0;
      rafId = window.requestAnimationFrame(frame);
    }

    function onVisibilityChange() {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        lastTime = 0;
      } else if (active && canvas) {
        markSurfacesDirty();
        scheduleLoop();
      }
    }

    function start() {
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.className = 'seasonal-snow-canvas seasonal-canvas';
        canvas.setAttribute('data-season', season);
        canvas.setAttribute('aria-hidden', 'true');
        document.body.appendChild(canvas);
        ctx = canvas.getContext('2d');
      }
      resize();
      setupResizeObserver();
      collectSurfaces();
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      scheduleLoop();
    }

    function stop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      teardownResizeObserver();
      surfaces = [];
      if (canvas && canvas.parentNode) {
        canvas.parentNode.removeChild(canvas);
      }
      canvas = null;
      ctx = null;
    }

    toggleBtn.addEventListener('click', function () {
      active = !active;
      setPref(active ? 'on' : 'off');
      updateToggleUI();
      if (active) start();
      else stop();
    });

    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('scroll', markSurfacesDirty, { passive: true });
    window.addEventListener('load', markSurfacesDirty, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    document.body.appendChild(toggleBtn);
    updateToggleUI();
    if (active) start();

    var refresh = function () {
      markSurfacesDirty();
      if (active && canvas) {
        setupResizeObserver();
        collectSurfaces();
      }
    };
    window.__seasonalSnowRefresh = refresh;
    window.__seasonalRefresh = refresh;
  }

  document.addEventListener('DOMContentLoaded', initSeasonalEffects);
})();
