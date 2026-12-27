/* =====================================================================
   SEDLÁK – automatické akvarelové vsáknutí ilustrací a postupné "psaní" textů
   - spouští se IntersectionObserverem (ne pohybem myši)
   - při odscrollování se efekty plynule couvnou a při návratu přehrají znovu
   - ochrany: watchdog, sanity kontrola po scrollu, finální dokončení po čase,
     automatické vypnutí při jakékoli chybě (nic nezůstane neviditelné)
   Seznamy selektorů musí odpovídat assets/sedlak-reveal.css.
   ===================================================================== */
(function () {
  'use strict';

  var root = document.documentElement;
  if (!root.classList.contains('rv-js')) return;

  function bail() {
    root.classList.remove('rv-js');
    root.classList.remove('rv-light');
  }

  if (!('IntersectionObserver' in window) || !window.requestAnimationFrame || !window.CSS || !CSS.supports ||
      !(CSS.supports('mask-image', 'linear-gradient(#000, #000)') || CSS.supports('-webkit-mask-image', 'linear-gradient(#000, #000)'))) {
    bail();
    return;
  }

  try {
    init();
    window.__rvOK = true;
  } catch (err) {
    bail();
    if (window.console && console.warn) console.warn('sedlak-reveal vypnut:', err);
  }

  function init() {
    var KINDS = {
      wash: [
        '.intro-palava', '.intro-vinohrady', '.family-trees-bg', '.family-hills-bg',
        '.terroir-horizon-bg', '.terroir-trees-bg',
        '.c-layer-palava', '.c-layer-vinohrady', '.c-layer-sun',
        '.contact-hills', '.collection-ribbon', '.mobile-bottom-ribbon', '.detail-ribbon'
      ],
      ink: ['.intro-sedlak', '.family-water-img', '.terroir-riders-img', '.contact-carriage'],
      head: [
        '.intro-logo-heading', '.family-heading', '.terroir-heading', '.family-lead',
        '.c-text-label', '.collection-title', '.detail-wine-title', '.detail-varietals',
        '.detail-meta', '.contact-col h3', '.contact-footer p'
      ],
      block: [
        '.family-copy > p', '.terroir-copy > p', '.c-discover-hint',
        '.collection-desc p', '.detail-description p', '.contact-col p'
      ]
    };
    var KIND_SEL = {};
    var ALL = [];
    Object.keys(KINDS).forEach(function (k) {
      KIND_SEL[k] = KINDS[k].join(',');
      ALL = ALL.concat(KINDS[k]);
    });
    var ALL_SEL = ALL.join(',');
    var KIND_ORDER = ['wash', 'ink', 'head', 'block'];

    var BASE_DUR = { wash: 1250, ink: 1350, head: 900, block: 850 };

    // ---------- režim (lehká varianta pro slabší zařízení / reduced motion) ----------
    var mqReduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var reduced = false;
    var light = false;
    var durScale = 1;

    function applyMode() {
      var nav = navigator;
      var lowEnd = (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4) ||
        (nav.deviceMemory && nav.deviceMemory <= 2) ||
        (nav.connection && nav.connection.saveData);
      reduced = !!(mqReduce && mqReduce.matches);
      light = reduced || !!lowEnd || window.innerWidth <= 860;
      durScale = reduced ? 0.35 : 1;
      root.classList.toggle('rv-light', light);
      root.style.setProperty('--rv-shift', reduced ? '0px' : (light ? '6px' : '10px'));
    }
    applyMode();
    if (mqReduce && mqReduce.addEventListener) mqReduce.addEventListener('change', applyMode);
    window.addEventListener('resize', applyMode, { passive: true });

    // ---------- tween engine ----------
    var active = [];
    var rafId = 0;

    function easeOut(p) { return 1 - Math.pow(1 - p, 3); }
    function easeInOut(p) { return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; }

    function setV(it, v) {
      it.v = v;
      var s = it.el.style;
      s.setProperty('--rv', v.toFixed(4));
      s.setProperty('--ra', Math.min(1, v * 1.7).toFixed(4));
    }

    function finish(it) {
      if (it.v >= 0.999) {
        it.v = 1;
        it.el.style.setProperty('--rv', '1');
        it.el.style.setProperty('--ra', '1');
        it.el.classList.add('rv-done');
        it.el.classList.remove('rv-sat');
      }
    }

    function unfinish(it) {
      if (it.el.classList.contains('rv-done')) {
        setV(it, it.v);
        if (it.sat) it.el.classList.add('rv-sat');
        it.el.classList.remove('rv-done');
      }
    }

    function schedule() {
      if (!rafId) rafId = window.requestAnimationFrame(tick);
    }

    function tick(now) {
      rafId = 0;
      for (var i = active.length - 1; i >= 0; i -= 1) {
        var it = active[i];
        var p = (now - it.t0) / it.dur;
        if (p <= 0) continue;
        if (p >= 1) {
          setV(it, it.to);
          finish(it);
          it.on = false;
          active.splice(i, 1);
          continue;
        }
        var e = it.to > it.from ? easeOut(p) : easeInOut(p);
        setV(it, it.from + (it.to - it.from) * e);
      }
      if (active.length) schedule();
    }

    function tweenTo(it, to, delay, dur) {
      if (!it.on && it.v === to) {
        if (to === 1) finish(it);
        return;
      }
      unfinish(it);
      it.from = it.v;
      it.to = to;
      it.t0 = performance.now() + delay;
      it.dur = Math.max(140, dur * durScale * Math.abs(to - it.v));
      if (!it.on) {
        it.on = true;
        active.push(it);
      }
      schedule();
    }

    function completeNow(it) {
      var idx = active.indexOf(it);
      if (idx >= 0) active.splice(idx, 1);
      it.on = false;
      setV(it, it.to === 0 ? 0 : 1);
      finish(it);
    }

    // ---------- scény ----------
    var scenes = [];

    function addScene(el, mode, base) {
      if (!el || el.__rvScene) return null;
      var sc = { el: el, mode: mode, base: base || 0, items: [], in: false, gate: true, wd: 0 };
      el.__rvScene = sc;
      scenes.push(sc);
      return sc;
    }

    function kindOf(el) {
      for (var i = 0; i < KIND_ORDER.length; i += 1) {
        if (el.matches(KIND_SEL[KIND_ORDER[i]])) return KIND_ORDER[i];
      }
      return null;
    }

    function collect(sc) {
      var fresh = [];
      var list = sc.el.querySelectorAll(ALL_SEL);
      for (var i = 0; i < list.length; i += 1) {
        var el = list[i];
        if (el.__rvItem) continue;
        var kind = kindOf(el);
        if (!kind) continue;
        var it = { el: el, kind: kind, v: 0, from: 0, to: 0, t0: 0, dur: 0, on: false, delay: 0, sat: false };
        if (!light && (kind === 'wash' || kind === 'ink')) {
          try {
            if (window.getComputedStyle(el).filter === 'none') {
              it.sat = true;
              el.classList.add('rv-sat');
            }
          } catch (e) { /* ignore */ }
        }
        el.__rvItem = it;
        sc.items.push(it);
        fresh.push(it);
      }
      // zpoždění: ilustrace hned, texty ~200 ms za nimi
      var art = 0;
      var txt = 0;
      sc.items.forEach(function (it2) {
        if (it2.kind === 'wash' || it2.kind === 'ink') {
          it2.delay = Math.min(art * 120, 480);
          art += 1;
        } else {
          it2.delay = 200 + Math.min(txt * 130, 700);
          txt += 1;
        }
      });
      return fresh;
    }

    function startWatchdog(sc) {
      window.clearTimeout(sc.wd);
      sc.wd = window.setTimeout(function () {
        if (sc.in) finishScene(sc);
      }, 4200 + sc.base);
    }

    function finishScene(sc) {
      sc.items.forEach(function (it) { completeNow(it); });
    }

    function setIn(sc, on, revDelay) {
      if (sc.in === on) return;
      sc.in = on;
      collect(sc);
      sc.items.forEach(function (it) {
        if (on) {
          tweenTo(it, 1, it.delay + sc.base, BASE_DUR[it.kind]);
        } else {
          tweenTo(it, 0, revDelay || 0, BASE_DUR[it.kind] * 0.5);
        }
      });
      if (on) startWatchdog(sc); else window.clearTimeout(sc.wd);
    }

    function topUp(sc) {
      // dohlédne nově vložené prvky (např. texty doplněné skriptem)
      var fresh = collect(sc);
      if (sc.in) {
        fresh.forEach(function (it) { tweenTo(it, 1, it.delay + sc.base, BASE_DUR[it.kind]); });
        if (fresh.length) startWatchdog(sc);
      }
    }

    // ---------- viditelnost scén ----------
    function areaRatio(rect) {
      var vw = window.innerWidth || root.clientWidth;
      var vh = window.innerHeight || root.clientHeight;
      var w = Math.max(0, Math.min(rect.right, vw) - Math.max(rect.left, 0));
      var h = Math.max(0, Math.min(rect.bottom, vh) - Math.max(rect.top, 0));
      var elArea = Math.max(1, rect.width * rect.height);
      return (w * h) / Math.min(elArea, vw * vh);
    }

    function desired(sc) {
      if (sc.mode === 'page') return true;
      if (sc.mode === 'slide') return sc.el.classList.contains('is-active') && sc.gate;
      return areaRatio(sc.el.getBoundingClientRect()) >= 0.25;
    }

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        var sc = e.target.__rvScene;
        if (!sc || sc.mode !== 'io') return;
        if (e.isIntersecting && (e.intersectionRatio >= 0.25 || areaRatio(e.boundingClientRect) >= 0.25)) {
          setIn(sc, true);
        } else if (!e.isIntersecting) {
          setIn(sc, false, 0);
        }
      });
    }, { threshold: [0, 0.1, 0.25, 0.5, 0.75] });

    function evalSlide(sc) {
      var want = sc.el.classList.contains('is-active') && sc.gate;
      if (want) setIn(sc, true);
      else if (sc.in) setIn(sc, false, 350);
    }

    function sanity() {
      scenes.forEach(function (sc) {
        if (sc.mode === 'io') {
          if (!sc.in && desired(sc)) setIn(sc, true);
        } else if (sc.mode === 'slide') {
          if (!sc.in && desired(sc)) setIn(sc, true);
        } else if (!sc.in) {
          setIn(sc, true);
        }
        if (sc.in) topUp(sc);
      });
    }

    // ---------- registrace scén ----------
    var onPage = !!document.querySelector('.horizontal-stage, .collections-stage');

    ['.panel-intro', '.panel-family', '.panel-terroir', '.contact-section'].forEach(function (sel) {
      var els = document.querySelectorAll(sel);
      for (var i = 0; i < els.length; i += 1) {
        var sc = addScene(els[i], 'io', 0);
        if (sc) io.observe(els[i]);
      }
    });

    var slideEls = document.querySelectorAll('.collection-slide');
    var slideScenes = [];
    var mo = window.MutationObserver ? new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        var sc = m.target.__rvScene;
        if (sc) evalSlide(sc);
      });
    }) : null;
    for (var s = 0; s < slideEls.length; s += 1) {
      var ss = addScene(slideEls[s], 'slide', 0);
      if (ss) {
        slideScenes.push(ss);
        ss.gate = false;
        if (mo) mo.observe(slideEls[s], { attributes: true, attributeFilter: ['class'] });
      }
    }
    var sticky = document.getElementById('collectionsSticky');
    if (sticky && slideScenes.length) {
      var gateIO = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          var vis = e.isIntersecting && (e.intersectionRatio >= 0.25 || areaRatio(e.boundingClientRect) >= 0.25);
          slideScenes.forEach(function (sc) { sc.gate = vis; evalSlide(sc); });
        });
      }, { threshold: [0, 0.25, 0.5] });
      gateIO.observe(sticky);
    } else {
      slideScenes.forEach(function (sc) { sc.gate = true; });
    }

    if (!onPage) {
      var pageEl = document.querySelector('body.collection-page, body.detail-page') || document.body;
      var pg = addScene(pageEl, 'page', 320);
      if (pg) {
        window.setTimeout(function () { setIn(pg, true); }, 30);
        window.setTimeout(function () { topUp(pg); }, 700);
        window.setTimeout(function () { topUp(pg); }, 1900);
      }
    }

    // ---------- ochrana použitelnosti ----------
    var sanityTimer = 0;
    function queueSanity() {
      window.clearTimeout(sanityTimer);
      sanityTimer = window.setTimeout(sanity, 220);
    }
    window.addEventListener('scroll', queueSanity, { passive: true });
    window.addEventListener('resize', queueSanity, { passive: true });
    window.addEventListener('orientationchange', queueSanity);
    window.addEventListener('hashchange', queueSanity);
    window.addEventListener('load', function () {
      sanity();
      window.setTimeout(sanity, 1200);
    });
    window.addEventListener('pageshow', function () {
      sanity();
      scenes.forEach(function (sc) { if (sc.in) finishScene(sc); });
    });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        sanity();
        window.setTimeout(function () { scenes.forEach(function (sc) { if (sc.in) finishScene(sc); }); }, 1800);
      }
    });

    // úvodní vyhodnocení (po prvním vykreslení hlavní stránky)
    slideScenes.forEach(function (sc) { evalSlide(sc); });
    sanity();
    window.setTimeout(sanity, 400);
  }
})();
