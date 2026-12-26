(function () {
  'use strict';

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '00:00';
    var m = Math.floor(sec / 60);
    var s = Math.floor(sec % 60);
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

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
        ensureCtx();
        if (currentTime >= cfg.duration) {
          currentTime = 0;
          stepIndex = 0;
        }
        playing = true;
        lastTick = 0;
        nextNoteAt = currentTime;
        rafId = window.requestAnimationFrame(tick);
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

    audio.addEventListener('loadedmetadata', function () {
      callbacks.onTime(audio.currentTime || 0, audio.duration || 0);
    });
    audio.addEventListener('timeupdate', function () {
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
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          audio.currentTime = Math.max(0, Math.min(1, ratio)) * audio.duration;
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
      destroy: function () {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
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

  /* ---------- 1. Global Sidebar Music Player ---------- */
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
    var elTitle = document.getElementById('mplayer-title');
    var elArtist = document.getElementById('mplayer-artist');
    var elProgress = document.getElementById('mplayer-progress');
    var elProgressBar = document.getElementById('mplayer-progress-bar');
    var elCurrent = document.getElementById('mplayer-current');
    var elDuration = document.getElementById('mplayer-duration');
    var elPlay = document.getElementById('mplayer-play');
    var elPlayIcon = document.getElementById('mplayer-play-icon');
    var elPrev = document.getElementById('mplayer-prev');
    var elNext = document.getElementById('mplayer-next');
    var elMode = document.getElementById('mplayer-mode');
    var elMute = document.getElementById('mplayer-mute');
    var elMuteIcon = document.getElementById('mplayer-mute-icon');
    var elListToggle = document.getElementById('mplayer-list-toggle');
    var elPlaylist = document.getElementById('mplayer-playlist');
    var elStatus = document.getElementById('mplayer-status');

    var modes = [
      { id: 'order', icon: 'fas fa-redo', label: '顺序循环' },
      { id: 'single', icon: 'fas fa-sync-alt', label: '单曲循环' },
      { id: 'shuffle', icon: 'fas fa-random', label: '随机播放' }
    ];
    var modeIdx = parseInt(localStorage.getItem('mplayer_mode') || '0', 10) % modes.length;
    if (isNaN(modeIdx) || modeIdx < 0) modeIdx = 0;

    var currentIndex = 0;
    var isPlaying = false;
    var isMuted = false;
    var engine = null;

    var controller = {
      pauseExternal: function () {
        if (isPlaying) pause();
      }
    };

    function setPlayingUI(playing) {
      isPlaying = playing;
      root.classList.toggle('is-playing', playing);
      elPlayIcon.className = playing ? 'fas fa-pause' : 'fas fa-play';
    }

    function updateModeUI() {
      var m = modes[modeIdx];
      elMode.title = m.label;
      elMode.setAttribute('aria-label', m.label);
      elMode.innerHTML = '<i class="' + m.icon + '"></i>';
      elMode.classList.toggle('is-active', modeIdx !== 0);
    }

    function updateCover(coverUrl, title) {
      if (coverUrl) {
        elCover.innerHTML = '<img src="' + coverUrl + '" alt="' + (title || '') + '" loading="lazy" />';
      } else {
        elCover.innerHTML = '<i class="fas fa-compact-disc mplayer__disc-icon"></i>';
      }
    }

    function updatePlaylistHighlight() {
      var items = elPlaylist.querySelectorAll('.mplayer__track');
      items.forEach(function (item, idx) {
        item.classList.toggle('is-active', idx === currentIndex);
      });
    }

    function loadTrack(index, autoPlay) {
      if (engine) {
        engine.destroy();
        engine = null;
      }
      currentIndex = (index + tracks.length) % tracks.length;
      var track = tracks[currentIndex];
      elTitle.textContent = track.title || 'Untitled';
      elArtist.textContent = track.artist || '';
      elStatus.textContent = '';
      elProgressBar.style.width = '0%';
      elCurrent.textContent = '00:00';
      elDuration.textContent = '00:00';
      updateCover(track.cover, track.title);
      updatePlaylistHighlight();

      engine = createTrackPlayer(track.url, {
        onTime: function (cur, dur) {
          elCurrent.textContent = formatTime(cur);
          elDuration.textContent = formatTime(dur);
          var pct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;
          elProgressBar.style.width = pct.toFixed(2) + '%';
          elProgress.setAttribute('aria-valuenow', String(Math.round(pct)));
        },
        onEnded: function () {
          var mode = modes[modeIdx].id;
          if (mode === 'single') {
            loadTrack(currentIndex, true);
          } else if (mode === 'shuffle' && tracks.length > 1) {
            var next = currentIndex;
            while (next === currentIndex) {
              next = Math.floor(Math.random() * tracks.length);
            }
            loadTrack(next, true);
          } else {
            loadTrack(currentIndex + 1, true);
          }
        },
        onError: function () {
          setPlayingUI(false);
          elStatus.textContent = '音频加载失败，请检查 R2 链接';
        }
      });
      engine.setMuted(isMuted);

      if (autoPlay) {
        play();
      } else {
        setPlayingUI(false);
      }
    }

    function play() {
      if (!engine) return;
      claimPlayback(controller);
      elStatus.textContent = '';
      var p = engine.play();
      if (p && typeof p.then === 'function') {
        p.then(function () {
          setPlayingUI(true);
        }).catch(function () {
          setPlayingUI(false);
          elStatus.textContent = '点击播放按钮以开始播放';
        });
      } else {
        setPlayingUI(true);
      }
    }

    function pause() {
      if (engine) engine.pause();
      setPlayingUI(false);
    }

    elPlay.addEventListener('click', function () {
      if (isPlaying) pause();
      else play();
    });

    elPrev.addEventListener('click', function () {
      loadTrack(currentIndex - 1, isPlaying);
    });

    elNext.addEventListener('click', function () {
      loadTrack(currentIndex + 1, isPlaying);
    });

    elMode.addEventListener('click', function () {
      modeIdx = (modeIdx + 1) % modes.length;
      localStorage.setItem('mplayer_mode', String(modeIdx));
      updateModeUI();
    });

    elMute.addEventListener('click', function () {
      isMuted = !isMuted;
      if (engine) engine.setMuted(isMuted);
      elMuteIcon.className = isMuted ? 'fas fa-volume-mute' : 'fas fa-volume-up';
      elMute.classList.toggle('is-active', isMuted);
    });

    elListToggle.addEventListener('click', function () {
      var open = elPlaylist.hasAttribute('hidden');
      if (open) elPlaylist.removeAttribute('hidden');
      else elPlaylist.setAttribute('hidden', '');
      elListToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      elListToggle.classList.toggle('is-active', open);
    });

    elPlaylist.addEventListener('click', function (e) {
      var li = e.target.closest('.mplayer__track');
      if (!li) return;
      var idx = parseInt(li.dataset.index, 10);
      if (!isNaN(idx)) {
        loadTrack(idx, true);
      }
    });

    elProgress.addEventListener('click', function (e) {
      if (!engine) return;
      var rect = elProgress.getBoundingClientRect();
      if (rect.width <= 0) return;
      var ratio = (e.clientX - rect.left) / rect.width;
      engine.seek(ratio);
    });

    updateModeUI();
    loadTrack(0, false);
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
      var bar = card.querySelector('.mcard__progress-bar');
      var progress = card.querySelector('.mcard__progress');
      var elCur = card.querySelector('.mcard__current');
      var elDur = card.querySelector('.mcard__duration');
      if (!src || !btn) return;

      var playing = false;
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
            if (elCur) elCur.textContent = formatTime(cur);
            if (elDur) elDur.textContent = formatTime(dur);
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

  /* ---------- 3. Seamless PJAX Navigation (keep sidebar player alive) ---------- */
  function rebindMainContent(mainEl) {
    var burgers = mainEl.querySelectorAll('.navbar-burger');
    var nav = mainEl.querySelector('nav');
    burgers.forEach(function (burger) {
      burger.addEventListener('click', function () {
        burger.classList.toggle('nav--active');
        if (nav) nav.classList.toggle('nav--active');
      });
    });

    var themeBtn = mainEl.querySelector('.themeswitch');
    if (themeBtn && typeof window.switchTheme === 'function') {
      themeBtn.addEventListener('click', window.switchTheme, false);
    }

    if (typeof window.mediumZoom === 'function') {
      window.mediumZoom(mainEl.querySelectorAll('div.post__content img'));
    }

    if (typeof window.renderMathInElement === 'function') {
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

  function navigateTo(url, pushState) {
    var mainEl = document.querySelector('main.wrapper__main');
    if (!mainEl) {
      window.location.href = url;
      return;
    }

    mainEl.classList.add('is-navigating');
    fetch(url, { headers: { 'X-Requested-With': 'mplayer-pjax' } })
      .then(function (resp) {
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        return resp.text();
      })
      .then(function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var nextMain = doc.querySelector('main.wrapper__main');
        if (!nextMain) throw new Error('No main element');

        mainEl.className = nextMain.className;
        mainEl.innerHTML = nextMain.innerHTML;
        document.title = doc.title || document.title;

        if (pushState) {
          window.history.pushState({ pjax: true, url: url }, document.title, url);
        }

        rebindMainContent(mainEl);

        var parsedUrl = new URL(url, window.location.href);
        if (parsedUrl.hash) {
          var anchorTarget = document.getElementById(parsedUrl.hash.slice(1));
          if (anchorTarget) {
            anchorTarget.scrollIntoView();
            return;
          }
        }
        window.scrollTo({ top: 0, behavior: 'auto' });
      })
      .catch(function () {
        window.location.href = url;
      });
  }

  function initSeamlessNav() {
    if (!document.getElementById('mplayer')) return;
    if (!window.history || !window.history.pushState || !window.DOMParser) return;

    document.addEventListener('click', function (event) {
      var anchor = event.target.closest('a');
      if (!shouldInterceptLink(anchor, event)) return;
      event.preventDefault();
      navigateTo(anchor.href, true);
    });

    window.addEventListener('popstate', function () {
      navigateTo(window.location.href, false);
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    initSidebarPlayer();
    initInlinePlayers(document);
    initSeamlessNav();
  });
})();
