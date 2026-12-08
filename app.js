(() => {
  const state = {
    route: '/file/recent',
    docs: [],
    viewMode: 'grid',
    sortBy: 'updatedDesc',
    search: '',
    batchMode: false,
    selectedIds: new Set(),
    activeDocId: null,
    activePageIdx: 0,
    cropMode: false,
    cropCorners: [
      { x: 0.08, y: 0.08 },
      { x: 0.92, y: 0.08 },
      { x: 0.92, y: 0.92 },
      { x: 0.08, y: 0.92 }
    ],
    draggingCorner: -1,
    cameraStream: null,
    addingPageToActive: false
  };

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.add('hidden'), 2600);
  }

  function formatDate(ts) {
    return new Date(ts).toLocaleDateString('es-ES', {
      day: '2-digit', month: 'short', year: 'numeric'
    });
  }

  async function refreshDocs() {
    state.docs = await CamStorage.getAllDocs();
    const bytes = await CamStorage.estimateBytes();
    const mb = (bytes / (1024 * 1024)).toFixed(1);
    $('storageText').textContent = `${mb} MB`;
    $('storageFill').style.width = `${Math.min(100, Math.max(4, (bytes / (200 * 1024 * 1024)) * 100))}%`;
    render();
  }

  function getRoute() {
    const h = location.hash.replace(/^#/, '');
    return h || '/file/recent';
  }

  function setRoute(route) {
    state.route = route;
    document.querySelectorAll('.nav-item').forEach((el) => {
      el.classList.toggle('active', el.dataset.route === route);
    });
    const titles = {
      '/file/recent': ['Reciente', 'Documentos escaneados y editados recientemente'],
      '/file/all': ['Mi documento', 'Todos tus documentos locales organizados'],
      '/file/starred': ['Favoritos', 'Documentos marcados como importantes'],
      '/tools': ['Todas las herramientas', 'Herramientas PDF y escaneo 100% locales sin conexión'],
      '/file/trash': ['Papelera', 'Documentos eliminados (puedes restaurarlos o borrarlos)']
    };
    const [t, sub] = titles[route] || titles['/file/recent'];
    $('pageTitle').textContent = t;
    $('pageSubtitle').textContent = sub;
    $('btnEmptyTrash').classList.toggle('hidden', route !== '/file/trash');
    $('dropBanner').classList.toggle('hidden', route === '/tools' || route === '/file/trash');
    $('sidebar').classList.remove('open');
    render();
  }

  function filteredDocs() {
    let list = state.docs.slice();
    if (state.route === '/file/trash') {
      list = list.filter((d) => d.trashed);
    } else {
      list = list.filter((d) => !d.trashed);
      if (state.route === '/file/starred') list = list.filter((d) => d.starred);
    }
    if (state.search.trim()) {
      const q = state.search.toLowerCase();
      list = list.filter((d) => (d.title || '').toLowerCase().includes(q) || (d.notes || '').toLowerCase().includes(q));
    }
    if (state.sortBy === 'nameAsc') {
      list.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    } else if (state.sortBy === 'pagesDesc') {
      list.sort((a, b) => (b.pages?.length || 0) - (a.pages?.length || 0));
    } else {
      list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    }
    return list;
  }

  function renderTools() {
    const c = $('mainContainer');
    c.className = 'tools-grid';
    const tools = [
      { icon: '📷', title: 'Escanear con Cámara', desc: 'Captura un documento con recorte de perspectiva y filtros.', action: () => openCamera() },
      { icon: '📄', title: 'Imagen a PDF', desc: 'Convierte una o varias fotos en un documento PDF multipágina.', action: () => $('fileInput').click() },
      { icon: '✨', title: 'Mejorar Documento', desc: 'Aplica filtros Aclarar, Mejorar, B&N o Sin Sombra al instante.', action: () => $('fileInput').click() },
      { icon: '🔗', title: 'Unir Documentos en PDF', desc: 'Activa selección múltiple para combinar varios documentos.', action: () => { location.hash = '#/file/recent'; toggleBatch(true); } },
      { icon: '✍', title: 'Firmar Documento', desc: 'Dibuja tu firma y estámpala en cualquier página.', action: () => { location.hash = '#/file/recent'; showToast('Abre un documento y pulsa ✍ Firma'); } },
      { icon: '💧', title: 'Marca de Agua', desc: 'Protege tus archivos añadiendo una marca de agua personalizada.', action: () => { location.hash = '#/file/recent'; showToast('Abre un documento y pulsa 💧 Marca de Agua'); } }
    ];
    c.innerHTML = '';
    for (const t of tools) {
      const card = document.createElement('div');
      card.className = 'tool-card';
      card.innerHTML = `<div class="tool-icon">${t.icon}</div><h3>${t.title}</h3><p>${t.desc}</p>`;
      card.onclick = t.action;
      c.appendChild(card);
    }
  }

  function render() {
    if (state.route === '/tools') return renderTools();
    const c = $('mainContainer');
    c.className = state.viewMode === 'grid' ? 'doc-grid' : 'doc-list';
    const docs = filteredDocs();

    if (docs.length === 0) {
      c.innerHTML = `
        <div class="empty-state">
          <div style="font-size:38px;">📄</div>
          <h3>${state.route === '/file/trash' ? 'La papelera está vacía' : 'No hay documentos todavía'}</h3>
          <p>${state.route === '/file/trash' ? 'Los archivos eliminados aparecerán aquí.' : 'Escanea con tu cámara o sube imágenes para crear tu primer PDF sin cuenta ni anuncios.'}</p>
          ${state.route !== '/file/trash' ? '<button class="btn-primary" id="emptyScanBtn">+ Escanear / Subir</button>' : ''}
        </div>`;
      const btn = $('emptyScanBtn');
      if (btn) btn.onclick = () => $('fileInput').click();
      return;
    }

    c.innerHTML = '';
    for (const doc of docs) {
      const firstPage = doc.pages?.[0];
      const thumbSrc = firstPage?.processedDataUrl || firstPage?.originalDataUrl || '';
      const card = document.createElement('div');
      card.className = `doc-card ${state.selectedIds.has(doc.id) ? 'selected' : ''}`;
      card.innerHTML = `
        <div class="doc-thumb">
          ${thumbSrc ? `<img src="${thumbSrc}" alt="" loading="lazy" />` : '<span>Sin vista</span>'}
          <span class="doc-page-badge">${doc.pages?.length || 0} pág.</span>
        </div>
        <div class="doc-info">
          <div class="doc-title" title="${doc.title}">${doc.title}</div>
          <div class="doc-meta">
            <span>${formatDate(doc.updatedAt)}</span>
            <span>${doc.starred ? '★' : ''}</span>
          </div>
        </div>
        <div class="doc-actions-hover">
          ${doc.trashed
            ? `<button class="mini-action" data-act="restore" title="Restaurar">↩</button>
               <button class="mini-action" data-act="purge" title="Borrar definitivo">✕</button>`
            : `<button class="mini-action" data-act="star" title="Favorito">${doc.starred ? '★' : '☆'}</button>
               <button class="mini-action" data-act="pdf" title="Descargar PDF">⬇</button>
               <button class="mini-action" data-act="trash" title="Eliminar">🗑</button>`}
        </div>
      `;

      card.addEventListener('click', (e) => {
        const actBtn = e.target.closest('[data-act]');
        if (actBtn) {
          e.stopPropagation();
          handleCardAction(doc, actBtn.dataset.act);
          return;
        }
        if (state.batchMode) {
          if (state.selectedIds.has(doc.id)) state.selectedIds.delete(doc.id);
          else state.selectedIds.add(doc.id);
          updateBatchBar();
          render();
        } else if (!doc.trashed) {
          openDocEditor(doc.id);
        }
      });

      c.appendChild(card);
    }
  }

  async function handleCardAction(doc, act) {
    if (act === 'star') {
      doc.starred = !doc.starred;
      await CamStorage.saveDoc(doc);
    } else if (act === 'trash') {
      doc.trashed = true;
      await CamStorage.saveDoc(doc);
      showToast('Movido a la papelera');
    } else if (act === 'restore') {
      doc.trashed = false;
      await CamStorage.saveDoc(doc);
      showToast('Documento restaurado');
    } else if (act === 'purge') {
      await CamStorage.deleteDoc(doc.id);
      showToast('Eliminado permanentemente');
    } else if (act === 'pdf') {
      await downloadDocPdf(doc);
    }
    await refreshDocs();
  }

  async function downloadDocPdf(doc) {
    const urls = (doc.pages || []).map((p) => p.processedDataUrl || p.originalDataUrl);
    if (!urls.length) return;
    showToast('Generando PDF...');
    const blob = await CamPDF.buildPdfBlob(urls);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(doc.title || 'CamScan').replace(/[\\/:*?"<>|]/g, '_')}.pdf`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast('PDF descargado');
  }

  async function importFiles(fileList) {
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;

    const pages = [];
    for (const file of files) {
      const dataUrl = await new Promise((res) => {
        const r = new FileReader();
        r.onload = () => res(r.result);
        r.readAsDataURL(file);
      });
      const processed = await CamScannerProc.processPage(dataUrl, { filter: 'enhance' });
      pages.push({
        id: crypto.randomUUID(),
        originalDataUrl: dataUrl,
        processedDataUrl: processed,
        filter: 'enhance',
        brightness: 0,
        contrast: 0,
        rotation: 0,
        watermark: '',
        signatureDataUrl: null
      });
    }

    if (state.addingPageToActive && state.activeDocId) {
      const doc = state.docs.find((d) => d.id === state.activeDocId);
      if (doc) {
        doc.pages.push(...pages);
        await CamStorage.saveDoc(doc);
        state.addingPageToActive = false;
        await refreshDocs();
        state.activePageIdx = doc.pages.length - 1;
        renderEditor();
        showToast('Página añadida');
        return;
      }
    }

    const baseName = files[0].name.replace(/\.[^.]+$/, '') || `Escaneo ${new Date().toLocaleDateString('es-ES')}`;
    const newDoc = {
      id: crypto.randomUUID(),
      title: baseName,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      starred: false,
      trashed: false,
      notes: '',
      pages
    };
    await CamStorage.saveDoc(newDoc);
    await refreshDocs();
    openDocEditor(newDoc.id);
    showToast('Documento escaneado y guardado localmente');
  }

  function openDocEditor(docId) {
    state.activeDocId = docId;
    state.activePageIdx = 0;
    state.cropMode = false;
    $('docModal').classList.remove('hidden');
    renderEditor();
  }

  function getActiveDoc() {
    return state.docs.find((d) => d.id === state.activeDocId);
  }

  async function renderEditor() {
    const doc = getActiveDoc();
    if (!doc) return;
    $('docTitleInput').value = doc.title;
    $('docPageCountPill').textContent = `${doc.pages.length} ${doc.pages.length === 1 ? 'página' : 'páginas'}`;

    const rail = $('pagesRail');
    rail.innerHTML = '';
    doc.pages.forEach((p, idx) => {
      const item = document.createElement('div');
      item.className = `rail-item ${idx === state.activePageIdx ? 'active' : ''}`;
      item.innerHTML = `
        <img src="${p.processedDataUrl || p.originalDataUrl}" alt="" />
        <div class="rail-num">Pág. ${idx + 1}</div>
        ${doc.pages.length > 1 ? '<button class="rail-del" title="Borrar página">✕</button>' : ''}
      `;
      item.onclick = async (e) => {
        if (e.target.classList.contains('rail-del')) {
          doc.pages.splice(idx, 1);
          if (state.activePageIdx >= doc.pages.length) state.activePageIdx = doc.pages.length - 1;
          await CamStorage.saveDoc(doc);
          await refreshDocs();
          renderEditor();
          return;
        }
        state.activePageIdx = idx;
        state.cropMode = false;
        renderEditor();
      };
      rail.appendChild(item);
    });

    const page = doc.pages[state.activePageIdx];
    if (!page) return;

    document.querySelectorAll('.filter-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.filter === (page.filter || 'original'));
    });
    $('sliderBrightness').value = page.brightness || 0;
    $('sliderContrast').value = page.contrast || 0;
    $('btnApplyCrop').classList.toggle('hidden', !state.cropMode);
    $('cropOverlay').classList.toggle('hidden', !state.cropMode);

    const src = state.cropMode ? page.originalDataUrl : (page.processedDataUrl || page.originalDataUrl);
    const img = await CamScannerProc.loadImage(src);
    const canvas = $('editorCanvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext('2d').drawImage(img, 0, 0);

    if (state.cropMode) drawCropOverlay();
  }

  function drawCropOverlay() {
    const svg = $('cropOverlay');
    const canvas = $('editorCanvas');
    const wrap = $('editorCanvasWrap');
    const cr = canvas.getBoundingClientRect();
    const wr = wrap.getBoundingClientRect();
    const ox = cr.left - wr.left;
    const oy = cr.top - wr.top;
    const w = cr.width;
    const h = cr.height;

    const pts = state.cropCorners.map((c) => `${ox + c.x * w},${oy + c.y * h}`).join(' ');
    svg.innerHTML = `
      <polygon points="${pts}" fill="rgba(0,183,150,0.16)" stroke="#00B796" stroke-width="2.5"/>
      ${state.cropCorners.map((c, i) => `
        <circle cx="${ox + c.x * w}" cy="${oy + c.y * h}" r="10" fill="#00B796" stroke="#fff" stroke-width="2.5" data-corner="${i}" style="cursor:grab"/>
      `).join('')}
    `;
  }

  async function reprocessActivePage() {
    const doc = getActiveDoc();
    const page = doc?.pages?.[state.activePageIdx];
    if (!page) return;
    page.processedDataUrl = await CamScannerProc.processPage(page.originalDataUrl, {
      filter: page.filter,
      brightness: page.brightness,
      contrast: page.contrast,
      rotation: page.rotation,
      watermark: page.watermark,
      signatureDataUrl: page.signatureDataUrl
    });
    await CamStorage.saveDoc(doc);
    await refreshDocs();
    renderEditor();
  }

  async function openCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      state.cameraStream = stream;
      $('cameraVideo').srcObject = stream;
      $('cameraModal').classList.remove('hidden');
    } catch {
      showToast('No se pudo acceder a la cámara. Puedes subir una imagen directamente.');
    }
  }

  function closeCamera() {
    if (state.cameraStream) {
      state.cameraStream.getTracks().forEach((t) => t.stop());
      state.cameraStream = null;
    }
    $('cameraModal').classList.add('hidden');
  }

  function toggleBatch(force) {
    state.batchMode = typeof force === 'boolean' ? force : !state.batchMode;
    state.selectedIds.clear();
    updateBatchBar();
    render();
  }

  function updateBatchBar() {
    $('batchBar').classList.toggle('hidden', !state.batchMode);
    $('batchCount').textContent = `${state.selectedIds.size} seleccionados`;
  }

  // Event Wiring
  window.addEventListener('hashchange', () => setRoute(getRoute()));

  $('btnNewScan').onclick = () => { state.addingPageToActive = false; $('fileInput').click(); };
  $('btnAddPage').onclick = () => { state.addingPageToActive = true; $('fileInput').click(); };
  $('fileInput').onchange = (e) => { importFiles(e.target.files); e.target.value = ''; };

  $('btnCameraScan').onclick = openCamera;
  $('btnCapturePhoto').onclick = async () => {
    const video = $('cameraVideo');
    const c = document.createElement('canvas');
    c.width = video.videoWidth || 1280;
    c.height = video.videoHeight || 720;
    c.getContext('2d').drawImage(video, 0, 0);
    const dataUrl = c.toDataURL('image/jpeg', 0.92);
    closeCamera();
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    importFiles([new File([blob], `Camara_${Date.now()}.jpg`, { type: 'image/jpeg' })]);
  };

  $('btnMobileMenu').onclick = () => $('sidebar').classList.toggle('open');
  $('searchInput').oninput = (e) => { state.search = e.target.value; render(); };
  $('sortSelect').onchange = (e) => { state.sortBy = e.target.value; render(); };

  $('btnViewGrid').onclick = () => {
    state.viewMode = 'grid';
    $('btnViewGrid').classList.add('active');
    $('btnViewList').classList.remove('active');
    render();
  };
  $('btnViewList').onclick = () => {
    state.viewMode = 'list';
    $('btnViewList').classList.add('active');
    $('btnViewGrid').classList.remove('active');
    render();
  };

  $('btnBatchMode').onclick = () => toggleBatch();
  $('btnBatchCancel').onclick = () => toggleBatch(false);
  $('btnBatchDelete').onclick = async () => {
    for (const id of state.selectedIds) {
      const d = state.docs.find((x) => x.id === id);
      if (d) { d.trashed = true; await CamStorage.saveDoc(d); }
    }
    toggleBatch(false);
    await refreshDocs();
    showToast('Documentos movidos a la papelera');
  };
  $('btnBatchMerge').onclick = async () => {
    const selected = state.docs.filter((d) => state.selectedIds.has(d.id));
    if (selected.length < 2) return showToast('Selecciona al menos 2 documentos');
    const urls = selected.flatMap((d) => d.pages.map((p) => p.processedDataUrl || p.originalDataUrl));
    const blob = await CamPDF.buildPdfBlob(urls);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `CamScan_Unido_${Date.now()}.pdf`;
    a.click();
    showToast('PDF unido descargado');
  };
  $('btnBatchExport').onclick = async () => {
    const selected = state.docs.filter((d) => state.selectedIds.has(d.id));
    for (const d of selected) await downloadDocPdf(d);
  };

  $('btnEmptyTrash').onclick = async () => {
    const trashed = state.docs.filter((d) => d.trashed);
    for (const d of trashed) await CamStorage.deleteDoc(d.id);
    await refreshDocs();
    showToast('Papelera vaciada');
  };

  // Drag & Drop
  const dropZone = document.body;
  dropZone.addEventListener('dragover', (e) => { e.preventDefault(); $('dropBanner').classList.add('dragover'); });
  dropZone.addEventListener('dragleave', () => $('dropBanner').classList.remove('dragover'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    $('dropBanner').classList.remove('dragover');
    if (e.dataTransfer?.files?.length) importFiles(e.dataTransfer.files);
  });

  // Editor controls
  $('docTitleInput').onchange = async (e) => {
    const doc = getActiveDoc();
    if (!doc) return;
    doc.title = e.target.value.trim() || 'Documento';
    await CamStorage.saveDoc(doc);
    await refreshDocs();
  };

  document.querySelectorAll('.filter-btn').forEach((btn) => {
    btn.onclick = async () => {
      const doc = getActiveDoc();
      const page = doc?.pages?.[state.activePageIdx];
      if (!page) return;
      page.filter = btn.dataset.filter;
      await reprocessActivePage();
    };
  });

  $('sliderBrightness').onchange = async (e) => {
    const page = getActiveDoc()?.pages?.[state.activePageIdx];
    if (!page) return;
    page.brightness = Number(e.target.value);
    await reprocessActivePage();
  };
  $('sliderContrast').onchange = async (e) => {
    const page = getActiveDoc()?.pages?.[state.activePageIdx];
    if (!page) return;
    page.contrast = Number(e.target.value);
    await reprocessActivePage();
  };

  $('btnRotateLeft').onclick = async () => {
    const page = getActiveDoc()?.pages?.[state.activePageIdx];
    if (!page) return;
    page.rotation = ((page.rotation || 0) - 90 + 360) % 360;
    await reprocessActivePage();
  };
  $('btnRotateRight').onclick = async () => {
    const page = getActiveDoc()?.pages?.[state.activePageIdx];
    if (!page) return;
    page.rotation = ((page.rotation || 0) + 90) % 360;
    await reprocessActivePage();
  };

  $('btnToggleCrop').onclick = () => {
    state.cropMode = !state.cropMode;
    state.cropCorners = [
      { x: 0.08, y: 0.08 }, { x: 0.92, y: 0.08 },
      { x: 0.92, y: 0.92 }, { x: 0.08, y: 0.92 }
    ];
    renderEditor();
  };

  $('cropOverlay').addEventListener('pointerdown', (e) => {
    const c = e.target.getAttribute('data-corner');
    if (c !== null) state.draggingCorner = Number(c);
  });
  window.addEventListener('pointermove', (e) => {
    if (state.draggingCorner < 0) return;
    const cr = $('editorCanvas').getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - cr.left) / cr.width));
    const y = Math.min(1, Math.max(0, (e.clientY - cr.top) / cr.height));
    state.cropCorners[state.draggingCorner] = { x, y };
    drawCropOverlay();
  });
  window.addEventListener('pointerup', () => { state.draggingCorner = -1; });

  $('btnApplyCrop').onclick = async () => {
    const doc = getActiveDoc();
    const page = doc?.pages?.[state.activePageIdx];
    if (!page) return;
    showToast('Enderezando perspectiva...');
    page.originalDataUrl = await CamScannerProc.warpPerspective(page.originalDataUrl, state.cropCorners);
    page.rotation = 0;
    state.cropMode = false;
    await reprocessActivePage();
    showToast('Recorte aplicado');
  };

  $('btnWatermarkPage').onclick = async () => {
    const page = getActiveDoc()?.pages?.[state.activePageIdx];
    if (!page) return;
    const text = prompt('Texto de marca de agua (vacío para quitar):', page.watermark || 'CONFIDENCIAL');
    if (text === null) return;
    page.watermark = text;
    await reprocessActivePage();
  };

  $('btnOcrNote').onclick = async () => {
    const doc = getActiveDoc();
    if (!doc) return;
    const note = prompt('Notas / Texto extraído del documento:', doc.notes || '');
    if (note === null) return;
    doc.notes = note;
    await CamStorage.saveDoc(doc);
    await refreshDocs();
    showToast('Notas guardadas');
  };

  // Signature pad
  const signCanvas = $('signCanvas');
  const sctx = signCanvas.getContext('2d');
  let drawingSign = false;
  sctx.lineWidth = 3;
  sctx.lineCap = 'round';
  sctx.strokeStyle = '#0f172a';

  signCanvas.addEventListener('pointerdown', (e) => {
    drawingSign = true;
    const r = signCanvas.getBoundingClientRect();
    sctx.beginPath();
    sctx.moveTo(e.clientX - r.left, e.clientY - r.top);
  });
  signCanvas.addEventListener('pointermove', (e) => {
    if (!drawingSign) return;
    const r = signCanvas.getBoundingClientRect();
    sctx.lineTo(e.clientX - r.left, e.clientY - r.top);
    sctx.stroke();
  });
  window.addEventListener('pointerup', () => { drawingSign = false; });

  $('btnSignPage').onclick = () => {
    sctx.clearRect(0, 0, signCanvas.width, signCanvas.height);
    $('signModal').classList.remove('hidden');
  };
  $('btnClearSign').onclick = () => sctx.clearRect(0, 0, signCanvas.width, signCanvas.height);
  $('btnApplySign').onclick = async () => {
    const page = getActiveDoc()?.pages?.[state.activePageIdx];
    if (!page) return;
    page.signatureDataUrl = signCanvas.toDataURL('image/png');
    $('signModal').classList.add('hidden');
    await reprocessActivePage();
    showToast('Firma insertada');
  };

  $('btnExportPdf').onclick = () => { const d = getActiveDoc(); if (d) downloadDocPdf(d); };
  $('btnExportJpg').onclick = () => {
    const page = getActiveDoc()?.pages?.[state.activePageIdx];
    if (!page) return;
    const a = document.createElement('a');
    a.href = page.processedDataUrl || page.originalDataUrl;
    a.download = `${getActiveDoc().title || 'pagina'}_${state.activePageIdx + 1}.jpg`;
    a.click();
  };
  $('btnPrintDoc').onclick = () => window.print();

  document.querySelectorAll('[data-close]').forEach((el) => {
    el.onclick = () => {
      const id = el.getAttribute('data-close');
      if (id === 'cameraModal') closeCamera();
      else $(id).classList.add('hidden');
    };
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  setRoute(getRoute());
  refreshDocs();
})();
