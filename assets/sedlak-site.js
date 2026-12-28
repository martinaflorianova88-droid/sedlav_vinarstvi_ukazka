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
        }, 720);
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

    var staggerMs = 160;
    var slideDurationMs = 640;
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
    file = file.replace(/^icone[\s_-]+/i, '');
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

  // Mobilní karusel (prostřední lahev vždy největší + swipe + název pod středem; 2 lahve vycentrované jako pár)
  if (document.body && document.body.classList.contains('collection-page')) {
    var rowEl = document.querySelector('.bottles-row');
    var cards = rowEl ? Array.from(rowEl.querySelectorAll('.bottle-card')) : [];
    var mobileLabelEl = document.querySelector('.mobile-active-wine-name');
    var bottomRibbonEl = document.querySelector('.mobile-bottom-ribbon');
    var isTwoBottlePair = cards.length === 2;
    var userInteracted = false;
    var carouselRafId = null;

    function centerInitialCarouselCard() {
      if (!rowEl || window.innerWidth > 860 || isTwoBottlePair || userInteracted) return;
      var initialIdx = cards.length >= 5 ? 2 : (cards.length === 3 ? 1 : 0);
      var targetCard = cards[initialIdx];
      if (targetCard) {
        var initLeft = targetCard.offsetLeft - (rowEl.clientWidth - targetCard.offsetWidth) / 2;
        rowEl.scrollLeft = Math.max(0, initLeft);
      }
      updateMobileCarousel();
    }

    function setupMobileSlotSize() {
      if (!rowEl || cards.length === 0) return;
      if (window.innerWidth > 860) {
        rowEl.classList.remove('is-two-bottles');
        cards.forEach(function (card) {
          card.style.removeProperty('z-index');
          var fig = card.querySelector('.bottle-figure');
          if (fig) {
            fig.style.removeProperty('--m-scale');
            fig.style.removeProperty('--m-dy');
          }
        });
        userInteracted = false;
        return;
      }

      if (isTwoBottlePair) {
        rowEl.classList.add('is-two-bottles');
        rowEl.style.removeProperty('--mobile-slot');
        updateMobileCarousel();
        return;
      }

      rowEl.classList.remove('is-two-bottles');
      var slotVw = cards.length >= 4 ? '19vw' : '26vw';
      rowEl.style.setProperty('--mobile-slot', slotVw);

      centerInitialCarouselCard();
      window.requestAnimationFrame(centerInitialCarouselCard);
    }

    function updateMobileCarousel() {
      carouselRafId = null;
      if (!rowEl || window.innerWidth > 860 || cards.length === 0) return;

      if (isTwoBottlePair) {
        cards.forEach(function (card) {
          card.style.zIndex = '16';
          var fig = card.querySelector('.bottle-figure');
          if (fig) {
            fig.style.setProperty('--m-scale', '1');
            fig.style.setProperty('--m-dy', '0px');
          }
        });
        if (mobileLabelEl) {
          var names = cards.map(function (c) {
            var img = c.querySelector('.bottle-img');
            return cleanWineNameFromSrc(img && img.getAttribute('src'));
          }).filter(Boolean);
          mobileLabelEl.textContent = names.join('  ·  ');
        }
        return;
      }

      var centerX = rowEl.scrollLeft + rowEl.clientWidth / 2;
      var slotW = cards[0].getBoundingClientRect().width || (window.innerWidth * 0.19);
      var bestCard = cards[0];
      var bestDist = Infinity;

      cards.forEach(function (card) {
        var cardCenter = card.offsetLeft + card.offsetWidth / 2;
        var d = Math.abs((cardCenter - centerX) / Math.max(1, slotW));
        var norm = Math.max(0, 1 - Math.min(2.15, d) / 2.15);
        var sCurve = 0.5 - 0.5 * Math.cos(Math.PI * norm);
        var scale = 0.80 + 0.48 * sCurve;
        var dNear = Math.max(0, 1 - d);
        var dy = 14 * (0.5 - 0.5 * Math.cos(Math.PI * dNear));

        var fig = card.querySelector('.bottle-figure');
        if (fig) {
          fig.style.setProperty('--m-scale', scale.toFixed(3));
          fig.style.setProperty('--m-dy', dy.toFixed(1) + 'px');
        }
        card.style.zIndex = String(Math.round(30 - d * 6));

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
      return bestCard;
    }

    var rowSettleRaf = null;
    var rowSettleTimer = null;
    var isTouchingRow = false;

    function easeInOutQuartRow(t) {
      return t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
    }

    function cancelRowSettle() {
      if (rowSettleTimer !== null) {
        window.clearTimeout(rowSettleTimer);
        rowSettleTimer = null;
      }
      if (rowSettleRaf !== null) {
        window.cancelAnimationFrame(rowSettleRaf);
        rowSettleRaf = null;
      }
    }

    function settleRowToNearest() {
      rowSettleTimer = null;
      if (!rowEl || window.innerWidth > 860 || isTwoBottlePair || isTouchingRow || reducedMotion) return;
      var targetCard = updateMobileCarousel();
      if (!targetCard) return;

      var targetLeft = Math.max(0, targetCard.offsetLeft - (rowEl.clientWidth - targetCard.offsetWidth) / 2);
      var startLeft = rowEl.scrollLeft;
      var delta = targetLeft - startLeft;
      if (Math.abs(delta) < 2) return;

      var startTime = performance.now();
      var duration = 600;
      function step(now) {
        var t = Math.min(1, (now - startTime) / duration);
        var eased = easeInOutQuartRow(t);
        rowEl.scrollLeft = startLeft + delta * eased;
        updateMobileCarousel();
        if (t < 1) {
          rowSettleRaf = window.requestAnimationFrame(step);
        } else {
          rowSettleRaf = null;
        }
      }
      rowSettleRaf = window.requestAnimationFrame(step);
    }

    function scheduleRowSettle(delayMs) {
      if (rowSettleTimer !== null) {
        window.clearTimeout(rowSettleTimer);
      }
      if (!rowEl || window.innerWidth > 860 || isTwoBottlePair || isTouchingRow || reducedMotion) return;
      rowSettleTimer = window.setTimeout(settleRowToNearest, delayMs || 130);
    }

    function scheduleCarouselUpdate() {
      if (carouselRafId === null) {
        carouselRafId = window.requestAnimationFrame(updateMobileCarousel);
      }
      if (rowSettleRaf === null && !isTouchingRow) {
        scheduleRowSettle(140);
      }
    }

    if (rowEl) {
      var dragState = { active: false, pointerId: null, startX: 0, startScroll: 0, moved: false };
      var suppressClickUntil = 0;

      rowEl.addEventListener('dragstart', function (e) {
        e.preventDefault();
      });

      rowEl.addEventListener('touchstart', function () {
        userInteracted = true;
        isTouchingRow = true;
        cancelRowSettle();
      }, { passive: true });

      rowEl.addEventListener('touchend', function () {
        isTouchingRow = false;
        scheduleRowSettle(110);
      }, { passive: true });

      rowEl.addEventListener('touchcancel', function () {
        isTouchingRow = false;
        scheduleRowSettle(110);
      }, { passive: true });

      rowEl.addEventListener('pointerdown', function (e) {
        userInteracted = true;
        if (window.innerWidth > 860 || isTwoBottlePair || e.pointerType === 'touch') return;
        cancelRowSettle();
        dragState.active = true;
        dragState.pointerId = e.pointerId;
        dragState.startX = e.clientX;
        dragState.startScroll = rowEl.scrollLeft;
        dragState.moved = false;
      });

      window.addEventListener('pointermove', function (e) {
        if (!dragState.active || e.pointerId !== dragState.pointerId) return;
        var dx = e.clientX - dragState.startX;
        if (Math.abs(dx) > 6) dragState.moved = true;
        rowEl.scrollLeft = dragState.startScroll - dx;
      }, { passive: true });

      function endPointerDrag(e) {
        if (!dragState.active || (e && e.pointerId !== dragState.pointerId)) return;
        dragState.active = false;
        if (dragState.moved) {
          suppressClickUntil = Date.now() + 240;
        }
        updateMobileCarousel();
        scheduleRowSettle(60);
      }

      window.addEventListener('pointerup', endPointerDrag);
      window.addEventListener('pointercancel', endPointerDrag);

      rowEl.addEventListener('click', function (e) {
        if (Date.now() < suppressClickUntil) {
          e.preventDefault();
          e.stopPropagation();
        }
      }, true);

      rowEl.addEventListener('scroll', scheduleCarouselUpdate, { passive: true });
      window.addEventListener('resize', setupMobileSlotSize);
      window.addEventListener('load', setupMobileSlotSize);
      setupMobileSlotSize();
    }
  }

  var finePtrQuery = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)');

  function initSafeParallax(layers, maxX, maxY) {
    if (!layers || layers.length === 0) return;
    var st = { tx: 0, ty: 0, cx: 0, cy: 0, rafId: null };

    function canHover() {
      return window.innerWidth > 860 && !reducedMotion && (!finePtrQuery || finePtrQuery.matches);
    }

    function apply() {
      st.rafId = null;
      if (reducedMotion) {
        layers.forEach(function (item) {
          item.el.style.setProperty('--cpx', '0px');
          item.el.style.setProperty('--cpy', '0px');
        });
        return;
      }

      if (canHover()) {
        st.cx += (st.tx - st.cx) * 0.052;
        st.cy += (st.ty - st.cy) * 0.052;
      } else {
        st.cx = 0;
        st.cy = 0;
      }

      var sy = Math.max(-160, Math.min(160, window.scrollY || 0));
      var gain = window.innerWidth <= 860 ? 0.65 : 1;

      layers.forEach(function (item) {
        var px = Math.max(-maxX, Math.min(maxX, st.cx * item.hx));
        var py = Math.max(-maxY, Math.min(maxY, st.cy * item.hy + sy * item.sy * gain));
        item.el.style.setProperty('--cpx', px.toFixed(2) + 'px');
        item.el.style.setProperty('--cpy', py.toFixed(2) + 'px');
      });

      if (canHover() && (Math.abs(st.tx - st.cx) > 0.002 || Math.abs(st.ty - st.cy) > 0.002)) {
        st.rafId = window.requestAnimationFrame(apply);
      }
    }

    function schedule() {
      if (st.rafId === null) {
        st.rafId = window.requestAnimationFrame(apply);
      }
    }

    document.addEventListener('mousemove', function (e) {
      if (!canHover()) return;
      var vw = window.innerWidth || 1;
      var vh = window.innerHeight || 1;
      st.tx = Math.max(-1, Math.min(1, (e.clientX / vw - 0.5) * 2));
      st.ty = Math.max(-1, Math.min(1, (e.clientY / vh - 0.5) * 2));
      schedule();
    }, { passive: true });

    document.addEventListener('mouseleave', function () {
      st.tx = 0;
      st.ty = 0;
      schedule();
    });

    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    schedule();
  }

  // Jemný paralax pozadí a textů na podstránkách kolekcí (lahve stabilní v popředí, bez odkrytých okrajů)
  if (document.body && document.body.classList.contains('collection-page')) {
    var ribbonEl = document.querySelector('.collection-ribbon');
    var bottomRibbonEl2 = document.querySelector('.mobile-bottom-ribbon');
    var mobileLabelEl2 = document.querySelector('.mobile-active-wine-name');
    var titleEl = document.querySelector('.collection-title-row') || document.querySelector('.collection-title');
    var subtitleEl = document.querySelector('.collection-subtitle');
    var descEl = document.querySelector('.collection-desc');

    var cLayers = [];
    if (ribbonEl) cLayers.push({ el: ribbonEl, hx: 14, hy: 7, sy: -0.055 });
    if (bottomRibbonEl2) cLayers.push({ el: bottomRibbonEl2, hx: 10, hy: 5, sy: -0.04 });
    if (mobileLabelEl2) cLayers.push({ el: mobileLabelEl2, hx: -2, hy: -1, sy: 0.015 });
    if (titleEl) cLayers.push({ el: titleEl, hx: -5, hy: -3, sy: 0.028 });
    if (subtitleEl) cLayers.push({ el: subtitleEl, hx: -3.5, hy: -2, sy: 0.02 });
    if (descEl) cLayers.push({ el: descEl, hx: -3, hy: -2, sy: 0.015 });

    initSafeParallax(cLayers, 14, 10);
  }

  // Jemný paralax na detailech vín (pásek a texty jemně plují v bezpečných limitech, lahev zůstává stabilní v popředí)
  if (document.body && document.body.classList.contains('detail-page')) {
    var dRibbon = document.querySelector('.detail-ribbon');
    var dInfo = document.querySelector('.detail-info');
    var dNav = document.querySelector('.detail-nav-rows');
    var dLayers = [];
    if (dRibbon) dLayers.push({ el: dRibbon, hx: 12, hy: 6, sy: -0.045 });
    if (dInfo) dLayers.push({ el: dInfo, hx: -4, hy: -2.5, sy: 0.025 });
    if (dNav) dLayers.push({ el: dNav, hx: -2.5, hy: -1.5, sy: 0.015 });

    initSafeParallax(dLayers, 12, 9);
  }

  if (document.readyState === 'complete') {
    preloadTransitions();
  } else {
    window.addEventListener('load', preloadTransitions);
  }
})();
