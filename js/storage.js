(function (MW) {
  'use strict';

  const SETTINGS_KEY = 'mywardrobe_settings_v1';
  const DB_NAME = 'MyWardrobeDB';
  const DB_VERSION = 1;
  const STORE_NAME = 'kv';

  const DEFAULT_SETTINGS = {
    aiMode: 'chatgpt-plus',
    openaiKey: '',
    openaiModel: 'gpt-4o-mini',
    geminiKey: '',
    geminiModel: 'gemini-3.5-flash-lite',
    theme: 'light'
  };

  let baseLocalMode = 'indexeddb'; // 'local-files' | 'indexeddb'
  let serverInfo = { ok: false, hasEnvOpenAI: false, hasEnvGemini: false };

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGet(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbSet(key, val) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(val, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      const parsed = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
      if (parsed.geminiModel === 'gemini-2.5-flash' || parsed.geminiModel === 'gemini-2.5-pro') {
        parsed.geminiModel = 'gemini-3.5-flash-lite';
      }
      return parsed;
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings(settings) {
    const merged = { ...DEFAULT_SETTINGS, ...settings };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
    return merged;
  }

  async function detectBackend() {
    if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') {
      baseLocalMode = 'indexeddb';
      return { mode: getBackendMode(), serverInfo };
    }
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok) {
          baseLocalMode = 'local-files';
          serverInfo = data;
          return { mode: getBackendMode(), serverInfo };
        }
      }
    } catch {
      // Static server (e.g. GitHub Pages)
    }
    baseLocalMode = 'indexeddb';
    return { mode: getBackendMode(), serverInfo };
  }

  function getBackendMode() {
    if (MW.cloud && MW.cloud.isActive()) {
      return 'supabase';
    }
    return baseLocalMode;
  }

  function normalizeMannequin(raw) {
    if (raw && typeof raw === 'object') {
      return {
        imageUrl: typeof raw.imageUrl === 'string' ? raw.imageUrl : '',
        fits: (raw.fits && typeof raw.fits === 'object') ? raw.fits : {}
      };
    }
    return { imageUrl: '', fits: {} };
  }

  async function loadLocalWardrobe() {
    if (baseLocalMode === 'local-files') {
      try {
        const res = await fetch('/api/wardrobe', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          return {
            items: Array.isArray(data.items) ? data.items : [],
            outfits: Array.isArray(data.outfits) ? data.outfits : [],
            mannequin: normalizeMannequin(data.mannequin),
            version: data.version || 1
          };
        }
      } catch {
        // Fallback below
      }
    }
    try {
      const data = await idbGet('wardrobe');
      if (data && typeof data === 'object') {
        return {
          items: Array.isArray(data.items) ? data.items : [],
          outfits: Array.isArray(data.outfits) ? data.outfits : [],
          mannequin: normalizeMannequin(data.mannequin),
          version: data.version || 1
        };
      }
    } catch {
      // Fallback empty
    }
    return { items: [], outfits: [], mannequin: { imageUrl: '', fits: {} }, version: 1 };
  }

  async function clearLocalWardrobe() {
    const empty = {
      version: 1,
      updatedAt: new Date().toISOString(),
      items: [],
      outfits: [],
      mannequin: { imageUrl: '', fits: {} }
    };
    if (baseLocalMode === 'local-files') {
      await fetch('/api/wardrobe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(empty)
      });
      return;
    }
    await idbSet('wardrobe', empty);
  }

  async function loadWardrobe() {
    if (getBackendMode() === 'supabase') {
      const cloudData = await MW.cloud.loadWardrobe();
      return {
        exists: !!cloudData.exists,
        items: Array.isArray(cloudData.items) ? cloudData.items : [],
        outfits: Array.isArray(cloudData.outfits) ? cloudData.outfits : [],
        mannequin: normalizeMannequin(cloudData.mannequin),
        version: cloudData.version || 1
      };
    }
    return loadLocalWardrobe();
  }

  async function saveImageAsset(itemId, dataUrl, suffix) {
    if (!dataUrl || !dataUrl.startsWith('data:image/')) return dataUrl;
    const mode = getBackendMode();
    if (mode === 'supabase') {
      return MW.cloud.uploadDataUrl(itemId, dataUrl, suffix);
    }
    if (mode !== 'local-files') return dataUrl;
    const safeId = (itemId + (suffix ? '_' + suffix : '')).replace(/[^a-zA-Z0-9_-]/g, '');
    const res = await fetch('/api/images', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: safeId, dataUrl })
    });
    if (!res.ok) throw new Error('No s\'ha pogut desar la imatge al disc.');
    const json = await res.json();
    return json.url;
  }

  async function deleteImageAsset(imageUrl) {
    const mode = getBackendMode();
    if (mode === 'supabase') {
      await MW.cloud.deleteAsset(imageUrl);
      return;
    }
    if (mode !== 'local-files') return;
    if (!imageUrl || !imageUrl.startsWith('/data/images/')) return;
    const fileName = imageUrl.slice('/data/images/'.length);
    try {
      await fetch('/api/images/' + encodeURIComponent(fileName), { method: 'DELETE' });
    } catch {
      // Ignore cleanup errors
    }
  }

  async function saveWardrobe(state) {
    if (getBackendMode() === 'supabase') {
      await MW.cloud.saveWardrobe(state);
      return;
    }
    const payload = {
      version: 1,
      updatedAt: new Date().toISOString(),
      items: state.items || [],
      outfits: state.outfits || [],
      mannequin: normalizeMannequin(state.mannequin)
    };
    if (baseLocalMode === 'local-files') {
      const res = await fetch('/api/wardrobe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error('Error desant data/wardrobe.json');
      return;
    }
    await idbSet('wardrobe', payload);
  }

  async function toDataUrlIfUrl(src) {
    if (!src || src.startsWith('data:')) return src;
    try {
      const res = await fetch(src);
      const blob = await res.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.readAsDataURL(blob);
      });
    } catch {
      return src;
    }
  }

  async function exportBackup(state) {
    const itemsCopy = [];
    for (const item of state.items) {
      const clone = { ...item };
      clone.imageUrl = await toDataUrlIfUrl(item.imageUrl);
      if (item.originalUrl) {
        clone.originalUrl = await toDataUrlIfUrl(item.originalUrl);
      }
      itemsCopy.push(clone);
    }
    const outfitsCopy = [];
    for (const o of (state.outfits || [])) {
      const oc = { ...o };
      if (oc.previewUrl) {
        oc.previewUrl = await toDataUrlIfUrl(oc.previewUrl);
      }
      outfitsCopy.push(oc);
    }
    const man = normalizeMannequin(state.mannequin);
    if (man.imageUrl) {
      man.imageUrl = await toDataUrlIfUrl(man.imageUrl);
    }
    return {
      app: 'MyWardrobe',
      version: 1,
      exportedAt: new Date().toISOString(),
      items: itemsCopy,
      outfits: outfitsCopy,
      mannequin: man
    };
  }

  async function importBackup(parsed) {
    if (!parsed || !Array.isArray(parsed.items)) {
      throw new Error('El fitxer JSON no té un format vàlid de MyWardrobe.');
    }
    const importedItems = [];
    for (const raw of parsed.items) {
      const item = { ...raw, id: raw.id || MW.uid('pc') };
      if (item.imageUrl && item.imageUrl.startsWith('data:image/')) {
        item.imageUrl = await saveImageAsset(item.id, item.imageUrl, 'cat');
      }
      if (item.originalUrl && item.originalUrl.startsWith('data:image/')) {
        item.originalUrl = await saveImageAsset(item.id, item.originalUrl, 'orig');
      }
      importedItems.push(item);
    }
    const importedOutfits = [];
    for (const rawO of (Array.isArray(parsed.outfits) ? parsed.outfits : [])) {
      const o = { ...rawO, id: rawO.id || MW.uid('look') };
      if (o.previewUrl && o.previewUrl.startsWith('data:image/')) {
        o.previewUrl = await saveImageAsset(o.id, o.previewUrl, 'tryon');
      }
      importedOutfits.push(o);
    }
    const man = normalizeMannequin(parsed.mannequin);
    if (man.imageUrl && man.imageUrl.startsWith('data:image/')) {
      man.imageUrl = await saveImageAsset('mannequin_base', man.imageUrl, 'base');
    }
    return { items: importedItems, outfits: importedOutfits, mannequin: man };
  }

  MW.storage = {
    detectBackend,
    getBackendMode,
    getBaseLocalMode: () => baseLocalMode,
    getServerInfo: () => serverInfo,
    loadSettings,
    saveSettings,
    loadWardrobe,
    loadLocalWardrobe,
    clearLocalWardrobe,
    saveWardrobe,
    saveImageAsset,
    deleteImageAsset,
    exportBackup,
    importBackup
  };
})(window.MW = window.MW || {});
