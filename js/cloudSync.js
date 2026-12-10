(function (MW) {
  'use strict';

  const CUSTOM_CFG_KEY = 'mywardrobe_supabase_cfg_v1';
  const SIGNED_TTL_SECONDS = 60 * 60 * 24; // 24 hores
  const SB_PREFIX = 'sb://';
  const DEFAULT_BUCKET = 'wardrobe-images';

  let client = null;
  let currentUser = null;
  let lastAuthUserId = null;
  let authChangeCallback = null;
  let authSubscription = null;
  let lastSyncedAt = null;
  let initPromise = null;

  const pathToSigned = new Map();
  const signedToPath = new Map();

  function getConfig() {
    const baked = (MW.SUPABASE_CONFIG && typeof MW.SUPABASE_CONFIG === 'object')
      ? MW.SUPABASE_CONFIG
      : {};
    const bakedUrl = typeof baked.url === 'string' ? baked.url.trim().replace(/\/+$/, '') : '';
    const bakedKey = typeof baked.anonKey === 'string' ? baked.anonKey.trim() : '';
    const bucket = (typeof baked.bucket === 'string' && baked.bucket.trim())
      ? baked.bucket.trim()
      : DEFAULT_BUCKET;

    if (bakedUrl && bakedKey) {
      return {
        url: bakedUrl,
        anonKey: bakedKey,
        bucket,
        configured: true,
        source: 'repo'
      };
    }

    try {
      const raw = localStorage.getItem(CUSTOM_CFG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const customUrl = typeof parsed.url === 'string' ? parsed.url.trim().replace(/\/+$/, '') : '';
        const customKey = typeof parsed.anonKey === 'string' ? parsed.anonKey.trim() : '';
        if (customUrl && customKey) {
          return {
            url: customUrl,
            anonKey: customKey,
            bucket,
            configured: true,
            source: 'localStorage'
          };
        }
      }
    } catch {
      // Ignore malformed localStorage
    }

    return {
      url: bakedUrl,
      anonKey: bakedKey,
      bucket,
      configured: false,
      source: 'none'
    };
  }

  function clearCaches() {
    pathToSigned.clear();
    signedToPath.clear();
  }

  function resetClient() {
    if (authSubscription && typeof authSubscription.unsubscribe === 'function') {
      try { authSubscription.unsubscribe(); } catch {}
    }
    authSubscription = null;
    client = null;
    currentUser = null;
    lastAuthUserId = null;
    initPromise = null;
    clearCaches();
  }

  function saveCustomConfig({ url, anonKey }) {
    const cleanUrl = String(url || '').trim().replace(/\/+$/, '');
    const cleanKey = String(anonKey || '').trim();
    if (!cleanUrl || !cleanKey) {
      throw new Error('Cal indicar la Project URL i la clau pública (anon key) de Supabase.');
    }
    localStorage.setItem(CUSTOM_CFG_KEY, JSON.stringify({ url: cleanUrl, anonKey: cleanKey }));
    resetClient();
    return getConfig();
  }

  function clearCustomConfig() {
    localStorage.removeItem(CUSTOM_CFG_KEY);
    resetClient();
    return getConfig();
  }

  function isConfigured() {
    return getConfig().configured && !!(window.supabase && typeof window.supabase.createClient === 'function');
  }

  function getUser() {
    return currentUser;
  }

  function isActive() {
    return !!(client && currentUser);
  }

  function getLastSyncedAt() {
    return lastSyncedAt;
  }

  function translateAuthError(err, fallback) {
    const msg = (err && err.message) ? String(err.message) : '';
    const lower = msg.toLowerCase();
    if (lower.includes('invalid login credentials')) {
      return 'Correu o contrasenya incorrectes.';
    }
    if (lower.includes('email not confirmed')) {
      return 'Cal confirmar el teu correu electrònic abans d\'iniciar sessió. Revisa la safata d\'entrada.';
    }
    if (lower.includes('user already registered')) {
      return 'Aquest correu ja té un compte registrat. Prova d\'iniciar sessió.';
    }
    if (lower.includes('password should be at least')) {
      return 'La contrasenya ha de tenir almenys 6 caràcters.';
    }
    if (lower.includes('unable to validate email address') || lower.includes('invalid email')) {
      return 'Introdueix una adreça de correu electrònic vàlida.';
    }
    if (lower.includes('rate limit') || lower.includes('too many requests')) {
      return 'Massa intents seguits. Espera un moment i torna-ho a provar.';
    }
    return msg || fallback;
  }

  async function init(onAuthChange) {
    if (typeof onAuthChange === 'function') {
      authChangeCallback = onAuthChange;
    }

    const cfg = getConfig();
    if (!cfg.configured) {
      return { configured: false, user: null };
    }
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      return { configured: false, user: null, sdkMissing: true };
    }

    if (client && initPromise) {
      await initPromise;
      return { configured: true, user: currentUser };
    }

    client = window.supabase.createClient(cfg.url, cfg.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });

    initPromise = (async () => {
      try {
        const { data, error } = await client.auth.getSession();
        if (!error && data && data.session && data.session.user) {
          currentUser = data.session.user;
          lastAuthUserId = currentUser.id;
        } else {
          currentUser = null;
          lastAuthUserId = null;
        }
      } catch {
        currentUser = null;
        lastAuthUserId = null;
      }

      if (authSubscription && typeof authSubscription.unsubscribe === 'function') {
        try { authSubscription.unsubscribe(); } catch {}
      }

      const { data: listener } = client.auth.onAuthStateChange((event, session) => {
        const nextUser = (session && session.user) ? session.user : null;
        const nextUserId = nextUser ? nextUser.id : null;
        currentUser = nextUser;

        if (nextUserId !== lastAuthUserId) {
          lastAuthUserId = nextUserId;
          clearCaches();
          if (!nextUser) lastSyncedAt = null;
          if (typeof authChangeCallback === 'function') {
            Promise.resolve(authChangeCallback(nextUser, event)).catch(() => {});
          }
        }
      });

      authSubscription = listener && listener.subscription ? listener.subscription : null;
    })();

    await initPromise;
    return { configured: true, user: currentUser };
  }

  async function ensureClient() {
    const cfg = getConfig();
    if (!cfg.configured) {
      throw new Error('Supabase encara no està configurat.');
    }
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      throw new Error('No s\'ha pogut carregar la llibreria de Supabase. Comprova la connexió a internet.');
    }
    if (!client) {
      await init(authChangeCallback);
    }
    return { client, cfg };
  }

  async function signIn(email, password) {
    const { client: sb } = await ensureClient();
    const { data, error } = await sb.auth.signInWithPassword({
      email: String(email || '').trim(),
      password: String(password || '')
    });
    if (error) {
      throw new Error(translateAuthError(error, 'No s\'ha pogut iniciar sessió.'));
    }
    currentUser = data && data.user ? data.user : null;
    lastAuthUserId = currentUser ? currentUser.id : null;
    return { user: currentUser, session: data ? data.session : null };
  }

  async function signUp(email, password) {
    const { client: sb } = await ensureClient();
    const redirectTo = window.location.origin + window.location.pathname;
    const { data, error } = await sb.auth.signUp({
      email: String(email || '').trim(),
      password: String(password || ''),
      options: { emailRedirectTo: redirectTo }
    });
    if (error) {
      throw new Error(translateAuthError(error, 'No s\'ha pogut crear el compte.'));
    }
    const session = data ? data.session : null;
    const user = data ? data.user : null;
    if (session && user) {
      currentUser = user;
      lastAuthUserId = user.id;
    }
    return {
      user,
      session,
      needsEmailConfirm: !session
    };
  }

  async function signOut() {
    clearCaches();
    lastSyncedAt = null;
    if (!client) {
      currentUser = null;
      lastAuthUserId = null;
      return;
    }
    const { error } = await client.auth.signOut();
    currentUser = null;
    lastAuthUserId = null;
    if (error) {
      throw new Error(translateAuthError(error, 'Error tancant sessió.'));
    }
  }

  function isRasterDataUrl(src) {
    return typeof src === 'string' && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(src);
  }

  function dataUrlToBlob(dataUrl) {
    const match = String(dataUrl || '').match(/^data:(image\/(png|jpeg|jpg|webp|gif));base64,(.+)$/i);
    if (!match) return null;
    const mime = match[1].toLowerCase();
    const rawExt = match[2].toLowerCase();
    const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
    const binary = atob(match[3]);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return {
      blob: new Blob([bytes], { type: mime }),
      mime,
      ext
    };
  }

  function cacheSignedUrl(storagePath, signedUrl) {
    if (!storagePath || !signedUrl) return;
    const prevSigned = pathToSigned.get(storagePath);
    if (prevSigned && prevSigned !== signedUrl) {
      signedToPath.delete(prevSigned);
    }
    pathToSigned.set(storagePath, signedUrl);
    signedToPath.set(signedUrl, storagePath);
  }

  async function uploadDataUrl(itemId, dataUrl, suffix) {
    if (!isRasterDataUrl(dataUrl)) return dataUrl;
    const { client: sb, cfg } = await ensureClient();
    if (!currentUser) throw new Error('Cal iniciar sessió per desar imatges al núvol.');

    const decoded = dataUrlToBlob(dataUrl);
    if (!decoded) return dataUrl;

    const safeBase = (String(itemId || 'asset') + (suffix ? '_' + String(suffix) : ''))
      .replace(/[^a-zA-Z0-9_-]/g, '') || 'asset';
    const storagePath = `${currentUser.id}/${safeBase}.${decoded.ext}`;

    const { error: uploadErr } = await sb.storage
      .from(cfg.bucket)
      .upload(storagePath, decoded.blob, {
        upsert: true,
        contentType: decoded.mime
      });
    if (uploadErr) {
      throw new Error('Error pujant la imatge al núvol: ' + uploadErr.message);
    }

    const { data: signedData, error: signErr } = await sb.storage
      .from(cfg.bucket)
      .createSignedUrl(storagePath, SIGNED_TTL_SECONDS);
    if (signErr || !signedData || !signedData.signedUrl) {
      throw new Error('La imatge s\'ha pujat però no s\'ha pogut generar l\'enllaç segur.');
    }

    cacheSignedUrl(storagePath, signedData.signedUrl);
    return signedData.signedUrl;
  }

  function resolveRefFromUrl(urlOrRef) {
    if (typeof urlOrRef !== 'string' || !urlOrRef) return null;
    if (urlOrRef.startsWith(SB_PREFIX)) {
      return urlOrRef.slice(SB_PREFIX.length);
    }
    if (signedToPath.has(urlOrRef)) {
      return signedToPath.get(urlOrRef);
    }
    return null;
  }

  async function deleteAsset(urlOrRef) {
    if (!isActive() || !urlOrRef) return;
    const storagePath = resolveRefFromUrl(urlOrRef);
    if (!storagePath || !storagePath.startsWith(currentUser.id + '/')) return;

    const cfg = getConfig();
    const signed = pathToSigned.get(storagePath);
    pathToSigned.delete(storagePath);
    if (signed) signedToPath.delete(signed);

    try {
      await client.storage.from(cfg.bucket).remove([storagePath]);
    } catch {
      // Ignore cleanup errors
    }
  }

  function collectSbPaths(data) {
    const paths = new Set();
    const addIfSb = (val) => {
      if (typeof val === 'string' && val.startsWith(SB_PREFIX)) {
        const p = val.slice(SB_PREFIX.length);
        if (p) paths.add(p);
      }
    };

    for (const item of (data.items || [])) {
      if (!item) continue;
      addIfSb(item.imageUrl);
      addIfSb(item.originalUrl);
    }
    for (const outfit of (data.outfits || [])) {
      if (!outfit) continue;
      addIfSb(outfit.previewUrl);
    }
    if (data.mannequin && typeof data.mannequin === 'object') {
      addIfSb(data.mannequin.imageUrl);
    }
    return Array.from(paths);
  }

  async function resolveWardrobeUrls(data) {
    const cfg = getConfig();
    const allPaths = collectSbPaths(data);

    if (allPaths.length > 0 && client) {
      for (let i = 0; i < allPaths.length; i += 100) {
        const chunk = allPaths.slice(i, i + 100);
        const { data: signedList, error } = await client.storage
          .from(cfg.bucket)
          .createSignedUrls(chunk, SIGNED_TTL_SECONDS);
        if (!error && Array.isArray(signedList)) {
          signedList.forEach((entry, idx) => {
            const p = (entry && entry.path) || chunk[idx];
            if (p && entry && entry.signedUrl) {
              cacheSignedUrl(p, entry.signedUrl);
            }
          });
        }
      }
    }

    const toDisplayUrl = (val) => {
      if (typeof val !== 'string' || !val.startsWith(SB_PREFIX)) return val;
      const p = val.slice(SB_PREFIX.length);
      return pathToSigned.get(p) || val;
    };

    const items = (data.items || []).map(item => ({
      ...item,
      imageUrl: toDisplayUrl(item.imageUrl),
      originalUrl: item.originalUrl ? toDisplayUrl(item.originalUrl) : item.originalUrl
    }));

    const outfits = (data.outfits || []).map(o => ({
      ...o,
      previewUrl: o.previewUrl ? toDisplayUrl(o.previewUrl) : o.previewUrl
    }));

    const rawMan = (data.mannequin && typeof data.mannequin === 'object')
      ? data.mannequin
      : { imageUrl: '', fits: {} };
    const mannequin = {
      imageUrl: rawMan.imageUrl ? toDisplayUrl(rawMan.imageUrl) : '',
      fits: (rawMan.fits && typeof rawMan.fits === 'object') ? { ...rawMan.fits } : {}
    };

    return { items, outfits, mannequin };
  }

  async function loadWardrobe() {
    const { client: sb } = await ensureClient();
    if (!currentUser) {
      throw new Error('Cal iniciar sessió per carregar l\'armari del núvol.');
    }

    const { data: row, error } = await sb
      .from('user_wardrobes')
      .select('items, outfits, mannequin, version, updated_at')
      .eq('user_id', currentUser.id)
      .maybeSingle();

    if (error) {
      throw new Error('Error carregant les dades del núvol: ' + error.message);
    }

    lastSyncedAt = new Date().toISOString();

    if (!row) {
      return {
        exists: false,
        items: [],
        outfits: [],
        mannequin: { imageUrl: '', fits: {} },
        version: 1,
        updatedAt: null
      };
    }

    const resolved = await resolveWardrobeUrls({
      items: Array.isArray(row.items) ? row.items : [],
      outfits: Array.isArray(row.outfits) ? row.outfits : [],
      mannequin: row.mannequin
    });

    return {
      exists: true,
      items: resolved.items,
      outfits: resolved.outfits,
      mannequin: resolved.mannequin,
      version: row.version || 1,
      updatedAt: row.updated_at || null
    };
  }

  function toStorageRef(url) {
    if (typeof url !== 'string' || !url) return url;
    if (url.startsWith(SB_PREFIX)) return url;
    const p = signedToPath.get(url);
    return p ? (SB_PREFIX + p) : url;
  }

  async function saveWardrobe(state) {
    const { client: sb } = await ensureClient();
    if (!currentUser) {
      throw new Error('Cal iniciar sessió per desar l\'armari al núvol.');
    }

    const dbItems = [];
    for (const item of (state.items || [])) {
      if (!item) continue;
      if (isRasterDataUrl(item.imageUrl)) {
        item.imageUrl = await uploadDataUrl(item.id || MW.uid('pc'), item.imageUrl, 'cat');
      }
      if (isRasterDataUrl(item.originalUrl)) {
        item.originalUrl = await uploadDataUrl(item.id || MW.uid('pc'), item.originalUrl, 'orig');
      }
      dbItems.push({
        ...item,
        imageUrl: toStorageRef(item.imageUrl),
        originalUrl: item.originalUrl ? toStorageRef(item.originalUrl) : item.originalUrl
      });
    }

    const dbOutfits = [];
    for (const outfit of (state.outfits || [])) {
      if (!outfit) continue;
      if (isRasterDataUrl(outfit.previewUrl)) {
        outfit.previewUrl = await uploadDataUrl(outfit.id || MW.uid('look'), outfit.previewUrl, 'tryon');
      }
      dbOutfits.push({
        ...outfit,
        previewUrl: outfit.previewUrl ? toStorageRef(outfit.previewUrl) : outfit.previewUrl
      });
    }

    const liveMannequin = (state.mannequin && typeof state.mannequin === 'object')
      ? state.mannequin
      : { imageUrl: '', fits: {} };
    if (isRasterDataUrl(liveMannequin.imageUrl)) {
      liveMannequin.imageUrl = await uploadDataUrl('mannequin_base', liveMannequin.imageUrl, 'base');
    }
    const dbMannequin = {
      imageUrl: liveMannequin.imageUrl ? toStorageRef(liveMannequin.imageUrl) : '',
      fits: (liveMannequin.fits && typeof liveMannequin.fits === 'object') ? liveMannequin.fits : {}
    };

    const nowIso = new Date().toISOString();
    const { error } = await sb
      .from('user_wardrobes')
      .upsert({
        user_id: currentUser.id,
        items: dbItems,
        outfits: dbOutfits,
        mannequin: dbMannequin,
        version: 1,
        updated_at: nowIso
      }, { onConflict: 'user_id' });

    if (error) {
      throw new Error('Error desant l\'armari al núvol: ' + error.message);
    }

    lastSyncedAt = nowIso;
  }

  MW.cloud = {
    getConfig,
    saveCustomConfig,
    clearCustomConfig,
    isConfigured,
    init,
    signIn,
    signUp,
    signOut,
    getUser,
    isActive,
    getLastSyncedAt,
    uploadDataUrl,
    deleteAsset,
    loadWardrobe,
    saveWardrobe
  };
})(window.MW = window.MW || {});
