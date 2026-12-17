(function () {
  'use strict';

  var basePrefix = (document.body && document.body.getAttribute('data-base')) || '';
  var REVEAL_KEY = 'sedlakSwipeRevealMode';
  var TRANSITIONS = {
    'to-collection': [
      'images/prechody/z-nazvu-do-kolekce/1.jpg',
      'images/prechody/z-nazvu-do-kolekce/2.jpg',
      'images/prechody/z-nazvu-do-kolekce/3.jpg',
      'images/prechody/z-nazvu-do-kolekce/4.jpg'
    ],
    'to-wine': [
      'images/prechody/z-kolekce-na-vino/1.jpg',
      'images/prechody/z-kolekce-na-vino/2.jpg',
      'images/prechody/z-kolekce-na-vino/3.jpg',
      'images/prechody/z-kolekce-na-vino/4.jpg'
    ]
  };

  var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var activeNavigation = false;

  // Pokud jsme přišli ze swipe přechodu, odhalíme novou stránku odsunutím 4. barvy
  try {
    var incomingMode = window.sessionStorage.getItem(REVEAL_KEY);
    if (incomingMode && TRANSITIONS[incomingMode]) {
      window.sessionStorage.removeItem(REVEAL_KEY);
      if (!reducedMotion) {
        var revealEl = document.createElement('div');
        revealEl.className = 'swipe-reveal-panel';
        revealEl.style.backgroundImage = 'url("' + basePrefix + TRANSITIONS[incomingMode][3] + '")';
        document.body.appendChild(revealEl);

        window.requestAnimationFrame(function () {
          window.requestAnimationFrame(function () {
            revealEl.classList.add('is-leaving');
          });
        });

        window.setTimeout(function () {
          if (revealEl.parentNode) revealEl.parentNode.removeChild(revealEl);
        }, 600);
      }
    }
  } catch (err) {
    // Ignore sessionStorage errors on restricted contexts
  }

  // Při návratu z historie prohlížeče (bfcache) odstraníme případnou zbylou clonu
  window.addEventListener('pageshow', function () {
    activeNavigation = false;
    document.querySelectorAll('.swipe-curtain, .swipe-reveal-panel').forEach(function (el) {
      if (el.parentNode) el.parentNode.removeChild(el);
    });
  });

  // Přednačtení obrázků swipe přechodu na pozadí pro okamžitou plynulost
  function preloadTransitions() {
    var needed = new Set();
    document.querySelectorAll('[data-swipe-transition]').forEach(function (el) {
      var mode = el.getAttribute('data-swipe-transition');
      if (TRANSITIONS[mode]) {
        TRANSITIONS[mode].forEach(function (src) { needed.add(basePrefix + src); });
      }
    });
    needed.forEach(function (src) {
      var img = new Image();
      img.src = src;
    });
  }

  function runSwipeAndNavigate(href, mode) {
    var colors = TRANSITIONS[mode];
    if (!colors || reducedMotion) {
      window.location.href = href;
      return;
    }
    if (activeNavigation) return;
    activeNavigation = true;

    var curtain = document.createElement('div');
    curtain.className = 'swipe-curtain';
    curtain.setAttribute('aria-hidden', 'true');

    var panels = colors.map(function (relSrc, index) {
      var p = document.createElement('div');
      p.className = 'swipe-panel';
      p.style.zIndex = String(index + 1);
      p.style.backgroundImage = 'url("' + basePrefix + relSrc + '")';
      curtain.appendChild(p);
      return p;
    });

    document.body.appendChild(curtain);

    // Přinutíme layout flush před spuštěním animace
    void curtain.offsetWidth;

    var staggerMs = 140;
    var slideDurationMs = 520;
    panels.forEach(function (panel, idx) {
      window.setTimeout(function () {
        panel.classList.add('is-enter');
      }, idx * staggerMs);
    });

    var totalWaitMs = (panels.length - 1) * staggerMs + slideDurationMs + 25;
    window.setTimeout(function () {
      try {
        window.sessionStorage.setItem(REVEAL_KEY, mode);
      } catch (err) {
        // Ignore sessionStorage errors
      }
      window.location.href = href;
    }, totalWaitMs);
  }

  document.addEventListener('click', function (e) {
    var link = e.target && e.target.closest ? e.target.closest('[data-swipe-transition]') : null;
    if (!link) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;

    var href = link.getAttribute('href');
    var mode = link.getAttribute('data-swipe-transition');
    if (!href || !mode) return;

    e.preventDefault();
    runSwipeAndNavigate(href, mode);
  });

  // Doplní vyčištěný název vína z názvu souboru u všech lahví v galerii
  function cleanWineNameFromSrc(src) {
    if (!src) return '';
    var file = decodeURIComponent(src.split('/').pop() || '');
    file = file.replace(/\.[^.]+$/, '');
    file = file.replace(/^\d+[\s_-]*/, '');
    file = file.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    return file;
  }

  document.querySelectorAll('.bottle-card').forEach(function (card) {
    var caption = card.querySelector('.bottle-caption');
    var img = card.querySelector('.bottle-img');
    if (caption && !caption.textContent.trim() && img) {
      caption.textContent = cleanWineNameFromSrc(img.getAttribute('src'));
    }
  });

  // Mobilní 5-lahvový karusel se swipem a názvem prostřední odrůdy + jemný paralax (lahve bez paralaxu)
  if (document.body && document.body.classList.contains('collection-page')) {
    var rowEl = document.querySelector('.bottles-row');
    var cards = rowEl ? Array.from(rowEl.querySelectorAll('.bottle-card')) : [];
    var mobileLabelEl = document.querySelector('.mobile-active-wine-name');
    var bottomRibbonEl = document.querySelector('.mobile-bottom-ribbon');
    var mobileCarouselInit = false;
    var carouselRafId = null;

    function setupMobileSlotSize() {
      if (!rowEl || cards.length === 0) return;
      if (window.innerWidth > 860) {
        cards.forEach(function (card) {
          card.style.removeProperty('z-index');
          var fig = card.querySelector('.bottle-figure');
          if (fig) {
            fig.style.removeProperty('--m-scale');
            fig.style.removeProperty('--m-dy');
          }
        });
        mobileCarouselInit = false;
        return;
      }

      var slotVw = cards.length >= 4 ? '19vw' : (cards.length === 3 ? '25vw' : '32vw');
      rowEl.style.setProperty('--mobile-slot', slotVw);

      if (!mobileCarouselInit) {
        mobileCarouselInit = true;
        var initialIdx = cards.length >= 5 ? 2 : (cards.length === 3 ? 1 : 0);
        var targetCard = cards[initialIdx];
        if (targetCard) {
          var initLeft = targetCard.offsetLeft - (rowEl.clientWidth - targetCard.offsetWidth) / 2;
          rowEl.scrollLeft = Math.max(0, initLeft);
        }
      }
      updateMobileCarousel();
    }

    function updateMobileCarousel() {
      carouselRafId = null;
      if (!rowEl || window.innerWidth > 860 || cards.length === 0) return;

      var centerX = rowEl.scrollLeft + rowEl.clientWidth / 2;
      var slotW = cards[0].getBoundingClientRect().width || (window.innerWidth * 0.19);
      var bestCard = cards[0];
      var bestDist = Infinity;

      cards.forEach(function (card) {
        var cardCenter = card.offsetLeft + card.offsetWidth / 2;
        var d = Math.abs((cardCenter - centerX) / Math.max(1, slotW));
        var norm = Math.max(0, 1 - Math.min(2.2, d) / 2.2);
        var scale = 0.88 + 0.38 * Math.pow(norm, 1.45);
        var dy = 10 * Math.max(0, 1 - d);

        var fig = card.querySelector('.bottle-figure');
        if (fig) {
          fig.style.setProperty('--m-scale', scale.toFixed(3));
          fig.style.setProperty('--m-dy', dy.toFixed(1) + 'px');
        }
        card.style.zIndex = String(Math.round(20 - d * 5));

        if (d < bestDist) {
          bestDist = d;
          bestCard = card;
        }
      });

      if (mobileLabelEl && bestCard) {
        var img = bestCard.querySelector('.bottle-img');
        var name = cleanWineNameFromSrc(img && img.getAttribute('src'));
        if (mobileLabelEl.textContent !== name) {
          mobileLabelEl.textContent = name;
        }
      }
    }

    function scheduleCarouselUpdate() {
      if (carouselRafId === null) {
        carouselRafId = window.requestAnimationFrame(updateMobileCarousel);
      }
    }

    if (rowEl) {
      rowEl.addEventListener('scroll', scheduleCarouselUpdate, { passive: true });
      window.addEventListener('resize', setupMobileSlotSize);
      window.addEventListener('load', setupMobileSlotSize);
      setupMobileSlotSize();
    }

    // Jemný paralax pozadí a textů na podstránkách kolekcí (desktop myš+scroll, mobil jemný scroll; lahve stabilní)
    var ribbonEl = document.querySelector('.collection-ribbon');
    var titleEl = document.querySelector('.collection-title');
    var subtitleEl = document.querySelector('.collection-subtitle');
    var descEl = document.querySelector('.collection-desc');

    var cLayers = [];
    if (ribbonEl) cLayers.push({ el: ribbonEl, hx: 14, hy: 7, sy: -0.055 });
    if (bottomRibbonEl) cLayers.push({ el: bottomRibbonEl, hx: 10, hy: 5, sy: -0.04 });
    if (mobileLabelEl) cLayers.push({ el: mobileLabelEl, hx: -2, hy: -1, sy: 0.015 });
    if (titleEl) cLayers.push({ el: titleEl, hx: -5, hy: -3, sy: 0.028 });
    if (subtitleEl) cLayers.push({ el: subtitleEl, hx: -3.5, hy: -2, sy: 0.02 });
    if (descEl) cLayers.push({ el: descEl, hx: -3, hy: -2, sy: 0.015 });

    var finePtrQuery = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)');
    var pState = { tx: 0, ty: 0, cx: 0, cy: 0, rafId: null };

    function canHoverParallax() {
      return window.innerWidth > 860 && !reducedMotion && (!finePtrQuery || finePtrQuery.matches);
    }

    function applyCollectionParallax() {
      pState.rafId = null;
      if (reducedMotion) {
        cLayers.forEach(function (item) {
          item.el.style.setProperty('--cpx', '0px');
          item.el.style.setProperty('--cpy', '0px');
        });
        return;
      }

      if (canHoverParallax()) {
        pState.cx += (pState.tx - pState.cx) * 0.085;
        pState.cy += (pState.ty - pState.cy) * 0.085;
      } else {
        pState.cx = 0;
        pState.cy = 0;
      }

      var scrollOffset = Math.max(-180, Math.min(180, window.scrollY || 0));
      var scrollGain = window.innerWidth <= 860 ? 0.65 : 1;

      cLayers.forEach(function (item) {
        var px = pState.cx * item.hx;
        var py = pState.cy * item.hy + scrollOffset * item.sy * scrollGain;
        item.el.style.setProperty('--cpx', px.toFixed(2) + 'px');
        item.el.style.setProperty('--cpy', py.toFixed(2) + 'px');
      });

      if (canHoverParallax() && (Math.abs(pState.tx - pState.cx) > 0.002 || Math.abs(pState.ty - pState.cy) > 0.002)) {
        pState.rafId = window.requestAnimationFrame(applyCollectionParallax);
      }
    }

    function scheduleCollectionParallax() {
      if (pState.rafId === null) {
        pState.rafId = window.requestAnimationFrame(applyCollectionParallax);
      }
    }

    document.addEventListener('mousemove', function (e) {
      if (!canHoverParallax()) return;
      var vw = window.innerWidth || 1;
      var vh = window.innerHeight || 1;
      pState.tx = Math.max(-1, Math.min(1, (e.clientX / vw - 0.5) * 2));
      pState.ty = Math.max(-1, Math.min(1, (e.clientY / vh - 0.5) * 2));
      scheduleCollectionParallax();
    }, { passive: true });

    document.addEventListener('mouseleave', function () {
      pState.tx = 0;
      pState.ty = 0;
      scheduleCollectionParallax();
    });

    window.addEventListener('scroll', scheduleCollectionParallax, { passive: true });
    window.addEventListener('resize', scheduleCollectionParallax);
    scheduleCollectionParallax();
  }

  // Jemný scroll paralax na detailech vín (pásek a texty jemně plují, lahev zůstává stabilní)
  if (document.body && document.body.classList.contains('detail-page') && !reducedMotion) {
    var dRibbon = document.querySelector('.detail-ribbon');
    var dInfo = document.querySelector('.detail-info');
    function updateDetailParallax() {
      var sy = Math.max(-140, Math.min(140, window.scrollY || 0));
      if (dRibbon) dRibbon.style.setProperty('--cpy', (sy * -0.05).toFixed(2) + 'px');
      if (dInfo) dInfo.style.setProperty('--cpy', (sy * 0.025).toFixed(2) + 'px');
    }
    window.addEventListener('scroll', updateDetailParallax, { passive: true });
    updateDetailParallax();
  }

  if (document.readyState === 'complete') {
    preloadTransitions();
  } else {
    window.addEventListener('load', preloadTransitions);
  }
})();
