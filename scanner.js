/**
 * CamScanner-style image processing:
 * - 6 filters: original, brighten, enhance, bw, economy, shadow
 * - Brightness / contrast
 * - 90-degree rotation
 * - 4-corner perspective warp (homography)
 */
window.CamScannerProc = (() => {
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  function clamp(v) {
    return v < 0 ? 0 : v > 255 ? 255 : v;
  }

  function solveHomography(srcPts, dstPts) {
    // Solves 8x8 linear system for projective transform dst -> src
    const A = [];
    const b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = dstPts[i];
      const [u, v] = srcPts[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
      b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
      b.push(v);
    }
    const n = 8;
    for (let i = 0; i < n; i++) {
      let maxRow = i;
      for (let k = i + 1; k < n; k++) {
        if (Math.abs(A[k][i]) > Math.abs(A[maxRow][i])) maxRow = k;
      }
      [A[i], A[maxRow]] = [A[maxRow], A[i]];
      [b[i], b[maxRow]] = [b[maxRow], b[i]];
      const div = A[i][i] || 1e-8;
      for (let j = i; j < n; j++) A[i][j] /= div;
      b[i] /= div;
      for (let k = 0; k < n; k++) {
        if (k === i) continue;
        const factor = A[k][i];
        for (let j = i; j < n; j++) A[k][j] -= factor * A[i][j];
        b[k] -= factor * b[i];
      }
    }
    return [...b, 1];
  }

  async function warpPerspective(dataUrl, normCorners) {
    const img = await loadImage(dataUrl);
    const sw = img.naturalWidth;
    const sh = img.naturalHeight;
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = sw;
    srcCanvas.height = sh;
    const sctx = srcCanvas.getContext('2d');
    sctx.drawImage(img, 0, 0);
    const srcData = sctx.getImageData(0, 0, sw, sh).data;

    const srcPts = normCorners.map((p) => [p.x * sw, p.y * sh]);
    const wTop = Math.hypot(srcPts[1][0] - srcPts[0][0], srcPts[1][1] - srcPts[0][1]);
    const wBot = Math.hypot(srcPts[2][0] - srcPts[3][0], srcPts[2][1] - srcPts[3][1]);
    const hLeft = Math.hypot(srcPts[3][0] - srcPts[0][0], srcPts[3][1] - srcPts[0][1]);
    const hRight = Math.hypot(srcPts[2][0] - srcPts[1][0], srcPts[2][1] - srcPts[1][1]);

    const dw = Math.max(200, Math.round(Math.max(wTop, wBot)));
    const dh = Math.max(200, Math.round(Math.max(hLeft, hRight)));
    const dstPts = [[0, 0], [dw, 0], [dw, dh], [0, dh]];
    const H = solveHomography(srcPts, dstPts);

    const outCanvas = document.createElement('canvas');
    outCanvas.width = dw;
    outCanvas.height = dh;
    const octx = outCanvas.getContext('2d');
    const outImg = octx.createImageData(dw, dh);
    const od = outImg.data;

    for (let y = 0; y < dh; y++) {
      for (let x = 0; x < dw; x++) {
        const denom = H[6] * x + H[7] * y + H[8];
        const sx = Math.round((H[0] * x + H[1] * y + H[2]) / denom);
        const sy = Math.round((H[3] * x + H[4] * y + H[5]) / denom);
        const di = (y * dw + x) * 4;
        if (sx >= 0 && sx < sw && sy >= 0 && sy < sh) {
          const si = (sy * sw + sx) * 4;
          od[di] = srcData[si];
          od[di + 1] = srcData[si + 1];
          od[di + 2] = srcData[si + 2];
          od[di + 3] = 255;
        } else {
          od[di] = od[di + 1] = od[di + 2] = od[di + 3] = 255;
        }
      }
    }
    octx.putImageData(outImg, 0, 0);
    return outCanvas.toDataURL('image/jpeg', 0.92);
  }

  async function processPage(baseDataUrl, opts = {}) {
    const {
      filter = 'original',
      brightness = 0,
      contrast = 0,
      rotation = 0,
      watermark = '',
      signatureDataUrl = null
    } = opts;

    const img = await loadImage(baseDataUrl);
    const maxDim = 1800;
    let w = img.naturalWidth;
    let h = img.naturalHeight;
    if (w > maxDim || h > maxDim) {
      const scale = maxDim / Math.max(w, h);
      w = Math.round(w * scale);
      h = Math.round(h * scale);
    }

    const canvas = document.createElement('canvas');
    const rot = ((rotation % 360) + 360) % 360;
    if (rot === 90 || rot === 270) {
      canvas.width = h;
      canvas.height = w;
    } else {
      canvas.width = w;
      canvas.height = h;
    }

    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();

    if (filter !== 'original' || brightness !== 0 || contrast !== 0) {
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = imgData.data;
      const cFactor = (259 * (contrast + 255)) / (255 * (259 - contrast));

      for (let i = 0; i < d.length; i += 4) {
        let r = d[i];
        let g = d[i + 1];
        let b = d[i + 2];

        if (filter === 'brighten') {
          r = clamp(r * 1.15 + 22);
          g = clamp(g * 1.15 + 22);
          b = clamp(b * 1.15 + 22);
        } else if (filter === 'enhance') {
          // Magic Color: boost contrast + whiten paper + enrich ink
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          if (lum > 185) {
            r = g = b = clamp(lum * 1.18 + 20);
          } else {
            r = clamp((r - 128) * 1.38 + 128);
            g = clamp((g - 128) * 1.38 + 128);
            b = clamp((b - 128) * 1.38 + 128);
          }
        } else if (filter === 'bw') {
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const v = lum > 142 ? 255 : lum < 95 ? 0 : clamp((lum - 95) * 5.4);
          r = g = b = v;
        } else if (filter === 'economy') {
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const v = lum > 130 ? 255 : clamp(lum + 55);
          r = g = b = v;
        } else if (filter === 'shadow') {
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const boost = lum > 110 ? 1.24 : 1.05;
          r = clamp(r * boost + 18);
          g = clamp(g * boost + 18);
          b = clamp(b * boost + 18);
        }

        if (brightness !== 0) {
          r = clamp(r + brightness);
          g = clamp(g + brightness);
          b = clamp(b + brightness);
        }
        if (contrast !== 0) {
          r = clamp(cFactor * (r - 128) + 128);
          g = clamp(cFactor * (g - 128) + 128);
          b = clamp(cFactor * (b - 128) + 128);
        }

        d[i] = r;
        d[i + 1] = g;
        d[i + 2] = b;
      }
      ctx.putImageData(imgData, 0, 0);
    }

    if (watermark) {
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = '#0f172a';
      ctx.font = `bold ${Math.max(24, Math.round(canvas.width / 16))}px sans-serif`;
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(-Math.PI / 6);
      ctx.textAlign = 'center';
      ctx.fillText(watermark, 0, 0);
      ctx.restore();
    }

    if (signatureDataUrl) {
      const sig = await loadImage(signatureDataUrl);
      const sigW = Math.round(canvas.width * 0.28);
      const sigH = Math.round((sig.height / sig.width) * sigW);
      ctx.drawImage(sig, canvas.width - sigW - 36, canvas.height - sigH - 36, sigW, sigH);
    }

    return canvas.toDataURL('image/jpeg', 0.9);
  }

  return { processPage, warpPerspective, loadImage };
})();
