(function (MW) {
  'use strict';

  const SLOT_DEFAULTS = {
    outerwear: { x: 50, y: 34, scale: 50, rotate: 0, opacity: 1, z: 30 },
    top:       { x: 50, y: 34, scale: 46, rotate: 0, opacity: 1, z: 20 },
    tshirt:    { x: 50, y: 34, scale: 42, rotate: 0, opacity: 1, z: 18 },
    dress:     { x: 50, y: 47, scale: 46, rotate: 0, opacity: 1, z: 22 },
    bottom:    { x: 50, y: 66, scale: 38, rotate: 0, opacity: 1, z: 15 },
    shoes:     { x: 50, y: 92, scale: 28, rotate: 0, opacity: 1, z: 25 },
    accessory: { x: 74, y: 20, scale: 20, rotate: 0, opacity: 1, z: 35 }
  };

  let app = null;
  let placed = []; // { itemId, category, x, y, scale, rotate, opacity, z, cutoutSrc }
  let selectedItemId = null;
  let rackCategory = 'all';
  let aiResultUrl = '';
  let stageView = 'mannequin'; // 'mannequin' | 'ai-result'
  let autoTryOnTimer = null;
  let sessionHistory = []; // { id, url, itemIds, scene, notes, createdAt }
  let activeHistoryId = null;
  const transparentCache = new Map();

  const $ = (id) => document.getElementById(id);

  function getActiveDirectProvider() {
    const st = app ? app.getState() : { settings: {} };
    const srv = MW.storage.getServerInfo();
    const s = st.settings || {};
    const hasGemini = !!(s.geminiKey || (srv && srv.hasEnvGemini));
    const hasOpenAI = !!(s.openaiKey || (srv && srv.hasEnvOpenAI && false));
    // Note: OpenAI /images/edits browser FormData requires client key; server proxy is for JSON endpoints
    const hasOpenAIDirect = !!s.openaiKey;
    if (s.aiMode === 'gemini' && hasGemini) return 'gemini';
    if (s.aiMode === 'openai' && hasOpenAIDirect) return 'openai';
    if (hasGemini) return 'gemini';
    if (hasOpenAIDirect) return 'openai';
    return null;
  }

  function getBaseMannequinSrc() {
    const st = app.getState();
    return (st.mannequin && st.mannequin.imageUrl) || MW.sampleData.getDefaultMannequinUrl();
  }

  async function getTransparentSrc(item) {
    const key = item.id + '|' + item.imageUrl;
    if (transparentCache.has(key)) return transparentCache.get(key);
    try {
      const cutout = await MW.imageStudio.makeTransparentForMannequin(item.imageUrl);
      transparentCache.set(key, cutout);
      return cutout;
    } catch {
      return item.imageUrl;
    }
  }

  function getLayer(itemId) {
    return placed.find(l => l.itemId === itemId) || null;
  }

  function syncInspector() {
    const box = $('mannequin-layer-controls');
    const layer = selectedItemId ? getLayer(selectedItemId) : null;
    if (!layer || stageView !== 'mannequin') {
      box.classList.add('is-hidden');
      return;
    }
    const st = app.getState();
    const item = st.items.find(i => i.id === layer.itemId);
    box.classList.remove('is-hidden');
    $('layer-selected-name').textContent = item ? item.name : 'Peça seleccionada';

    const fitBox = $('layer-fit-controls');
    const hasFit = !!(item && MW.FIT_CATEGORIES.includes(item.category));
    fitBox.classList.toggle('is-hidden', !hasFit);
    if (hasFit) {
      const activeFit = item.fit || 'normal';
      $('layer-fit-pills').innerHTML = MW.FITS.map(f =>
        `<button type="button" class="pill${activeFit === f.id ? ' is-active' : ''}" data-layer-fit="${f.id}">${app.escapeHtml(f.label)}</button>`
      ).join('');
      $('layer-cropped-pills').innerHTML = [
        { val: 'false', label: 'Normal', isAct: !item.cropped },
        { val: 'true', label: 'Cropped', isAct: !!item.cropped }
      ].map(o =>
        `<button type="button" class="pill${o.isAct ? ' is-active' : ''}" data-layer-cropped="${o.val}">${o.label}</button>`
      ).join('');
    }

    $('layer-scale').value = String(Math.round(layer.scale));
    $('layer-scale-val').textContent = Math.round(layer.scale) + '%';
    $('layer-rotate').value = String(Math.round(layer.rotate));
    $('layer-rotate-val').textContent = Math.round(layer.rotate) + '°';
    const opPct = Math.round((layer.opacity || 1) * 100);
    $('layer-opacity').value = String(opPct);
    $('layer-opacity-val').textContent = opPct + '%';
  }

  function renderStage() {
    const baseImg = $('mannequin-base-img');
    const layersWrap = $('mannequin-layers');
    const aiImg = $('mannequin-ai-result-img');

    baseImg.onerror = function () {
      baseImg.onerror = null;
      baseImg.src = MW.sampleData.getFallbackMannequinSvgUrl();
    };
    baseImg.src = getBaseMannequinSrc();

    document.querySelectorAll('#mannequin-view-toggle .seg-btn').forEach(b => {
      b.classList.toggle('is-active', b.dataset.mview === stageView);
    });

    if (stageView === 'ai-result' && aiResultUrl) {
      baseImg.classList.add('is-hidden');
      layersWrap.classList.add('is-hidden');
      aiImg.classList.remove('is-hidden');
      aiImg.src = aiResultUrl;
    } else {
      if (stageView === 'ai-result' && !aiResultUrl) stageView = 'mannequin';
      baseImg.classList.remove('is-hidden');
      layersWrap.classList.remove('is-hidden');
      aiImg.classList.add('is-hidden');
      aiImg.src = '';
    }

    const sorted = placed.slice().sort((a, b) => a.z - b.z);
    layersWrap.innerHTML = sorted.map(l => {
      const isSel = l.itemId === selectedItemId;
      const sel = isSel ? ' is-selected' : '';
      const style = [
        `left:${l.x}%`,
        `top:${l.y}%`,
        `width:${l.scale}%`,
        `z-index:${l.z}`,
        `opacity:${l.opacity}`,
        `transform:translate(-50%,-50%) rotate(${l.rotate}deg)`
      ].join(';');
      const corner = isSel
        ? '<span class="resize-corner" data-resize="se" title="Estira per fer gran o petit" aria-label="Canviar mida">⤡</span>'
        : '';
      return `<div class="mannequin-layer${sel}" data-layer-id="${app.escapeHtml(l.itemId)}" style="${style}">
        <img class="mannequin-layer-img" src="${app.escapeHtml(l.cutoutSrc)}" alt="" draggable="false" />
        ${corner}
      </div>`;
    }).join('');

    syncInspector();
  }

  function renderRack() {
    const st = app.getState();
    const pillsEl = $('mannequin-rack-pills');
    const gridEl = $('mannequin-rack-grid');

    const cats = [{ id: 'all', label: 'Tot' }, ...MW.CATEGORIES];
    pillsEl.innerHTML = cats.map(c =>
      `<button type="button" class="pill${rackCategory === c.id ? ' is-active' : ''}" data-rack-cat="${c.id}">${app.escapeHtml(c.label)}</button>`
    ).join('');

    if (!st.items || st.items.length === 0) {
      gridEl.innerHTML = `
        <div class="rack-empty">
          <p>Encara no tens peces a l'armari per vestir el maniquí.</p>
          <div class="rack-empty-actions">
            <button type="button" class="btn btn-primary btn-sm" data-rack-action="add">+ Afegir la meva primera peça</button>
            <button type="button" class="btn btn-outline btn-sm" data-rack-action="sample">Provar amb 6 peces d'exemple</button>
          </div>
        </div>
      `;
      return;
    }

    const filtered = rackCategory === 'all'
      ? st.items
      : st.items.filter(i => i.category === rackCategory);

    if (filtered.length === 0) {
      gridEl.innerHTML = `<div class="rack-empty"><p>No hi ha peces en aquesta categoria.</p></div>`;
      return;
    }

    const equippedSet = new Set(placed.map(p => p.itemId));
    gridEl.innerHTML = filtered.map(item => {
      const eq = equippedSet.has(item.id) ? ' is-equipped' : '';
      return `
        <button type="button" class="rack-item${eq}" data-equip-id="${app.escapeHtml(item.id)}" title="${app.escapeHtml(item.name)}">
          <div class="rack-item-thumb">
            <img src="${app.escapeHtml(item.imageUrl)}" alt="${app.escapeHtml(item.name)}" loading="lazy" />
            ${eq ? '<span class="rack-check" aria-hidden="true">✓</span>' : ''}
          </div>
          <span class="rack-item-name">${app.escapeHtml(item.name)}</span>
        </button>
      `;
    }).join('');
  }

  function renderTryOnPanel() {
    const st = app.getState();
    const placedItems = placed.map(p => st.items.find(i => i.id === p.itemId)).filter(Boolean);
    const packEl = $('tryon-pack-list');

    const baseSrc = getBaseMannequinSrc();
    const thumbs = [
      { label: '1. Maniquí', src: baseSrc, file: 'maniqui.png' },
      ...placedItems.map((it, idx) => ({
        label: `${idx + 2}. ${it.name}`,
        src: it.imageUrl,
        file: `peca_${idx + 1}.png`
      }))
    ];

    packEl.innerHTML = thumbs.map((t, idx) => `
      <button type="button" class="tryon-pack-chip" data-pack-idx="${idx}" title="Clic per descarregar ${app.escapeHtml(t.label)}">
        <img src="${app.escapeHtml(t.src)}" alt="${app.escapeHtml(t.label)}" />
        <span>${app.escapeHtml(t.label)}</span>
      </button>
    `).join('');

    const provider = getActiveDirectProvider();
    $('tryon-connected-state').classList.toggle('is-hidden', !provider);
    $('tryon-setup-state').classList.toggle('is-hidden', !!provider);
    $('tryon-manual-details').classList.toggle('is-hidden', !!provider);

    const autoBtn = $('btn-tryon-auto');
    if (autoBtn) {
      autoBtn.textContent = provider
        ? '✨ Provar aquesta roba sobre mi (IA)'
        : '✨ Activar provador automàtic (IA)';
    }
  }

  function renderSelectedTray() {
    const tray = $('mannequin-selected-tray');
    const st = app.getState();
    const items = placed.map(p => st.items.find(i => i.id === p.itemId)).filter(Boolean);
    if (items.length === 0) {
      tray.classList.add('is-hidden');
      tray.innerHTML = '';
      return;
    }
    tray.classList.remove('is-hidden');
    tray.innerHTML = items.map(it => {
      const fitParts = [];
      if (MW.FIT_CATEGORIES.includes(it.category)) {
        if (it.fit === 'slim' || it.fit === 'oversize') fitParts.push(MW.FIT_MAP[it.fit]);
        if (it.cropped) fitParts.push('Cropped');
      }
      const fitSuffix = fitParts.length
        ? `<small class="selected-chip-fit">· ${app.escapeHtml(fitParts.join(', '))}</small>`
        : '';
      return `
      <span class="selected-chip">
        <img src="${app.escapeHtml(it.imageUrl)}" alt="" />
        <span>${app.escapeHtml(it.name)}</span>
        ${fitSuffix}
        <button type="button" data-unequip-id="${app.escapeHtml(it.id)}" title="Treure peça">×</button>
      </span>
    `;
    }).join('');
  }

  function renderResultBar() {
    const bar = $('mannequin-result-bar');
    if (!aiResultUrl) {
      bar.classList.add('is-hidden');
      return;
    }
    bar.classList.remove('is-hidden');
    $('btn-result-compare').textContent = stageView === 'ai-result'
      ? '👁️ Veure Maniquí'
      : '✨ Veure Resultat IA';
  }

  function renderHistoryStrip() {
    const wrap = $('mannequin-history-wrap');
    const strip = $('mannequin-history-strip');
    if (sessionHistory.length === 0) {
      wrap.classList.add('is-hidden');
      strip.innerHTML = '';
      return;
    }
    wrap.classList.remove('is-hidden');
    strip.innerHTML = sessionHistory.map((h, idx) => {
      const active = h.id === activeHistoryId ? ' is-active' : '';
      return `<button type="button" class="history-thumb${active}" data-history-id="${app.escapeHtml(h.id)}" title="Prova ${idx + 1}">
        <img src="${app.escapeHtml(h.url)}" alt="Prova ${idx + 1}" />
      </button>`;
    }).join('');
  }

  function render() {
    if (!app) return;
    renderSelectedTray();
    renderStage();
    renderResultBar();
    renderHistoryStrip();
    renderRack();
    renderTryOnPanel();
  }

  async function equipItem(itemId, options = {}) {
    const st = app.getState();
    const item = st.items.find(i => i.id === itemId);
    if (!item) return;

    const already = getLayer(itemId);
    if (already && !options.forceAdd) {
      placed = placed.filter(p => p.itemId !== itemId);
      if (selectedItemId === itemId) {
        selectedItemId = placed.length ? placed[placed.length - 1].itemId : null;
      }
      render();
      return;
    }

    // Slot rules: replace same primary category (except accessories) & swap dress <-> top/tshirt+bottom
    if (item.category === 'dress') {
      placed = placed.filter(p => p.category !== 'dress' && p.category !== 'tshirt' && p.category !== 'top' && p.category !== 'bottom');
    } else if (item.category === 'tshirt' || item.category === 'top' || item.category === 'bottom') {
      placed = placed.filter(p => p.category !== 'dress' && p.category !== item.category);
    } else if (item.category !== 'accessory') {
      placed = placed.filter(p => p.category !== item.category);
    } else {
      placed = placed.filter(p => p.itemId !== itemId);
    }

    const cutoutSrc = await getTransparentSrc(item);
    const savedFit = st.mannequin && st.mannequin.fits && st.mannequin.fits[item.id];
    const basePreset = SLOT_DEFAULTS[item.category] || SLOT_DEFAULTS.top;
    const fit = savedFit ? { ...basePreset, ...savedFit } : { ...basePreset };

    if (item.category === 'accessory') {
      const accCount = placed.filter(p => p.category === 'accessory').length;
      if (!savedFit && accCount > 0) {
        fit.y = Math.min(82, basePreset.y + accCount * 14);
      }
    }

    placed.push({
      itemId: item.id,
      category: item.category,
      x: fit.x,
      y: fit.y,
      scale: fit.scale,
      rotate: fit.rotate,
      opacity: fit.opacity,
      z: fit.z,
      cutoutSrc
    });
    selectedItemId = item.id;
    stageView = 'mannequin';
    render();
  }

  async function loadOutfit(itemIds) {
    placed = [];
    selectedItemId = null;
    aiResultUrl = '';
    stageView = 'mannequin';
    for (const id of (itemIds || [])) {
      await equipItem(id, { forceAdd: true });
    }
    render();
  }

  function pushSessionHistory(url, itemIds, scene, notes) {
    const id = MW.uid('hist');
    sessionHistory.unshift({
      id,
      url,
      itemIds: [...(itemIds || [])],
      scene: scene || 'studio',
      notes: notes || '',
      createdAt: new Date().toISOString()
    });
    if (sessionHistory.length > 12) sessionHistory.length = 12;
    activeHistoryId = id;
  }

  async function handlePastedImageBlob(blob) {
    if (!blob) return;
    const { dataUrl } = await MW.imageStudio.compressImage(blob, 1080);
    aiResultUrl = dataUrl;
    stageView = 'ai-result';
    pushSessionHistory(dataUrl, placed.map(p => p.itemId), 'studio', $('tryon-extra-notes').value.trim());
    render();
    app.toast('Resultat fotorrealista enganxat! Pots guardar-lo com a Outfit.', 'success');
  }

  function downloadDataUrl(url, filename) {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function saveLookFromMannequin() {
    const itemIds = placed.map(p => p.itemId);
    if (itemIds.length === 0 && !aiResultUrl) {
      app.toast('Posa almenys una peça al maniquí abans de guardar l\'outfit.', 'error');
      return;
    }

    let previewDataUrl = aiResultUrl;
    if (!previewDataUrl) {
      previewDataUrl = await MW.imageStudio.composeMannequinSnapshot(getBaseMannequinSrc(), placed);
    }

    app.openSaveOutfitModal({
      previewUrl: previewDataUrl,
      itemIds,
      isAiResult: !!aiResultUrl,
      scene: 'studio',
      stylingNotes: $('tryon-extra-notes').value.trim()
    });
  }

  function bindMannequinEvents() {
    // Pointer dragging, single corner resize, wheel & two-finger pinch zoom
    const stage = $('mannequin-stage');
    const activePointers = new Map();
    let dragState = null;

    stage.addEventListener('pointerdown', (e) => {
      if (stageView !== 'mannequin') return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePointers.size === 2) {
        const pts = Array.from(activePointers.values());
        const targetId = selectedItemId || (placed.length ? placed[placed.length - 1].itemId : null);
        const layer = targetId ? getLayer(targetId) : null;
        if (layer) {
          e.preventDefault();
          selectedItemId = targetId;
          dragState = {
            mode: 'pinch',
            id: targetId,
            startDist: Math.max(12, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)),
            startScale: layer.scale
          };
          renderStage();
        }
        return;
      }

      const handleEl = e.target.closest('.resize-corner');
      const layerEl = e.target.closest('.mannequin-layer');
      if (!layerEl) {
        if (selectedItemId) {
          selectedItemId = null;
          renderStage();
        }
        return;
      }

      e.preventDefault();
      const id = layerEl.dataset.layerId;
      const wasSelected = selectedItemId === id;
      selectedItemId = id;
      const layer = getLayer(id);
      if (!layer) return;

      const rect = stage.getBoundingClientRect();
      if (handleEl) {
        const cx = rect.left + (layer.x / 100) * rect.width;
        const cy = rect.top + (layer.y / 100) * rect.height;
        dragState = {
          mode: 'resize',
          id,
          cx,
          cy,
          startDist: Math.max(12, Math.hypot(e.clientX - cx, e.clientY - cy)),
          startScale: layer.scale
        };
      } else {
        dragState = {
          mode: 'move',
          id,
          startClientX: e.clientX,
          startClientY: e.clientY,
          origX: layer.x,
          origY: layer.y,
          rectW: Math.max(1, rect.width),
          rectH: Math.max(1, rect.height)
        };
      }

      try { stage.setPointerCapture(e.pointerId); } catch {}
      if (!wasSelected) renderStage();
    });

    stage.addEventListener('pointermove', (e) => {
      if (activePointers.has(e.pointerId)) {
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      if (!dragState) return;
      const layer = getLayer(dragState.id);
      if (!layer) return;
      const el = stage.querySelector(`.mannequin-layer[data-layer-id="${CSS.escape(dragState.id)}"]`);

      if (dragState.mode === 'pinch' && activePointers.size >= 2) {
        const pts = Array.from(activePointers.values());
        const curDist = Math.max(8, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        const nextScale = Math.min(130, Math.max(10, dragState.startScale * (curDist / dragState.startDist)));
        layer.scale = Math.round(nextScale * 10) / 10;
        if (el) el.style.width = layer.scale + '%';
        $('layer-scale').value = String(Math.round(layer.scale));
        $('layer-scale-val').textContent = Math.round(layer.scale) + '%';
        return;
      }

      if (dragState.mode === 'resize') {
        const curDist = Math.max(8, Math.hypot(e.clientX - dragState.cx, e.clientY - dragState.cy));
        const nextScale = Math.min(130, Math.max(10, dragState.startScale * (curDist / dragState.startDist)));
        layer.scale = Math.round(nextScale * 10) / 10;
        if (el) el.style.width = layer.scale + '%';
        $('layer-scale').value = String(Math.round(layer.scale));
        $('layer-scale-val').textContent = Math.round(layer.scale) + '%';
        return;
      }

      const dxPct = ((e.clientX - dragState.startClientX) / dragState.rectW) * 100;
      const dyPct = ((e.clientY - dragState.startClientY) / dragState.rectH) * 100;
      layer.x = Math.min(96, Math.max(4, dragState.origX + dxPct));
      layer.y = Math.min(96, Math.max(4, dragState.origY + dyPct));
      if (el) {
        el.style.left = layer.x + '%';
        el.style.top = layer.y + '%';
      }
    });

    const endDrag = (e) => {
      if (e && e.pointerId !== undefined) {
        activePointers.delete(e.pointerId);
        try { stage.releasePointerCapture(e.pointerId); } catch {}
      }
      if (activePointers.size < 2 || !dragState || dragState.mode !== 'pinch') {
        if (activePointers.size === 0 || (dragState && dragState.mode === 'pinch' && activePointers.size < 2)) {
          dragState = null;
        }
      }
    };
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);

    stage.addEventListener('wheel', (e) => {
      if (stageView !== 'mannequin' || !selectedItemId) return;
      const layer = getLayer(selectedItemId);
      if (!layer) return;
      e.preventDefault();
      const step = e.deltaY < 0 ? 3 : -3;
      layer.scale = Math.min(130, Math.max(10, Math.round(layer.scale + step)));
      const el = stage.querySelector(`.mannequin-layer[data-layer-id="${CSS.escape(selectedItemId)}"]`);
      if (el) el.style.width = layer.scale + '%';
      $('layer-scale').value = String(Math.round(layer.scale));
      $('layer-scale-val').textContent = Math.round(layer.scale) + '%';
    }, { passive: false });

    // View toggle
    $('mannequin-view-toggle').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      if (btn.dataset.mview === 'ai-result' && !aiResultUrl) {
        app.toast('Primer genera o enganxa (Ctrl+V) un resultat IA al panell de la dreta.');
        return;
      }
      stageView = btn.dataset.mview;
      renderStage();
    });

    // Upload personal mannequin photo
    const triggerPhotoPick = () => $('input-mannequin-photo').click();
    $('btn-upload-mannequin').addEventListener('click', triggerPhotoPick);
    $('btn-upload-mannequin-top').addEventListener('click', triggerPhotoPick);

    $('input-mannequin-photo').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const { dataUrl } = await MW.imageStudio.compressImage(file, 1080);
        const st = app.getState();
        let savedUrl = dataUrl;
        try {
          savedUrl = await MW.storage.saveImageAsset('mannequin_base', dataUrl, 'base');
        } catch {}
        st.mannequin = { ...(st.mannequin || { fits: {} }), imageUrl: savedUrl };
        await app.persist();
        stageView = 'mannequin';
        render();
        app.toast('La teva foto ja és el maniquí!', 'success');
      } catch (err) {
        app.toast(err.message || 'No s\'ha pogut carregar la foto.', 'error');
      } finally {
        e.target.value = '';
      }
    });

    $('btn-clean-mannequin-bg').addEventListener('click', async () => {
      const st = app.getState();
      const src = getBaseMannequinSrc();
      if (!src) return;
      const btn = $('btn-clean-mannequin-bg');
      btn.disabled = true;
      btn.textContent = 'Netejant...';
      try {
        let cleaned;
        try {
          cleaned = await MW.imageStudio.removeBackgroundAI(src, null, '#EFECE6');
        } catch {
          cleaned = await MW.imageStudio.removeBackgroundLocal(src, { tolerance: 34, backdrop: '#EFECE6' });
        }
        let savedUrl = cleaned;
        try {
          savedUrl = await MW.storage.saveImageAsset('mannequin_base', cleaned, 'base');
        } catch {}
        st.mannequin = { ...(st.mannequin || { fits: {} }), imageUrl: savedUrl };
        await app.persist();
        render();
        app.toast('Fons del maniquí netejat!', 'success');
      } catch (err) {
        app.toast(err.message || 'No s\'ha pogut netejar el fons.', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = '✨ Netejar fons';
      }
    });

    $('btn-reset-mannequin').addEventListener('click', async () => {
      const st = app.getState();
      st.mannequin = { ...(st.mannequin || { fits: {} }), imageUrl: '' };
      await app.persist();
      render();
      app.toast('Maniquí per defecte restaurat.');
    });

    // Random outfit, clear, save, download
    const autoDress = async () => {
      const st = app.getState();
      if (!st.items || st.items.length === 0) {
        app.toast('Afegeix peces o carrega l\'armari d\'exemple primer.', 'error');
        return;
      }
      const suggestions = MW.outfitEngine.generateLocalOutfits(st.items, {
        occasion: 'dia-a-dia',
        weather: 'suau',
        style: 'casual'
      });
      if (suggestions.length > 0) {
        const pick = suggestions[Math.floor(Math.random() * suggestions.length)];
        await loadOutfit(pick.itemIds);
        app.toast('Maniquí vestit amb una combinació del teu armari!', 'success');
      } else {
        await loadOutfit(st.items.slice(0, 3).map(i => i.id));
      }
    };
    $('btn-mannequin-random').addEventListener('click', autoDress);
    $('btn-mannequin-random-top').addEventListener('click', autoDress);

    $('btn-mannequin-clear').addEventListener('click', () => {
      placed = [];
      selectedItemId = null;
      aiResultUrl = '';
      stageView = 'mannequin';
      render();
    });

    $('btn-mannequin-save-look').addEventListener('click', saveLookFromMannequin);
    $('btn-mannequin-save-top').addEventListener('click', saveLookFromMannequin);

    $('btn-mannequin-download').addEventListener('click', async () => {
      const url = (stageView === 'ai-result' && aiResultUrl)
        ? aiResultUrl
        : await MW.imageStudio.composeMannequinSnapshot(getBaseMannequinSrc(), placed);
      downloadDataUrl(url, 'mywardrobe-look.png');
    });

    // Layer inspector controls
    $('layer-fit-pills').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-layer-fit]');
      if (!btn || !selectedItemId) return;
      const st = app.getState();
      const item = st.items.find(i => i.id === selectedItemId);
      if (!item || !MW.FIT_CATEGORIES.includes(item.category)) return;
      item.fit = btn.dataset.layerFit;
      await app.persist();
      syncInspector();
      renderSelectedTray();
      if (app.renderWardrobe) app.renderWardrobe();
    });
    $('layer-cropped-pills').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-layer-cropped]');
      if (!btn || !selectedItemId) return;
      const st = app.getState();
      const item = st.items.find(i => i.id === selectedItemId);
      if (!item || !MW.FIT_CATEGORIES.includes(item.category)) return;
      item.cropped = (btn.dataset.layerCropped === 'true');
      await app.persist();
      syncInspector();
      renderSelectedTray();
      if (app.renderWardrobe) app.renderWardrobe();
    });
    $('layer-scale').addEventListener('input', (e) => {
      const layer = selectedItemId ? getLayer(selectedItemId) : null;
      if (!layer) return;
      layer.scale = Number(e.target.value);
      $('layer-scale-val').textContent = layer.scale + '%';
      renderStage();
    });
    $('layer-rotate').addEventListener('input', (e) => {
      const layer = selectedItemId ? getLayer(selectedItemId) : null;
      if (!layer) return;
      layer.rotate = Number(e.target.value);
      $('layer-rotate-val').textContent = layer.rotate + '°';
      renderStage();
    });
    $('layer-opacity').addEventListener('input', (e) => {
      const layer = selectedItemId ? getLayer(selectedItemId) : null;
      if (!layer) return;
      layer.opacity = Number(e.target.value) / 100;
      $('layer-opacity-val').textContent = e.target.value + '%';
      renderStage();
    });
    $('btn-layer-front').addEventListener('click', () => {
      const layer = selectedItemId ? getLayer(selectedItemId) : null;
      if (!layer) return;
      const maxZ = placed.reduce((m, p) => Math.max(m, p.z || 10), 10);
      layer.z = maxZ + 1;
      renderStage();
    });
    $('btn-layer-back').addEventListener('click', () => {
      const layer = selectedItemId ? getLayer(selectedItemId) : null;
      if (!layer) return;
      const minZ = placed.reduce((m, p) => Math.min(m, p.z || 10), 20);
      layer.z = Math.max(1, minZ - 1);
      renderStage();
    });
    $('btn-layer-save-fit').addEventListener('click', async () => {
      const layer = selectedItemId ? getLayer(selectedItemId) : null;
      if (!layer) return;
      const st = app.getState();
      st.mannequin = st.mannequin || { imageUrl: '', fits: {} };
      st.mannequin.fits = st.mannequin.fits || {};
      st.mannequin.fits[layer.itemId] = {
        x: layer.x,
        y: layer.y,
        scale: layer.scale,
        rotate: layer.rotate,
        opacity: layer.opacity,
        z: layer.z
      };
      await app.persist();
      app.toast('Posició i mida desades per aquesta peça!', 'success');
    });
    $('btn-layer-remove').addEventListener('click', () => {
      if (!selectedItemId) return;
      placed = placed.filter(p => p.itemId !== selectedItemId);
      selectedItemId = placed.length ? placed[placed.length - 1].itemId : null;
      render();
    });

    // Rack controls
    $('mannequin-rack-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-rack-cat]');
      if (!btn) return;
      rackCategory = btn.dataset.rackCat;
      renderRack();
    });

    $('mannequin-rack-grid').addEventListener('click', async (e) => {
      const equipBtn = e.target.closest('[data-equip-id]');
      if (equipBtn) {
        await equipItem(equipBtn.dataset.equipId);
        const chk = $('chk-auto-tryon');
        if (chk && chk.checked && getActiveDirectProvider() && placed.length > 0) {
          clearTimeout(autoTryOnTimer);
          autoTryOnTimer = setTimeout(() => {
            const p = getActiveDirectProvider();
            if (p && placed.length > 0) runDirectTryOn(p);
          }, 700);
        }
        return;
      }
      const actionBtn = e.target.closest('[data-rack-action]');
      if (actionBtn) {
        const act = actionBtn.dataset.rackAction;
        if (act === 'add') app.openAddModal();
        if (act === 'sample') await app.loadSampleWardrobe();
      }
    });

    // Try-On AI panel
    $('btn-tryon-copy-prompt').addEventListener('click', async () => {
      const st = app.getState();
      const items = placed.map(p => st.items.find(i => i.id === p.itemId)).filter(Boolean);
      if (items.length === 0) {
        app.toast('Posa almenys 1 peça al maniquí primer.', 'error');
        return;
      }
      const prompt = MW.aiService.buildChatGPTTryOnPrompt(items, true);
      try {
        await navigator.clipboard.writeText(prompt);
        app.toast('Prompt copiat! Adjunta les imatges a ChatGPT Plus i enganxa\'l.', 'success');
      } catch {
        app.toast('No s\'ha pogut copiar al porta-retalls.', 'error');
      }
    });

    $('tryon-pack-list').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-pack-idx]');
      if (!chip) return;
      const idx = Number(chip.dataset.packIdx);
      const st = app.getState();
      const placedItems = placed.map(p => st.items.find(i => i.id === p.itemId)).filter(Boolean);
      if (idx === 0) {
        downloadDataUrl(getBaseMannequinSrc(), '1_maniqui.png');
      } else {
        const item = placedItems[idx - 1];
        if (item) downloadDataUrl(item.imageUrl, `${idx + 1}_${(item.name || 'peca').replace(/[^a-z0-9]/gi, '_')}.png`);
      }
    });

    $('btn-tryon-download-pack').addEventListener('click', async () => {
      const st = app.getState();
      const placedItems = placed.map(p => st.items.find(i => i.id === p.itemId)).filter(Boolean);
      downloadDataUrl(getBaseMannequinSrc(), '1_maniqui.png');
      for (let i = 0; i < placedItems.length; i++) {
        await new Promise(r => setTimeout(r, 220));
        downloadDataUrl(placedItems[i].imageUrl, `${i + 2}_peca.png`);
      }
      app.toast('Pack d\'imatges descarregat per pujar a ChatGPT!', 'success');
    });

    $('btn-tryon-paste').addEventListener('click', async () => {
      try {
        if (!navigator.clipboard || !navigator.clipboard.read) {
          app.toast('Fes Ctrl+V directament dins d\'aquesta finestra per enganxar el resultat.');
          return;
        }
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imgType = item.types.find(t => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            await handlePastedImageBlob(blob);
            return;
          }
        }
        app.toast('No hi ha cap imatge copiada al porta-retalls.', 'error');
      } catch {
        app.toast('Fes Ctrl+V directament dins d\'aquesta finestra per enganxar el resultat.');
      }
    });

    async function runDirectTryOn(provider) {
      const st = app.getState();
      const items = placed.map(p => st.items.find(i => i.id === p.itemId)).filter(Boolean);
      if (items.length === 0) {
        app.toast('Posa almenys 1 peça de la dreta sobre el maniquí primer.', 'error');
        return;
      }

      const scene = 'studio';
      const stylingNotes = $('tryon-extra-notes').value.trim();

      const autoBtn = $('btn-tryon-auto');
      const runNowBtn = $('btn-tryon-run-now');
      const regenBtn = $('btn-result-regen');
      const loadingEl = $('mannequin-loading');
      const timerEl = $('mannequin-loading-timer');
      autoBtn.disabled = true;
      if (runNowBtn) runNowBtn.disabled = true;
      if (regenBtn) regenBtn.disabled = true;
      loadingEl.classList.remove('is-hidden');

      let secs = 0;
      timerEl.textContent = '0s';
      const timerInterval = setInterval(() => {
        secs++;
        timerEl.textContent = secs + 's';
      }, 1000);

      try {
        const opts = { scene, stylingNotes };
        const resultUrl = provider === 'gemini'
          ? await MW.aiService.generateTryOnGemini(getBaseMannequinSrc(), items, st.settings, opts)
          : await MW.aiService.generateTryOnOpenAI(getBaseMannequinSrc(), items, st.settings, opts);
        aiResultUrl = resultUrl;
        stageView = 'ai-result';
        pushSessionHistory(resultUrl, items.map(i => i.id), scene, stylingNotes);
        render();
        app.toast('Outfit generat! Prem "💾 Guardar com a Outfit" per desar-lo al Lookbook.', 'success');
      } catch (err) {
        app.toast(err.message || 'Error generant el Try-On.', 'error');
      } finally {
        clearInterval(timerInterval);
        autoBtn.disabled = false;
        if (runNowBtn) runNowBtn.disabled = false;
        if (regenBtn) regenBtn.disabled = false;
        loadingEl.classList.add('is-hidden');
      }
    }

    $('mannequin-selected-tray').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-unequip-id]');
      if (!btn) return;
      await equipItem(btn.dataset.unequipId);
    });

    $('btn-result-save-outfit').addEventListener('click', saveLookFromMannequin);
    $('btn-result-compare').addEventListener('click', () => {
      if (!aiResultUrl) return;
      stageView = stageView === 'ai-result' ? 'mannequin' : 'ai-result';
      renderStage();
      renderResultBar();
    });
    $('btn-result-regen').addEventListener('click', async () => {
      const provider = getActiveDirectProvider();
      if (provider) await runDirectTryOn(provider);
    });
    $('btn-result-download').addEventListener('click', () => {
      if (aiResultUrl) downloadDataUrl(aiResultUrl, 'mywardrobe-outfit-ia.png');
    });

    $('mannequin-history-strip').addEventListener('click', (e) => {
      const thumb = e.target.closest('[data-history-id]');
      if (!thumb) return;
      const entry = sessionHistory.find(h => h.id === thumb.dataset.historyId);
      if (!entry) return;
      activeHistoryId = entry.id;
      aiResultUrl = entry.url;
      stageView = 'ai-result';
      render();
    });

    $('btn-tryon-auto').addEventListener('click', async () => {
      const provider = getActiveDirectProvider();
      if (provider) {
        await runDirectTryOn(provider);
        return;
      }
      const panel = $('tryon-panel');
      panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
      panel.classList.add('tryon-highlight');
      setTimeout(() => panel.classList.remove('tryon-highlight'), 2200);
      $('quick-api-key').focus();
      app.toast('Enganxa una Gemini o OpenAI API Key aquí a la dreta per fer-ho 100% dins la web!', 'info');
    });

    $('btn-tryon-run-now').addEventListener('click', async () => {
      const provider = getActiveDirectProvider();
      if (provider) await runDirectTryOn(provider);
    });

    $('btn-tryon-open-settings').addEventListener('click', () => app.switchView('settings'));

    $('quick-ai-provider').addEventListener('change', (e) => {
      const isOpenAI = e.target.value === 'openai';
      $('quick-ai-link').href = isOpenAI
        ? 'https://platform.openai.com/api-keys'
        : 'https://aistudio.google.com/apikey';
      $('quick-api-key').placeholder = isOpenAI
        ? 'Enganxa la clau API (sk-...)'
        : 'Enganxa la clau API (AIza...)';
    });

    $('btn-quick-connect').addEventListener('click', async () => {
      const provider = $('quick-ai-provider').value;
      const key = $('quick-api-key').value.trim();
      if (!key) {
        app.toast('Enganxa primer la teva clau API.', 'error');
        $('quick-api-key').focus();
        return;
      }
      const st = app.getState();
      const updated = {
        ...st.settings,
        aiMode: provider
      };
      if (provider === 'gemini') updated.geminiKey = key;
      else updated.openaiKey = key;

      app.updateSettings(updated);
      $('quick-api-key').value = '';
      render();
      app.toast('IA directa activada! Ara tot es fa dins la web.', 'success');
      if (placed.length > 0) {
        await runDirectTryOn(provider);
      }
    });
  }

  function init(appBridge) {
    app = appBridge;
    bindMannequinEvents();
    render();
  }

  MW.mannequin = {
    init,
    render,
    equipItem,
    loadOutfit,
    handlePastedImageBlob
  };
})(window.MW = window.MW || {});
