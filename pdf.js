/**
 * Zero-dependency client-side PDF 1.4 generator for JPEG page images.
 */
window.CamPDF = (() => {
  function dataUrlToBytes(dataUrl) {
    const base64 = dataUrl.split(',')[1];
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function loadImageSize(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth || 1240, height: img.naturalHeight || 1754 });
      img.onerror = reject;
      img.src = dataUrl;
    });
  }

  async function buildPdfBlob(jpegDataUrls) {
    const encoder = new TextEncoder();
    const chunks = [];
    const offsets = [];
    let pos = 0;

    function pushBytes(u8) {
      chunks.push(u8);
      pos += u8.length;
    }
    function pushStr(str) {
      pushBytes(encoder.encode(str));
    }

    pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

    const pageObjIds = [];
    let nextId = 3; // 1 = Catalog, 2 = Pages

    const prepared = [];
    for (const url of jpegDataUrls) {
      const jpegBytes = dataUrlToBytes(url);
      const { width, height } = await loadImageSize(url);
      // Scale to A4 width (595.28 pt) preserving aspect ratio
      const ptW = 595.28;
      const ptH = (height / width) * ptW;
      prepared.push({ jpegBytes, width, height, ptW, ptH });
    }

    const bodyObjects = [];
    for (let i = 0; i < prepared.length; i++) {
      const { jpegBytes, width, height, ptW, ptH } = prepared[i];
      const imgId = nextId++;
      const contentId = nextId++;
      const pageId = nextId++;
      pageObjIds.push(pageId);

      bodyObjects.push({
        id: imgId,
        header: `${imgId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
        stream: jpegBytes,
        footer: `\nendstream\nendobj\n`
      });

      const streamStr = `q\n${ptW.toFixed(2)} 0 0 ${ptH.toFixed(2)} 0 0 cm\n/Im0 Do\nQ\n`;
      bodyObjects.push({
        id: contentId,
        raw: `${contentId} 0 obj\n<< /Length ${streamStr.length} >>\nstream\n${streamStr}endstream\nendobj\n`
      });

      bodyObjects.push({
        id: pageId,
        raw: `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptW.toFixed(2)} ${ptH.toFixed(2)}] /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
      });
    }

    // Object 1: Catalog
    offsets[1] = pos;
    pushStr(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);

    // Object 2: Pages
    offsets[2] = pos;
    const kids = pageObjIds.map((id) => `${id} 0 R`).join(' ');
    pushStr(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${pageObjIds.length} >>\nendobj\n`);

    for (const obj of bodyObjects) {
      offsets[obj.id] = pos;
      if (obj.raw) {
        pushStr(obj.raw);
      } else {
        pushStr(obj.header);
        pushBytes(obj.stream);
        pushStr(obj.footer);
      }
    }

    const xrefPos = pos;
    const totalObjs = nextId;
    pushStr(`xref\n0 ${totalObjs}\n0000000000 65535 f \n`);
    for (let i = 1; i < totalObjs; i++) {
      pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
    }
    pushStr(`trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`);

    return new Blob(chunks, { type: 'application/pdf' });
  }

  return { buildPdfBlob };
})();
