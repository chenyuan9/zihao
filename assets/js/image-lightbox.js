(function () {
  'use strict';

  var overlay = null;
  var imgEl = null;
  var footerEl = null;
  var captionEl = null;
  var counterEl = null;
  var prevBtn = null;
  var nextBtn = null;

  var gallery = [];
  var currentIndex = 0;
  var isOpen = false;
  var touchStartX = 0;
  var touchStartY = 0;
  var lightboxSeq = 0;
  var activeHistoryId = 0;

  function markLightboxPop() {
    window.__lightboxIgnorePop = true;
    window.setTimeout(function () {
      window.__lightboxIgnorePop = false;
    }, 0);
  }

  function ensureOverlay() {
    if (overlay) return;
    overlay = document.createElement('div');
    overlay.className = 'lightbox';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', '图片画廊预览');
    overlay.setAttribute('hidden', '');

    overlay.innerHTML =
      '<button type="button" class="lightbox__nav lightbox__nav--prev" id="lightbox-prev" aria-label="上一张" title="上一张 (←)">' +
      '  <i class="fas fa-chevron-left" aria-hidden="true"></i>' +
      '</button>' +
      '<div class="lightbox__stage">' +
      '  <img class="lightbox__img" id="lightbox-img" alt="" />' +
      '</div>' +
      '<button type="button" class="lightbox__nav lightbox__nav--next" id="lightbox-next" aria-label="下一张" title="下一张 (→)">' +
      '  <i class="fas fa-chevron-right" aria-hidden="true"></i>' +
      '</button>' +
      '<div class="lightbox__footer" id="lightbox-footer">' +
      '  <div class="lightbox__caption" id="lightbox-caption"></div>' +
      '  <span class="lightbox__counter" id="lightbox-counter"></span>' +
      '</div>';

    document.body.appendChild(overlay);

    imgEl = document.getElementById('lightbox-img');
    footerEl = document.getElementById('lightbox-footer');
    captionEl = document.getElementById('lightbox-caption');
    counterEl = document.getElementById('lightbox-counter');
    prevBtn = document.getElementById('lightbox-prev');
    nextBtn = document.getElementById('lightbox-next');

    prevBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      step(-1);
    });
    nextBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      step(1);
    });

    var justSwiped = false;

    overlay.addEventListener('click', function (e) {
      if (justSwiped) {
        justSwiped = false;
        return;
      }
      if (e.target === overlay || e.target === imgEl || e.target.classList.contains('lightbox__stage')) {
        closeLightbox();
      }
    });

    overlay.addEventListener(
      'touchstart',
      function (e) {
        if (!e.touches || e.touches.length !== 1) return;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
      },
      { passive: true }
    );

    overlay.addEventListener(
      'touchend',
      function (e) {
        if (!isOpen || !e.changedTouches || e.changedTouches.length !== 1) return;
        var dx = e.changedTouches[0].clientX - touchStartX;
        var dy = e.changedTouches[0].clientY - touchStartY;
        if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          justSwiped = true;
          if (dx < 0) step(1);
          else step(-1);
          window.setTimeout(function () {
            justSwiped = false;
          }, 250);
        }
      },
      { passive: true }
    );

    document.addEventListener('keydown', function (e) {
      if (!isOpen) return;
      if (e.key === 'Escape') {
        closeLightbox();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        step(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        step(1);
      }
    });
  }

  function preloadNeighbor(idx) {
    if (gallery.length <= 1) return;
    var item = gallery[(idx + gallery.length) % gallery.length];
    if (item && item.src) {
      var pre = new Image();
      pre.src = item.src;
    }
  }

  function renderCurrent() {
    if (!gallery.length) return;
    var item = gallery[currentIndex];
    imgEl.classList.add('is-switching');
    imgEl.src = item.src;
    imgEl.alt = item.alt || '';
    window.requestAnimationFrame(function () {
      imgEl.classList.remove('is-switching');
    });

    var caption = item.title || item.alt || '';
    captionEl.textContent = caption;
    captionEl.style.display = caption ? '' : 'none';

    var multiple = gallery.length > 1;
    counterEl.textContent = multiple ? (currentIndex + 1) + ' / ' + gallery.length : '';
    counterEl.style.display = multiple ? '' : 'none';
    footerEl.style.display = caption || multiple ? '' : 'none';
    prevBtn.style.display = multiple ? '' : 'none';
    nextBtn.style.display = multiple ? '' : 'none';

    preloadNeighbor(currentIndex + 1);
    preloadNeighbor(currentIndex - 1);
  }

  function step(delta) {
    if (gallery.length <= 1) return;
    currentIndex = (currentIndex + delta + gallery.length) % gallery.length;
    renderCurrent();
  }

  function openLightbox(items, index) {
    ensureOverlay();
    gallery = items;
    currentIndex = index;
    isOpen = true;
    renderCurrent();
    overlay.removeAttribute('hidden');
    window.requestAnimationFrame(function () {
      overlay.classList.add('is-open');
    });
    document.documentElement.classList.add('lightbox-open');

    if (!activeHistoryId && window.history && window.history.pushState) {
      lightboxSeq += 1;
      activeHistoryId = lightboxSeq;
      var hashUrl = window.location.pathname + window.location.search + '#lightbox';
      window.history.pushState(
        { lightbox: true, lightboxId: activeHistoryId },
        document.title,
        hashUrl
      );
    }
  }

  function closeLightbox(fromHistory) {
    if (!overlay || !isOpen) return;
    isOpen = false;
    overlay.classList.remove('is-open');
    document.documentElement.classList.remove('lightbox-open');
    window.setTimeout(function () {
      if (!isOpen && overlay) {
        overlay.setAttribute('hidden', '');
      }
    }, 180);

    var expectedId = activeHistoryId;
    activeHistoryId = 0;

    if (!fromHistory && expectedId && window.history && window.history.back) {
      var curState = window.history.state;
      var isLightboxEntry =
        (curState && curState.lightboxId === expectedId) || window.location.hash === '#lightbox';
      if (isLightboxEntry) {
        window.__lightboxClosingPop = true;
        window.history.back();
      }
    }
  }

  function handleHistoryChange() {
    if (isOpen) {
      var curState = window.history && window.history.state;
      if (activeHistoryId && curState && curState.lightboxId === activeHistoryId && window.location.hash === '#lightbox') {
        return;
      }
      activeHistoryId = 0;
      markLightboxPop();
      closeLightbox(true);
      return;
    }
    if (window.__lightboxClosingPop) {
      window.__lightboxClosingPop = false;
      markLightboxPop();
    }
  }

  window.addEventListener('popstate', handleHistoryChange);
  window.addEventListener('hashchange', handleHistoryChange);

  function initImageLightbox(container) {
    var scope = container || document;
    var rawImgs = scope.querySelectorAll('div.post__content img, .gallery-single__body img');
    var imgs = [];
    var seen = new Set();
    rawImgs.forEach(function (img) {
      if (seen.has(img) || img.closest('.mcard')) return;
      seen.add(img);
      imgs.push(img);
    });
    if (!imgs.length) return;

    var items = imgs.map(function (img) {
      return {
        src: img.currentSrc || img.getAttribute('src') || '',
        alt: img.getAttribute('alt') || '',
        title: img.getAttribute('title') || ''
      };
    });

    imgs.forEach(function (img, idx) {
      if (img.dataset.lightboxBound === '1') return;
      img.dataset.lightboxBound = '1';
      img.classList.add('lightbox-trigger');
      img.addEventListener('click', function (e) {
        e.preventDefault();
        openLightbox(items, idx);
      });
    });
  }

  window.initImageLightbox = initImageLightbox;
  window.closeImageLightbox = function () {
    closeLightbox(true);
  };

  document.addEventListener('DOMContentLoaded', function () {
    if (window.location.hash === '#lightbox' && window.history && window.history.replaceState) {
      window.history.replaceState(window.history.state, document.title, window.location.pathname + window.location.search);
    }
    initImageLightbox(document);
  });
})();
