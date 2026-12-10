(function (MW) {
  'use strict';

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('No s\'ha pogut carregar la imatge.'));
      img.src = src;
    });
  }

  async function compressImage(fileOrDataUrl, maxDim = 960) {
    let src = fileOrDataUrl;
    if (fileOrDataUrl instanceof Blob) {
      src = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Error llegint el fitxer d\'imatge.'));
        reader.readAsDataURL(fileOrDataUrl);
      });
    }
    const img = await loadImage(src);
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (w > maxDim || h > maxDim) {
      const ratio = Math.min(maxDim / w, maxDim / h);
      w = Math.max(1, Math.round(w * ratio));
      h = Math.max(1, Math.round(h * ratio));
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/png');
    return { dataUrl, width: w, height: h };
  }

  function colorDist(r1, g1, b1, r2, g2, b2) {
    const dr = r1 - r2;
    const dg = g1 - g2;
    const db = b1 - b2;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  }

  function nearestPaletteColor(r, g, b) {
    let best = MW.COLOR_PALETTE[0];
    let bestD = Infinity;
    for (const c of MW.COLOR_PALETTE) {
      const d = colorDist(r, g, b, c.rgb[0], c.rgb[1], c.rgb[2]);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  async function hasUniformBackground(src) {
    const img = await loadImage(src);
    const size = 96;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    const coords = [];
    const margin = 4;
    for (let i = margin; i < size - margin; i += 9) {
      coords.push([i, margin], [i, size - 1 - margin], [margin, i], [size - 1 - margin, i]);
    }

    let transCount = 0;
    const opaque = [];
    for (const [x, y] of coords) {
      const idx = (y * size + x) * 4;
      if (data[idx + 3] < 40) {
        transCount++;
      } else {
        opaque.push([data[idx], data[idx + 1], data[idx + 2]]);
      }
    }

    if (coords.length > 0 && transCount / coords.length > 0.25) return true;
    if (opaque.length === 0) return true;

    let mr = 0, mg = 0, mb = 0;
    for (const [r, g, b] of opaque) {
      mr += r; mg += g; mb += b;
    }
    mr /= opaque.length;
    mg /= opaque.length;
    mb /= opaque.length;

    let totalDist = 0;
    for (const [r, g, b] of opaque) {
      totalDist += colorDist(r, g, b, mr, mg, mb);
    }
    const meanDist = totalDist / opaque.length;
    return meanDist < 26;
  }

  async function extractDominantColors(src, maxColors = 3) {
    const img = await loadImage(src);
    const size = 96;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    // Sample corners to estimate background if opaque
    const cornerCoords = [
      [2, 2], [size - 3, 2], [2, size - 3], [size - 3, size - 3]
    ];
    let bgR = 0, bgG = 0, bgB = 0, bgCount = 0;
    for (const [cx, cy] of cornerCoords) {
      const idx = (cy * size + cx) * 4;
      if (data[idx + 3] > 200) {
        bgR += data[idx];
        bgG += data[idx + 1];
        bgB += data[idx + 2];
        bgCount++;
      }
    }
    if (bgCount > 0) {
      bgR /= bgCount;
      bgG /= bgCount;
      bgB /= bgCount;
    }

    const counts = new Map();
    const minCoord = Math.floor(size * 0.22);
    const maxCoord = Math.ceil(size * 0.78);

    for (let y = minCoord; y < maxCoord; y += 2) {
      for (let x = minCoord; x < maxCoord; x += 2) {
        const idx = (y * size + x) * 4;
        const a = data[idx + 3];
        if (a < 110) continue;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        if (bgCount > 0 && colorDist(r, g, b, bgR, bgG, bgB) < 24) continue;
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        const weight = sat > 28 ? 2.2 : 1;
        const nearest = nearestPaletteColor(r, g, b);
        counts.set(nearest.name, (counts.get(nearest.name) || 0) + weight);
      }
    }

    const sorted = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, maxColors)
      .map(([name]) => name);

    return sorted.length > 0 ? sorted : ['Negre'];
  }

  function frameCutoutOnCanvas(srcCanvas, backdrop) {
    const w = srcCanvas.width;
    const h = srcCanvas.height;
    const ctx = srcCanvas.getContext('2d');
    const imgData = ctx.getImageData(0, 0, w, h).data;

    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const a = imgData[(y * w + x) * 4 + 3];
        if (a > 24) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX < minX || maxY < minY) {
      minX = 0; minY = 0; maxX = w - 1; maxY = h - 1;
    }

    const cropW = maxX - minX + 1;
    const cropH = maxY - minY + 1;

    const outW = 720;
    const outH = 900;
    const pad = 68;
    const availW = outW - pad * 2;
    const availH = outH - pad * 2;
    const scale = Math.min(availW / cropW, availH / cropH);

    const drawW = Math.round(cropW * scale);
    const drawH = Math.round(cropH * scale);
    const drawX = Math.round((outW - drawW) / 2);
    const drawY = Math.round((outH - drawH) / 2) - 8;

    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const octx = out.getContext('2d');

    if (backdrop && backdrop !== 'transparent') {
      octx.fillStyle = backdrop;
      octx.fillRect(0, 0, outW, outH);

      // Subtle boutique plinth contact shadow
      const shadowY = Math.min(outH - 36, drawY + drawH + 14);
      const grad = octx.createRadialGradient(
        outW / 2, shadowY, 10,
        outW / 2, shadowY, drawW * 0.42
      );
      grad.addColorStop(0, 'rgba(22, 22, 21, 0.14)');
      grad.addColorStop(1, 'rgba(22, 22, 21, 0)');
      octx.fillStyle = grad;
      octx.beginPath();
      octx.ellipse(outW / 2, shadowY, drawW * 0.42, 20, 0, 0, Math.PI * 2);
      octx.fill();
    }

    octx.drawImage(srcCanvas, minX, minY, cropW, cropH, drawX, drawY, drawW, drawH);
    return out.toDataURL('image/png');
  }

  async function removeBackgroundLocal(src, opts = {}) {
    const tolerance = typeof opts.tolerance === 'number' ? opts.tolerance : 34;
    const backdrop = opts.backdrop !== undefined ? opts.backdrop : '#EFECE6';

    const img = await loadImage(src);
    const maxProcess = 720;
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (w > maxProcess || h > maxProcess) {
      const r = Math.min(maxProcess / w, maxProcess / h);
      w = Math.round(w * r);
      h = Math.round(h * r);
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);

    const imageData = ctx.getImageData(0, 0, w, h);
    const data = imageData.data;

    // If image already has significant transparency, skip flood fill and just frame it
    let transparentCount = 0;
    const step = Math.max(1, Math.floor((w * h) / 2000));
    for (let i = 0; i < w * h; i += step) {
      if (data[i * 4 + 3] < 40) transparentCount++;
    }
    if (transparentCount > 120) {
      return frameCutoutOnCanvas(canvas, backdrop);
    }

    // Estimate background color from perimeter corners
    const seeds = [
      [0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1],
      [Math.floor(w / 2), 0], [Math.floor(w / 2), h - 1],
      [0, Math.floor(h / 2)], [w - 1, Math.floor(h / 2)]
    ];

    const visited = new Uint8Array(w * h);
    const isBg = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let qHead = 0;
    let qTail = 0;

    // Sample average seed color from corners
    let sr = 0, sg = 0, sb = 0;
    for (let i = 0; i < 4; i++) {
      const [sx, sy] = seeds[i];
      const idx = (sy * w + sx) * 4;
      sr += data[idx];
      sg += data[idx + 1];
      sb += data[idx + 2];
    }
    sr /= 4; sg /= 4; sb /= 4;

    for (const [sx, sy] of seeds) {
      const pos = sy * w + sx;
      if (!visited[pos]) {
        const idx = pos * 4;
        if (colorDist(data[idx], data[idx + 1], data[idx + 2], sr, sg, sb) <= tolerance * 1.45) {
          visited[pos] = 1;
          isBg[pos] = 1;
          queue[qTail++] = pos;
        }
      }
    }

    const tolSq = tolerance * tolerance;
    while (qHead < qTail) {
      const pos = queue[qHead++];
      const px = pos % w;
      const py = (pos - px) / w;
      const pIdx = pos * 4;
      const pr = data[pIdx];
      const pg = data[pIdx + 1];
      const pb = data[pIdx + 2];

      const neighbors = [];
      if (px > 0) neighbors.push(pos - 1);
      if (px < w - 1) neighbors.push(pos + 1);
      if (py > 0) neighbors.push(pos - w);
      if (py < h - 1) neighbors.push(pos + w);

      for (let i = 0; i < neighbors.length; i++) {
        const nPos = neighbors[i];
        if (visited[nPos]) continue;
        const nIdx = nPos * 4;
        const nr = data[nIdx];
        const ng = data[nIdx + 1];
        const nb = data[nIdx + 2];

        const dr = nr - sr;
        const dg = ng - sg;
        const db = nb - sb;
        const distBgSq = dr * dr + dg * dg + db * db;

        const lr = nr - pr;
        const lg = ng - pg;
        const lb = nb - pb;
        const distLocalSq = lr * lr + lg * lg + lb * lb;

        if (distBgSq <= tolSq * 1.35 || (distLocalSq <= tolSq * 0.45 && distBgSq <= tolSq * 2.4)) {
          visited[nPos] = 1;
          isBg[nPos] = 1;
          queue[qTail++] = nPos;
        }
      }
    }

    // Apply alpha removal + gentle 1px feathering on boundary pixels
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const pos = y * w + x;
        if (isBg[pos]) {
          data[pos * 4 + 3] = 0;
        } else {
          let bgNeighbors = 0;
          if (x > 0 && isBg[pos - 1]) bgNeighbors++;
          if (x < w - 1 && isBg[pos + 1]) bgNeighbors++;
          if (y > 0 && isBg[pos - w]) bgNeighbors++;
          if (y < h - 1 && isBg[pos + w]) bgNeighbors++;
          if (bgNeighbors > 0) {
            data[pos * 4 + 3] = Math.max(70, 255 - bgNeighbors * 45);
          }
        }
      }
    }

    ctx.putImageData(imageData, 0, 0);
    return frameCutoutOnCanvas(canvas, backdrop);
  }

  async function removeBackgroundAI(src, onProgress, backdrop = '#EFECE6') {
    if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') {
      throw new Error('El retall IA avançat requereix obrir la web des del servidor local (o HTTPS).');
    }
    if (typeof onProgress === 'function') onProgress(12, 'Carregant model IA al navegador...');

    let removeBackgroundFn;
    try {
      const mod = await import('https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.5.5/+esm');
      removeBackgroundFn = mod.removeBackground || (mod.default && mod.default.removeBackground) || mod.default;
    } catch {
      try {
        const mod = await import('https://esm.sh/@imgly/background-removal@1.5.5');
        removeBackgroundFn = mod.removeBackground || (mod.default && mod.default.removeBackground) || mod.default;
      } catch {
        throw new Error('No s\'ha pogut carregar la llibreria IA (sense connexió o CDN bloquejat).');
      }
    }

    if (typeof removeBackgroundFn !== 'function') {
      throw new Error('El mòdul de retall IA no està disponible.');
    }

    if (typeof onProgress === 'function') onProgress(35, 'Retallant peça amb IA...');
    const blob = await removeBackgroundFn(src, {
      model: 'isnet_fp16',
      progress: (key, current, total) => {
        if (typeof onProgress === 'function' && total > 0) {
          const pct = Math.min(95, 20 + Math.round((current / total) * 70));
          onProgress(pct, 'Processant retall IA (' + pct + '%)...');
        }
      }
    });

    const cutoutUrl = await new Promise((resolve) => {
      const r = new FileReader();
      r.onloadend = () => resolve(r.result);
      r.readAsDataURL(blob);
    });

    const img = await loadImage(cutoutUrl);
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    canvas.getContext('2d').drawImage(img, 0, 0);

    if (typeof onProgress === 'function') onProgress(100, 'Fet!');
    return frameCutoutOnCanvas(canvas, backdrop);
  }

  async function makeTransparentForMannequin(src) {
    const img = await loadImage(src);
    const maxProcess = 720;
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (w > maxProcess || h > maxProcess) {
      const r = Math.min(maxProcess / w, maxProcess / h);
      w = Math.max(1, Math.round(w * r));
      h = Math.max(1, Math.round(h * r));
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    const imageData = ctx.getImageData(0, 0, w, h);
    const data = imageData.data;

    let transCount = 0;
    const totalPixels = w * h;
    const step = Math.max(1, Math.floor(totalPixels / 2000));
    let sampled = 0;
    for (let i = 0; i < totalPixels; i += step) {
      sampled++;
      if (data[i * 4 + 3] < 40) transCount++;
    }

    if (sampled > 0 && (transCount / sampled) <= 0.15) {
      // Check perimeter uniformity (covering #EFECE6, #FFFFFF, and clean studio cards)
      const borderCoords = [];
      const bStep = Math.max(2, Math.floor(Math.min(w, h) / 14));
      for (let x = 2; x < w - 2; x += bStep) {
        borderCoords.push([x, 2], [x, h - 3]);
      }
      for (let y = 2; y < h - 2; y += bStep) {
        borderCoords.push([2, y], [w - 3, y]);
      }

      const opaque = [];
      for (const [bx, by] of borderCoords) {
        const idx = (by * w + bx) * 4;
        if (data[idx + 3] >= 40) opaque.push([data[idx], data[idx + 1], data[idx + 2]]);
      }

      let uniform = false;
      let sr = 0, sg = 0, sb = 0;
      let trimmedMeanDist = 999;
      if (opaque.length >= 8) {
        const rs = opaque.map(c => c[0]).sort((a, b) => a - b);
        const gs = opaque.map(c => c[1]).sort((a, b) => a - b);
        const bs = opaque.map(c => c[2]).sort((a, b) => a - b);
        const mid = Math.floor(opaque.length / 2);
        sr = rs[mid];
        sg = gs[mid];
        sb = bs[mid];

        const dists = opaque.map(([r, g, b]) => colorDist(r, g, b, sr, sg, sb)).sort((a, b) => a - b);
        const keep = Math.max(1, Math.floor(dists.length * 0.75));
        let sumD = 0;
        for (let i = 0; i < keep; i++) sumD += dists[i];
        trimmedMeanDist = sumD / keep;

        let closeCount = 0;
        for (let i = 0; i < dists.length; i++) {
          if (dists[i] <= 18) closeCount++;
        }
        uniform = trimmedMeanDist < 22 && (closeCount / opaque.length) >= 0.6;
      }

      if (uniform) {
        let maxCh = 13;
        let maxDistSq = 18 * 18;
        let maxWarmthDiff = 9;
        let maxLocalStep = 14;

        if (trimmedMeanDist < 3.5) {
          maxCh = 6;
          maxDistSq = 9 * 9;
          maxWarmthDiff = 5;
          maxLocalStep = 10;
        } else if (trimmedMeanDist < 10) {
          maxCh = 9;
          maxDistSq = 13 * 13;
          maxWarmthDiff = 6;
          maxLocalStep = 12;
        }

        const bgWarmthRG = sr - sg;
        const bgWarmthRB = sr - sb;
        const matchesBg = (r, g, b) => {
          if (Math.abs(r - sr) > maxCh || Math.abs(g - sg) > maxCh || Math.abs(b - sb) > maxCh) return false;
          const dr = r - sr;
          const dg = g - sg;
          const db = b - sb;
          if (dr * dr + dg * dg + db * db > maxDistSq) return false;
          if (Math.abs((r - b) - bgWarmthRB) > maxWarmthDiff) return false;
          if (Math.abs((r - g) - bgWarmthRG) > maxWarmthDiff) return false;
          return true;
        };

        const visited = new Uint8Array(totalPixels);
        const isBg = new Uint8Array(totalPixels);
        const queue = new Int32Array(totalPixels);
        let qHead = 0, qTail = 0;
        let bgCount = 0;

        const trySeed = (sx, sy) => {
          const pos = sy * w + sx;
          if (visited[pos]) return;
          const idx = pos * 4;
          if (data[idx + 3] < 40) return;
          if (matchesBg(data[idx], data[idx + 1], data[idx + 2])) {
            visited[pos] = 1;
            isBg[pos] = 1;
            queue[qTail++] = pos;
            bgCount++;
          }
        };

        for (let x = 0; x < w; x++) {
          trySeed(x, 0);
          trySeed(x, h - 1);
        }
        for (let y = 1; y < h - 1; y++) {
          trySeed(0, y);
          trySeed(w - 1, y);
        }

        while (qHead < qTail) {
          const pos = queue[qHead++];
          const px = pos % w;
          const py = (pos - px) / w;
          const pIdx = pos * 4;
          const pr = data[pIdx], pg = data[pIdx + 1], pb = data[pIdx + 2];

          const neighbors = [];
          if (px > 0) neighbors.push(pos - 1);
          if (px < w - 1) neighbors.push(pos + 1);
          if (py > 0) neighbors.push(pos - w);
          if (py < h - 1) neighbors.push(pos + w);

          for (let i = 0; i < neighbors.length; i++) {
            const nPos = neighbors[i];
            if (visited[nPos]) continue;
            const nIdx = nPos * 4;
            const nr = data[nIdx], ng = data[nIdx + 1], nb = data[nIdx + 2];
            if (Math.abs(nr - pr) + Math.abs(ng - pg) + Math.abs(nb - pb) > maxLocalStep) continue;
            if (matchesBg(nr, ng, nb)) {
              visited[nPos] = 1;
              isBg[nPos] = 1;
              queue[qTail++] = nPos;
              bgCount++;
            }
          }
        }

        if (bgCount > 0 && (bgCount / totalPixels) <= 0.92) {
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const pos = y * w + x;
              if (isBg[pos]) {
                data[pos * 4 + 3] = 0;
              } else {
                let bgN = 0;
                if (x > 0 && isBg[pos - 1]) bgN++;
                if (x < w - 1 && isBg[pos + 1]) bgN++;
                if (y > 0 && isBg[pos - w]) bgN++;
                if (y < h - 1 && isBg[pos + w]) bgN++;
                if (bgN > 0) data[pos * 4 + 3] = Math.max(120, 255 - bgN * 35);
              }
            }
          }
          ctx.putImageData(imageData, 0, 0);
        }
      }
    }

    // Tight-crop to opaque bounding box (alpha > 20) with 6px margin
    const finalData = ctx.getImageData(0, 0, w, h).data;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (finalData[(y * w + x) * 4 + 3] > 20) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX || maxY < minY) {
      return canvas.toDataURL('image/png');
    }
    const pad = 6;
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(w - sx, maxX - minX + 1 + pad * 2);
    const sh = Math.min(h - sy, maxY - minY + 1 + pad * 2);

    const out = document.createElement('canvas');
    out.width = sw;
    out.height = sh;
    out.getContext('2d').drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    return out.toDataURL('image/png');
  }

  async function composeMannequinSnapshot(baseImgUrl, layers) {
    const outW = 720;
    const outH = 1080;
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#EFECE6';
    ctx.fillRect(0, 0, outW, outH);

    if (baseImgUrl) {
      try {
        const baseImg = await loadImage(baseImgUrl);
        const bw = baseImg.naturalWidth || baseImg.width;
        const bh = baseImg.naturalHeight || baseImg.height;
        const ratio = Math.min(outW / bw, outH / bh);
        const dw = bw * ratio;
        const dh = bh * ratio;
        ctx.drawImage(baseImg, (outW - dw) / 2, (outH - dh) / 2, dw, dh);
      } catch {
        // Ignore broken base image
      }
    }

    const sorted = (layers || []).slice().sort((a, b) => (a.z || 0) - (b.z || 0));
    for (const layer of sorted) {
      if (!layer.cutoutSrc) continue;
      try {
        const lImg = await loadImage(layer.cutoutSrc);
        const lw = lImg.naturalWidth || lImg.width;
        const lh = lImg.naturalHeight || lImg.height;
        const drawW = ((layer.scale || 40) / 100) * outW;
        const drawH = drawW * (lh / Math.max(1, lw));
        const cx = ((layer.x || 50) / 100) * outW;
        const cy = ((layer.y || 50) / 100) * outH;
        ctx.save();
        ctx.globalAlpha = typeof layer.opacity === 'number' ? layer.opacity : 1;
        ctx.translate(cx, cy);
        ctx.rotate(((layer.rotate || 0) * Math.PI) / 180);
        ctx.drawImage(lImg, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
      } catch {
        // Ignore broken layer image
      }
    }

    return canvas.toDataURL('image/png');
  }

  async function compressToJpeg(src, maxDim = 960, quality = 0.88) {
    const img = await loadImage(src);
    let w = img.naturalWidth || img.width || 720;
    let h = img.naturalHeight || img.height || 1080;
    if (w > maxDim || h > maxDim) {
      const ratio = Math.min(maxDim / w, maxDim / h);
      w = Math.max(1, Math.round(w * ratio));
      h = Math.max(1, Math.round(h * ratio));
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#EFECE6';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', quality);
  }

  MW.imageStudio = {
    compressImage,
    compressToJpeg,
    hasUniformBackground,
    extractDominantColors,
    removeBackgroundLocal,
    removeBackgroundAI,
    makeTransparentForMannequin,
    composeMannequinSnapshot
  };
})(window.MW = window.MW || {});
