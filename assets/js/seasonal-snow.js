(function () {
  'use strict';

  var STORAGE_KEY = 'magisk_seasonal_snow';

  function getScriptMode() {
    var el = document.querySelector('script[data-seasonal-mode]');
    return el ? (el.getAttribute('data-seasonal-mode') || 'auto').toLowerCase() : 'auto';
  }

  function isWinterWindow(now) {
    var month = now.getMonth() + 1;
    var day = now.getDate();
    return (month === 12 && day >= 15) || (month === 1 && day <= 15);
  }

  function shouldShowFeature(mode) {
    if (mode === 'off') return false;
    if (mode === 'always') return true;
    return isWinterWindow(new Date());
  }

  function getPref() {
    try {
      return window.localStorage.getItem(STORAGE_KEY);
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

  function initSeasonalSnow() {
    var mode = getScriptMode();
    if (!shouldShowFeature(mode)) return;

    var pref = getPref();
    var active = pref === 'on' ? true : pref === 'off' ? false : !prefersReducedMotion();

    var canvas = null;
    var ctx = null;
    var rafId = null;
    var width = 0;
    var height = 0;
    var dpr = 1;
    var flakes = [];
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
    toggleBtn.innerHTML =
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
      '</svg>';

    function updateToggleUI() {
      toggleBtn.classList.toggle('is-active', active);
      toggleBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
      toggleBtn.setAttribute('aria-label', active ? '关闭冬季飘雪特效' : '开启冬季飘雪特效');
      toggleBtn.title = active ? '关闭冬季飘雪' : '开启冬季飘雪';
      document.body.classList.toggle('is-seasonal-snow', active);
    }

    function createFlake(startTop) {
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

    function collectSurfaces() {
      surfaces = [];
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

      /* Keep the snow drift cleanly inside the rounded corners */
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

      /* Subtle ice-blue top ridge contour */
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

      var targetCount = width < 768 ? 22 : 38;
      while (flakes.length < targetCount) flakes.push(createFlake(false));
      if (flakes.length > targetCount) flakes.length = targetCount;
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

      /* 1. Draw accumulated snow drifts on tracked cards/player */
      for (var s = 0; s < surfaces.length; s += 1) {
        drawDrift(surfaces[s], dark);
      }

      /* 2. Update & draw gentle drifting snowflakes */
      for (var i = 0; i < flakes.length; i += 1) {
        var f = flakes[i];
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
          flakes[i] = createFlake(true);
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
        canvas.className = 'seasonal-snow-canvas';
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

    window.__seasonalSnowRefresh = function () {
      markSurfacesDirty();
      if (active && canvas) {
        setupResizeObserver();
        collectSurfaces();
      }
    };
  }

  document.addEventListener('DOMContentLoaded', initSeasonalSnow);
})();
