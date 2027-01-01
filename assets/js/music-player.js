(function () {
  'use strict';

  /* Gentle built-in Web Audio ambient synth ONLY for demo:* URLs so preview works before R2 upload */
  function createDemoEngine(preset, callbacks) {
    var sequences = {
      nocturne: {
        duration: 48,
        stepSec: 0.75,
        chords: [
          [261.63, 329.63, 392.0, 493.88],
          [220.0, 261.63, 329.63, 392.0],
          [174.61, 220.0, 261.63, 329.63],
          [196.0, 246.94, 293.66, 392.0]
        ]
      },
      'rain-chords': {
        duration: 44,
        stepSec: 0.8,
        chords: [
          [293.66, 349.23, 440.0, 523.25],
          [196.0, 293.66, 349.23, 440.0],
          [261.63, 329.63, 392.0, 587.33],
          [220.0, 293.66, 329.63, 440.0]
        ]
      }
    };
    var cfg = sequences[preset] || sequences.nocturne;
    var ctx = null;
    var playing = false;
    var currentTime = 0;
    var muted = false;
    var volume = 0.75;
    var lastTick = 0;
    var nextNoteAt = 0;
    var stepIndex = 0;
    var rafId = null;

    function ensureCtx() {
      if (!ctx) {
        var AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        ctx = new AudioCtx();
      }
      if (ctx.state === 'suspended') {
        ctx.resume();
      }
      return ctx;
    }

    function playNote(freq) {
      var ac = ensureCtx();
      if (!ac || muted) return;
      var now = ac.currentTime;
      var osc = ac.createOscillator();
      var osc2 = ac.createOscillator();
      var filter = ac.createBiquadFilter();
      var gain = ac.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(freq * 0.5, now);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(950, now);

      var peak = 0.08 * volume;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.35);

      osc.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(ac.destination);

      osc.start(now);
      osc2.start(now);
      osc.stop(now + 1.4);
      osc2.stop(now + 1.4);
    }

    function tick(ts) {
      if (!playing) return;
      if (!lastTick) lastTick = ts;
      var dt = (ts - lastTick) / 1000;
      lastTick = ts;
      currentTime += dt;

      if (currentTime >= nextNoteAt) {
        var chord = cfg.chords[Math.floor(stepIndex / 4) % cfg.chords.length];
        var note = chord[stepIndex % chord.length];
        playNote(note);
        stepIndex += 1;
        nextNoteAt = currentTime + cfg.stepSec;
      }

      if (currentTime >= cfg.duration) {
        currentTime = cfg.duration;
        playing = false;
        callbacks.onTime(currentTime, cfg.duration);
        callbacks.onEnded();
        return;
      }

      callbacks.onTime(currentTime, cfg.duration);
      rafId = window.requestAnimationFrame(tick);
    }

    return {
      play: function () {
        var ac = ensureCtx();
        var startPlayback = function () {
          if (currentTime >= cfg.duration) {
            currentTime = 0;
            stepIndex = 0;
          }
          playing = true;
          lastTick = 0;
          nextNoteAt = currentTime;
          rafId = window.requestAnimationFrame(tick);
        };
        if (ac && ac.state === 'suspended') {
          return ac.resume().then(function () {
            if (ac.state !== 'running') {
              return Promise.reject(new Error('Autoplay blocked'));
            }
            startPlayback();
          });
        }
        startPlayback();
        return Promise.resolve();
      },
      pause: function () {
        playing = false;
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      },
      seek: function (ratio) {
        currentTime = Math.max(0, Math.min(1, ratio)) * cfg.duration;
        stepIndex = Math.floor(currentTime / cfg.stepSec);
        nextNoteAt = currentTime;
        callbacks.onTime(currentTime, cfg.duration);
      },
      setMuted: function (m) {
        muted = !!m;
      },
      setVolume: function (v) {
        volume = v;
      },
      getDuration: function () {
        return cfg.duration;
      },
      destroy: function () {
        this.pause();
        if (ctx && ctx.close) {
          ctx.close().catch(function () {});
        }
      }
    };
  }

  /* Unified single-track engine supporting real HTML5 Audio & demo:* */
  function createTrackPlayer(url, callbacks) {
    if (url && url.indexOf('demo:') === 0) {
      var demo = createDemoEngine(url.slice(5), callbacks);
      callbacks.onTime(0, demo.getDuration());
      return demo;
    }

    var audio = new Audio();
    audio.preload = 'metadata';
    audio.src = url || '';
    var pendingSeekRatio = null;
    var blobUrl = null;
    var blobLoading = false;
    var destroyed = false;

    function isRangeSeekable(targetSec) {
      try {
        for (var i = 0; i < audio.seekable.length; i += 1) {
          if (targetSec >= audio.seekable.start(i) && targetSec <= audio.seekable.end(i)) {
            return true;
          }
        }
      } catch (e) {}
      return false;
    }

    function upgradeToSeekableBlob(targetRatio) {
      pendingSeekRatio = targetRatio;
      if (blobUrl || blobLoading || !url || !window.fetch || !window.URL || !URL.createObjectURL) {
        return;
      }
      blobLoading = true;
      var shouldResume = !audio.paused;
      fetch(url)
        .then(function (resp) {
          if (!resp.ok) throw new Error('HTTP ' + resp.status);
          return resp.blob();
        })
        .then(function (blob) {
          blobLoading = false;
          if (destroyed) return;
          blobUrl = URL.createObjectURL(blob);
          var mutedState = audio.muted;
          var volState = audio.volume;
          audio.src = blobUrl;
          audio.muted = mutedState;
          audio.volume = volState;
          audio.load();
          if (shouldResume) {
            audio.play().catch(function () {});
          }
        })
        .catch(function () {
          blobLoading = false;
        });
    }

    audio.addEventListener('loadedmetadata', function () {
      if (pendingSeekRatio !== null && Number.isFinite(audio.duration) && audio.duration > 0) {
        var target = pendingSeekRatio * audio.duration;
        pendingSeekRatio = null;
        audio.currentTime = target;
      }
      callbacks.onTime(audio.currentTime || 0, audio.duration || 0);
    });
    audio.addEventListener('timeupdate', function () {
      if (blobLoading && pendingSeekRatio !== null && Number.isFinite(audio.duration) && audio.duration > 0) {
        callbacks.onTime(pendingSeekRatio * audio.duration, audio.duration);
        return;
      }
      callbacks.onTime(audio.currentTime || 0, audio.duration || 0);
    });
    audio.addEventListener('ended', function () {
      callbacks.onEnded();
    });
    audio.addEventListener('error', function () {
      if (callbacks.onError) callbacks.onError();
    });

    return {
      play: function () {
        return audio.play();
      },
      pause: function () {
        audio.pause();
      },
      seek: function (ratio) {
        var clamped = Math.max(0, Math.min(1, ratio));
        if (blobLoading) {
          pendingSeekRatio = clamped;
          if (Number.isFinite(audio.duration) && audio.duration > 0) {
            callbacks.onTime(clamped * audio.duration, audio.duration);
          }
          return;
        }
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          var target = clamped * audio.duration;
          var seekableOk = isRangeSeekable(target);
          if (seekableOk) {
            audio.currentTime = target;
          }
          /* Some CDNs/previews serve cold MP3 as HTTP 200 without byte-range support;
             Chromium snaps currentTime back to 0. Seamlessly upgrade to an in-memory Blob URL. */
          if (!seekableOk || (target > 1 && Math.abs((audio.currentTime || 0) - target) > 2)) {
            callbacks.onTime(target, audio.duration);
            upgradeToSeekableBlob(clamped);
            return;
          }
          pendingSeekRatio = null;
          callbacks.onTime(audio.currentTime || 0, audio.duration || 0);
        } else {
          pendingSeekRatio = clamped;
        }
      },
      setMuted: function (m) {
        audio.muted = !!m;
      },
      setVolume: function (v) {
        audio.volume = v;
      },
      getDuration: function () {
        return audio.duration || 0;
      },
      getCurrentRatio: function () {
        if (pendingSeekRatio !== null) return pendingSeekRatio;
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          return Math.max(0, Math.min(1, (audio.currentTime || 0) / audio.duration));
        }
        return 0;
      },
      destroy: function () {
        destroyed = true;
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        if (blobUrl && window.URL && URL.revokeObjectURL) {
          URL.revokeObjectURL(blobUrl);
          blobUrl = null;
        }
      }
    };
  }

  /* Global audio coordinator for mutual exclusion between sidebar & inline cards */
  var activeController = null;
  function claimPlayback(ctrl) {
    if (activeController && activeController !== ctrl) {
      activeController.pauseExternal();
    }
    activeController = ctrl;
  }

  /* Smooth click + drag + keyboard scrubber for flush progress bars */
  function bindProgressScrubber(elTrack, elBar, opts) {
    if (!elTrack || !elBar) return;
    var dragging = false;
    var dragRatio = 0;

    function ratioFromClientX(clientX) {
      var rect = elTrack.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    }

    function renderRatio(ratio) {
      var pct = Math.max(0, Math.min(100, ratio * 100));
      elBar.style.width = pct.toFixed(2) + '%';
      elTrack.setAttribute('aria-valuenow', String(Math.round(pct)));
      if (opts.onPreview) opts.onPreview(pct);
    }

    elTrack.addEventListener('pointerdown', function (e) {
      if (e.button !== undefined && e.button !== 0) return;
      var eng = opts.getEngine();
      if (!eng) return;
      dragging = true;
      elTrack.classList.add('is-dragging');
      if (opts.onDragState) opts.onDragState(true);
      if (elTrack.setPointerCapture) {
        try { elTrack.setPointerCapture(e.pointerId); } catch (err) {}
      }
      dragRatio = ratioFromClientX(e.clientX);
      renderRatio(dragRatio);
      e.preventDefault();
    });

    elTrack.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      dragRatio = ratioFromClientX(e.clientX);
      renderRatio(dragRatio);
    });

    function finishDrag(e) {
      if (!dragging) return;
      dragging = false;
      elTrack.classList.remove('is-dragging');
      if (elTrack.releasePointerCapture && e && e.pointerId !== undefined) {
        try { elTrack.releasePointerCapture(e.pointerId); } catch (err) {}
      }
      if (e && typeof e.clientX === 'number') {
        dragRatio = ratioFromClientX(e.clientX);
      }
      renderRatio(dragRatio);
      var eng = opts.getEngine();
      if (eng) eng.seek(dragRatio);
      if (opts.onDragState) opts.onDragState(false);
    }

    elTrack.addEventListener('pointerup', finishDrag);
    elTrack.addEventListener('pointercancel', finishDrag);

    elTrack.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      var eng = opts.getEngine();
      if (!eng) return;
      var cur = typeof eng.getCurrentRatio === 'function' ? eng.getCurrentRatio() : (parseFloat(elBar.style.width) || 0) / 100;
      var next = Math.max(0, Math.min(1, cur + (e.key === 'ArrowRight' ? 0.05 : -0.05)));
      renderRatio(next);
      eng.seek(next);
      e.preventDefault();
    });
  }

  var PREF_PAUSED_KEY = 'magisk_mplayer_paused';
  var PREF_MUTED_KEY = 'magisk_mplayer_muted';
  var PREF_VOLUME_KEY = 'magisk_mplayer_volume';

  function getPref(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function setPref(key, val) {
    try {
      window.localStorage.setItem(key, val);
    } catch (e) {}
  }

  function isSafeCoverUrl(url) {
    if (!url || typeof url !== 'string') return false;
    try {
      var parsed = new URL(url, window.location.href);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch (e) {
      return false;
    }
  }

  function renderCoverNode(container, coverUrl, title, discClass) {
    if (!container) return;
    while (container.firstChild) {
      container.removeChild(container.firstChild);
    }
    if (isSafeCoverUrl(coverUrl)) {
      var img = document.createElement('img');
      img.src = coverUrl;
      img.alt = title || '';
      img.loading = 'lazy';
      img.decoding = 'async';
      container.appendChild(img);
    } else {
      var icon = document.createElement('i');
      icon.className = 'fas fa-compact-disc ' + discClass;
      container.appendChild(icon);
    }
  }

  /* ---------- 1. Global Sidebar Music Player (Poster + Play + Volume + Bottom Progress Bar) ---------- */
  function initSidebarPlayer() {
    var root = document.getElementById('mplayer');
    if (!root || root.dataset.initialized === '1') return;
    root.dataset.initialized = '1';

    var tracks = [];
    try {
      tracks = JSON.parse(root.dataset.tracks || '[]');
    } catch (e) {
      return;
    }
    if (!tracks.length) return;

    var elCover = document.getElementById('mplayer-cover');
    var elProgress = document.getElementById('mplayer-progress');
    var elProgressBar = document.getElementById('mplayer-progress-bar');
    var elPlay = document.getElementById('mplayer-play');
    var elPlayIcon = document.getElementById('mplayer-play-icon');
    var elMute = document.getElementById('mplayer-mute');
    var elMuteIcon = document.getElementById('mplayer-mute-icon');
    var elVolWrap = document.getElementById('mplayer-vol-wrap');
    var elVolSlider = document.getElementById('mplayer-vol-slider');
    var elVolFill = document.getElementById('mplayer-vol-fill');
    var elVolThumb = document.getElementById('mplayer-vol-thumb');

    var parsedDefaultVol = parseFloat(root.dataset.volume);
    var defaultVolume = Number.isFinite(parsedDefaultVol) ? Math.max(0, Math.min(1, parsedDefaultVol)) : 0.5;
    var savedVolRaw = getPref(PREF_VOLUME_KEY);
    var parsedSavedVol = savedVolRaw !== null ? parseFloat(savedVolRaw) : NaN;
    var currentVolume = Number.isFinite(parsedSavedVol) ? Math.max(0, Math.min(1, parsedSavedVol)) : defaultVolume;
    var lastNonZeroVolume = currentVolume > 0.01 ? currentVolume : defaultVolume;

    var queue = [];
    var queuePos = 0;
    var currentIndex = 0;
    var isPlaying = false;
    var isMuted = getPref(PREF_MUTED_KEY) === '1' || currentVolume <= 0.001;
    var isSeeking = false;
    var lastPct = 0;
    var engine = null;

    function syncMuteUI() {
      var effective = isMuted ? 0 : currentVolume;
      var pct = Math.round(effective * 100);
      if (elMuteIcon) {
        if (effective <= 0.001) {
          elMuteIcon.className = 'fas fa-volume-mute';
        } else if (effective < 0.5) {
          elMuteIcon.className = 'fas fa-volume-down';
        } else {
          elMuteIcon.className = 'fas fa-volume-up';
        }
      }
      if (elMute) {
        elMute.classList.toggle('is-muted', effective <= 0.001);
      }
      if (elVolFill) {
        elVolFill.style.height = pct + '%';
      }
      if (elVolThumb) {
        elVolThumb.style.bottom = pct + '%';
      }
      if (elVolSlider) {
        elVolSlider.setAttribute('aria-valuenow', String(pct));
      }
    }

    function applyVolume(vol, persist) {
      currentVolume = Math.max(0, Math.min(1, vol));
      if (currentVolume > 0.01) {
        lastNonZeroVolume = currentVolume;
        isMuted = false;
      } else {
        isMuted = true;
      }
      if (engine) {
        engine.setVolume(currentVolume);
        engine.setVolume(currentVolume);
      engine.setMuted(isMuted);
      }
      if (persist) {
        setPref(PREF_VOLUME_KEY, currentVolume.toFixed(2));
        setPref(PREF_MUTED_KEY, isMuted ? '1' : '0');
      }
      syncMuteUI();
    }

    function syncMobileButtons() {
      var track = tracks[currentIndex] || {};
      var btns = document.querySelectorAll('.mobile-bar__player');
      btns.forEach(function (btn) {
        btn.classList.toggle('is-playing', isPlaying);
        btn.style.setProperty('--mp-pct', lastPct.toFixed(1) + '%');
        btn.title = (track.title ? track.title + ' · ' : '') + (isPlaying ? '点击暂停' : '点击播放');
        var cov = btn.querySelector('.mobile-bar__player-cover');
        if (cov && btn.dataset.coverTrack !== String(currentIndex)) {
          btn.dataset.coverTrack = String(currentIndex);
          renderCoverNode(cov, track.cover, track.title, 'mobile-bar__player-disc');
        }
      });
    }

    function bindMobileButtons(scope) {
      var btns = (scope || document).querySelectorAll('.mobile-bar__player');
      btns.forEach(function (btn) {
        if (btn.dataset.mpBound === '1') return;
        btn.dataset.mpBound = '1';
        btn.addEventListener('click', function () {
          if (isPlaying) pause(false);
          else play(false);
        });
      });
      syncMobileButtons();
    }

    window.__mplayerBindMobile = bindMobileButtons;

    function buildShuffledQueue(avoidFirst) {
      var arr = [];
      for (var i = 0; i < tracks.length; i += 1) arr.push(i);
      for (var j = arr.length - 1; j > 0; j -= 1) {
        var k = Math.floor(Math.random() * (j + 1));
        var tmp = arr[j];
        arr[j] = arr[k];
        arr[k] = tmp;
      }
      if (arr.length > 1 && avoidFirst !== undefined && arr[0] === avoidFirst) {
        var swap = arr[0];
        arr[0] = arr[1];
        arr[1] = swap;
      }
      return arr;
    }

    var controller = {
      pauseExternal: function () {
        if (isPlaying) pause(true);
      }
    };

    function setPlayingUI(playing) {
      isPlaying = playing;
      root.classList.toggle('is-playing', playing);
      elPlayIcon.className = playing ? 'fas fa-pause' : 'fas fa-play';
      syncMobileButtons();
    }

    function updateCover(coverUrl, title) {
      elCover.title = title || '';
      renderCoverNode(elCover, coverUrl, title, 'mplayer__disc-icon');
    }

    function loadTrack(index, autoPlay) {
      if (engine) {
        engine.destroy();
        engine = null;
      }
      currentIndex = (index + tracks.length) % tracks.length;
      var track = tracks[currentIndex];
      elProgressBar.style.width = '0%';
      elProgress.setAttribute('aria-valuenow', '0');
      updateCover(track.cover, track.title);

      engine = createTrackPlayer(track.url, {
        onTime: function (cur, dur) {
          if (isSeeking) return;
          var pct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;
          lastPct = pct;
          elProgressBar.style.width = pct.toFixed(2) + '%';
          elProgress.setAttribute('aria-valuenow', String(Math.round(pct)));
          syncMobileButtons();
        },
        onEnded: function () {
          queuePos += 1;
          if (queuePos >= queue.length) {
            queue = buildShuffledQueue(currentIndex);
            queuePos = 0;
          }
          loadTrack(queue[queuePos], true);
        },
        onError: function () {
          setPlayingUI(false);
        }
      });
      engine.setVolume(currentVolume);
      engine.setMuted(isMuted);

      if (autoPlay) {
        play(true);
      } else {
        setPlayingUI(false);
      }
    }

    var userPaused = getPref(PREF_PAUSED_KEY) === '1';
    var unlockArmed = false;
    var unlockEvents = ['click', 'touchend', 'pointerdown', 'keydown'];

    function disarmAutoplayUnlock() {
      if (!unlockArmed) return;
      unlockArmed = false;
      unlockEvents.forEach(function (evt) {
        document.removeEventListener(evt, onFirstGesture, true);
      });
    }

    function onFirstGesture(e) {
      if (userPaused || isPlaying) {
        disarmAutoplayUnlock();
        return;
      }
      if (e && e.target && e.target.closest && e.target.closest('#mplayer-play, .mobile-bar__player, .mcard__play-btn, .mplayer__vol-wrap')) {
        disarmAutoplayUnlock();
        return;
      }
      /* Keep isAutoAttempt=true so if a swipe pointerdown is rejected by mobile Safari/Chrome,
         the next valid click/touchend still unlocks playback cleanly. */
      play(true);
    }

    function armAutoplayUnlock() {
      if (unlockArmed || userPaused) return;
      unlockArmed = true;
      unlockEvents.forEach(function (evt) {
        document.addEventListener(evt, onFirstGesture, true);
      });
    }

    function play(isAutoAttempt) {
      if (!engine) return;
      if (!isAutoAttempt) {
        userPaused = false;
        setPref(PREF_PAUSED_KEY, '0');
        disarmAutoplayUnlock();
      }
      claimPlayback(controller);
      var p = engine.play();
      if (p && typeof p.then === 'function') {
        p.then(function () {
          disarmAutoplayUnlock();
          setPlayingUI(true);
        }).catch(function () {
          setPlayingUI(false);
          if (isAutoAttempt && !userPaused) {
            armAutoplayUnlock();
          }
        });
      } else {
        disarmAutoplayUnlock();
        setPlayingUI(true);
      }
    }

    function pause(isExternal) {
      userPaused = true;
      if (!isExternal) {
        setPref(PREF_PAUSED_KEY, '1');
      }
      disarmAutoplayUnlock();
      if (engine) engine.pause();
      setPlayingUI(false);
    }

    elPlay.addEventListener('click', function () {
      if (isPlaying) pause(false);
      else play(false);
    });

    elMute.addEventListener('click', function () {
      if (isMuted || currentVolume <= 0.001) {
        isMuted = false;
        if (currentVolume <= 0.001) {
          currentVolume = lastNonZeroVolume || defaultVolume;
          setPref(PREF_VOLUME_KEY, currentVolume.toFixed(2));
        }
      } else {
        isMuted = true;
      }
      setPref(PREF_MUTED_KEY, isMuted ? '1' : '0');
      if (engine) {
        engine.setVolume(currentVolume);
        engine.setMuted(isMuted);
      }
      syncMuteUI();
    });

    if (elVolSlider && elVolWrap) {
      var volDragging = false;
      var volTrack = elVolSlider.querySelector('.mplayer__vol-track') || elVolSlider;

      function volRatioFromClientY(clientY) {
        var rect = volTrack.getBoundingClientRect();
        if (rect.height <= 0) return currentVolume;
        return Math.max(0, Math.min(1, (rect.bottom - clientY) / rect.height));
      }

      elVolSlider.addEventListener('pointerdown', function (e) {
        if (e.button !== undefined && e.button !== 0) return;
        volDragging = true;
        elVolWrap.classList.add('is-dragging');
        if (elVolSlider.setPointerCapture) {
          try { elVolSlider.setPointerCapture(e.pointerId); } catch (err) {}
        }
        applyVolume(volRatioFromClientY(e.clientY), false);
        e.preventDefault();
      });

      elVolSlider.addEventListener('pointermove', function (e) {
        if (!volDragging) return;
        applyVolume(volRatioFromClientY(e.clientY), false);
      });

      function finishVolDrag(e) {
        if (!volDragging) return;
        volDragging = false;
        elVolWrap.classList.remove('is-dragging');
        if (elVolSlider.releasePointerCapture && e && e.pointerId !== undefined) {
          try { elVolSlider.releasePointerCapture(e.pointerId); } catch (err) {}
        }
        if (e && typeof e.clientY === 'number') {
          applyVolume(volRatioFromClientY(e.clientY), true);
        } else {
          applyVolume(currentVolume, true);
        }
      }

      elVolSlider.addEventListener('pointerup', finishVolDrag);
      elVolSlider.addEventListener('pointercancel', finishVolDrag);

      elVolSlider.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        var base = isMuted ? 0 : currentVolume;
        applyVolume(base + (e.key === 'ArrowUp' ? 0.05 : -0.05), true);
        e.preventDefault();
      });

      elVolWrap.addEventListener('wheel', function (e) {
        var base = isMuted ? 0 : currentVolume;
        var delta = e.deltaY < 0 ? 0.05 : -0.05;
        applyVolume(base + delta, true);
        e.preventDefault();
      }, { passive: false });
    }

    bindProgressScrubber(elProgress, elProgressBar, {
      getEngine: function () { return engine; },
      onDragState: function (dragging) { isSeeking = dragging; },
      onPreview: function (pct) {
        lastPct = pct;
        syncMobileButtons();
      }
    });

    syncMuteUI();
    queue = buildShuffledQueue();
    queuePos = 0;
    loadTrack(queue[queuePos], false);
    bindMobileButtons(document);
    if (!userPaused) {
      play(true);
    }
  }

  /* ---------- 2. Single-Article Inline Music Shortcode Cards ---------- */
  var inlineEngines = [];

  function cleanupInlinePlayers() {
    inlineEngines.forEach(function (item) {
      if (activeController === item.controller) {
        activeController = null;
      }
      if (item.engine) item.engine.destroy();
    });
    inlineEngines = [];
  }

  function initInlinePlayers(container) {
    cleanupInlinePlayers();
    var scope = container || document;
    var cards = scope.querySelectorAll('.mcard[data-music-src]');
    cards.forEach(function (card) {
      var src = card.dataset.musicSrc;
      var btn = card.querySelector('.mcard__play-btn');
      var icon = btn ? btn.querySelector('i') : null;
      var volBtn = card.querySelector('.mcard__vol-btn');
      var volIcon = volBtn ? volBtn.querySelector('i') : null;
      var bar = card.querySelector('.mcard__progress-bar');
      var progress = card.querySelector('.mcard__progress');
      if (!src || !btn) return;

      var playing = false;
      var muted = false;
      var engine = null;

      function setUI(state) {
        playing = state;
        card.classList.toggle('is-playing', state);
        if (icon) icon.className = state ? 'fas fa-pause' : 'fas fa-play';
      }

      var controller = {
        pauseExternal: function () {
          if (playing && engine) {
            engine.pause();
            setUI(false);
          }
        }
      };

      function ensureEngine() {
        if (engine) return engine;
        engine = createTrackPlayer(src, {
          onTime: function (cur, dur) {
            var pct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;
            if (bar) bar.style.width = pct.toFixed(2) + '%';
            if (progress) progress.setAttribute('aria-valuenow', String(Math.round(pct)));
          },
          onEnded: function () {
            setUI(false);
          },
          onError: function () {
            setUI(false);
          }
        });
        engine.setMuted(muted);
        record.engine = engine;
        return engine;
      }

      var record = { engine: null, controller: controller };
      inlineEngines.push(record);

      btn.addEventListener('click', function () {
        var eng = ensureEngine();
        if (playing) {
          eng.pause();
          setUI(false);
        } else {
          claimPlayback(controller);
          var p = eng.play();
          if (p && typeof p.then === 'function') {
            p.then(function () {
              setUI(true);
            }).catch(function () {
              setUI(false);
            });
          } else {
            setUI(true);
          }
        }
      });

      if (volBtn) {
        volBtn.addEventListener('click', function () {
          muted = !muted;
          if (engine) engine.setMuted(muted);
          if (volIcon) volIcon.className = muted ? 'fas fa-volume-mute' : 'fas fa-volume-up';
          volBtn.classList.toggle('is-muted', muted);
        });
      }

      if (progress) {
        progress.addEventListener('click', function (e) {
          var eng = ensureEngine();
          var rect = progress.getBoundingClientRect();
          if (rect.width <= 0) return;
          eng.seek((e.clientX - rect.left) / rect.width);
        });
      }
    });
  }

  /* ---------- 2b. Client-side Section Filter Pills (Blog / Gallery) ---------- */
  function initSectionFilters(container) {
    var scope = container || document;
    var sections = scope.querySelectorAll('[data-filter-scope]');
    sections.forEach(function (sec) {
      if (sec.dataset.filterBound === '1') return;
      sec.dataset.filterBound = '1';
      var buttons = sec.querySelectorAll('.filter-pill[data-filter-value]');
      var items = sec.querySelectorAll('[data-filter-item]');
      if (!buttons.length || !items.length) return;

      buttons.forEach(function (btn) {
        btn.addEventListener('click', function () {
          var target = (btn.getAttribute('data-filter-value') || 'all').toLowerCase();
          buttons.forEach(function (b) {
            var active = b === btn;
            b.classList.toggle('is-active', active);
            b.setAttribute('aria-selected', active ? 'true' : 'false');
          });
          items.forEach(function (item) {
            if (target === 'all') {
              item.classList.remove('is-filtered-out');
              return;
            }
            var keys = (item.getAttribute('data-filter-keys') || '').toLowerCase().split(',');
            var match = keys.indexOf(target) !== -1;
            item.classList.toggle('is-filtered-out', !match);
          });
        });
      });
    });
  }

  /* ---------- 3. Seamless PJAX Navigation (keep sidebar player alive) ---------- */
  function rebindMainContent(mainEl) {
    var burgers = mainEl.querySelectorAll('.navbar-burger');
    var nav = mainEl.querySelector('nav');
    burgers.forEach(function (burger) {
      var toggleMenu = function () {
        var opened = burger.classList.toggle('nav--active');
        burger.setAttribute('aria-expanded', opened ? 'true' : 'false');
        if (nav) nav.classList.toggle('nav--active', opened);
      };
      burger.addEventListener('click', toggleMenu);
      burger.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggleMenu();
        }
      });
    });

    var themeBtns = mainEl.querySelectorAll('.themeswitch');
    if (typeof window.switchTheme === 'function') {
      themeBtns.forEach(function (btn) {
        if (btn.dataset.themeBound === '1') return;
        btn.dataset.themeBound = '1';
        btn.addEventListener('click', window.switchTheme, false);
        btn.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            window.switchTheme();
          }
        });
      });
    }

    if (typeof window.initImageLightbox === 'function') {
      window.initImageLightbox(mainEl);
    } else if (typeof window.mediumZoom === 'function') {
      window.mediumZoom(mainEl.querySelectorAll('div.post__content img'));
    }

    if (typeof window.renderBlogMath === 'function') {
      window.renderBlogMath(mainEl);
    } else if (typeof window.renderMathInElement === 'function') {
      try {
        window.renderMathInElement(mainEl);
      } catch (e) {}
    }

    var scripts = mainEl.querySelectorAll('script');
    scripts.forEach(function (oldScript) {
      var newScript = document.createElement('script');
      Array.prototype.forEach.call(oldScript.attributes, function (attr) {
        newScript.setAttribute(attr.name, attr.value);
      });
      newScript.textContent = oldScript.textContent;
      if (oldScript.parentNode) {
        oldScript.parentNode.replaceChild(newScript, oldScript);
      }
    });

    initInlinePlayers(mainEl);
    initSectionFilters(mainEl);
    if (typeof window.__mplayerBindMobile === 'function') {
      window.__mplayerBindMobile(mainEl);
    }
    if (typeof window.__seasonalSnowRefresh === 'function') {
      window.__seasonalSnowRefresh();
    }
  }

  function shouldInterceptLink(anchor, event) {
    if (!anchor) return false;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return false;
    if (anchor.hasAttribute('download') || anchor.hasAttribute('data-no-pjax')) return false;
    var target = anchor.getAttribute('target');
    if (target && target !== '_self') return false;
    var href = anchor.getAttribute('href');
    if (!href || href.indexOf('#') === 0 || href.indexOf('mailto:') === 0 || href.indexOf('javascript:') === 0) return false;

    var url;
    try {
      url = new URL(anchor.href, window.location.href);
    } catch (e) {
      return false;
    }
    if (url.origin !== window.location.origin) return false;
    if (/\.(xml|json|rss|pdf|zip|png|jpe?g|webp|gif|svg|mp3|ogg|m4a|wav|flac)$/i.test(url.pathname)) return false;
    if (url.pathname === window.location.pathname && url.search === window.location.search && url.hash) return false;
    return true;
  }

  var pjaxNavSeq = 0;
  var pjaxAbortController = null;
  var pjaxCurrentDocKey = window.location.pathname + window.location.search;

  function syncHeadAndSidebar(doc) {
    var curSidebar = document.querySelector('aside.wrapper__sidebar');
    var nextSidebar = doc.querySelector('aside.wrapper__sidebar');
    if (curSidebar && nextSidebar) {
      curSidebar.className = nextSidebar.className;
    }

    var nextCanonical = doc.querySelector('link[rel="canonical"]');
    if (nextCanonical) {
      var curCanonical = document.querySelector('link[rel="canonical"]');
      if (curCanonical) {
        curCanonical.setAttribute('href', nextCanonical.getAttribute('href') || '');
      }
    }

    var nextDesc = doc.querySelector('meta[name="description"]');
    if (nextDesc) {
      var curDesc = document.querySelector('meta[name="description"]');
      if (curDesc) {
        curDesc.setAttribute('content', nextDesc.getAttribute('content') || '');
      }
    }
  }

  function findAnchorTarget(hash) {
    if (!hash || hash.length <= 1) return null;
    var raw = hash.slice(1);
    var target = document.getElementById(raw);
    if (target) return target;
    try {
      return document.getElementById(decodeURIComponent(raw));
    } catch (e) {
      return null;
    }
  }

  function navigateTo(url, pushState) {
    if (typeof window.closeImageLightbox === 'function') {
      window.closeImageLightbox();
    }
    var mainEl = document.querySelector('main.wrapper__main');
    if (!mainEl) {
      window.location.href = url;
      return;
    }

    var targetUrl;
    try {
      targetUrl = new URL(url, window.location.href);
    } catch (e) {
      window.location.href = url;
      return;
    }
    if (targetUrl.origin !== window.location.origin) {
      window.location.href = url;
      return;
    }

    var seq = (pjaxNavSeq += 1);
    if (pjaxAbortController) {
      pjaxAbortController.abort();
      pjaxAbortController = null;
    }
    var controller = typeof window.AbortController === 'function' ? new window.AbortController() : null;
    pjaxAbortController = controller;

    var fetchOpts = { headers: { 'X-Requested-With': 'mplayer-pjax' } };
    if (controller) fetchOpts.signal = controller.signal;

    mainEl.classList.add('is-navigating');
    fetch(targetUrl.href, fetchOpts)
      .then(function (resp) {
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        return resp.text();
      })
      .then(function (html) {
        if (seq !== pjaxNavSeq) return;
        pjaxAbortController = null;

        var doc = new DOMParser().parseFromString(html, 'text/html');
        var nextMain = doc.querySelector('main.wrapper__main');
        if (!nextMain) throw new Error('No main element');

        /* If a new deploy updated fingerprinted JS bundles, do one full navigation to pick up new scripts */
        var curLightboxScript = document.querySelector('script[src*="image-lightbox"]');
        var nextLightboxScript = doc.querySelector('script[src*="image-lightbox"]');
        var curPlayerScript = document.querySelector('script[src*="music-player"]');
        var nextPlayerScript = doc.querySelector('script[src*="music-player"]');
        if (
          (curLightboxScript && nextLightboxScript && curLightboxScript.getAttribute('src') !== nextLightboxScript.getAttribute('src')) ||
          (curPlayerScript && nextPlayerScript && curPlayerScript.getAttribute('src') !== nextPlayerScript.getAttribute('src'))
        ) {
          window.location.href = targetUrl.href;
          return;
        }

        mainEl.className = nextMain.className;
        mainEl.innerHTML = nextMain.innerHTML;
        var isArticle = nextMain.getAttribute('data-is-article') === 'true';
        mainEl.setAttribute('data-is-article', isArticle ? 'true' : 'false');
        document.body.classList.toggle('is-article-page', isArticle);
        document.title = doc.title || document.title;
        syncHeadAndSidebar(doc);

        pjaxCurrentDocKey = targetUrl.pathname + targetUrl.search;
        if (pushState) {
          window.history.pushState({ pjax: true, url: targetUrl.href }, document.title, targetUrl.href);
        }

        rebindMainContent(mainEl);

        if (targetUrl.hash) {
          var anchorTarget = findAnchorTarget(targetUrl.hash);
          if (anchorTarget) {
            anchorTarget.scrollIntoView();
            return;
          }
        }
        window.scrollTo({ top: 0, behavior: 'auto' });
      })
      .catch(function (err) {
        if (err && err.name === 'AbortError') return;
        if (seq !== pjaxNavSeq) return;
        pjaxAbortController = null;
        window.location.href = targetUrl.href;
      });
  }

  function initSeamlessNav() {
    if (!document.getElementById('mplayer')) return;
    if (!window.history || !window.history.pushState || !window.DOMParser) return;

    pjaxCurrentDocKey = window.location.pathname + window.location.search;

    document.addEventListener('click', function (event) {
      var anchor = event.target.closest('a');
      if (!shouldInterceptLink(anchor, event)) return;
      event.preventDefault();
      navigateTo(anchor.href, true);
    });

    window.addEventListener('popstate', function () {
      if (window.__lightboxIgnorePop || window.__lightboxClosingPop) {
        return;
      }
      var nextDocKey = window.location.pathname + window.location.search;
      if (nextDocKey === pjaxCurrentDocKey) {
        if (window.location.hash) {
          var anchorTarget = findAnchorTarget(window.location.hash);
          if (anchorTarget) anchorTarget.scrollIntoView();
        }
        return;
      }
      navigateTo(window.location.href, false);
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    initSidebarPlayer();
    initInlinePlayers(document);
    initSectionFilters(document);
    initSeamlessNav();
  });
})();
