/* =====================================================================
   SEDLÁK – Bleeding Ink akvarelové rozpíjení + dvoufázové kreslení (linka → výplň)
   - čisté akvarelové ilustrace a barevné linky (wash / ribbon):
     vícesměrné šíření pigmentu z více výchozích bodů (CSS maska) kombinované
     s lehkým SVG filtrem (feTurbulence + feDisplacementMap + feGaussianBlur
     + feColorMatrix alpha-prahování) pro kapilární rozpité okraje
   - kombinované ilustrace (ink: sedlák, voda, jezdci, kočár):
     1. fáze (--rl): rychlé vykreslení linky po trase (styl one-line,
        vyšší kontrast a tlumená barva, aby vystoupila kresba)
     2. fáze (--rf): zpožděné akvarelové vsáknutí sytosti/výplně do tvaru
   - po dokončení (rv-done) se masky i SVG filtr zcela odeberou -> 100 % ostré PNG
   - na slabších zařízeních / mobilu běží lehká vícebodová maska bez těžkého šumu
   - kolekce na hlavní straně: jednorázové vsáknutí pozadí, pak jen změna barvy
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
      ink: [
        '.intro-sedlak', '.family-water-img', '.terroir-riders-img', '.contact-carriage',
        '.collection-arrow-link', '.detail-arrow-link'
      ],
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

    // kombinované ilustrace dostanou delší čas pro 2 fáze: linka -> výplň
    // barevné pruhy/linky v kolekcích a detailech vín: jasně čitelné symetrické spojení 1600 ms (ease-out)
    var BASE_DUR = { wash: 1450, ink: 1650, head: 900, block: 850 };
    var RIBBON_DUR = 1600;

    // ---------- režim (SVG akvarel vs. lehká varianta pro mobil / reduced motion) ----------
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

    // pomocné časové křivky
    function clamp01(x) { return x < 0 ? 0 : (x > 1 ? 1 : x); }
    function easeOut(p) { return 1 - Math.pow(1 - p, 3); }
    function easeInOut(p) { return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; }
    // fáze 1 (linka): běží rychle vpředu (0.00 -> 0.58)
    function linePhase(v) { return easeOut(clamp01(v / 0.58)); }
    // fáze 2 (akvarelová výplň): nastupuje s jemným zpožděním za linkou (0.24 -> 1.00)
    function fillPhase(v) { return easeInOut(clamp01((v - 0.24) / 0.76)); }

    // ---------- inline SVG filtr bank ----------
    var SVG_NS = 'http://www.w3.org/2000/svg';
    var svgDefs = null;
    var filterSeq = 0;

    function ensureSvgDefs() {
      if (svgDefs || !document.createElementNS || !document.body) return svgDefs;
      var svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('width', '0');
      svg.setAttribute('height', '0');
      svg.setAttribute('aria-hidden', 'true');
      svg.style.position = 'absolute';
      svg.style.width = '0';
      svg.style.height = '0';
      svg.style.pointerEvents = 'none';
      svg.style.overflow = 'hidden';
      svgDefs = document.createElementNS(SVG_NS, 'defs');
      svg.appendChild(svgDefs);
      document.body.appendChild(svg);
      return svgDefs;
    }

    function createWatercolorFilter(kind, isRibbon) {
      var defs = ensureSvgDefs();
      if (!defs) return null;
      filterSeq += 1;
      var id = 'rv-wc-' + filterSeq;
      var filter = document.createElementNS(SVG_NS, 'filter');
      filter.setAttribute('id', id);
      filter.setAttribute('x', '-14%');
      filter.setAttribute('y', '-18%');
      filter.setAttribute('width', '128%');
      filter.setAttribute('height', '136%');
      filter.setAttribute('color-interpolation-filters', 'sRGB');

      var turb = document.createElementNS(SVG_NS, 'feTurbulence');
      turb.setAttribute('type', 'fractalNoise');
      turb.setAttribute('baseFrequency', isRibbon ? '0.009 0.028' : (kind === 'ink' ? '0.017 0.017' : '0.011 0.017'));
      turb.setAttribute('numOctaves', '3');
      turb.setAttribute('seed', String(7 + filterSeq * 13));
      turb.setAttribute('result', 'noise');

      var disp = document.createElementNS(SVG_NS, 'feDisplacementMap');
      disp.setAttribute('in', 'SourceGraphic');
      disp.setAttribute('in2', 'noise');
      disp.setAttribute('scale', '30');
      disp.setAttribute('xChannelSelector', 'R');
      disp.setAttribute('yChannelSelector', 'G');
      disp.setAttribute('result', 'bleed');

      var blur = document.createElementNS(SVG_NS, 'feGaussianBlur');
      blur.setAttribute('in', 'bleed');
      blur.setAttribute('stdDeviation', '3.2');
      blur.setAttribute('result', 'wet');

      var sat = null;
      var blotchInput = 'wet';
      if (kind === 'ink') {
        // Kombinovaná ilustrace (linka -> výplň):
        // v 1. fázi tlumíme sytost, aby vynikla samotná linka, pak se barva plynule vpije.
        sat = document.createElementNS(SVG_NS, 'feColorMatrix');
        sat.setAttribute('in', 'wet');
        sat.setAttribute('type', 'saturate');
        sat.setAttribute('values', '0.1');
        sat.setAttribute('result', 'inked');
        blotchInput = 'inked';
      }

      var cm = document.createElementNS(SVG_NS, 'feColorMatrix');
      cm.setAttribute('in', 'noise');
      cm.setAttribute('type', 'matrix');
      cm.setAttribute('values', '0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  6.2 0 0 0 -5.4');
      cm.setAttribute('result', 'blotch');

      var comp = document.createElementNS(SVG_NS, 'feComposite');
      comp.setAttribute('in', blotchInput);
      comp.setAttribute('in2', 'blotch');
      comp.setAttribute('operator', 'in');

      filter.appendChild(turb);
      filter.appendChild(disp);
      filter.appendChild(blur);
      if (sat) filter.appendChild(sat);
      filter.appendChild(cm);
      filter.appendChild(comp);
      defs.appendChild(filter);

      return { id: id, disp: disp, blur: blur, sat: sat, cm: cm, isRibbon: !!isRibbon, kind: kind };
    }

    function updateWatercolorFilter(wc, v) {
      if (!wc) return;
      if (wc.kind === 'ink') {
        var rf = fillPhase(v);
        var invFill = 1 - rf;
        // Jemný mokrý okraj a rozpití ustupují v 2. fázi na 0 px
        var inkDisp = 20 * Math.pow(invFill, 1.7);
        var inkBlur = 2.0 * Math.pow(invFill, 1.9);
        // Sytost nastupuje se zpožděním za vykreslením linky
        if (wc.sat) {
          wc.sat.setAttribute('values', (0.08 + 0.92 * rf).toFixed(3));
        }
        // Prahová maska otevírá výplň plynule za hranou linky
        var inkOffset = -4.2 + 4.7 * Math.min(1, v * 1.18);
        wc.disp.setAttribute('scale', inkDisp.toFixed(2));
        wc.blur.setAttribute('stdDeviation', inkBlur.toFixed(2));
        wc.cm.setAttribute('values', '0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  6.0 0 0 0 ' + inkOffset.toFixed(3));
        return;
      }

      var inv = 1 - v;
      // 1) Kapilární zvlnění mokrých okrajů se v závěru ustálí na 0 px (100 % ostrá kresba)
      var dispScale = (wc.isRibbon ? 36 : 30) * Math.pow(inv, 1.7);
      // 2) Měkké rozostření pigmentu ve vodě vyschne na 0 px
      var stdDev = (wc.isRibbon ? 3.2 : 3.6) * Math.pow(inv, 1.85);
      // 3) Vícesměrná prahová maska z fractalNoise: organické šíření skvrn od 0 % do 100 %
      var offset = -5.5 + 5.95 * v;
      wc.disp.setAttribute('scale', dispScale.toFixed(2));
      wc.blur.setAttribute('stdDeviation', stdDev.toFixed(2));
      wc.cm.setAttribute('values', '0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  6.4 0 0 0 ' + offset.toFixed(3));
    }

    function attachWatercolor(it) {
      if (light || it.wc || (it.kind !== 'wash' && it.kind !== 'ink')) return false;
      // Drobné navigační šipky necháváme jako čisté prokreslení bez displacementu
      if (it.el.classList.contains('collection-arrow-link') || it.el.classList.contains('detail-arrow-link')) return false;
      try {
        if (window.getComputedStyle(it.el).filter !== 'none') return false;
      } catch (e) {
        return false;
      }
      var isRibbon = it.el.classList.contains('collection-ribbon') ||
        it.el.classList.contains('mobile-bottom-ribbon') ||
        it.el.classList.contains('detail-ribbon');
      var wc = createWatercolorFilter(it.kind, isRibbon);
      if (!wc) return false;
      it.wc = wc;
      it.el.classList.add('rv-wc-active');
      it.el.style.filter = 'url(#' + wc.id + ')';
      updateWatercolorFilter(wc, it.v);
      return true;
    }

    function detachWatercolor(it) {
      if (!it.wc) return;
      it.el.style.filter = '';
      it.el.classList.remove('rv-wc-active');
    }

    // ---------- tween engine ----------
    var active = [];
    var rafId = 0;

    function setV(it, v) {
      it.v = v;
      var s = it.el.style;
      s.setProperty('--rv', v.toFixed(4));
      s.setProperty('--ra', Math.min(1, v * 1.7).toFixed(4));
      if (it.kind === 'ink') {
        s.setProperty('--rl', linePhase(v).toFixed(4));
        s.setProperty('--rf', fillPhase(v).toFixed(4));
      }
      if (it.wc) {
        updateWatercolorFilter(it.wc, v);
      }
    }

    function finish(it) {
      if (it.v >= 0.999) {
        it.v = 1;
        it.el.style.setProperty('--rv', '1');
        it.el.style.setProperty('--ra', '1');
        if (it.kind === 'ink') {
          it.el.style.setProperty('--rl', '1');
          it.el.style.setProperty('--rf', '1');
        }
        it.el.classList.add('rv-done');
        it.el.classList.remove('rv-sat');
        it.el.classList.remove('rv-animating');
        if (it.isRibbon) it.el.setAttribute('data-anim-state', 'done');
        detachWatercolor(it);
      } else if (it.v <= 0.001) {
        it.el.classList.remove('rv-animating');
        if (it.isRibbon) it.el.setAttribute('data-anim-state', 'idle');
      }
    }

    function unfinish(it) {
      if (it.el.classList.contains('rv-done')) {
        if (it.wc && !light) {
          it.el.classList.add('rv-wc-active');
          it.el.style.filter = 'url(#' + it.wc.id + ')';
          updateWatercolorFilter(it.wc, it.v);
        } else if (it.sat && !light) {
          it.el.classList.add('rv-sat');
        }
        setV(it, it.v);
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
        it.el.classList.add('rv-animating');
        if (it.isRibbon) it.el.setAttribute('data-anim-state', 'running');
        active.push(it);
      } else if (it.isRibbon) {
        it.el.setAttribute('data-anim-state', 'running');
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
    var collectionsSoakedOnce = false;

    function addScene(el, mode, base, persistArt) {
      if (!el || el.__rvScene) return null;
      var sc = { el: el, mode: mode, base: base || 0, persistArt: !!persistArt, items: [], in: false, gate: true, wd: 0 };
      el.__rvScene = sc;
      scenes.push(sc);
      return sc;
    }

    function ensureItemFilter(sc, it) {
      if (it.wc || it.sat || (it.kind !== 'wash' && it.kind !== 'ink')) return;
      var isColBg = sc.mode === 'slide' && (
        it.el.classList.contains('c-layer-palava') ||
        it.el.classList.contains('c-layer-vinohrady') ||
        it.el.classList.contains('c-layer-sun')
      );
      if (isColBg && collectionsSoakedOnce) return;
      if (!attachWatercolor(it) && !light) {
        try {
          if (window.getComputedStyle(it.el).filter === 'none') {
            it.sat = true;
            it.el.classList.add('rv-sat');
          }
        } catch (e) { /* ignore */ }
      }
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
        var isRibbon = el.classList.contains('collection-ribbon') ||
          el.classList.contains('mobile-bottom-ribbon') ||
          el.classList.contains('detail-ribbon');
        var it = { el: el, kind: kind, isRibbon: isRibbon, v: 0, from: 0, to: 0, t0: 0, dur: 0, on: false, delay: 0, sat: false, wc: null };
        if (isRibbon) {
          el.setAttribute('data-anim-state', 'idle');
          el.style.setProperty('--rv', '0');
          el.style.setProperty('--ra', '0');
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

    function markCollectionBackgroundsSoaked(slideScenesList) {
      if (collectionsSoakedOnce) return;
      collectionsSoakedOnce = true;
      // Ostatní slidy kolekcí (mimo právě běžící první slide) označíme jako již vsáknuté,
      // takže při přepínání kolekcí se pozadí nevpíjí znovu – jen plynule mění barvu/odstín.
      slideScenesList.forEach(function (other) {
        if (other.in) return;
        collect(other);
        other.items.forEach(function (it) {
          if (it.kind === 'wash' || it.kind === 'ink') {
            it.to = 1;
            completeNow(it);
          }
        });
      });
    }

    function startWatchdog(sc) {
      window.clearTimeout(sc.wd);
      sc.wd = window.setTimeout(function () {
        if (sc.in) finishScene(sc);
      }, 4500 + sc.base);
    }

    function finishScene(sc) {
      sc.items.forEach(function (it) { completeNow(it); });
    }

    var horizPanels = [];

    function isOverhangNearViewport(sc) {
      var rect = sc.el.getBoundingClientRect();
      var vw = window.innerWidth || root.clientWidth;
      var pad = vw * 0.35; // přesah ilustrací (~25–30 % šířky) směrem do sousední sekce
      return rect.right > -pad && rect.left < vw + pad;
    }

    function revealPreviousHorizArt(sc) {
      var idx = horizPanels.indexOf(sc);
      if (idx <= 0) return;
      for (var p = 0; p < idx; p += 1) {
        var prev = horizPanels[p];
        if (!isOverhangNearViewport(prev)) continue;
        collect(prev);
        prev.items.forEach(function (it) {
          if ((it.kind === 'wash' || it.kind === 'ink') && it.v < 0.999 && !it.on) {
            ensureItemFilter(prev, it);
            tweenTo(it, 1, 0, BASE_DUR[it.kind] * 0.7);
          }
        });
      }
    }

    function setIn(sc, on, revDelay, skipArtworkReset) {
      if (sc.in === on) return;
      sc.in = on;
      collect(sc);
      if (on && sc.persistArt) {
        // Plynule dokreslit přesahující ilustrace z předchozí sekce, pokud jsou blízko záběru
        revealPreviousHorizArt(sc);
      }
      var keepArt = !on && sc.persistArt && isOverhangNearViewport(sc);
      sc.items.forEach(function (it) {
        var isArt = it.kind === 'wash' || it.kind === 'ink';
        var isColArt = sc.mode === 'slide' && isArt;
        if (on) {
          if (isColArt && collectionsSoakedOnce && it.el.classList.contains('rv-done')) {
            return;
          }
          if (sc.persistArt && isArt && it.v >= 0.999 && it.el.classList.contains('rv-done')) {
            return;
          }
          // SVG filtr se vytváří a připojuje až ve chvíli, kdy prvek reálně vstupuje do záběru
          ensureItemFilter(sc, it);
          tweenTo(it, 1, it.delay + sc.base, it.isRibbon ? RIBBON_DUR : BASE_DUR[it.kind]);
        } else {
          if ((skipArtworkReset && isColArt) || (keepArt && isArt)) return;
          tweenTo(it, 0, revDelay || 0, (it.isRibbon ? RIBBON_DUR : BASE_DUR[it.kind]) * 0.52);
        }
      });
      if (on) startWatchdog(sc); else window.clearTimeout(sc.wd);
    }

    function topUp(sc) {
      var fresh = collect(sc);
      if (sc.in) {
        fresh.forEach(function (it) {
          ensureItemFilter(sc, it);
          tweenTo(it, 1, it.delay + sc.base, BASE_DUR[it.kind]);
        });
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
      var minRatio = sc.persistArt ? 0.12 : 0.25;
      return areaRatio(sc.el.getBoundingClientRect()) >= minRatio;
    }

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        var sc = e.target.__rvScene;
        if (!sc || sc.mode !== 'io') return;
        var minRatio = sc.persistArt ? 0.12 : 0.25;
        if (e.isIntersecting && (e.intersectionRatio >= minRatio || areaRatio(e.boundingClientRect) >= minRatio)) {
          setIn(sc, true);
        } else if (!e.isIntersecting) {
          setIn(sc, false, 0, sc.persistArt && isOverhangNearViewport(sc));
        }
      });
    }, { threshold: [0, 0.08, 0.12, 0.25, 0.5, 0.75] });

    var slideScenes = [];

    function evalSlide(sc) {
      var want = sc.el.classList.contains('is-active') && sc.gate;
      if (want) {
        setIn(sc, true);
        markCollectionBackgroundsSoaked(slideScenes);
      } else if (sc.in) {
        setIn(sc, false, 200, collectionsSoakedOnce);
      }
    }

    function sanity() {
      scenes.forEach(function (sc) {
        if (sc.mode === 'io') {
          if (!sc.in && desired(sc)) setIn(sc, true);
        } else if (sc.mode === 'slide') {
          if (!sc.in && desired(sc)) {
            setIn(sc, true);
            markCollectionBackgroundsSoaked(slideScenes);
          }
        } else if (!sc.in) {
          setIn(sc, true);
        }
        if (sc.in) topUp(sc);
      });
    }

    // ---------- registrace scén ----------
    var onPage = !!document.querySelector('.horizontal-stage, .collections-stage');

    ['.panel-intro', '.panel-family', '.panel-terroir', '.contact-section'].forEach(function (sel) {
      var isHorizPanel = sel === '.panel-intro' || sel === '.panel-family' || sel === '.panel-terroir';
      var els = document.querySelectorAll(sel);
      for (var i = 0; i < els.length; i += 1) {
        var sc = addScene(els[i], 'io', 0, isHorizPanel);
        if (sc) {
          if (isHorizPanel) horizPanels.push(sc);
          io.observe(els[i]);
        }
      }
    });

    var slideEls = document.querySelectorAll('.collection-slide');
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

    var pageScene = null;

    function replayPageRibbons(sc) {
      if (!sc) return;
      collect(sc);
      sc.in = false;
      sc.items.forEach(function (it) {
        if (!it.isRibbon) return;
        var idx = active.indexOf(it);
        if (idx >= 0) active.splice(idx, 1);
        it.on = false;
        it.el.classList.remove('rv-done');
        it.el.classList.remove('rv-animating');
        it.el.setAttribute('data-anim-state', 'idle');
        setV(it, 0);
      });
      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(function () {
          setIn(sc, true);
        });
      });
    }

    if (!onPage) {
      var pageEl = document.querySelector('body.collection-page, body.detail-page') || document.body;
      var pg = addScene(pageEl, 'page', 320);
      pageScene = pg;
      if (pg) {
        collect(pg);
        window.requestAnimationFrame(function () {
          window.requestAnimationFrame(function () { setIn(pg, true); });
        });
        window.setTimeout(function () { topUp(pg); }, 900);
        window.setTimeout(function () { topUp(pg); }, 2100);
      }
    }

    // ---------- ochrana použitelnosti ----------
    var sanityTimer = 0;
    function queueSanity() {
      window.clearTimeout(sanityTimer);
      sanityTimer = window.setTimeout(sanity, 320);
    }
    window.addEventListener('scroll', queueSanity, { passive: true });
    window.addEventListener('resize', queueSanity, { passive: true });
    window.addEventListener('orientationchange', queueSanity);
    window.addEventListener('hashchange', queueSanity);
    window.addEventListener('load', function () {
      sanity();
      window.setTimeout(sanity, 1200);
    });
    window.addEventListener('pageshow', function (ev) {
      if (pageScene && ev && ev.persisted) {
        replayPageRibbons(pageScene);
        return;
      }
      sanity();
      scenes.forEach(function (sc) { if (sc.in && !pageScene) finishScene(sc); });
    });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        sanity();
        window.setTimeout(function () { scenes.forEach(function (sc) { if (sc.in) finishScene(sc); }); }, 1800);
      }
    });

    // úvodní vyhodnocení
    slideScenes.forEach(function (sc) { evalSlide(sc); });
    sanity();
    window.setTimeout(sanity, 400);
  }
})();
