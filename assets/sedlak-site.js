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

  if (document.readyState === 'complete') {
    preloadTransitions();
  } else {
    window.addEventListener('load', preloadTransitions);
  }
})();
