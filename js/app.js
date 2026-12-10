(function (MW) {
  'use strict';

  const state = {
    items: [],
    outfits: [],
    mannequin: { imageUrl: '', fits: {} },
    settings: MW.storage.loadSettings(),
    filters: {
      search: '',
      category: 'all',
      season: 'all',
      favoritesOnly: false,
      sort: 'recent'
    },
    lookbookFilters: {
      search: '',
      occasion: 'all',
      season: 'all',
      favoritesOnly: false,
      aiOnly: false
    },
    stylist: {
      occasion: 'dia-a-dia',
      weather: 'suau',
      style: 'casual',
      heroItemId: '',
      results: []
    },
    editor: {
      editingId: null,
      queue: [], // Array of { fileName, originalUrl, cutoutUrl, draft, colors, seasons, styles, occasions, backdrop, viewMode }
      queueIndex: 0,
      backdrop: '#EFECE6',
      viewMode: 'cutout'
    },
    detailItemId: null,
    saveOutfitDraft: null,
    detailOutfitId: null,
    authMode: 'signin',
    pendingLocalMigration: null
  };

  let lastVisibilityPullAt = 0;

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(msg, type = 'info') {
    const container = $('toast-container');
    const el = document.createElement('div');
    el.className = 'toast' + (type === 'error' ? ' toast-error' : type === 'success' ? ' toast-success' : '');
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3600);
  }

  function applyTheme(theme) {
    const t = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
    $('theme-icon').textContent = t === 'dark' ? '☀' : '☾';
  }

  function switchView(viewName) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('is-active'));
    document.querySelectorAll('.nav-tab').forEach(t => {
      t.classList.toggle('is-active', t.dataset.view === viewName);
    });
    const target = $('view-' + viewName);
    if (target) target.classList.add('is-active');

    if (viewName === 'mannequin' && MW.mannequin) {
      MW.mannequin.render();
    } else if (viewName === 'stylist') {
      renderStylistControls();
    } else if (viewName === 'lookbook') {
      renderLookbook();
    } else if (viewName === 'settings') {
      renderSettings();
    }
  }

  async function persistWardrobe() {
    const isCloud = MW.storage.getBackendMode() === 'supabase';
    if (isCloud) updateCloudUI('Desant al núvol...');
    try {
      await MW.storage.saveWardrobe({
        items: state.items,
        outfits: state.outfits,
        mannequin: state.mannequin
      });
      renderStats();
    } catch (err) {
      toast((err && err.message) || 'Error desant les dades.', 'error');
      throw err;
    } finally {
      updateCloudUI();
    }
  }

  function renderStats() {
    $('stat-total-items').textContent = String(state.items.length);
    const cats = new Set(state.items.map(i => i.category));
    $('stat-categories').textContent = String(cats.size);
    $('stat-total-looks').textContent = String(state.outfits.length);
    $('active-ai-label').textContent = MW.AI_MODE_LABELS[state.settings.aiMode] || 'Mode ChatGPT Plus';
  }

  function getFilteredItems() {
    const q = state.filters.search.trim().toLowerCase();
    let list = state.items.filter(item => {
      if (state.filters.category !== 'all' && item.category !== state.filters.category) return false;
      if (state.filters.season !== 'all' && !(item.seasons || []).includes(state.filters.season)) return false;
      if (state.filters.favoritesOnly && !item.favorite) return false;
      if (q) {
        const hay = [
          item.name,
          item.brand,
          item.subCategory,
          item.material,
          item.notes,
          ...(item.colors || []),
          ...(item.styles || [])
        ].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sort = state.filters.sort;
    list = list.slice();
    if (sort === 'worn') {
      list.sort((a, b) => (b.wearCount || 0) - (a.wearCount || 0));
    } else if (sort === 'name') {
      list.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ca'));
    } else if (sort === 'color') {
      list.sort((a, b) => ((a.colors && a.colors[0]) || '').localeCompare((b.colors && b.colors[0]) || '', 'ca'));
    } else {
      list.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    }
    return list;
  }

  function getColorHex(name) {
    const found = MW.COLOR_PALETTE.find(c => c.name === name);
    return found ? found.hex : '#8A8D91';
  }

  function renderWardrobe() {
    renderStats();
    const grid = $('wardrobe-grid');
    const empty = $('wardrobe-empty');
    const items = getFilteredItems();

    if (state.items.length === 0) {
      grid.innerHTML = '';
      empty.classList.remove('is-hidden');
      return;
    }

    empty.classList.add('is-hidden');
    if (items.length === 0) {
      grid.innerHTML = '<div class="empty-state compact" style="grid-column:1/-1"><h2>Cap resultat</h2><p>Prova de treure algun filtre o canviar la cerca.</p></div>';
      return;
    }

    grid.innerHTML = items.map(item => {
      const catLabel = MW.CATEGORY_MAP[item.category] || item.category;
      const dots = (item.colors || []).slice(0, 3).map(c =>
        `<span class="swatch-dot" style="background:${getColorHex(c)}" title="${escapeHtml(c)}"></span>`
      ).join('');
      const seasonsHtml = (item.seasons || []).slice(0, 2).map(s =>
        `<span class="mini-tag">${escapeHtml(s)}</span>`
      ).join('');
      const fitTags = [];
      if (MW.FIT_CATEGORIES.includes(item.category)) {
        if (item.fit === 'slim' || item.fit === 'oversize') {
          fitTags.push(`<span class="mini-tag fit-tag">${escapeHtml(MW.FIT_MAP[item.fit])}</span>`);
        }
        if (item.cropped) {
          fitTags.push('<span class="mini-tag fit-tag">Cropped</span>');
        }
      }
      const tagsHtml = fitTags.join('') + seasonsHtml;
      const favClass = item.favorite ? 'garment-fav-btn is-fav' : 'garment-fav-btn';
      const favIcon = item.favorite ? '♥' : '♡';

      return `
        <article class="garment-card" data-id="${escapeHtml(item.id)}">
          <div class="garment-plinth">
            <img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.name)}" loading="lazy" />
            <button type="button" class="${favClass}" data-action="fav" data-id="${escapeHtml(item.id)}" aria-label="Marcar preferida">${favIcon}</button>
            <button type="button" class="garment-combine-btn" data-action="combine" data-id="${escapeHtml(item.id)}">✨ Combinar</button>
          </div>
          <div class="garment-body">
            <div class="garment-top-meta">
              <span class="garment-cat">${escapeHtml(catLabel)}</span>
              <div class="swatch-dots">${dots}</div>
            </div>
            <div class="garment-title">${escapeHtml(item.name)}</div>
            <div class="garment-sub">${escapeHtml(item.brand || item.subCategory || '')}</div>
            <div class="tag-row">${tagsHtml}</div>
          </div>
        </article>
      `;
    }).join('');
  }

  // ---- GARMENT MODAL & STUDIO ----

  function createEmptyEntry(dataUrl, fileName) {
    return {
      fileName: fileName || '',
      originalUrl: dataUrl || '',
      cutoutUrl: dataUrl || '',
      viewMode: 'cutout',
      backdrop: '#EFECE6',
      complexBg: false,
      name: '',
      brand: '',
      category: 'top',
      subCategory: '',
      fit: 'normal',
      cropped: false,
      material: '',
      notes: '',
      warmth: 3,
      colors: [],
      seasons: ['primavera', 'tardor'],
      styles: ['casual'],
      occasions: ['dia-a-dia']
    };
  }

  function currentEntry() {
    return state.editor.queue[state.editor.queueIndex] || null;
  }

  function syncFormToEntry() {
    const entry = currentEntry();
    if (!entry) return;
    entry.name = $('field-name').value.trim();
    entry.brand = $('field-brand').value.trim();
    entry.category = $('field-category').value;
    entry.subCategory = $('field-subcategory').value.trim();
    entry.material = $('field-material').value.trim();
    entry.notes = $('field-notes').value.trim();
    entry.warmth = Number($('field-warmth').value) || 3;
  }

  function renderFormChips(entry) {
    const hasFit = MW.FIT_CATEGORIES.includes(entry.category);
    $('field-fit-group').classList.toggle('is-hidden', !hasFit);
    if (hasFit) {
      const activeFit = entry.fit || 'normal';
      $('field-fit-pills').innerHTML = MW.FITS.map(f => {
        const active = activeFit === f.id ? ' is-active' : '';
        return `<button type="button" class="pill${active}" data-fit="${f.id}">${escapeHtml(f.label)}</button>`;
      }).join('');
      $('field-cropped-pills').innerHTML = [
        { val: 'false', label: 'Normal', isAct: !entry.cropped },
        { val: 'true', label: 'Cropped', isAct: !!entry.cropped }
      ].map(o => `<button type="button" class="pill${o.isAct ? ' is-active' : ''}" data-cropped="${o.val}">${o.label}</button>`).join('');
    }

    $('field-colors-picker').innerHTML = MW.COLOR_PALETTE.map(c => {
      const active = entry.colors.includes(c.name) ? ' is-active' : '';
      return `<button type="button" class="color-chip${active}" data-color="${escapeHtml(c.name)}">
        <span class="swatch-dot" style="background:${c.hex}"></span>${escapeHtml(c.name)}
      </button>`;
    }).join('');

    $('field-seasons-pills').innerHTML = MW.SEASONS.map(s => {
      const active = entry.seasons.includes(s.id) ? ' is-active' : '';
      return `<button type="button" class="pill${active}" data-season="${s.id}">${escapeHtml(s.label)}</button>`;
    }).join('');

    $('field-styles-pills').innerHTML = MW.STYLES.map(s => {
      const active = entry.styles.includes(s.id) ? ' is-active' : '';
      return `<button type="button" class="pill${active}" data-style="${s.id}">${escapeHtml(s.label)}</button>`;
    }).join('');

    $('field-occasions-pills').innerHTML = MW.OCCASIONS.map(o => {
      const active = entry.occasions.includes(o.id) ? ' is-active' : '';
      return `<button type="button" class="pill${active}" data-occasion="${o.id}">${escapeHtml(o.label)}</button>`;
    }).join('');
  }

  function renderGarmentEditor() {
    const entry = currentEntry();
    if (!entry) return;

    const previewUrl = entry.viewMode === 'original' ? (entry.originalUrl || entry.cutoutUrl) : (entry.cutoutUrl || entry.originalUrl);
    const stageEl = $('preview-stage');
    stageEl.classList.toggle('is-transparent', entry.viewMode === 'cutout' && entry.backdrop === 'transparent');
    if (previewUrl) {
      $('dropzone-placeholder').classList.add('is-hidden');
      stageEl.classList.remove('is-hidden');
      $('garment-preview-img').src = previewUrl;
    } else {
      $('dropzone-placeholder').classList.remove('is-hidden');
      stageEl.classList.add('is-hidden');
      $('garment-preview-img').src = '';
    }

    const hintEl = $('studio-hint');
    if (entry.complexBg) {
      const isFileProto = window.location.protocol === 'file:';
      hintEl.textContent = isFileProto
        ? 'Fons complex detectat (hem mantingut la foto original intacta). Per fer servir "Retall IA avançat", obre el link de GitHub Pages o obrir-mywardrobe.bat; o bé genera la peça neta a ChatGPT Plus i enganxa-la aquí amb Ctrl+V.'
        : 'Fons complex detectat (hem mantingut la foto original intacta). Prova "Retall IA avançat" o demana a ChatGPT Plus la foto de catàleg neta i enganxa-la aquí amb Ctrl+V.';
      hintEl.classList.remove('is-hidden');
    } else {
      hintEl.classList.add('is-hidden');
    }

    // Queue indicator
    const qBar = $('batch-queue-bar');
    if (state.editor.queue.length > 1) {
      qBar.classList.remove('is-hidden');
      $('batch-queue-label').textContent = `Peça ${state.editor.queueIndex + 1} de ${state.editor.queue.length}`;
    } else {
      qBar.classList.add('is-hidden');
    }

    // Studio buttons
    document.querySelectorAll('#studio-view-toggle .seg-btn').forEach(b => {
      b.classList.toggle('is-active', b.dataset.mode === entry.viewMode);
    });
    document.querySelectorAll('.backdrop-swatches .swatch-btn').forEach(b => {
      b.classList.toggle('is-active', b.dataset.backdrop === entry.backdrop);
    });

    const srv = MW.storage.getServerInfo();
    const hasDirectCatalogAI = !!(
      state.settings.openaiKey || srv.hasEnvOpenAI ||
      state.settings.geminiKey || srv.hasEnvGemini
    );
    $('btn-catalog-ai').classList.toggle('is-hidden', !hasDirectCatalogAI);

    // ChatGPT Plus inline bridge in modal
    $('garment-chatgpt-bridge').classList.toggle('is-hidden', state.settings.aiMode !== 'chatgpt-plus');

    // Fill inputs
    $('field-name').value = entry.name || '';
    $('field-brand').value = entry.brand || '';
    $('field-category').value = entry.category || 'top';
    $('field-subcategory').value = entry.subCategory || '';
    $('field-material').value = entry.material || '';
    $('field-notes').value = entry.notes || '';
    $('field-warmth').value = String(entry.warmth || 3);
    $('warmth-label').textContent = MW.WARMTH_LABELS[entry.warmth || 3] || '3';

    renderFormChips(entry);
  }

  function openGarmentModal(itemToEdit) {
    state.editor.editingId = itemToEdit ? itemToEdit.id : null;
    if (itemToEdit) {
      $('modal-garment-title').textContent = 'Editar peça';
      $('btn-delete-garment').classList.remove('is-hidden');
      const entry = createEmptyEntry(itemToEdit.originalUrl || itemToEdit.imageUrl, '');
      entry.cutoutUrl = itemToEdit.imageUrl;
      entry.viewMode = 'cutout';
      entry.name = itemToEdit.name || '';
      entry.brand = itemToEdit.brand || '';
      entry.category = itemToEdit.category || 'top';
      entry.subCategory = itemToEdit.subCategory || '';
      const hasFit = MW.FIT_CATEGORIES.includes(entry.category);
      entry.fit = hasFit ? (itemToEdit.fit || 'normal') : '';
      entry.cropped = hasFit ? !!itemToEdit.cropped : false;
      entry.material = itemToEdit.material || '';
      entry.notes = itemToEdit.notes || '';
      entry.warmth = itemToEdit.warmth || 3;
      entry.colors = [...(itemToEdit.colors || [])];
      entry.seasons = [...(itemToEdit.seasons || ['primavera', 'tardor'])];
      entry.styles = [...(itemToEdit.styles || ['casual'])];
      entry.occasions = [...(itemToEdit.occasions || ['dia-a-dia'])];
      state.editor.queue = [entry];
      state.editor.queueIndex = 0;
    } else {
      $('modal-garment-title').textContent = 'Afegir nova peça';
      $('btn-delete-garment').classList.add('is-hidden');
      state.editor.queue = [createEmptyEntry('', '')];
      state.editor.queueIndex = 0;
    }
    $('garment-chatgpt-json').value = '';
    renderGarmentEditor();
    $('modal-garment').classList.remove('is-hidden');
  }

  function closeGarmentModal() {
    $('modal-garment').classList.add('is-hidden');
  }

  async function handleFilesSelected(fileList) {
    const files = Array.from(fileList || []).filter(f => f.type.startsWith('image/'));
    if (files.length === 0) {
      toast('Selecciona fitxers d\'imatge vàlids.', 'error');
      return;
    }

    const entries = [];
    for (const file of files) {
      const { dataUrl } = await MW.imageStudio.compressImage(file, 960);
      const entry = createEmptyEntry(dataUrl, file.name);
      try {
        const uniform = await MW.imageStudio.hasUniformBackground(dataUrl);
        if (uniform) {
          entry.cutoutUrl = await MW.imageStudio.removeBackgroundLocal(dataUrl, {
            tolerance: Number($('input-tolerance').value) || 34,
            backdrop: entry.backdrop
          });
          entry.viewMode = 'cutout';
          entry.complexBg = false;
        } else {
          entry.cutoutUrl = dataUrl;
          entry.viewMode = 'original';
          entry.complexBg = true;
        }
        const localDraft = await MW.aiService.analyzeLocally(dataUrl, file.name);
        Object.assign(entry, localDraft);
      } catch {
        // Keep original
      }
      entries.push(entry);
    }

    if (state.editor.editingId && entries.length > 0) {
      const cur = currentEntry();
      cur.originalUrl = entries[0].originalUrl;
      cur.cutoutUrl = entries[0].cutoutUrl;
      cur.viewMode = entries[0].viewMode;
      cur.complexBg = entries[0].complexBg;
    } else {
      state.editor.queue = entries;
      state.editor.queueIndex = 0;
    }

    renderGarmentEditor();
    const hasComplex = entries.some(e => e.complexBg);
    toast(entries.length > 1
      ? `${entries.length} fotos carregades!`
      : (hasComplex
        ? 'Foto carregada! Fons complex detectat: prova Retall IA o Foto catàleg neta (IA).'
        : 'Foto carregada i retallada en estil catàleg!'), 'success');

    // Auto-analyze first uploaded photo when direct AI API is configured
    const srv = MW.storage.getServerInfo();
    const mode = state.settings.aiMode;
    const canAutoGemini = (mode === 'gemini' || (mode !== 'openai' && (state.settings.geminiKey || srv.hasEnvGemini))) && (state.settings.geminiKey || srv.hasEnvGemini);
    const canAutoOpenAI = (mode === 'openai' || (!canAutoGemini && (state.settings.openaiKey || srv.hasEnvOpenAI))) && (state.settings.openaiKey || srv.hasEnvOpenAI);
    if ((mode === 'gemini' && canAutoGemini) || (mode === 'openai' && canAutoOpenAI)) {
      const targetEntry = currentEntry();
      if (targetEntry && targetEntry.originalUrl) {
        runAIAnalyzeCurrent();
      }
    }
  }

  async function replaceCurrentPhotoFromBlob(blob) {
    const entry = currentEntry();
    if (!entry) return;
    const { dataUrl } = await MW.imageStudio.compressImage(blob, 960);
    entry.originalUrl = dataUrl;
    const uniform = await MW.imageStudio.hasUniformBackground(dataUrl);
    if (uniform) {
      entry.cutoutUrl = await MW.imageStudio.removeBackgroundLocal(dataUrl, {
        tolerance: Number($('input-tolerance').value) || 34,
        backdrop: entry.backdrop
      });
      entry.viewMode = 'cutout';
      entry.complexBg = false;
    } else {
      entry.cutoutUrl = dataUrl;
      entry.viewMode = 'original';
      entry.complexBg = true;
    }
    if (!entry.colors || entry.colors.length === 0) {
      entry.colors = await MW.imageStudio.extractDominantColors(dataUrl, 2);
    }
    renderGarmentEditor();
    toast('Imatge enganxada des del porta-retalls!', 'success');
  }

  async function runCutout(mode) {
    const entry = currentEntry();
    if (!entry || !entry.originalUrl) {
      toast('Puja primer una foto.', 'error');
      return;
    }
    const tol = Number($('input-tolerance').value) || 34;
    const progressWrap = $('cutout-progress');
    const progressFill = $('cutout-progress-fill');
    const progressText = $('cutout-progress-text');

    try {
      if (mode === 'ai') {
        progressWrap.classList.remove('is-hidden');
        entry.cutoutUrl = await MW.imageStudio.removeBackgroundAI(entry.originalUrl, (pct, msg) => {
          progressFill.style.width = pct + '%';
          progressText.textContent = msg;
        }, entry.backdrop);
        entry.complexBg = false;
        toast('Retall IA avançat completat!', 'success');
      } else {
        entry.cutoutUrl = await MW.imageStudio.removeBackgroundLocal(entry.originalUrl, {
          tolerance: tol,
          backdrop: entry.backdrop
        });
        toast('Retall local aplicat!', 'success');
      }
      entry.viewMode = 'cutout';
      renderGarmentEditor();
    } catch (err) {
      toast((err && err.message) || 'No s\'ha pogut fer el retall IA.', 'error');
      if (mode === 'ai' && !entry.complexBg) {
        entry.cutoutUrl = await MW.imageStudio.removeBackgroundLocal(entry.originalUrl, {
          tolerance: tol,
          backdrop: entry.backdrop
        });
        entry.viewMode = 'cutout';
        renderGarmentEditor();
      }
    } finally {
      progressWrap.classList.add('is-hidden');
      progressFill.style.width = '0%';
    }
  }

  async function runAIAnalyzeCurrent() {
    const entry = currentEntry();
    if (!entry || (!entry.originalUrl && !entry.cutoutUrl)) {
      toast('Puja primer una foto per analitzar-la.', 'error');
      return;
    }
    const imgSrc = entry.originalUrl || entry.cutoutUrl;
    const mode = state.settings.aiMode;

    if (mode === 'chatgpt-plus') {
      const prompt = MW.aiService.buildChatGPTGarmentPrompt(state.editor.queue.length);
      try {
        await navigator.clipboard.writeText(prompt);
        toast('Prompt copiat! Enganxa\'l a ChatGPT Plus amb la foto i copia el JSON.', 'success');
      } catch {
        toast('Fes servir el botó de copiar prompt de sota per enviar-ho a ChatGPT Plus.');
      }
      return;
    }

    const btn = $('btn-ai-analyze');
    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Analitzant...';

    try {
      let draft;
      if (mode === 'openai') {
        draft = await MW.aiService.analyzeWithOpenAI(imgSrc, state.settings);
      } else if (mode === 'gemini') {
        draft = await MW.aiService.analyzeWithGemini(imgSrc, state.settings);
      } else {
        draft = await MW.aiService.analyzeLocally(imgSrc, entry.fileName);
      }
      Object.assign(entry, draft);
      renderGarmentEditor();
      toast('Peça catalogada automàticament!', 'success');
    } catch (err) {
      toast(err.message || 'Error analitzant la imatge.', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }

  function applyDraftToEntry(entry, draft) {
    const norm = MW.aiService.normalizeGarmentDraft(draft);
    entry.name = norm.name;
    entry.category = norm.category;
    entry.subCategory = norm.subCategory;
    entry.fit = norm.fit;
    entry.cropped = norm.cropped;
    entry.brand = norm.brand;
    entry.material = norm.material;
    entry.colors = norm.colors;
    entry.seasons = norm.seasons;
    entry.styles = norm.styles;
    entry.occasions = norm.occasions;
    entry.warmth = norm.warmth;
    entry.notes = norm.notes;
  }

  async function saveCurrentGarment(evt) {
    evt.preventDefault();
    syncFormToEntry();
    const entry = currentEntry();
    if (!entry) return;

    if (!entry.name) {
      toast('Posa un nom a la peça.', 'error');
      return;
    }
    const rawImg = entry.viewMode === 'original'
      ? (entry.originalUrl || entry.cutoutUrl)
      : (entry.cutoutUrl || entry.originalUrl);

    if (!rawImg) {
      toast('Puja una foto de la peça.', 'error');
      return;
    }

    const itemId = state.editor.editingId || MW.uid('pc');
    let savedImageUrl = rawImg;
    let savedOrigUrl = entry.originalUrl || '';

    try {
      if (rawImg.startsWith('data:image/')) {
        savedImageUrl = await MW.storage.saveImageAsset(itemId, rawImg, 'cat');
      }
      if (savedOrigUrl && savedOrigUrl.startsWith('data:image/') && savedOrigUrl !== rawImg) {
        savedOrigUrl = await MW.storage.saveImageAsset(itemId, savedOrigUrl, 'orig');
      } else if (savedOrigUrl === rawImg) {
        savedOrigUrl = savedImageUrl;
      }
    } catch (err) {
      toast(err.message || 'Error desant la imatge.', 'error');
      return;
    }

    const existing = state.editor.editingId ? state.items.find(i => i.id === state.editor.editingId) : null;
    const hasFit = MW.FIT_CATEGORIES.includes(entry.category);
    const itemObj = {
      id: itemId,
      name: entry.name,
      brand: entry.brand,
      category: entry.category,
      subCategory: entry.subCategory,
      fit: hasFit ? (entry.fit || 'normal') : '',
      cropped: hasFit ? !!entry.cropped : false,
      material: entry.material,
      colors: entry.colors,
      seasons: entry.seasons,
      styles: entry.styles,
      occasions: entry.occasions,
      warmth: entry.warmth,
      notes: entry.notes,
      imageUrl: savedImageUrl,
      originalUrl: savedOrigUrl,
      favorite: existing ? !!existing.favorite : false,
      wearCount: existing ? (existing.wearCount || 0) : 0,
      createdAt: existing ? existing.createdAt : new Date().toISOString()
    };

    if (existing) {
      const idx = state.items.findIndex(i => i.id === existing.id);
      state.items[idx] = itemObj;
    } else {
      state.items.unshift(itemObj);
    }

    await persistWardrobe();
    renderWardrobe();

    // If batch queue has more items, advance instead of closing
    if (!state.editor.editingId && state.editor.queue.length > 1) {
      state.editor.queue.splice(state.editor.queueIndex, 1);
      if (state.editor.queueIndex >= state.editor.queue.length) {
        state.editor.queueIndex = state.editor.queue.length - 1;
      }
      renderGarmentEditor();
      toast(`Desada! Queden ${state.editor.queue.length} peces a la cua.`, 'success');
      return;
    }

    closeGarmentModal();
    toast(existing ? 'Peça actualitzada!' : 'Peça afegida a l\'armari!', 'success');
  }

  // ---- DETAIL MODAL ----

  function openDetailModal(itemId) {
    const item = state.items.find(i => i.id === itemId);
    if (!item) return;
    state.detailItemId = itemId;

    $('detail-img').src = item.imageUrl;
    $('detail-img').alt = item.name;
    $('detail-name').textContent = item.name;
    $('detail-meta').textContent = [item.brand, item.subCategory, item.material].filter(Boolean).join(' · ') || (MW.CATEGORY_MAP[item.category] || '');
    $('detail-notes').textContent = item.notes || '';
    $('detail-wear-count').textContent = `Portada ${item.wearCount || 0} vegades`;

    const badges = [
      MW.CATEGORY_MAP[item.category] || item.category,
      MW.WARMTH_LABELS[item.warmth || 3]
    ];
    if (MW.FIT_CATEGORIES.includes(item.category)) {
      badges.push('Fit: ' + (MW.FIT_MAP[item.fit || 'normal'] || 'Normal'));
      if (item.cropped) badges.push('Cropped');
    }
    $('detail-badges').innerHTML = badges.map(b => `<span class="badge">${escapeHtml(b)}</span>`).join('');

    $('detail-colors').innerHTML = (item.colors || []).map(c =>
      `<span class="color-chip is-active"><span class="swatch-dot" style="background:${getColorHex(c)}"></span>${escapeHtml(c)}</span>`
    ).join('');

    const tags = [...(item.seasons || []), ...(item.styles || []), ...(item.occasions || [])];
    $('detail-tags').innerHTML = tags.map(t => `<span class="mini-tag">${escapeHtml(t)}</span>`).join('');

    $('modal-detail').classList.remove('is-hidden');
  }

  function closeDetailModal() {
    $('modal-detail').classList.add('is-hidden');
  }

  async function deleteGarmentById(id) {
    const idx = state.items.findIndex(i => i.id === id);
    if (idx === -1) return;
    const item = state.items[idx];
    state.items.splice(idx, 1);
    if (item.imageUrl) await MW.storage.deleteImageAsset(item.imageUrl);
    if (item.originalUrl && item.originalUrl !== item.imageUrl) {
      await MW.storage.deleteImageAsset(item.originalUrl);
    }
    await persistWardrobe();
    renderWardrobe();
    toast('Peça eliminada de l\'armari.');
  }

  // ---- STYLIST VIEW ----

  function renderStylistControls() {
    $('stylist-occasion-pills').innerHTML = MW.OCCASIONS.map(o =>
      `<button type="button" class="pill${state.stylist.occasion === o.id ? ' is-active' : ''}" data-occ="${o.id}">${escapeHtml(o.label)}</button>`
    ).join('');

    $('stylist-weather-pills').innerHTML = MW.WEATHER_OPTIONS.map(w =>
      `<button type="button" class="pill${state.stylist.weather === w.id ? ' is-active' : ''}" data-weather="${w.id}">${escapeHtml(w.label)}</button>`
    ).join('');

    const styleOpts = [...MW.STYLES, { id: 'sorpren-me', label: 'Sorprèn-me' }];
    $('stylist-style-pills').innerHTML = styleOpts.map(s =>
      `<button type="button" class="pill${state.stylist.style === s.id ? ' is-active' : ''}" data-st="${s.id}">${escapeHtml(s.label)}</button>`
    ).join('');

    const sel = $('stylist-hero-select');
    sel.innerHTML = '<option value="">Cap — tria lliurement de tot l\'armari</option>' +
      state.items.map(i => `<option value="${escapeHtml(i.id)}">${escapeHtml(i.name)} (${escapeHtml(MW.CATEGORY_MAP[i.category] || i.category)})</option>`).join('');
    sel.value = state.stylist.heroItemId || '';

    const hero = state.stylist.heroItemId ? state.items.find(i => i.id === state.stylist.heroItemId) : null;
    if (hero) {
      $('hero-piece-preview').classList.remove('is-hidden');
      $('hero-piece-img').src = hero.imageUrl;
      $('hero-piece-name').textContent = hero.name;
    } else {
      $('hero-piece-preview').classList.add('is-hidden');
    }

    const isChatGPTPlus = state.settings.aiMode === 'chatgpt-plus';
    $('stylist-chatgpt-bridge').classList.toggle('is-hidden', !isChatGPTPlus);
    $('stylist-direct-actions').classList.toggle('is-hidden', isChatGPTPlus);
  }

  function renderOutfitCards(outfits) {
    state.stylist.results = outfits;
    const container = $('stylist-results');

    if (!outfits || outfits.length === 0) {
      container.innerHTML = `<div class="empty-state compact">
        <h2>No s'han pogut crear propostes</h2>
        <p>Assegura't de tenir com a mínim un parell de peces (p. ex. part de dalt, part de baix i calçat) a l'armari.</p>
      </div>`;
      return;
    }

    container.innerHTML = outfits.map((outfit, idx) => {
      const pieces = (outfit.itemIds || [])
        .map(id => state.items.find(i => i.id === id))
        .filter(Boolean);

      const tiles = pieces.map(p => `
        <div class="outfit-piece-tile">
          <img src="${escapeHtml(p.imageUrl)}" alt="${escapeHtml(p.name)}" />
          <span>${escapeHtml(p.name)}</span>
        </div>
      `).join('');

      return `
        <article class="outfit-card">
          <div class="outfit-header">
            <h3 class="outfit-title">${escapeHtml(outfit.title || 'Proposta d\'outfit')}</h3>
            <span class="outfit-vibe">${escapeHtml(outfit.vibe || 'Look recomanat')}</span>
          </div>
          ${look.previewUrl ? `<div class="lookbook-tryon-preview"><img src="${escapeHtml(look.previewUrl)}" alt="${escapeHtml(look.title)}" /></div>` : ''}
          <div class="outfit-collage">${tiles}</div>
          <p class="outfit-reasoning">${escapeHtml(outfit.reasoning || '')}</p>
          ${outfit.stylingTip ? `<p class="outfit-tip">💡 ${escapeHtml(outfit.stylingTip)}</p>` : ''}
          <div class="outfit-footer">
            <span class="muted-text">${pieces.length} peces seleccionades</span>
            <div style="display:flex;gap:0.5rem;flex-wrap:wrap">
              <button type="button" class="btn btn-outline btn-sm" data-try-outfit="${idx}">👤 Provar al maniquí</button>
              <button type="button" class="btn btn-primary btn-sm" data-save-outfit="${idx}">♡ Guardar al Lookbook</button>
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  async function runOutfitGeneration(forceLocal) {
    if (state.items.length < 2) {
      toast('Afegeix almenys 2 peces (o carrega l\'armari d\'exemple) primer.', 'error');
      return;
    }

    const prefs = {
      occasion: state.stylist.occasion,
      weather: state.stylist.weather,
      style: state.stylist.style,
      heroItemId: state.stylist.heroItemId,
      notes: $('stylist-notes').value.trim()
    };

    const statusEl = $('stylist-status');
    statusEl.classList.remove('is-hidden');
    statusEl.textContent = 'Pensant les millors combinacions del teu armari...';

    try {
      let outfits;
      const mode = forceLocal ? 'local' : state.settings.aiMode;
      if (mode === 'openai') {
        outfits = await MW.aiService.generateOutfitsWithOpenAI(state.items, prefs, state.settings);
      } else if (mode === 'gemini') {
        outfits = await MW.aiService.generateOutfitsWithGemini(state.items, prefs, state.settings);
      } else {
        outfits = MW.outfitEngine.generateLocalOutfits(state.items, prefs);
      }
      renderOutfitCards(outfits);
    } catch (err) {
      toast(err.message || 'Error generant outfits. Provant motor local...', 'error');
      const fallback = MW.outfitEngine.generateLocalOutfits(state.items, prefs);
      renderOutfitCards(fallback);
    } finally {
      statusEl.classList.add('is-hidden');
    }
  }

  // ---- LOOKBOOK VIEW & OUTFIT MODALS ----

  function getFilteredOutfits() {
    const f = state.lookbookFilters;
    const q = f.search.trim().toLowerCase();
    return state.outfits.filter(look => {
      if (f.favoritesOnly && !look.favorite) return false;
      if (f.aiOnly && !look.isAiResult) return false;
      if (f.occasion !== 'all') {
        const occs = Array.isArray(look.occasions) ? look.occasions : (look.occasion ? [look.occasion] : []);
        if (!occs.includes(f.occasion)) return false;
      }
      if (f.season !== 'all') {
        const seas = Array.isArray(look.seasons) ? look.seasons : [];
        if (seas.length > 0 && !seas.includes(f.season)) return false;
        if (seas.length === 0) return false;
      }
      if (q) {
        const pieces = (look.itemIds || []).map(id => state.items.find(i => i.id === id)).filter(Boolean);
        const hay = [
          look.title,
          look.notes,
          look.reasoning,
          look.vibe,
          ...pieces.map(p => p.name)
        ].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderLookbook() {
    const grid = $('lookbook-grid');
    const empty = $('lookbook-empty');

    if (state.outfits.length === 0) {
      grid.innerHTML = '';
      empty.classList.remove('is-hidden');
      return;
    }

    empty.classList.add('is-hidden');
    const list = getFilteredOutfits();
    if (list.length === 0) {
      grid.innerHTML = '<div class="empty-state compact" style="grid-column:1/-1"><h2>Cap outfit coincideix</h2><p>Prova de treure algun filtre del Lookbook.</p></div>';
      return;
    }

    grid.innerHTML = list.map(look => {
      const pieces = (look.itemIds || [])
        .map(id => state.items.find(i => i.id === id))
        .filter(Boolean);
      const dateStr = look.createdAt ? new Date(look.createdAt).toLocaleDateString('ca-ES') : '';
      const favClass = look.favorite ? 'garment-fav-btn is-fav' : 'garment-fav-btn';
      const favIcon = look.favorite ? '♥' : '♡';

      const miniChips = pieces.map(p => `
        <span class="outfit-mini-chip">
          <img src="${escapeHtml(p.imageUrl)}" alt="" />
          <span>${escapeHtml(p.name)}</span>
        </span>
      `).join('');

      if (look.previewUrl) {
        return `
          <article class="outfit-card has-photo" data-look-card="${escapeHtml(look.id)}">
            <div class="lookbook-photo-frame" data-look-open="${escapeHtml(look.id)}">
              <img src="${escapeHtml(look.previewUrl)}" alt="${escapeHtml(look.title)}" loading="lazy" />
              ${look.isAiResult ? '<span class="lookbook-ai-pill">✨ Foto IA</span>' : ''}
              <button type="button" class="${favClass}" data-look-fav="${escapeHtml(look.id)}" aria-label="Favorit">${favIcon}</button>
            </div>
            <div class="outfit-card-body">
              <div class="outfit-header">
                <div>
                  <h3 class="outfit-title">${escapeHtml(look.title)}</h3>
                  <span class="muted-text">${escapeHtml(dateStr)} · Portat ${look.wearCount || 0} vegades</span>
                </div>
                <span class="outfit-vibe">${escapeHtml(look.vibe || look.occasion || 'Outfit')}</span>
              </div>
              ${miniChips ? `<div class="outfit-mini-pieces">${miniChips}</div>` : ''}
              <div class="outfit-footer">
                <button type="button" class="btn btn-outline btn-xs" data-look-wear="${escapeHtml(look.id)}">✓ Portat avui</button>
                <button type="button" class="btn btn-outline btn-xs" data-look-load="${escapeHtml(look.id)}">👤 Provador</button>
                <button type="button" class="btn btn-danger btn-xs" data-look-del="${escapeHtml(look.id)}">Eliminar</button>
              </div>
            </div>
          </article>
        `;
      }

      return `
        <article class="outfit-card" data-look-card="${escapeHtml(look.id)}">
          <div class="outfit-header" data-look-open="${escapeHtml(look.id)}" style="cursor:pointer">
            <div>
              <h3 class="outfit-title">${escapeHtml(look.title)}</h3>
              <span class="muted-text">${escapeHtml(dateStr)} · Portat ${look.wearCount || 0} vegades</span>
            </div>
            <button type="button" class="${favClass}" style="position:static" data-look-fav="${escapeHtml(look.id)}" aria-label="Favorit">${favIcon}</button>
          </div>
          <div class="outfit-collage" data-look-open="${escapeHtml(look.id)}" style="cursor:pointer">
            ${pieces.map(p => `
              <div class="outfit-piece-tile">
                <img src="${escapeHtml(p.imageUrl)}" alt="${escapeHtml(p.name)}" />
                <span>${escapeHtml(p.name)}</span>
              </div>
            `).join('')}
          </div>
          ${look.reasoning ? `<p class="outfit-reasoning">${escapeHtml(look.reasoning)}</p>` : ''}
          <div class="outfit-footer">
            <button type="button" class="btn btn-outline btn-xs" data-look-wear="${escapeHtml(look.id)}">✓ Portat avui</button>
            <button type="button" class="btn btn-outline btn-xs" data-look-load="${escapeHtml(look.id)}">👤 Provador</button>
            <button type="button" class="btn btn-danger btn-xs" data-look-del="${escapeHtml(look.id)}">Eliminar</button>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderSaveOutfitChips() {
    const d = state.saveOutfitDraft;
    if (!d) return;
    $('save-outfit-occasions').innerHTML = MW.OCCASIONS.map(o => {
      const act = d.occasions.includes(o.id) ? ' is-active' : '';
      return `<button type="button" class="pill${act}" data-so-occ="${o.id}">${escapeHtml(o.label)}</button>`;
    }).join('');
    $('save-outfit-seasons').innerHTML = MW.SEASONS.map(s => {
      const act = d.seasons.includes(s.id) ? ' is-active' : '';
      return `<button type="button" class="pill${act}" data-so-season="${s.id}">${escapeHtml(s.label)}</button>`;
    }).join('');
  }

  function openSaveOutfitModal(draft) {
    const pieces = (draft.itemIds || []).map(id => state.items.find(i => i.id === id)).filter(Boolean);
    const defaultName = pieces.length > 0
      ? pieces.slice(0, 2).map(p => p.name).join(' + ')
      : 'Outfit al maniquí';

    const autoSeasons = Array.from(new Set(pieces.flatMap(p => p.seasons || [])));
    const autoOccasions = Array.from(new Set(pieces.flatMap(p => p.occasions || [])));

    state.saveOutfitDraft = {
      previewUrl: draft.previewUrl || '',
      itemIds: [...(draft.itemIds || [])],
      isAiResult: !!draft.isAiResult,
      scene: draft.scene || 'studio',
      stylingNotes: draft.stylingNotes || '',
      occasions: autoOccasions.length ? autoOccasions.slice(0, 2) : ['dia-a-dia'],
      seasons: autoSeasons.length ? autoSeasons : ['primavera', 'tardor']
    };

    $('save-outfit-preview-img').src = state.saveOutfitDraft.previewUrl;
    $('save-outfit-name').value = defaultName;
    $('save-outfit-notes').value = draft.stylingNotes || '';
    $('save-outfit-fav').checked = false;
    $('save-outfit-pieces').innerHTML = pieces.map(p => `
      <span class="outfit-mini-chip">
        <img src="${escapeHtml(p.imageUrl)}" alt="" />
        <span>${escapeHtml(p.name)}</span>
      </span>
    `).join('') || '<span class="muted-text">Cap peça vinculada</span>';

    renderSaveOutfitChips();
    $('modal-save-outfit').classList.remove('is-hidden');
    setTimeout(() => $('save-outfit-name').focus(), 40);
  }

  function closeSaveOutfitModal() {
    $('modal-save-outfit').classList.add('is-hidden');
  }

  function openOutfitDetailModal(lookId) {
    const look = state.outfits.find(o => o.id === lookId);
    if (!look) return;
    state.detailOutfitId = lookId;

    const pieces = (look.itemIds || []).map(id => state.items.find(i => i.id === id)).filter(Boolean);
    const fallbackImg = pieces[0] ? pieces[0].imageUrl : '';
    $('outfit-detail-title').textContent = look.title || 'Detall de l\'Outfit';
    $('outfit-detail-img').src = look.previewUrl || fallbackImg;
    $('outfit-detail-img').alt = look.title || '';
    $('outfit-detail-notes').textContent = look.notes || look.reasoning || '';
    $('outfit-detail-wear-count').textContent = `Portat ${look.wearCount || 0} vegades`;
    $('btn-outfit-detail-fav').textContent = look.favorite ? '♥ Favorit' : '♡ Favorit';
    $('btn-outfit-detail-fav').setAttribute('aria-pressed', String(!!look.favorite));

    const occs = Array.isArray(look.occasions) ? look.occasions : (look.occasion ? [look.occasion] : []);
    const seas = Array.isArray(look.seasons) ? look.seasons : [];
    const badges = [
      look.isAiResult ? '✨ Foto IA' : (look.vibe || 'Outfit'),
      ...occs,
      ...seas
    ].filter(Boolean);
    $('outfit-detail-badges').innerHTML = badges.map(b => `<span class="badge">${escapeHtml(b)}</span>`).join('');

    $('outfit-detail-pieces').innerHTML = pieces.map(p => `
      <button type="button" class="outfit-detail-piece-btn" data-open-garment="${escapeHtml(p.id)}">
        <img src="${escapeHtml(p.imageUrl)}" alt="" />
        <span>${escapeHtml(p.name)}</span>
      </button>
    `).join('') || '<span class="muted-text">Sense peces vinculades</span>';

    $('modal-outfit-detail').classList.remove('is-hidden');
  }

  function closeOutfitDetailModal() {
    $('modal-outfit-detail').classList.add('is-hidden');
  }

  // ---- SETTINGS VIEW ----

  function renderSettings() {
    const s = state.settings;
    document.querySelectorAll('input[name="aiMode"]').forEach(r => {
      r.checked = (r.value === s.aiMode);
    });
    $('input-openai-key').value = s.openaiKey || '';
    $('input-openai-model').value = s.openaiModel || 'gpt-4o-mini';
    $('input-gemini-key').value = s.geminiKey || '';
    $('input-gemini-model').value = s.geminiModel || 'gemini-3.5-flash-lite';

    const info = MW.storage.getServerInfo();
    $('env-openai-hint').textContent = info.hasEnvOpenAI ? '✓ Clau detectada al fitxer .env del servidor local.' : 'També la pots definir a .env com a OPENAI_API_KEY.';
    $('env-gemini-hint').textContent = info.hasEnvGemini ? '✓ Clau detectada al fitxer .env del servidor local.' : 'També la pots definir a .env com a GEMINI_API_KEY.';

    const mode = MW.storage.getBackendMode();
    if (mode === 'supabase') {
      $('settings-storage-desc').textContent = 'Emmagatzematge actiu: Núvol privat (Supabase). La roba i les fotos es sincronitzen automàticament entre dispositius.';
    } else if (mode === 'local-files') {
      $('settings-storage-desc').textContent = 'Emmagatzematge actiu: Fitxers locals al teu ordinador (data/wardrobe.json i data/images/).';
    } else {
      $('settings-storage-desc').textContent = 'Emmagatzematge actiu: Navegador (IndexedDB). Inicia sessió al núvol a dalt o obre la web amb obrir-mywardrobe.bat.';
    }
    updateCloudUI();
  }

  function formatSyncTimestamp(iso) {
    if (!iso) return 'Sincronitzat ara mateix';
    try {
      const d = new Date(iso);
      return 'Última sincronització: ' + d.toLocaleTimeString('ca-ES', { hour: '2-digit', minute: '2-digit' });
    } catch {
      return 'Sincronitzat';
    }
  }

  function setAuthFeedback(msg, type = 'info') {
    const el = $('auth-feedback');
    if (!el) return;
    if (!msg) {
      el.textContent = '';
      el.className = 'auth-feedback is-hidden';
      return;
    }
    el.textContent = msg;
    el.className = 'auth-feedback' + (type === 'error' ? ' is-error' : type === 'success' ? ' is-success' : '');
  }

  function hasLocalWardrobeData(localData) {
    if (!localData || typeof localData !== 'object') return false;
    return (
      (Array.isArray(localData.items) && localData.items.length > 0) ||
      (Array.isArray(localData.outfits) && localData.outfits.length > 0) ||
      !!(localData.mannequin && localData.mannequin.imageUrl)
    );
  }

  async function refreshLocalMigrationHint() {
    if (!(MW.cloud && MW.cloud.isActive())) {
      state.pendingLocalMigration = null;
      return;
    }
    try {
      const localData = await MW.storage.loadLocalWardrobe();
      if (hasLocalWardrobeData(localData)) {
        state.pendingLocalMigration = {
          itemsCount: (localData.items || []).length,
          outfitsCount: (localData.outfits || []).length,
          hasMannequin: !!(localData.mannequin && localData.mannequin.imageUrl)
        };
      } else {
        state.pendingLocalMigration = null;
      }
    } catch {
      state.pendingLocalMigration = null;
    }
  }

  function updateCloudUI(syncingText = '') {
    const mode = MW.storage.getBackendMode();
    const pill = $('storage-pill');
    if (pill) {
      pill.classList.remove('is-cloud', 'is-syncing');
      if (syncingText) {
        pill.textContent = syncingText;
        pill.classList.add('is-syncing');
      } else if (mode === 'supabase') {
        pill.textContent = 'Núvol · Supabase';
        pill.classList.add('is-cloud');
      } else if (mode === 'local-files') {
        pill.textContent = 'Local · data/';
      } else {
        pill.textContent = 'Navegador · IndexedDB';
      }
    }

    const cloud = MW.cloud;
    const cfg = cloud ? cloud.getConfig() : { configured: false, url: '', anonKey: '', source: 'none' };
    const user = cloud ? cloud.getUser() : null;
    const active = !!(cloud && cloud.isActive());

    const accBtn = $('btn-account');
    if (accBtn) {
      accBtn.classList.toggle('is-signed-in', active);
      if (active && user && user.email) {
        const shortName = user.email.split('@')[0];
        accBtn.textContent = '☁ ' + shortName;
        accBtn.title = 'Connectat com a ' + user.email;
      } else if (cfg.configured) {
        accBtn.textContent = '☁ Iniciar sessió';
        accBtn.title = 'Inicia sessió per sincronitzar entre dispositius';
      } else {
        accBtn.textContent = '☁ Connectar núvol';
        accBtn.title = 'Configura Supabase per sincronitzar entre dispositius';
      }
    }

    const cloudStatus = $('settings-cloud-status');
    if (cloudStatus) {
      if (active && user) {
        cloudStatus.textContent = `Connectat com a ${user.email}. ${formatSyncTimestamp(cloud.getLastSyncedAt())}.`;
      } else if (cfg.configured) {
        cloudStatus.textContent = 'Supabase connectat. Inicia sessió amb el teu correu per sincronitzar el mateix armari a tots els portàtils i al mòbil.';
      } else {
        cloudStatus.textContent = 'Encara no has connectat cap projecte Supabase. Configura la Project URL i la clau pública per activar la sincronització al núvol.';
      }
    }

    const btnOpenAuth = $('btn-settings-open-auth');
    if (btnOpenAuth) {
      btnOpenAuth.textContent = active ? '☁ Gestionar compte' : (cfg.configured ? '☁ Iniciar sessió / Crear compte' : '☁ Configurar Supabase');
    }
    const btnSyncSettings = $('btn-settings-sync-now');
    if (btnSyncSettings) btnSyncSettings.classList.toggle('is-hidden', !active);

    const btnMigrateSettings = $('btn-settings-migrate-local');
    if (btnMigrateSettings) {
      btnMigrateSettings.classList.toggle('is-hidden', !(active && state.pendingLocalMigration));
    }

    const urlInput = $('input-sb-url');
    const keyInput = $('input-sb-key');
    const clearCfgBtn = $('btn-clear-sb-config');
    if (urlInput && cfg.url && !urlInput.value) urlInput.value = cfg.url;
    if (keyInput && cfg.anonKey && !keyInput.value) keyInput.value = cfg.anonKey;
    if (clearCfgBtn) clearCfgBtn.classList.toggle('is-hidden', cfg.source !== 'localStorage');

    const unconfEl = $('auth-state-unconfigured');
    const outEl = $('auth-state-logged-out');
    const inEl = $('auth-state-logged-in');
    if (unconfEl && outEl && inEl) {
      unconfEl.classList.toggle('is-hidden', cfg.configured);
      outEl.classList.toggle('is-hidden', !cfg.configured || active);
      inEl.classList.toggle('is-hidden', !cfg.configured || !active);

      if (active && user) {
        $('auth-user-email').textContent = user.email || '';
        $('auth-sync-meta').textContent = formatSyncTimestamp(cloud.getLastSyncedAt());
        $('auth-counts-label').textContent = `${state.items.length} peces · ${state.outfits.length} outfits`;

        const migBanner = $('auth-migrate-banner');
        if (migBanner) {
          if (state.pendingLocalMigration) {
            migBanner.classList.remove('is-hidden');
            $('auth-migrate-desc').textContent = `Aquest dispositiu té ${state.pendingLocalMigration.itemsCount} peces i ${state.pendingLocalMigration.outfitsCount} outfits guardats en local. Pots pujar-los al núvol perquè es vegin a tot arreu.`;
          } else {
            migBanner.classList.add('is-hidden');
          }
        }
      }
    }
  }

  function openAuthModal() {
    setAuthFeedback('');
    const cfg = MW.cloud ? MW.cloud.getConfig() : { url: '', anonKey: '' };
    if ($('modal-sb-url') && cfg.url) $('modal-sb-url').value = cfg.url;
    if ($('modal-sb-key') && cfg.anonKey) $('modal-sb-key').value = cfg.anonKey;
    updateCloudUI();
    $('modal-auth').classList.remove('is-hidden');
  }

  function closeAuthModal() {
    $('modal-auth').classList.add('is-hidden');
  }

  async function reloadWardrobeFromActiveBackend() {
    updateCloudUI(MW.storage.getBackendMode() === 'supabase' ? 'Sincronitzant...' : '');
    try {
      const loaded = await MW.storage.loadWardrobe();
      state.items = loaded.items || [];
      state.outfits = loaded.outfits || [];
      state.mannequin = loaded.mannequin || { imageUrl: '', fits: {} };
      renderWardrobe();
      renderLookbook();
      renderStylistControls();
      renderStats();
      if (MW.mannequin) MW.mannequin.render();
      return loaded;
    } finally {
      updateCloudUI();
    }
  }

  async function migrateLocalToCloud() {
    if (!(MW.cloud && MW.cloud.isActive())) {
      toast('Primer inicia sessió al núvol.', 'error');
      return;
    }
    const localData = await MW.storage.loadLocalWardrobe();
    if (!hasLocalWardrobeData(localData)) {
      state.pendingLocalMigration = null;
      updateCloudUI();
      toast('No hi ha dades locals pendents de pujar.');
      return;
    }

    if (state.items.length > 0 || state.outfits.length > 0) {
      const ok = window.confirm('Ja tens dades al núvol. Vols combinar-hi les peces i outfits locals sense esborrar els existents?');
      if (!ok) return;
    }

    updateCloudUI('Pujant dades locals...');
    try {
      const existingItemIds = new Set(state.items.map(i => i.id));
      for (const item of (localData.items || [])) {
        if (!existingItemIds.has(item.id)) {
          state.items.push(item);
          existingItemIds.add(item.id);
        }
      }

      const existingOutfitIds = new Set(state.outfits.map(o => o.id));
      for (const outfit of (localData.outfits || [])) {
        if (!existingOutfitIds.has(outfit.id)) {
          state.outfits.push(outfit);
          existingOutfitIds.add(outfit.id);
        }
      }

      if (localData.mannequin && localData.mannequin.imageUrl && (!state.mannequin || !state.mannequin.imageUrl)) {
        state.mannequin = {
          imageUrl: localData.mannequin.imageUrl,
          fits: { ...(localData.mannequin.fits || {}), ...((state.mannequin && state.mannequin.fits) || {}) }
        };
      }

      await persistWardrobe();
      await MW.storage.clearLocalWardrobe();
      state.pendingLocalMigration = null;
      renderWardrobe();
      renderLookbook();
      renderStylistControls();
      if (MW.mannequin) MW.mannequin.render();
      updateCloudUI();
      toast('Dades locals pujades al núvol correctament!', 'success');
    } catch (err) {
      updateCloudUI();
      toast((err && err.message) || 'Error pujant les dades locals.', 'error');
    }
  }

  // ---- EVENT WIRING ----

  function bindEvents() {
    // Navigation
    document.querySelectorAll('.nav-tab').forEach(btn => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });
    $('brand-home').addEventListener('click', (e) => {
      e.preventDefault();
      switchView('mannequin');
    });
    $('active-ai-badge').addEventListener('click', () => switchView('settings'));
    $('btn-goto-stylist').addEventListener('click', () => switchView('stylist'));

    // Theme
    $('btn-theme-toggle').addEventListener('click', () => {
      state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
      MW.storage.saveSettings(state.settings);
      applyTheme(state.settings.theme);
    });

    // Wardrobe filters
    $('search-input').addEventListener('input', (e) => {
      state.filters.search = e.target.value;
      renderWardrobe();
    });
    $('filter-season').addEventListener('change', (e) => {
      state.filters.season = e.target.value;
      renderWardrobe();
    });
    $('sort-select').addEventListener('change', (e) => {
      state.filters.sort = e.target.value;
      renderWardrobe();
    });
    $('filter-favorites').addEventListener('click', (e) => {
      state.filters.favoritesOnly = !state.filters.favoritesOnly;
      e.currentTarget.setAttribute('aria-pressed', String(state.filters.favoritesOnly));
      renderWardrobe();
    });
    $('category-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      state.filters.category = btn.dataset.category;
      document.querySelectorAll('#category-pills .pill').forEach(p => p.classList.toggle('is-active', p === btn));
      renderWardrobe();
    });

    // Wardrobe Grid delegation
    $('wardrobe-grid').addEventListener('click', async (e) => {
      const favBtn = e.target.closest('[data-action="fav"]');
      if (favBtn) {
        e.stopPropagation();
        const item = state.items.find(i => i.id === favBtn.dataset.id);
        if (item) {
          item.favorite = !item.favorite;
          await persistWardrobe();
          renderWardrobe();
        }
        return;
      }
      const combineBtn = e.target.closest('[data-action="combine"]');
      if (combineBtn) {
        e.stopPropagation();
        state.stylist.heroItemId = combineBtn.dataset.id;
        switchView('stylist');
        return;
      }
      const card = e.target.closest('.garment-card');
      if (card) {
        openDetailModal(card.dataset.id);
      }
    });

    // Add & Empty buttons
    $('btn-open-add').addEventListener('click', () => openGarmentModal(null));
    $('btn-empty-upload').addEventListener('click', () => openGarmentModal(null));
    $('btn-empty-sample').addEventListener('click', async () => {
      state.items = MW.sampleData.getSampleItems();
      await persistWardrobe();
      renderWardrobe();
      toast('Armari d\'exemple carregat (6 peces)!', 'success');
    });

    // Garment Modal
    $('btn-close-garment-modal').addEventListener('click', closeGarmentModal);
    $('btn-cancel-garment').addEventListener('click', closeGarmentModal);
    $('btn-pick-file').addEventListener('click', () => $('input-garment-file').click());
    $('btn-change-photo').addEventListener('click', () => $('input-garment-file').click());
    $('input-garment-file').addEventListener('change', (e) => handleFilesSelected(e.target.files));

    const dropzone = $('upload-dropzone');
    dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('is-dragover'); });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('is-dragover');
      handleFilesSelected(e.dataTransfer.files);
    });

    $('btn-batch-prev').addEventListener('click', () => {
      syncFormToEntry();
      if (state.editor.queueIndex > 0) {
        state.editor.queueIndex--;
        renderGarmentEditor();
      }
    });
    $('btn-batch-next').addEventListener('click', () => {
      syncFormToEntry();
      if (state.editor.queueIndex < state.editor.queue.length - 1) {
        state.editor.queueIndex++;
        renderGarmentEditor();
      }
    });

    $('studio-view-toggle').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      const entry = currentEntry();
      if (!btn || !entry) return;
      entry.viewMode = btn.dataset.mode;
      renderGarmentEditor();
    });

    $('input-tolerance').addEventListener('input', (e) => {
      $('tolerance-val').textContent = e.target.value;
    });
    $('input-tolerance').addEventListener('change', () => {
      const entry = currentEntry();
      if (entry && entry.originalUrl) runCutout('local');
    });

    document.querySelector('.backdrop-swatches').addEventListener('click', (e) => {
      const btn = e.target.closest('.swatch-btn');
      const entry = currentEntry();
      if (!btn || !entry) return;
      entry.backdrop = btn.dataset.backdrop;
      runCutout('local');
    });

    $('btn-cutout-local').addEventListener('click', () => runCutout('local'));
    $('btn-cutout-ai').addEventListener('click', () => runCutout('ai'));
    $('btn-paste-photo').addEventListener('click', async () => {
      try {
        if (!navigator.clipboard || !navigator.clipboard.read) {
          toast('Fes Ctrl+V directament dins d\'aquesta finestra per enganxar la foto copiada.');
          return;
        }
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imgType = item.types.find(t => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            await replaceCurrentPhotoFromBlob(blob);
            return;
          }
        }
        toast('No hi ha cap imatge copiada al porta-retalls.', 'error');
      } catch {
        toast('Fes Ctrl+V directament dins d\'aquesta finestra per enganxar la foto copiada.');
      }
    });

    document.addEventListener('paste', async (e) => {
      const items = (e.clipboardData && e.clipboardData.items) ? Array.from(e.clipboardData.items) : [];
      const imgItem = items.find(it => it.type && it.type.startsWith('image/'));
      if (!imgItem) return;

      if (!$('modal-garment').classList.contains('is-hidden')) {
        e.preventDefault();
        const blob = imgItem.getAsFile();
        if (blob) await replaceCurrentPhotoFromBlob(blob);
      } else if ($('view-mannequin').classList.contains('is-active') && MW.mannequin) {
        e.preventDefault();
        const blob = imgItem.getAsFile();
        if (blob) await MW.mannequin.handlePastedImageBlob(blob);
      }
    });

    $('btn-catalog-ai').addEventListener('click', async () => {
      syncFormToEntry();
      const entry = currentEntry();
      if (!entry) return;
      const src = entry.originalUrl || entry.cutoutUrl;
      if (!src) {
        toast('Puja primer una foto de la peça.', 'error');
        return;
      }
      const btn = $('btn-catalog-ai');
      btn.disabled = true;
      btn.textContent = 'Generant foto neta...';
      try {
        const srv = MW.storage.getServerInfo();
        const useGemini = (state.settings.aiMode === 'gemini' && (state.settings.geminiKey || srv.hasEnvGemini)) ||
          (!(state.settings.openaiKey || srv.hasEnvOpenAI) && (state.settings.geminiKey || srv.hasEnvGemini));
        const url = useGemini
          ? await MW.aiService.generateCatalogPhotoGemini(src, entry, state.settings)
          : await MW.aiService.generateCatalogPhotoOpenAI(src, entry, state.settings);
        entry.cutoutUrl = url;
        entry.viewMode = 'cutout';
        entry.complexBg = false;
        renderGarmentEditor();
        toast('Foto de catàleg neta generada amb IA!', 'success');
      } catch (err) {
        toast(err.message || 'Error generant foto de catàleg.', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = '🪄 Foto catàleg neta (IA)';
      }
    });

    $('btn-ai-analyze').addEventListener('click', runAIAnalyzeCurrent);
    $('btn-detect-colors').addEventListener('click', async () => {
      const entry = currentEntry();
      if (!entry || (!entry.originalUrl && !entry.cutoutUrl)) {
        toast('Puja primer una imatge.', 'error');
        return;
      }
      entry.colors = await MW.imageStudio.extractDominantColors(entry.originalUrl || entry.cutoutUrl, 3);
      renderFormChips(entry);
      toast('Colors detectats!', 'success');
    });

    $('btn-copy-studio-prompt').addEventListener('click', async () => {
      const prompt = MW.aiService.buildChatGPTStudioPhotoPrompt(state.editor.queue.length);
      try {
        await navigator.clipboard.writeText(prompt);
        toast('Prompt de Foto Catàleg + JSON copiat! Obre ChatGPT, adjunta la foto i enganxa\'l.', 'success');
      } catch {
        toast('No s\'ha pogut accedir al porta-retalls.', 'error');
      }
    });

    $('btn-copy-garment-prompt').addEventListener('click', async () => {
      const prompt = MW.aiService.buildChatGPTGarmentPrompt(state.editor.queue.length);
      try {
        await navigator.clipboard.writeText(prompt);
        toast('Prompt copiat! Obre ChatGPT, adjunta la foto i enganxa\'l.', 'success');
      } catch {
        toast('No s\'ha pogut accedir al porta-retalls.', 'error');
      }
    });

    $('btn-apply-garment-json').addEventListener('click', () => {
      const raw = $('garment-chatgpt-json').value.trim();
      try {
        const parsed = MW.aiService.parseAIJson(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((obj, idx) => {
            if (state.editor.queue[idx]) applyDraftToEntry(state.editor.queue[idx], obj);
          });
          toast(`Aplicades ${Math.min(parsed.length, state.editor.queue.length)} peces del JSON!`, 'success');
        } else {
          const entry = currentEntry();
          if (entry) applyDraftToEntry(entry, parsed);
          toast('Dades aplicades al formulari!', 'success');
        }
        renderGarmentEditor();
      } catch (err) {
        toast(err.message || 'JSON invàlid.', 'error');
      }
    });

    // Form interactive chips
    $('field-category').addEventListener('change', (e) => {
      const entry = currentEntry();
      if (!entry) return;
      entry.category = e.target.value;
      const hasFit = MW.FIT_CATEGORIES.includes(entry.category);
      entry.fit = hasFit ? (entry.fit || 'normal') : '';
      if (!hasFit) entry.cropped = false;
      renderFormChips(entry);
    });

    $('field-fit-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      const entry = currentEntry();
      if (!btn || !entry) return;
      entry.fit = btn.dataset.fit;
      renderFormChips(entry);
    });

    $('field-cropped-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      const entry = currentEntry();
      if (!btn || !entry) return;
      entry.cropped = (btn.dataset.cropped === 'true');
      renderFormChips(entry);
    });

    $('field-colors-picker').addEventListener('click', (e) => {
      const btn = e.target.closest('.color-chip');
      const entry = currentEntry();
      if (!btn || !entry) return;
      const color = btn.dataset.color;
      if (entry.colors.includes(color)) {
        entry.colors = entry.colors.filter(c => c !== color);
      } else if (entry.colors.length < 3) {
        entry.colors.push(color);
      } else {
        entry.colors = [...entry.colors.slice(1), color];
      }
      renderFormChips(entry);
    });

    $('field-seasons-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      const entry = currentEntry();
      if (!btn || !entry) return;
      const id = btn.dataset.season;
      entry.seasons = entry.seasons.includes(id) ? entry.seasons.filter(x => x !== id) : [...entry.seasons, id];
      renderFormChips(entry);
    });

    $('field-styles-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      const entry = currentEntry();
      if (!btn || !entry) return;
      const id = btn.dataset.style;
      entry.styles = entry.styles.includes(id) ? entry.styles.filter(x => x !== id) : [...entry.styles, id];
      renderFormChips(entry);
    });

    $('field-occasions-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      const entry = currentEntry();
      if (!btn || !entry) return;
      const id = btn.dataset.occasion;
      entry.occasions = entry.occasions.includes(id) ? entry.occasions.filter(x => x !== id) : [...entry.occasions, id];
      renderFormChips(entry);
    });

    $('field-warmth').addEventListener('input', (e) => {
      $('warmth-label').textContent = MW.WARMTH_LABELS[Number(e.target.value)] || e.target.value;
    });

    $('garment-form').addEventListener('submit', saveCurrentGarment);
    $('btn-delete-garment').addEventListener('click', async () => {
      if (!state.editor.editingId) return;
      await deleteGarmentById(state.editor.editingId);
      closeGarmentModal();
    });

    // Detail Modal
    $('btn-close-detail-modal').addEventListener('click', closeDetailModal);
    $('btn-detail-wear').addEventListener('click', async () => {
      const item = state.items.find(i => i.id === state.detailItemId);
      if (!item) return;
      item.wearCount = (item.wearCount || 0) + 1;
      await persistWardrobe();
      openDetailModal(item.id);
      renderWardrobe();
      toast('Registrat com a portat avui!', 'success');
    });
    $('btn-detail-mannequin').addEventListener('click', async () => {
      const id = state.detailItemId;
      closeDetailModal();
      if (id && MW.mannequin) {
        await MW.mannequin.equipItem(id, { forceAdd: true });
        switchView('mannequin');
      }
    });
    $('btn-detail-combine').addEventListener('click', () => {
      state.stylist.heroItemId = state.detailItemId;
      closeDetailModal();
      switchView('stylist');
    });
    $('btn-detail-edit').addEventListener('click', () => {
      const item = state.items.find(i => i.id === state.detailItemId);
      closeDetailModal();
      if (item) openGarmentModal(item);
    });
    $('btn-detail-delete').addEventListener('click', async () => {
      const id = state.detailItemId;
      closeDetailModal();
      await deleteGarmentById(id);
    });

    // Stylist Controls
    $('stylist-occasion-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      state.stylist.occasion = btn.dataset.occ;
      renderStylistControls();
    });
    $('stylist-weather-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      state.stylist.weather = btn.dataset.weather;
      renderStylistControls();
    });
    $('stylist-style-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      state.stylist.style = btn.dataset.st;
      renderStylistControls();
    });
    $('stylist-hero-select').addEventListener('change', (e) => {
      state.stylist.heroItemId = e.target.value;
      renderStylistControls();
    });
    $('btn-clear-hero').addEventListener('click', () => {
      state.stylist.heroItemId = '';
      renderStylistControls();
    });

    $('btn-generate-outfits').addEventListener('click', () => runOutfitGeneration(false));
    $('btn-local-outfit-fallback').addEventListener('click', () => runOutfitGeneration(true));

    $('btn-copy-outfit-prompt').addEventListener('click', async () => {
      if (state.items.length < 2) {
        toast('Afegeix abans unes quantes peces a l\'armari.', 'error');
        return;
      }
      const prompt = MW.aiService.buildChatGPTOutfitPrompt(state.items, {
        occasion: state.stylist.occasion,
        weather: state.stylist.weather,
        style: state.stylist.style,
        heroItemId: state.stylist.heroItemId,
        notes: $('stylist-notes').value.trim()
      });
      try {
        await navigator.clipboard.writeText(prompt);
        toast('Armari i prompt copiats! Enganxa-ho a ChatGPT Plus.', 'success');
      } catch {
        toast('No s\'ha pogut copiar al porta-retalls.', 'error');
      }
    });

    $('btn-parse-outfit-json').addEventListener('click', () => {
      const raw = $('stylist-chatgpt-json').value.trim();
      try {
        const parsed = MW.aiService.parseAIJson(raw);
        const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.outfits) ? parsed.outfits : []);
        if (list.length === 0) throw new Error('No s\'han trobat outfits dins del JSON.');
        renderOutfitCards(list);
        toast('Outfits renderitzats des de ChatGPT Plus!', 'success');
      } catch (err) {
        toast(err.message || 'JSON invàlid.', 'error');
      }
    });

    $('stylist-results').addEventListener('click', async (e) => {
      const tryBtn = e.target.closest('[data-try-outfit]');
      if (tryBtn) {
        const outfit = state.stylist.results[Number(tryBtn.dataset.tryOutfit)];
        if (outfit && MW.mannequin) {
          await MW.mannequin.loadOutfit(outfit.itemIds || []);
          switchView('mannequin');
        }
        return;
      }
      const saveBtn = e.target.closest('[data-save-outfit]');
      if (!saveBtn) return;
      const outfit = state.stylist.results[Number(saveBtn.dataset.saveOutfit)];
      if (!outfit) return;
      state.outfits.unshift({
        id: MW.uid('look'),
        title: outfit.title || 'Look desat',
        vibe: outfit.vibe || '',
        occasion: state.stylist.occasion,
        weather: state.stylist.weather,
        itemIds: [...(outfit.itemIds || [])],
        reasoning: outfit.reasoning || '',
        stylingTip: outfit.stylingTip || '',
        wearCount: 0,
        createdAt: new Date().toISOString()
      });
      await persistWardrobe();
      toast('Outfit desat al Lookbook!', 'success');
    });

    // Lookbook controls & delegation
    $('btn-lookbook-goto-mannequin').addEventListener('click', () => switchView('mannequin'));
    $('lookbook-search').addEventListener('input', (e) => {
      state.lookbookFilters.search = e.target.value;
      renderLookbook();
    });
    $('lookbook-filter-occasion').addEventListener('change', (e) => {
      state.lookbookFilters.occasion = e.target.value;
      renderLookbook();
    });
    $('lookbook-filter-season').addEventListener('change', (e) => {
      state.lookbookFilters.season = e.target.value;
      renderLookbook();
    });
    $('lookbook-filter-fav').addEventListener('click', (e) => {
      state.lookbookFilters.favoritesOnly = !state.lookbookFilters.favoritesOnly;
      e.currentTarget.setAttribute('aria-pressed', String(state.lookbookFilters.favoritesOnly));
      renderLookbook();
    });
    $('lookbook-filter-ai').addEventListener('click', (e) => {
      state.lookbookFilters.aiOnly = !state.lookbookFilters.aiOnly;
      e.currentTarget.setAttribute('aria-pressed', String(state.lookbookFilters.aiOnly));
      renderLookbook();
    });

    $('lookbook-grid').addEventListener('click', async (e) => {
      const favBtn = e.target.closest('[data-look-fav]');
      if (favBtn) {
        e.stopPropagation();
        const look = state.outfits.find(o => o.id === favBtn.dataset.lookFav);
        if (look) {
          look.favorite = !look.favorite;
          await persistWardrobe();
          renderLookbook();
        }
        return;
      }
      const wearBtn = e.target.closest('[data-look-wear]');
      if (wearBtn) {
        e.stopPropagation();
        const look = state.outfits.find(o => o.id === wearBtn.dataset.lookWear);
        if (look) {
          look.wearCount = (look.wearCount || 0) + 1;
          (look.itemIds || []).forEach(id => {
            const it = state.items.find(x => x.id === id);
            if (it) it.wearCount = (it.wearCount || 0) + 1;
          });
          await persistWardrobe();
          renderLookbook();
          renderWardrobe();
          toast('Outfit i peces marcats com a portats avui!', 'success');
        }
        return;
      }
      const loadBtn = e.target.closest('[data-look-load]');
      if (loadBtn) {
        e.stopPropagation();
        const look = state.outfits.find(o => o.id === loadBtn.dataset.lookLoad);
        if (look && MW.mannequin) {
          await MW.mannequin.loadOutfit(look.itemIds || []);
          switchView('mannequin');
        }
        return;
      }
      const delBtn = e.target.closest('[data-look-del]');
      if (delBtn) {
        e.stopPropagation();
        const look = state.outfits.find(o => o.id === delBtn.dataset.lookDel);
        if (look && look.previewUrl) await MW.storage.deleteImageAsset(look.previewUrl);
        state.outfits = state.outfits.filter(o => o.id !== delBtn.dataset.lookDel);
        await persistWardrobe();
        renderLookbook();
        toast('Outfit eliminat del Lookbook.');
        return;
      }
      const openEl = e.target.closest('[data-look-open]');
      if (openEl) {
        openOutfitDetailModal(openEl.dataset.lookOpen);
      }
    });

    // Save Outfit Modal
    $('btn-close-save-outfit').addEventListener('click', closeSaveOutfitModal);
    $('btn-cancel-save-outfit').addEventListener('click', closeSaveOutfitModal);
    $('save-outfit-occasions').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-so-occ]');
      if (!btn || !state.saveOutfitDraft) return;
      const id = btn.dataset.soOcc;
      const arr = state.saveOutfitDraft.occasions;
      state.saveOutfitDraft.occasions = arr.includes(id) ? arr.filter(x => x !== id) : [...arr, id];
      renderSaveOutfitChips();
    });
    $('save-outfit-seasons').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-so-season]');
      if (!btn || !state.saveOutfitDraft) return;
      const id = btn.dataset.soSeason;
      const arr = state.saveOutfitDraft.seasons;
      state.saveOutfitDraft.seasons = arr.includes(id) ? arr.filter(x => x !== id) : [...arr, id];
      renderSaveOutfitChips();
    });
    $('save-outfit-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const d = state.saveOutfitDraft;
      if (!d) return;
      const title = $('save-outfit-name').value.trim();
      if (!title) {
        toast('Posa un nom a l\'outfit.', 'error');
        return;
      }

      const btn = $('btn-confirm-save-outfit');
      btn.disabled = true;
      btn.textContent = 'Desant...';

      try {
        const lookId = MW.uid('look');
        let savedPreviewUrl = d.previewUrl;
        if (d.previewUrl) {
          const compressed = await MW.imageStudio.compressToJpeg(d.previewUrl, 960, 0.88);
          savedPreviewUrl = await MW.storage.saveImageAsset(lookId, compressed, 'tryon');
        }

        const pieces = (d.itemIds || []).map(id => state.items.find(i => i.id === id)).filter(Boolean);
        state.outfits.unshift({
          id: lookId,
          title,
          vibe: d.isAiResult ? 'Try-On IA' : 'Provador',
          occasion: d.occasions[0] || 'dia-a-dia',
          occasions: d.occasions.length ? [...d.occasions] : ['dia-a-dia'],
          seasons: d.seasons.length ? [...d.seasons] : ['primavera', 'tardor'],
          favorite: $('save-outfit-fav').checked,
          notes: $('save-outfit-notes').value.trim(),
          weather: 'suau',
          itemIds: [...(d.itemIds || [])],
          previewUrl: savedPreviewUrl,
          isAiResult: !!d.isAiResult,
          reasoning: pieces.length > 0 ? 'Peces: ' + pieces.map(p => p.name).join(', ') + '.' : '',
          stylingTip: '',
          wearCount: 0,
          createdAt: new Date().toISOString()
        });

        await persistWardrobe();
        renderLookbook();
        closeSaveOutfitModal();
        toast('Outfit desat al teu Lookbook!', 'success');
      } catch (err) {
        toast(err.message || 'Error desant l\'outfit.', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = '💾 Desar al Lookbook';
      }
    });

    // Outfit Detail Modal
    $('btn-close-outfit-detail').addEventListener('click', closeOutfitDetailModal);
    $('outfit-detail-pieces').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-open-garment]');
      if (!btn) return;
      closeOutfitDetailModal();
      openDetailModal(btn.dataset.openGarment);
    });
    $('btn-outfit-detail-wear').addEventListener('click', async () => {
      const look = state.outfits.find(o => o.id === state.detailOutfitId);
      if (!look) return;
      look.wearCount = (look.wearCount || 0) + 1;
      (look.itemIds || []).forEach(id => {
        const it = state.items.find(x => x.id === id);
        if (it) it.wearCount = (it.wearCount || 0) + 1;
      });
      await persistWardrobe();
      openOutfitDetailModal(look.id);
      renderLookbook();
      renderWardrobe();
      toast('Outfit marcat com a portat avui!', 'success');
    });
    $('btn-outfit-detail-fav').addEventListener('click', async () => {
      const look = state.outfits.find(o => o.id === state.detailOutfitId);
      if (!look) return;
      look.favorite = !look.favorite;
      await persistWardrobe();
      openOutfitDetailModal(look.id);
      renderLookbook();
    });
    $('btn-outfit-detail-load').addEventListener('click', async () => {
      const look = state.outfits.find(o => o.id === state.detailOutfitId);
      closeOutfitDetailModal();
      if (look && MW.mannequin) {
        await MW.mannequin.loadOutfit(look.itemIds || []);
        switchView('mannequin');
      }
    });
    $('btn-outfit-detail-download').addEventListener('click', () => {
      const look = state.outfits.find(o => o.id === state.detailOutfitId);
      if (!look || !look.previewUrl) return;
      const a = document.createElement('a');
      a.href = look.previewUrl;
      a.download = (look.title || 'outfit').replace(/[^a-z0-9]/gi, '_') + '.jpg';
      document.body.appendChild(a);
      a.click();
      a.remove();
    });
    $('btn-outfit-detail-delete').addEventListener('click', async () => {
      const look = state.outfits.find(o => o.id === state.detailOutfitId);
      if (look && look.previewUrl) await MW.storage.deleteImageAsset(look.previewUrl);
      state.outfits = state.outfits.filter(o => o.id !== state.detailOutfitId);
      closeOutfitDetailModal();
      await persistWardrobe();
      renderLookbook();
      toast('Outfit eliminat del Lookbook.');
    });

    // Global Escape & backdrop-click modal close
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      closeGarmentModal();
      closeDetailModal();
      closeSaveOutfitModal();
      closeOutfitDetailModal();
      closeAuthModal();
    });
    ['modal-garment', 'modal-detail', 'modal-save-outfit', 'modal-outfit-detail', 'modal-auth'].forEach(mid => {
      $(mid).addEventListener('click', (e) => {
        if (e.target === $(mid)) $(mid).classList.add('is-hidden');
      });
    });

    // Cloud Sync & Auth Modal
    $('storage-pill').addEventListener('click', openAuthModal);
    $('btn-account').addEventListener('click', openAuthModal);
    $('btn-close-auth-modal').addEventListener('click', closeAuthModal);
    $('btn-settings-open-auth').addEventListener('click', openAuthModal);

    $('auth-mode-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-auth-mode]');
      if (!btn) return;
      state.authMode = btn.dataset.authMode === 'signup' ? 'signup' : 'signin';
      document.querySelectorAll('#auth-mode-tabs .seg-btn').forEach(b => {
        b.classList.toggle('is-active', b === btn);
      });
      $('btn-auth-submit').textContent = state.authMode === 'signup' ? 'Crear compte' : 'Iniciar sessió';
      $('auth-password').setAttribute('autocomplete', state.authMode === 'signup' ? 'new-password' : 'current-password');
      setAuthFeedback('');
    });

    $('auth-config-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        MW.cloud.saveCustomConfig({
          url: $('modal-sb-url').value,
          anonKey: $('modal-sb-key').value
        });
        await MW.cloud.init(handleAuthStateChange);
        updateCloudUI();
        renderSettings();
        toast('Supabase connectat! Ara inicia sessió o crea un compte.', 'success');
      } catch (err) {
        toast((err && err.message) || 'Error guardant la configuració de Supabase.', 'error');
      }
    });

    $('btn-save-sb-config').addEventListener('click', async () => {
      try {
        MW.cloud.saveCustomConfig({
          url: $('input-sb-url').value,
          anonKey: $('input-sb-key').value
        });
        await MW.cloud.init(handleAuthStateChange);
        updateCloudUI();
        renderSettings();
        toast('Connexió Supabase desada! Ja pots iniciar sessió.', 'success');
      } catch (err) {
        toast((err && err.message) || 'Error guardant la configuració de Supabase.', 'error');
      }
    });

    $('btn-clear-sb-config').addEventListener('click', async () => {
      MW.cloud.clearCustomConfig();
      $('input-sb-url').value = '';
      $('input-sb-key').value = '';
      await reloadWardrobeFromActiveBackend();
      renderSettings();
      toast('Connexió local de Supabase esborrada.');
    });

    $('auth-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      setAuthFeedback('');
      const email = $('auth-email').value.trim();
      const password = $('auth-password').value;
      const submitBtn = $('btn-auth-submit');
      submitBtn.disabled = true;
      submitBtn.textContent = state.authMode === 'signup' ? 'Creant compte...' : 'Entrant...';

      try {
        if (state.authMode === 'signup') {
          const res = await MW.cloud.signUp(email, password);
          if (res.needsEmailConfirm) {
            setAuthFeedback('Compte creat! Revisa el teu correu electrònic per confirmar-lo i després inicia sessió.', 'success');
          } else {
            toast('Compte creat i sessió iniciada!', 'success');
            await handleAuthStateChange(res.user, 'SIGNED_IN');
            closeAuthModal();
          }
        } else {
          const res = await MW.cloud.signIn(email, password);
          toast('Sessió iniciada al núvol!', 'success');
          await handleAuthStateChange(res.user, 'SIGNED_IN');
          if (!state.pendingLocalMigration) {
            closeAuthModal();
          }
        }
      } catch (err) {
        setAuthFeedback((err && err.message) || 'Error d\'autenticació.', 'error');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = state.authMode === 'signup' ? 'Crear compte' : 'Iniciar sessió';
      }
    });

    $('btn-auth-signout').addEventListener('click', async () => {
      try {
        await MW.cloud.signOut();
        state.pendingLocalMigration = null;
        await reloadWardrobeFromActiveBackend();
        renderSettings();
        closeAuthModal();
        toast('Sessió tancada.');
      } catch (err) {
        toast((err && err.message) || 'Error tancant sessió.', 'error');
      }
    });

    const handleManualSync = async () => {
      try {
        await reloadWardrobeFromActiveBackend();
        toast('Armari sincronitzat amb el núvol!', 'success');
      } catch (err) {
        toast((err && err.message) || 'Error sincronitzant amb el núvol.', 'error');
      }
    };
    $('btn-auth-sync-now').addEventListener('click', handleManualSync);
    $('btn-settings-sync-now').addEventListener('click', handleManualSync);
    $('btn-auth-migrate').addEventListener('click', migrateLocalToCloud);
    $('btn-settings-migrate-local').addEventListener('click', migrateLocalToCloud);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (!(MW.cloud && MW.cloud.isActive())) return;
      if (!$('modal-garment').classList.contains('is-hidden')) return;
      if (!$('modal-save-outfit').classList.contains('is-hidden')) return;
      if (Date.now() - lastVisibilityPullAt < 15000) return;
      lastVisibilityPullAt = Date.now();
      reloadWardrobeFromActiveBackend().catch(() => {});
    });

    // Settings
    $('ai-modes-grid').addEventListener('change', (e) => {
      if (e.target.name === 'aiMode') {
        state.settings.aiMode = e.target.value;
        MW.storage.saveSettings(state.settings);
        renderStats();
      }
    });

    $('btn-settings-save').addEventListener('click', () => {
      const selectedMode = document.querySelector('input[name="aiMode"]:checked');
      state.settings = MW.storage.saveSettings({
        ...state.settings,
        aiMode: selectedMode ? selectedMode.value : state.settings.aiMode,
        openaiKey: $('input-openai-key').value.trim(),
        openaiModel: $('input-openai-model').value,
        geminiKey: $('input-gemini-key').value.trim(),
        geminiModel: $('input-gemini-model').value
      });
      renderStats();
      toast('Configuració desada correctament!', 'success');
    });

    $('btn-test-openai').addEventListener('click', async () => {
      const status = $('test-openai-result');
      status.textContent = 'Provant...';
      try {
        const ok = await MW.aiService.testConnection('openai', {
          ...state.settings,
          openaiKey: $('input-openai-key').value.trim(),
          openaiModel: $('input-openai-model').value
        });
        status.textContent = ok ? '✓ Connexió correcta!' : '✗ Error';
      } catch (err) {
        status.textContent = '✗ ' + err.message;
      }
    });

    $('btn-test-gemini').addEventListener('click', async () => {
      const status = $('test-gemini-result');
      status.textContent = 'Provant...';
      try {
        const ok = await MW.aiService.testConnection('gemini', {
          ...state.settings,
          geminiKey: $('input-gemini-key').value.trim(),
          geminiModel: $('input-gemini-model').value
        });
        status.textContent = ok ? '✓ Connexió correcta!' : '✗ Error';
      } catch (err) {
        status.textContent = '✗ ' + err.message;
      }
    });

    $('btn-load-sample').addEventListener('click', async () => {
      const samples = MW.sampleData.getSampleItems();
      const existingIds = new Set(state.items.map(i => i.id));
      let added = 0;
      samples.forEach(s => {
        if (!existingIds.has(s.id)) {
          state.items.push(s);
          added++;
        }
      });
      await persistWardrobe();
      renderWardrobe();
      toast(added > 0 ? `Afegides ${added} peces d'exemple!` : 'Les peces d\'exemple ja hi són.', 'success');
    });

    $('btn-export-backup').addEventListener('click', async () => {
      const backup = await MW.storage.exportBackup({
        items: state.items,
        outfits: state.outfits,
        mannequin: state.mannequin
      });
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'mywardrobe-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      a.click();
      URL.revokeObjectURL(url);
      toast('Còpia de seguretat descarregada!', 'success');
    });

    $('input-import-backup').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const imported = await MW.storage.importBackup(parsed);
        state.items = imported.items;
        state.outfits = imported.outfits;
        state.mannequin = imported.mannequin || { imageUrl: '', fits: {} };
        await persistWardrobe();
        renderWardrobe();
        if (MW.mannequin) MW.mannequin.render();
        toast(`Importades ${state.items.length} peces!`, 'success');
      } catch (err) {
        toast(err.message || 'Error important la còpia.', 'error');
      } finally {
        e.target.value = '';
      }
    });

    $('btn-clear-wardrobe').addEventListener('click', async () => {
      if (!window.confirm('Segur que vols buidar tot l\'armari i el Lookbook?')) return;
      for (const item of state.items) {
        if (item.imageUrl) await MW.storage.deleteImageAsset(item.imageUrl);
        if (item.originalUrl && item.originalUrl !== item.imageUrl) {
          await MW.storage.deleteImageAsset(item.originalUrl);
        }
      }
      state.items = [];
      state.outfits = [];
      await persistWardrobe();
      renderWardrobe();
      toast('Armari buidat.');
    });
  }

  async function handleAuthStateChange(user) {
    try {
      await reloadWardrobeFromActiveBackend();
      if (user) {
        await refreshLocalMigrationHint();
        if (state.pendingLocalMigration && state.items.length === 0 && state.outfits.length === 0) {
          toast(`Tens ${state.pendingLocalMigration.itemsCount} peces locals llestes per pujar al núvol des de Compte.`, 'info');
        }
      } else {
        state.pendingLocalMigration = null;
      }
      renderSettings();
    } catch (err) {
      updateCloudUI();
      toast((err && err.message) || 'Error carregant les dades del núvol.', 'error');
    }
  }

  async function init() {
    applyTheme(state.settings.theme);
    await MW.storage.detectBackend();
    if (MW.cloud) {
      await MW.cloud.init(handleAuthStateChange);
    }

    let loaded;
    try {
      loaded = await MW.storage.loadWardrobe();
    } catch (err) {
      toast((err && err.message) || 'Error carregant del núvol; usant dades locals.', 'error');
      loaded = await MW.storage.loadLocalWardrobe();
    }

    state.items = loaded.items;
    state.outfits = loaded.outfits;
    state.mannequin = loaded.mannequin || { imageUrl: '', fits: {} };

    if (MW.cloud && MW.cloud.isActive()) {
      await refreshLocalMigrationHint();
    }

    bindEvents();
    updateCloudUI();
    renderWardrobe();
    renderStylistControls();
    if (MW.mannequin) {
      MW.mannequin.init({
        getState: () => state,
        persist: persistWardrobe,
        toast,
        switchView,
        renderLookbook,
        renderWardrobe,
        escapeHtml,
        updateSettings: (nextSettings) => {
          state.settings = MW.storage.saveSettings(nextSettings);
          renderStats();
          renderStylistControls();
        },
        openAddModal: () => openGarmentModal(null),
        openSaveOutfitModal,
        loadSampleWardrobe: async () => {
          state.items = MW.sampleData.getSampleItems();
          await persistWardrobe();
          renderWardrobe();
          MW.mannequin.render();
          toast('Armari d\'exemple carregat (6 peces)!', 'success');
        }
      });
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})(window.MW = window.MW || {});
