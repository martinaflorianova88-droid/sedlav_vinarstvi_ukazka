(function (global) {
  'use strict';

  /**
   * Fotorealistický WebGL 3D válec vycházející přímo ze zdrojových fotografií lahví.
   * - V klidovém stavu (p = 0 nebo 1) zachovává vizuál zdroje beze změny (1:1).
   * - Při přechodu se lahev plynule otáčí svisle kolem vlastní osy (bez vyosení),
   *   etiketa se reálně stáčí po oblině válce a barva vršku i skla plynule přechází mezi lahvemi.
   */
  function createBottle3DEngine(options) {
    var canvas = options && options.canvas;
    var sceneBox = options && options.sceneBox;
    var bottles = (options && options.bottles) || [];
    if (!canvas || !sceneBox || bottles.length === 0) return null;

    var gl = null;
    try {
      var glOpts = { alpha: true, antialias: true, premultipliedAlpha: false, powerPreference: 'default' };
      gl = canvas.getContext('webgl2', glOpts) || canvas.getContext('webgl', glOpts) || canvas.getContext('experimental-webgl', glOpts);
    } catch (e) {
      gl = null;
    }
    if (!gl) return null;

    var VS = [
      'attribute vec2 aPos;',
      'attribute vec2 aUv;',
      'uniform vec4 uRect;', // (xMinNDC, yMinNDC, widthNDC, heightNDC)
      'varying vec2 vUv;',
      'void main() {',
      '  vUv = aUv;',
      '  vec2 ndc = uRect.xy + aPos * uRect.zw;',
      '  gl_Position = vec4(ndc, 0.0, 1.0);',
      '}'
    ].join('\n');

    var FS = [
      'precision highp float;',
      'varying vec2 vUv;',
      'uniform sampler2D uTexA;',
      'uniform sampler2D uTexB;',
      'uniform sampler2D uProfA;', // R = centerU, G = halfWidthU
      'uniform sampler2D uProfB;',
      'uniform float uRot;',       // Radiány svislé 3D rotace (0 .. 2*PI)
      'uniform float uColorMix;',  // Plynulý přechod barvy hrdla/skla během otáčení (0 .. 1)
      'uniform float uLabelSwap;', // Přepnutí čelní etikety na odvrácené straně (0 .. 1)
      'uniform float uTurnEnv;',   // 0 v klidu, 1 uprostřed otáčení
      'uniform vec2 uLblRangeA;',  // [topV, botV] přední etikety A
      'uniform vec2 uLblRangeB;',
      '',
      'const float PI = 3.14159265359;',
      '',
      'vec4 sampleBottleAtAngle(sampler2D tex, vec2 prof, float vy, float theta, vec2 lblRange, float wantFrontLabel) {',
      '  float cx = prof.r;',
      '  float hw = prof.g;',
      '  if (hw < 0.008) return vec4(0.0);',
      '  // Úhel obepnutí v rozsahu [-PI, +PI], 0 = přední čelo',
      '  float th = mod(theta + PI, 2.0 * PI) - PI;',
      '  float absTh = abs(th);',
      '  float isFront = 1.0 - smoothstep(1.38, 1.57, absTh);',
      '  float inLbl = smoothstep(lblRange.x - 0.015, lblRange.x + 0.015, vy)',
      '              * (1.0 - smoothstep(lblRange.y - 0.015, lblRange.y + 0.015, vy));',
      '',
      '  // Ortografická 3D válcová souřadnice přední strany',
      '  float sinTh = clamp(sin(th), -0.985, 0.985);',
      '  float frontU = clamp(cx + hw * sinTh, 0.02, 0.98);',
      '  vec4 frontSmp = texture2D(tex, vec2(frontU, vy));',
      '',
      '  // Zadní strana válce vzorkuje reálné barvy okrajů papíru/skla/záklopky přímo ze zdroje',
      '  float mirrorS = sin(PI - absTh) * (th >= 0.0 ? 1.0 : -1.0);',
      '  float backU = clamp(cx + hw * 0.72 * mirrorS, 0.04, 0.96);',
      '  // V zóně etikety na zadní straně bereme čistý odstín papíru ze strany etikety (mimo středový potisk)',
      '  float edgePaperU = clamp(cx + hw * 0.76 * (th >= 0.0 ? 1.0 : -1.0), 0.04, 0.96);',
      '  vec4 backGlassSmp = texture2D(tex, vec2(backU, vy));',
      '  vec4 backPaperSmp = texture2D(tex, vec2(edgePaperU, vy));',
      '  // Na bocích kolem okraje zadní etikety necháme úzký skleněný šev',
      '  float backSeam = smoothstep(2.35, 2.55, absTh);',
      '  vec4 backLblSmp = mix(backPaperSmp, backGlassSmp, 0.25 * backSeam);',
      '  vec4 backSmp = mix(backGlassSmp, backLblSmp, inLbl);',
      '',
      '  // Na skle/hrdle plynule používáme zrcadlené sklo ze zdroje; v zóně etikety čelo vs zadní papír',
      '  float labelHideSide = inLbl * (1.0 - wantFrontLabel);',
      '  vec4 glassOnlySmp = mix(frontSmp, backGlassSmp, 1.0 - isFront);',
      '  vec4 labelActiveSmp = mix(backSmp, frontSmp, isFront);',
      '  return mix(glassOnlySmp, labelActiveSmp, inLbl * (1.0 - labelHideSide * 0.85));',
      '}',
      '',
      'void main() {',
      '  float u = vUv.x;',
      '  float vy = vUv.y;',
      '',
      '  vec2 pA = texture2D(uProfA, vec2(0.5, vy)).rg;',
      '  vec2 pB = texture2D(uProfB, vec2(0.5, vy)).rg;',
      '  // Plynulé přelití siluety mezi dvěma lahvemi během otáčení',
      '  vec2 prof = mix(pA, pB, uColorMix);',
      '  float cx = prof.r;',
      '  float hw = prof.g;',
      '  if (hw < 0.008) discard;',
      '',
      '  float dx = u - cx;',
      '  float absDx = abs(dx);',
      '  // Jemné vyhlazení obrysu přesně na hraně reálné fotografie',
      '  float silMask = 1.0 - smoothstep(hw - 0.012, hw + 0.006, absDx);',
      '  if (silMask <= 0.002) discard;',
      '',
      '  // V klidu (uTurnEnv == 0) vracíme 100% beze změny originální obrázek A nebo B',
      '  if (uTurnEnv <= 0.001) {',
      '    vec4 raw = uLabelSwap < 0.5 ? texture2D(uTexA, vec2(u, vy)) : texture2D(uTexB, vec2(u, vy));',
      '    if (raw.a <= 0.01) discard;',
      '    gl_FragColor = raw;',
      '    return;',
      '  }',
      '',
      '  float xNorm = clamp(dx / hw, -0.995, 0.995);',
      '  float phi = asin(xNorm);',
      '  float nz = cos(phi);',
      '  float theta = phi - uRot;',
      '',
      '  vec4 colA = sampleBottleAtAngle(uTexA, pA, vy, theta, uLblRangeA, 1.0 - uLabelSwap);',
      '  vec4 colB = sampleBottleAtAngle(uTexB, pB, vy, theta, uLblRangeB, uLabelSwap);',
      '',
      '  // Oddělení masky skla/hrdla od zóny přední etikety:',
      '  vec2 lblRange = mix(uLblRangeA, uLblRangeB, uColorMix);',
      '  float inLbl = smoothstep(lblRange.x - 0.015, lblRange.x + 0.015, vy)',
      '              * (1.0 - smoothstep(lblRange.y - 0.015, lblRange.y + 0.015, vy));',
      '  float th = mod(theta + PI, 2.0 * PI) - PI;',
      '  float isFrontFace = 1.0 - smoothstep(1.38, 1.57, abs(th));',
      '',
      '  // Na hrdle, skle a zadní straně plynulý barevný přechod mezi lahví A a B;',
      '  // na přední etiketě čisté přetočení z etikety A na B přes zadní stranu.',
      '  vec4 glassBlend = mix(colA, colB, uColorMix);',
      '  vec4 labelBlend = mix(colA, colB, uLabelSwap);',
      '  vec4 finalSmp = mix(glassBlend, labelBlend, inLbl * isFrontFace);',
      '',
      '  // Přirozené jemné ztmavení okrajů válce pouze během otáčení pro plastický 3D objem',
      '  float cylShade = mix(1.0, 0.72 + 0.28 * pow(nz, 0.55), uTurnEnv * (0.65 + 0.35 * (1.0 - inLbl)));',
      '  // Jemný měkký posun stínu přes oblouk skla při otáčení',
      '  float subtleHighlight = uTurnEnv * (1.0 - inLbl) * 0.08 * exp(-pow((xNorm + 0.38 * sin(uRot)) * 3.2, 2.0));',
      '',
      '  vec3 rgb = clamp(finalSmp.rgb * cylShade + vec3(subtleHighlight), 0.0, 1.0);',
      '  float alpha = clamp(finalSmp.a, 0.0, 1.0) * silMask;',
      '  if (alpha <= 0.01) discard;',
      '  gl_FragColor = vec4(rgb, alpha);',
      '}'
    ].join('\n');

    function compileShader(type, src) {
      var sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        return null;
      }
      return sh;
    }

    var vs = compileShader(gl.VERTEX_SHADER, VS);
    var fs = compileShader(gl.FRAGMENT_SHADER, FS);
    if (!vs || !fs) return null;

    var prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);

    // Jednoduchý obdélník [0..1] × [0..1]
    var quadPos = new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]);
    var quadUv  = new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]); // y=1 dole, y=0 nahoře
    var posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, quadPos, gl.STATIC_DRAW);
    var uvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, quadUv, gl.STATIC_DRAW);

    var aPos = gl.getAttribLocation(prog, 'aPos');
    var aUv = gl.getAttribLocation(prog, 'aUv');
    var loc = {
      uRect: gl.getUniformLocation(prog, 'uRect'),
      uTexA: gl.getUniformLocation(prog, 'uTexA'),
      uTexB: gl.getUniformLocation(prog, 'uTexB'),
      uProfA: gl.getUniformLocation(prog, 'uProfA'),
      uProfB: gl.getUniformLocation(prog, 'uProfB'),
      uRot: gl.getUniformLocation(prog, 'uRot'),
      uColorMix: gl.getUniformLocation(prog, 'uColorMix'),
      uLabelSwap: gl.getUniformLocation(prog, 'uLabelSwap'),
      uTurnEnv: gl.getUniformLocation(prog, 'uTurnEnv'),
      uLblRangeA: gl.getUniformLocation(prog, 'uLblRangeA'),
      uLblRangeB: gl.getUniformLocation(prog, 'uLblRangeB')
    };

    gl.uniform1i(loc.uTexA, 0);
    gl.uniform1i(loc.uTexB, 1);
    gl.uniform1i(loc.uProfA, 2);
    gl.uniform1i(loc.uProfB, 3);

    function createEmptyTex() {
      var t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    }

    var texCache = {};
    var onTextureReadyCb = null;
    var readyCount = 0;
    var taintedFallback = false;

    function buildProfileFromImage(img) {
      var pw = 128;
      var ph = 256;
      var c = document.createElement('canvas');
      c.width = pw;
      c.height = ph;
      var ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, pw, ph);
      var data = ctx.getImageData(0, 0, pw, ph).data; // Vyhodí SecurityError při lokálním file://
      var profData = new Uint8Array(ph * 4);

      for (var y = 0; y < ph; y += 1) {
        var minX = pw;
        var maxX = -1;
        for (var x = 0; x < pw; x += 1) {
          var a = data[(y * pw + x) * 4 + 3];
          if (a > 36) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
          }
        }
        var cu = 128;
        var hw = 0;
        if (maxX >= minX) {
          cu = Math.round((((minX + maxX + 1) * 0.5) / pw) * 255);
          hw = Math.round((((maxX - minX + 1) * 0.5) / pw) * 255);
        }
        profData[y * 4] = cu;
        profData[y * 4 + 1] = hw;
        profData[y * 4 + 2] = 0;
        profData[y * 4 + 3] = 255;
      }
      return profData;
    }

    function loadBottleTexture(src) {
      if (texCache[src]) return texCache[src];
      var entry = {
        tex: createEmptyTex(),
        prof: createEmptyTex(),
        aspect: 0.235,
        loaded: false
      };
      texCache[src] = entry;

      var img = new Image();
      img.onload = function () {
        if (img.naturalWidth && img.naturalHeight) {
          entry.aspect = img.naturalWidth / img.naturalHeight;
        }
        try {
          var profBytes = buildProfileFromImage(img);
          gl.bindTexture(gl.TEXTURE_2D, entry.tex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

          gl.bindTexture(gl.TEXTURE_2D, entry.prof);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, profBytes);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

          entry.loaded = true;
          readyCount += 1;
        } catch (err) {
          taintedFallback = true;
        }
        if (onTextureReadyCb) onTextureReadyCb(taintedFallback);
      };
      img.src = src;
      return entry;
    }

    bottles.forEach(function (pair) {
      loadBottleTexture(pair.left);
      loadBottleTexture(pair.right);
    });

    function smoothstep(a, b, x) {
      var t = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    }

    function drawSingleBottle(vpW, vpH, centerPxX, basePxY, heightPx, idx, nextIdx, side, metaKey, phase, sideSign, hoverX, hoverY, reducedMotion) {
      var p = Math.max(0, Math.min(1, phase));
      var pairA = bottles[idx];
      var pairB = bottles[nextIdx];
      var metaA = pairA[metaKey];
      var metaB = pairB[metaKey];
      var eA = loadBottleTexture(pairA[side]);
      var eB = loadBottleTexture(pairB[side]);
      if (!eA.loaded || !eB.loaded) return;

      // Plynulý barevný přechod hrdla a skla POUZE během otáčení
      var colorMix = smoothstep(0.08, 0.92, p);
      // Čistá výměna přední etikety na odvrácené straně válce kolem 180°
      var labelSwap = p < 0.5 ? 0 : 1;
      if (reducedMotion) {
        labelSwap = p >= 0.5 ? 1 : 0;
        colorMix = labelSwap;
      }

      var rot = 0;
      var turnEnv = 0;
      if (!reducedMotion && p > 0.0005 && p < 0.9995) {
        var easedSpin = 0.5 - 0.5 * Math.cos(Math.PI * p);
        rot = sideSign * easedSpin * Math.PI * 2;
        turnEnv = Math.sin(Math.PI * p);
      }

      var curAspect = eA.aspect * (1 - colorMix) + eB.aspect * colorMix;
      var widthPx = heightPx * curAspect;
      var leftPx = centerPxX + hoverX - widthPx * 0.5;
      var bottomPx = basePxY + hoverY;
      var topPx = bottomPx - heightPx;

      var xMinNDC = (leftPx / vpW) * 2 - 1;
      var yMinNDC = 1 - (bottomPx / vpH) * 2;
      var wNDC = (widthPx / vpW) * 2;
      var hNDC = ((bottomPx - topPx) / vpH) * 2;

      gl.uniform4f(loc.uRect, xMinNDC, yMinNDC, wNDC, hNDC);
      gl.uniform1f(loc.uRot, rot);
      gl.uniform1f(loc.uColorMix, colorMix);
      gl.uniform1f(loc.uLabelSwap, labelSwap);
      gl.uniform1f(loc.uTurnEnv, turnEnv);
      gl.uniform2f(loc.uLblRangeA, metaA.lblRange[0], metaA.lblRange[1]);
      gl.uniform2f(loc.uLblRangeB, metaB.lblRange[0], metaB.lblRange[1]);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, eA.tex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, eB.tex);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, eA.prof);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, eB.prof);

      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
      gl.enableVertexAttribArray(aUv);
      gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    var contextLost = false;
    canvas.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
      contextLost = true;
    });

    return {
      isTaintedFallback: function () {
        return taintedFallback;
      },
      onTextureReady: function (cb) {
        onTextureReadyCb = cb;
      },
      render: function (state) {
        if (contextLost || taintedFallback) return false;
        var rectC = canvas.getBoundingClientRect();
        var rectS = sceneBox.getBoundingClientRect();
        if (rectC.width < 10 || rectC.height < 10 || rectS.width < 10 || rectS.height < 10) return true;

        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        var w = Math.round(rectC.width * dpr);
        var h = Math.round(rectC.height * dpr);
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }

        gl.viewport(0, 0, w, h);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

        var isMobile = window.innerWidth <= 860;
        var leftFrac = isMobile ? 0.36 : 0.665;
        var rightFrac = isMobile ? 0.64 : 0.822;
        var bottomFrac = isMobile ? 0.05 : 0.04;
        var heightFrac = isMobile ? 0.59 : 0.71;

        var sceneLeftOffset = rectS.left - rectC.left;
        var sceneTopOffset = rectS.top - rectC.top;
        var leftX = sceneLeftOffset + rectS.width * leftFrac;
        var rightX = sceneLeftOffset + rectS.width * rightFrac;
        var baseY = sceneTopOffset + rectS.height * (1 - bottomFrac);
        var heightPx = rectS.height * heightFrac;

        var hover = state.hover || { x: 0, y: 0 };
        var pLeft = Math.max(0, Math.min(1, state.localPhase / 0.90));
        var pRight = Math.max(0, Math.min(1, (state.localPhase - 0.08) / 0.90));

        drawSingleBottle(
          rectC.width, rectC.height,
          leftX, baseY, heightPx,
          state.curIdx, state.nextIdx, 'left', 'metaLeft',
          pLeft, 1,
          hover.x * 0.9, hover.y * 0.9, state.reducedMotion
        );
        drawSingleBottle(
          rectC.width, rectC.height,
          rightX, baseY, heightPx,
          state.curIdx, state.nextIdx, 'right', 'metaRight',
          pRight, 1,
          hover.x * 1.1, hover.y * 1.1, state.reducedMotion
        );
        return true;
      }
    };
  }

  global.createSedlakBottle3D = createBottle3DEngine;
})(window);
