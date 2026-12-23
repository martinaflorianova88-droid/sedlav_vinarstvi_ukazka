(function (global) {
  'use strict';

  /**
   * Samostatný WebGL 3D renderer páru vinných lahví (bez externích závislostí, 1 kontext pro mobilní stabilitu).
   * Renderuje vyosenou 360° 3D rotaci s plynulým přechodem barvy vršku (záklopky), barvy skla/vína a cylindrickou etiketou.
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
      'attribute vec3 aPos;',
      'attribute vec3 aNorm;',
      'attribute vec2 aUv;',
      'uniform mat4 uMVP;',
      'uniform mat3 uNormalMat;',
      'uniform float uBottleAspect;',
      'varying vec3 vNorm;',
      'varying vec3 vLocalPos;',
      'varying vec2 vUv;',
      'varying float vAspect;',
      'void main() {',
      '  vNorm = normalize(uNormalMat * aNorm);',
      '  vLocalPos = aPos;',
      '  vUv = aUv;',
      '  vAspect = uBottleAspect;',
      '  gl_Position = uMVP * vec4(aPos, 1.0);',
      '}'
    ].join('\n');

    var FS = [
      'precision highp float;',
      'varying vec3 vNorm;',
      'varying vec3 vLocalPos;',
      'varying vec2 vUv;',
      'varying float vAspect;',
      'uniform sampler2D uTexA;',
      'uniform sampler2D uTexB;',
      'uniform float uLabelMix;',
      'uniform float uColorMix;',
      'uniform vec3 uCapA;',
      'uniform vec3 uCapB;',
      'uniform vec3 uGlassA;',
      'uniform vec3 uGlassB;',
      'uniform vec3 uPaperA;',
      'uniform vec3 uPaperB;',
      'uniform vec2 uCapRangeA;',
      'uniform vec2 uCapRangeB;',
      'uniform vec2 uLblRangeA;',
      'uniform vec2 uLblRangeB;',
      'uniform float uHasTex;',
      '',
      'float hash21(vec2 p) {',
      '  p = fract(p * vec2(123.34, 456.21));',
      '  p += dot(p, p + 45.32);',
      '  return fract(p.x * p.y);',
      '}',
      '',
      'void main() {',
      '  vec3 N = normalize(vNorm);',
      '  if (!gl_FrontFacing) N = -N;',
      '  vec3 V = vec3(0.0, 0.0, 1.0);',
      '  float ndv = clamp(dot(N, V), 0.0, 1.0);',
      '  float fresnel = pow(1.0 - ndv, 2.8);',
      '',
      '  // vUv.y: 0 = horní víčko, 1 = dno lahve; vUv.x: 0.5 = přesný střed čelní strany',
      '  float vy = vUv.y;',
      '  float theta = (vUv.x - 0.5) * 6.28318530718;',
      '  float frontCos = cos(theta);',
      '  float frontMask = smoothstep(0.18, 0.42, frontCos);',
      '',
      '  // Plynulé míšení barev vršku, skla i zadního papíru po celou dobu rotace',
      '  vec3 capBase = mix(uCapA, uCapB, uColorMix);',
      '  vec3 glassBase = mix(uGlassA, uGlassB, uColorMix);',
      '  vec3 paperBase = mix(uPaperA, uPaperB, uColorMix);',
      '',
      '  float capEnd = mix(uCapRangeA.y, uCapRangeB.y, uColorMix);',
      '  vec2 lblRange = mix(uLblRangeA, uLblRangeB, uColorMix);',
      '',
      '  // Vzorkování reálné fotografie etikety pomocí ortografické projekce válce (bez deformace na krajích)',
      '  float texX = clamp(0.5 + 0.465 * sin(theta), 0.03, 0.97);',
      '  vec4 smpA = texture2D(uTexA, vec2(texX, vy));',
      '  vec4 smpB = texture2D(uTexB, vec2(texX, vy));',
      '  vec4 smp = mix(smpA, smpB, uLabelMix);',
      '',
      '  float isCap = 1.0 - smoothstep(capEnd - 0.015, capEnd + 0.015, vy);',
      '  float isLblBand = smoothstep(lblRange.x - 0.012, lblRange.x + 0.012, vy)',
      '                  * (1.0 - smoothstep(lblRange.y - 0.012, lblRange.y + 0.012, vy));',
      '  float isTopDisc = smoothstep(0.025, 0.004, vy);',
      '',
      '  // Studiové softboxové odlesky pevné v prostoru (vytvářejí silný dojem otáčejícího se 3D válce)',
      '  vec3 L1 = normalize(vec3(-0.62, 0.25, 0.74));',
      '  vec3 L2 = normalize(vec3(0.68, 0.14, 0.71));',
      '  vec3 H1 = normalize(L1 + V);',
      '  vec3 H2 = normalize(L2 + V);',
      '  float specMain = pow(max(dot(N, H1), 0.0), 42.0);',
      '  float specRim  = pow(max(dot(N, H2), 0.0), 28.0);',
      '  float stripL = smoothstep(0.76, 0.95, max(dot(N, normalize(vec3(-0.78, 0.0, 0.62))), 0.0));',
      '  float stripR = smoothstep(0.84, 0.98, max(dot(N, normalize(vec3(0.80, 0.0, 0.59))), 0.0));',
      '',
      '  // Základní barva skla s hloubkou uprostřed a rozjasněním na oblinách',
      '  float bodyDepth = 0.78 + 0.28 * ndv;',
      '  vec3 glassShaded = glassBase * bodyDepth;',
      '  // Na horní hrudi čelní strany (zlaté slunce Icone apod.) jemně zachováme reálný detail při klidu a přechodu',
      '  float shoulderZone = smoothstep(capEnd + 0.01, capEnd + 0.05, vy) * (1.0 - smoothstep(lblRange.x - 0.03, lblRange.x + 0.01, vy));',
      '  float restStrength = 1.0 - smoothstep(0.0, 0.35, min(uColorMix, 1.0 - uColorMix) * 2.0);',
      '  vec3 photoTintShoulder = mix(glassShaded, smp.rgb * (0.88 + 0.16 * ndv), 0.72 * restStrength * frontMask * uHasTex * smp.a);',
      '  glassShaded = mix(glassShaded, photoTintShoulder, shoulderZone);',
      '  float glassLuma = dot(glassBase, vec3(0.299, 0.587, 0.114));',
      '  // Světlé víno v čirém skle má výraznější průsvit a světlou oblinu',
      '  glassShaded += mix(vec3(0.06), vec3(0.22), smoothstep(0.18, 0.75, glassLuma)) * fresnel;',
      '  glassShaded += vec3(0.46) * specMain + vec3(0.28) * specRim + vec3(0.24) * stripL + vec3(0.16) * stripR;',
      '',
      '  // Záklopka / vršek lahve (matně kovový s plynulou změnou barvy a jemným kruhovým víčkem)',
      '  vec3 capPhoto = mix(capBase, smp.rgb, 0.22 * uHasTex * frontMask * (1.0 - isTopDisc));',
      '  float capLight = 0.68 + 0.36 * max(dot(N, normalize(vec3(-0.35, 0.55, 0.75))), 0.0);',
      '  vec3 capShaded = capPhoto * capLight + vec3(0.28) * pow(max(dot(N, H1), 0.0), 22.0) + vec3(0.14) * fresnel;',
      '  if (isTopDisc > 0.05) {',
      '    float ring = smoothstep(0.025, 0.008, vy);',
      '    capShaded = mix(capShaded, capBase * (0.88 + 0.22 * max(N.y, 0.0)) + vec3(0.16) * specMain, ring);',
      '  }',
      '',
      '  // Papír etikety – vpředu ostrá fotografie, vzadu plynule navázaný papírový obal s tenkým skleněným švem',
      '  float grain = (hash21(floor(vec2(vUv.x * 420.0, vy * 760.0))) - 0.5) * 0.025;',
      '  float backWrapMask = smoothstep(0.82, 0.74, abs(sin(theta * 0.5)) );',
      '  // Na bocích kolem +-125 stupňů necháme tenký proužek čistého skla, zbytek obvodového papíru nese barvu etikety',
      '  float sideGap = smoothstep(2.05, 2.20, abs(theta)) * (1.0 - smoothstep(2.38, 2.52, abs(theta)));',
      '  float paperCoverage = (1.0 - sideGap) * isLblBand;',
      '  float paperLight = 0.72 + 0.32 * max(dot(N, normalize(vec3(-0.28, 0.12, 0.95))), 0.0);',
      '  vec3 backPaper = (paperBase + grain) * paperLight;',
      '  vec3 frontLabelPhoto = mix(backPaper, smp.rgb * (0.84 + 0.18 * ndv), uHasTex * smp.a);',
      '  vec3 labelShaded = mix(backPaper, frontLabelPhoto, frontMask);',
      '  labelShaded += vec3(0.07) * specMain;',
      '',
      '  vec3 col = glassShaded;',
      '  col = mix(col, labelShaded, paperCoverage);',
      '  col = mix(col, capShaded, isCap);',
      '',
      '  // Jemný měkký obrys proti bílému pozadí bez zubatých hran',
      '  float edgeAlpha = smoothstep(0.02, 0.16, ndv + 0.12);',
      '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), edgeAlpha);',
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

    // Profil klasické 0.75L Bordeaux lahve (vycentrovaný y ∈ [-0.5, +0.5], max šířka r = 0.122 -> poměr cca 1 : 4.1)
    var profile = [
      [0.000,  0.500],
      [0.043,  0.500],
      [0.047,  0.494],
      [0.047,  0.478],
      [0.044,  0.472],
      [0.043,  0.415],
      [0.044,  0.345],
      [0.048,  0.295],
      [0.064,  0.250],
      [0.092,  0.205],
      [0.114,  0.160],
      [0.122,  0.115],
      [0.123,  0.050],
      [0.122, -0.100],
      [0.121, -0.250],
      [0.120, -0.380],
      [0.119, -0.455],
      [0.115, -0.482],
      [0.104, -0.496],
      [0.082, -0.500],
      [0.000, -0.500]
    ];

    function buildBottleMesh(radialSegs) {
      var positions = [];
      var normals = [];
      var uvs = [];
      var indices = [];

      // Výpočet 2D normál profilu (dr, dy) -> (dy, -dr)
      var ringNorms = [];
      for (var i = 0; i < profile.length; i += 1) {
        var prev = profile[Math.max(0, i - 1)];
        var next = profile[Math.min(profile.length - 1, i + 1)];
        var dr = next[0] - prev[0];
        var dy = next[1] - prev[1];
        // Vektor z profilu ven: protože y klesá dolů od +0.5 k -0.5, tangenta je (dr, dy) se záporným dy -> vnější normála je (-dy, dr)
        var nx = -dy;
        var ny = dr;
        var len = Math.hypot(nx, ny) || 1;
        ringNorms.push([nx / len, ny / len]);
      }

      for (var rIdx = 0; rIdx < profile.length; rIdx += 1) {
        var rad = profile[rIdx][0];
        var py = profile[rIdx][1];
        var nr = ringNorms[rIdx][0];
        var nyVal = ringNorms[rIdx][1];
        var vCoord = 0.5 - py; // 0 nahoře (víčko), 1 dole (dno)

        for (var s = 0; s <= radialSegs; s += 1) {
          var uCoord = s / radialSegs;
          var theta = (uCoord - 0.5) * Math.PI * 2; // 0 v čele (+Z)
          var sinT = Math.sin(theta);
          var cosT = Math.cos(theta);

          positions.push(rad * sinT, py, rad * cosT);
          normals.push(nr * sinT, nyVal, nr * cosT);
          uvs.push(uCoord, vCoord);
        }
      }

      var stride = radialSegs + 1;
      for (var r = 0; r < profile.length - 1; r += 1) {
        for (var c = 0; c < radialSegs; c += 1) {
          var a = r * stride + c;
          var b = a + stride;
          var d = a + 1;
          var e = b + 1;
          indices.push(a, b, d, d, b, e);
        }
      }

      return {
        positions: new Float32Array(positions),
        normals: new Float32Array(normals),
        uvs: new Float32Array(uvs),
        indices: new Uint16Array(indices)
      };
    }

    var mesh = buildBottleMesh(56);

    function makeBuf(target, arr) {
      var buf = gl.createBuffer();
      gl.bindBuffer(target, buf);
      gl.bufferData(target, arr, gl.STATIC_DRAW);
      return buf;
    }

    var posBuf = makeBuf(gl.ARRAY_BUFFER, mesh.positions);
    var normBuf = makeBuf(gl.ARRAY_BUFFER, mesh.normals);
    var uvBuf = makeBuf(gl.ARRAY_BUFFER, mesh.uvs);
    var idxBuf = makeBuf(gl.ELEMENT_ARRAY_BUFFER, mesh.indices);

    var aPos = gl.getAttribLocation(prog, 'aPos');
    var aNorm = gl.getAttribLocation(prog, 'aNorm');
    var aUv = gl.getAttribLocation(prog, 'aUv');

    var loc = {
      uMVP: gl.getUniformLocation(prog, 'uMVP'),
      uNormalMat: gl.getUniformLocation(prog, 'uNormalMat'),
      uBottleAspect: gl.getUniformLocation(prog, 'uBottleAspect'),
      uTexA: gl.getUniformLocation(prog, 'uTexA'),
      uTexB: gl.getUniformLocation(prog, 'uTexB'),
      uLabelMix: gl.getUniformLocation(prog, 'uLabelMix'),
      uColorMix: gl.getUniformLocation(prog, 'uColorMix'),
      uCapA: gl.getUniformLocation(prog, 'uCapA'),
      uCapB: gl.getUniformLocation(prog, 'uCapB'),
      uGlassA: gl.getUniformLocation(prog, 'uGlassA'),
      uGlassB: gl.getUniformLocation(prog, 'uGlassB'),
      uPaperA: gl.getUniformLocation(prog, 'uPaperA'),
      uPaperB: gl.getUniformLocation(prog, 'uPaperB'),
      uCapRangeA: gl.getUniformLocation(prog, 'uCapRangeA'),
      uCapRangeB: gl.getUniformLocation(prog, 'uCapRangeB'),
      uLblRangeA: gl.getUniformLocation(prog, 'uLblRangeA'),
      uLblRangeB: gl.getUniformLocation(prog, 'uLblRangeB'),
      uHasTex: gl.getUniformLocation(prog, 'uHasTex')
    };

    gl.uniform1i(loc.uTexA, 0);
    gl.uniform1i(loc.uTexB, 1);

    function createPlaceholderTexture() {
      var tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([220, 215, 205, 0]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return tex;
    }

    function createProceduralLabelCanvas(meta) {
      var c = document.createElement('canvas');
      c.width = 256;
      c.height = 512;
      var ctx = c.getContext('2d');
      var y0 = Math.round((meta.lblRange ? meta.lblRange[0] : 0.48) * c.height);
      var y1 = Math.round((meta.lblRange ? meta.lblRange[1] : 0.84) * c.height);
      var pCol = meta.paper || '#e4e1d7';
      ctx.fillStyle = pCol;
      ctx.fillRect(0, y0, c.width, y1 - y0);

      // Jemný zlatý kroužek slunce
      var sunY = y0 + (y1 - y0) * 0.22;
      var grad = ctx.createRadialGradient(c.width * 0.5, sunY, 2, c.width * 0.5, sunY, 18);
      grad.addColorStop(0, '#ead89b');
      grad.addColorStop(1, '#c8ae68');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(c.width * 0.5, sunY, 16, 0, Math.PI * 2);
      ctx.fill();

      // Nápis SEDLÁK na etiketě
      var isDarkPaper = parseInt(pCol.slice(1, 3), 16) < 90;
      ctx.fillStyle = isDarkPaper ? 'rgba(232, 224, 210, 0.9)' : 'rgba(65, 60, 56, 0.92)';
      ctx.font = '600 22px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('SEDLÁK', c.width * 0.5, y0 + (y1 - y0) * 0.56);
      return c;
    }

    var texCache = {};
    var hasUsableTexture = false;
    var onTextureReadyCb = null;

    function loadBottleTexture(src, meta) {
      if (texCache[src]) return texCache[src];
      var entry = { tex: createPlaceholderTexture(), loaded: false };
      texCache[src] = entry;

      var img = new Image();
      img.onload = function () {
        try {
          gl.bindTexture(gl.TEXTURE_2D, entry.tex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          entry.loaded = true;
          hasUsableTexture = true;
        } catch (secErr) {
          // Záloha pro případ lokálního file:// bez HTTP serveru (CORS taint)
          var proc = createProceduralLabelCanvas(meta || {});
          gl.bindTexture(gl.TEXTURE_2D, entry.tex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, proc);
          entry.loaded = true;
          hasUsableTexture = true;
        }
        if (onTextureReadyCb) onTextureReadyCb();
      };
      img.src = src;
      return entry;
    }

    bottles.forEach(function (pair) {
      loadBottleTexture(pair.left, pair.metaLeft);
      loadBottleTexture(pair.right, pair.metaRight);
    });

    function hexToVec3(hex) {
      var h = (hex || '#222222').replace('#', '');
      var n = parseInt(h, 16);
      return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    }

    // Maticové operace 4x4 (column-major pro WebGL)
    function mat4Perspective(fovyRad, aspect, near, far) {
      var f = 1 / Math.tan(fovyRad / 2);
      var nf = 1 / (near - far);
      return new Float32Array([
        f / aspect, 0, 0, 0,
        0, f, 0, 0,
        0, 0, (far + near) * nf, -1,
        0, 0, 2 * far * near * nf, 0
      ]);
    }

    function mat4Mul(a, b) {
      var o = new Float32Array(16);
      for (var c = 0; c < 4; c += 1) {
        for (var r = 0; r < 4; r += 1) {
          o[c * 4 + r] =
            a[0 * 4 + r] * b[c * 4 + 0] +
            a[1 * 4 + r] * b[c * 4 + 1] +
            a[2 * 4 + r] * b[c * 4 + 2] +
            a[3 * 4 + r] * b[c * 4 + 3];
        }
      }
      return o;
    }

    function mat4Translate(x, y, z) {
      return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
    }

    function mat4Scale(s) {
      return new Float32Array([s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1]);
    }

    function mat4RotX(rad) {
      var c = Math.cos(rad), s = Math.sin(rad);
      return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
    }

    function mat4RotY(rad) {
      var c = Math.cos(rad), s = Math.sin(rad);
      return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
    }

    function mat4RotZ(rad) {
      var c = Math.cos(rad), s = Math.sin(rad);
      return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    }

    function mat3FromMat4(m) {
      return new Float32Array([
        m[0], m[1], m[2],
        m[4], m[5], m[6],
        m[8], m[9], m[10]
      ]);
    }

    function smoothstep(a, b, x) {
      var t = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    }

    function drawSingleBottle(proj, camDist, aspect, vpW, vpH, centerPxX, basePxY, heightPx, idx, nextIdx, side, metaKey, phase, sideSign, hoverX, hoverY, hoverTiltX, hoverTiltY, reducedMotion) {
      var p = Math.max(0, Math.min(1, phase));
      var pairA = bottles[idx];
      var pairB = bottles[nextIdx];
      var metaA = pairA[metaKey];
      var metaB = pairB[metaKey];
      var texEntryA = loadBottleTexture(pairA[side], metaA);
      var texEntryB = loadBottleTexture(pairB[side], metaB);

      // Plynulý barevný přechod vršku i skla po celou dobu otáčení
      var colorMix = smoothstep(0.06, 0.94, p);
      // Výměna čelní etikety proběhne čistě na odvrácené straně lahve kolem 180° (p = 0.42..0.58)
      var labelMix = smoothstep(0.42, 0.58, p);

      // Skutečné vyosené 3D otočení o 360° kolem šikmé osy lahve (bez zmenšování na začátku)
      var rotY = 0;
      var tiltX = 0;
      var tiltZ = 0;
      if (!reducedMotion) {
        var easedSpin = 0.5 - 0.5 * Math.cos(Math.PI * p);
        rotY = sideSign * easedSpin * (Math.PI * 2);
        var tiltEnv = Math.sin(Math.PI * p);
        // Vyosený náklon vpřed (odhalí kruhové 3D víčko a obliny ramen) + lehké boční vyosení
        tiltX = 0.24 * tiltEnv + hoverTiltX;
        tiltZ = sideSign * 0.14 * tiltEnv;
        rotY += hoverTiltY;
      }

      // Přepočet cílových pixelových souřadnic (dno v basePxY, výška heightPx) do pohledové roviny z = -camDist
      var fovRad = 26 * Math.PI / 180;
      var worldViewH = 2 * camDist * Math.tan(fovRad / 2);
      var scale = (heightPx / vpH) * worldViewH;
      var worldX = ((centerPxX + hoverX) / vpW - 0.5) * worldViewH * aspect;
      var bottleCenterPxY = basePxY - heightPx * 0.5 + hoverY;
      var worldY = (0.5 - bottleCenterPxY / vpH) * worldViewH;

      var modelRot = mat4Mul(
        mat4RotZ(tiltZ),
        mat4Mul(mat4RotX(tiltX), mat4RotY(rotY))
      );
      var model = mat4Mul(
        mat4Translate(worldX, worldY, -camDist),
        mat4Mul(modelRot, mat4Scale(scale))
      );
      var mvp = mat4Mul(proj, model);
      var nMat = mat3FromMat4(modelRot);

      gl.uniformMatrix4fv(loc.uMVP, false, mvp);
      gl.uniformMatrix3fv(loc.uNormalMat, false, nMat);
      gl.uniform1f(loc.uBottleAspect, 0.246);
      gl.uniform1f(loc.uLabelMix, labelMix);
      gl.uniform1f(loc.uColorMix, colorMix);

      var capA = hexToVec3(metaA.cap);
      var capB = hexToVec3(metaB.cap);
      var glassA = hexToVec3(metaA.glass);
      var glassB = hexToVec3(metaB.glass);
      var paperA = hexToVec3(metaA.paper);
      var paperB = hexToVec3(metaB.paper);

      gl.uniform3f(loc.uCapA, capA[0], capA[1], capA[2]);
      gl.uniform3f(loc.uCapB, capB[0], capB[1], capB[2]);
      gl.uniform3f(loc.uGlassA, glassA[0], glassA[1], glassA[2]);
      gl.uniform3f(loc.uGlassB, glassB[0], glassB[1], glassB[2]);
      gl.uniform3f(loc.uPaperA, paperA[0], paperA[1], paperA[2]);
      gl.uniform3f(loc.uPaperB, paperB[0], paperB[1], paperB[2]);
      gl.uniform2f(loc.uCapRangeA, metaA.capRange[0], metaA.capRange[1]);
      gl.uniform2f(loc.uCapRangeB, metaB.capRange[0], metaB.capRange[1]);
      gl.uniform2f(loc.uLblRangeA, metaA.lblRange[0], metaA.lblRange[1]);
      gl.uniform2f(loc.uLblRangeB, metaB.lblRange[0], metaB.lblRange[1]);
      gl.uniform1f(loc.uHasTex, texEntryA.loaded && texEntryB.loaded ? 1.0 : 0.0);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texEntryA.tex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, texEntryB.tex);

      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
      gl.enableVertexAttribArray(aNorm);
      gl.vertexAttribPointer(aNorm, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
      gl.enableVertexAttribArray(aUv);
      gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
      gl.drawElements(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_SHORT, 0);
    }

    var contextLost = false;
    canvas.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
      contextLost = true;
    });

    return {
      isReady: function () {
        return !contextLost && hasUsableTexture;
      },
      onTextureReady: function (cb) {
        onTextureReadyCb = cb;
      },
      render: function (state) {
        if (contextLost) return;
        var rectC = canvas.getBoundingClientRect();
        var rectS = sceneBox.getBoundingClientRect();
        if (rectC.width < 10 || rectC.height < 10 || rectS.width < 10 || rectS.height < 10) return;

        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        var w = Math.round(rectC.width * dpr);
        var h = Math.round(rectC.height * dpr);
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }

        gl.viewport(0, 0, w, h);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

        var aspect = rectC.width / rectC.height;
        var camDist = 4.2;
        var proj = mat4Perspective(26 * Math.PI / 180, aspect, 0.2, 20.0);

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

        var hover = state.hover || { x: 0, y: 0, rx: 0, ry: 0 };
        var pLeft = Math.max(0, Math.min(1, state.localPhase / 0.90));
        var pRight = Math.max(0, Math.min(1, (state.localPhase - 0.08) / 0.90));

        drawSingleBottle(
          proj, camDist, aspect, rectC.width, rectC.height,
          leftX, baseY, heightPx,
          state.curIdx, state.nextIdx, 'left', 'metaLeft',
          pLeft, 1,
          hover.x * 0.9, hover.y * 0.9, hover.rx, hover.ry, state.reducedMotion
        );
        drawSingleBottle(
          proj, camDist, aspect, rectC.width, rectC.height,
          rightX, baseY, heightPx,
          state.curIdx, state.nextIdx, 'right', 'metaRight',
          pRight, 1,
          hover.x * 1.1, hover.y * 1.1, hover.rx, hover.ry, state.reducedMotion
        );
      }
    };
  }

  global.createSedlakBottle3D = createBottle3DEngine;
})(window);
