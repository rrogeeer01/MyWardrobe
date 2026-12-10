(function (MW) {
  'use strict';

  function parseAIJson(rawText) {
    if (!rawText || typeof rawText !== 'string') {
      throw new Error('La resposta està buida.');
    }
    let clean = rawText.trim();
    const fenceMatch = clean.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch) {
      clean = fenceMatch[1].trim();
    }
    try {
      return JSON.parse(clean);
    } catch {
      const firstObj = clean.indexOf('{');
      const firstArr = clean.indexOf('[');
      let start = -1;
      let end = -1;
      if (firstArr !== -1 && (firstObj === -1 || firstArr < firstObj)) {
        start = firstArr;
        end = clean.lastIndexOf(']');
      } else if (firstObj !== -1) {
        start = firstObj;
        end = clean.lastIndexOf('}');
      }
      if (start !== -1 && end > start) {
        return JSON.parse(clean.slice(start, end + 1));
      }
      throw new Error('No s\'ha trobat un JSON vàlid a la resposta.');
    }
  }

  function normalizeCategory(raw) {
    const val = String(raw || '').toLowerCase().trim();
    if (MW.CATEGORY_MAP[val]) return val;
    if (/(camiseta|samarreta|t-shirt|tshirt|tee|polo|tirants|tank)/.test(val)) return 'tshirt';
    if (/(camisa|jersei|dessuadora|top|brusa|shirt|sweater|hoodie)/.test(val)) return 'top';
    if (/(pantal|texan|faldilla|bermuda|short|jeans|trouser|skirt)/.test(val)) return 'bottom';
    if (/(abric|jaqueta|cazadora|gavardina|americana|blazer|coat|jacket)/.test(val)) return 'outerwear';
    if (/(sabata|vamba|bota|sandàlia|calçat|sabatilla|shoe|sneaker|boot)/.test(val)) return 'shoes';
    if (/(conjunt|xandall|tracksuit|vestit|mono|granota|dress|jumpsuit)/.test(val)) return 'dress';
    if (/(bossa|gorra|bufanda|cinturó|ulleres|rellotge|accessori|bag|hat|belt)/.test(val)) return 'accessory';
    return 'top';
  }

  function normalizeList(rawArr, validIds) {
    if (!Array.isArray(rawArr)) return [];
    const out = [];
    for (const entry of rawArr) {
      const norm = String(entry || '').toLowerCase().trim().replace(/\s+/g, '-');
      if (validIds.includes(norm) && !out.includes(norm)) {
        out.push(norm);
      } else {
        // Partial fuzzy match
        const match = validIds.find(id => norm.includes(id) || id.includes(norm));
        if (match && !out.includes(match)) out.push(match);
      }
    }
    return out;
  }

  function normalizeColors(rawColors) {
    if (!Array.isArray(rawColors)) return [];
    const paletteNames = MW.COLOR_PALETTE.map(c => c.name);
    const out = [];
    for (const c of rawColors) {
      const s = String(c || '').toLowerCase().trim();
      const exact = paletteNames.find(p => p.toLowerCase() === s);
      if (exact && !out.includes(exact)) { out.push(exact); continue; }
      const partial = paletteNames.find(p => p.toLowerCase().includes(s) || s.includes(p.toLowerCase().split(' ')[0]));
      if (partial && !out.includes(partial)) out.push(partial);
    }
    return out.slice(0, 3);
  }

  function normalizeFit(raw) {
    const val = String(raw || '').toLowerCase().trim();
    if (/(slim|skinny|cenyit|entallat|fitted|tight)/.test(val)) return 'slim';
    if (/(oversiz|baggy|ample|folgat|loose|relaxed|boxy)/.test(val)) return 'oversize';
    return 'normal';
  }

  function normalizeCropped(raw) {
    if (raw === true) return true;
    return /^(true|1|si|sí|yes|crop|cropped|curt)$/i.test(String(raw || '').trim());
  }

  function normalizeGarmentDraft(raw) {
    const validSeasons = MW.SEASONS.map(s => s.id);
    const validStyles = MW.STYLES.map(s => s.id);
    const validOccasions = MW.OCCASIONS.map(s => s.id);
    const warmthNum = Math.min(5, Math.max(1, Math.round(Number(raw.warmth) || 3)));
    const category = normalizeCategory(raw.category);
    const hasFit = MW.FIT_CATEGORIES.includes(category);

    const seasons = normalizeList(raw.seasons, validSeasons);
    const styles = normalizeList(raw.styles, validStyles);
    const occasions = normalizeList(raw.occasions, validOccasions);

    return {
      name: String(raw.name || 'Peça de roba').trim(),
      category,
      subCategory: String(raw.subCategory || '').trim(),
      fit: hasFit ? normalizeFit(raw.fit) : '',
      cropped: hasFit ? normalizeCropped(raw.cropped) : false,
      brand: String(raw.brand || '').trim(),
      material: String(raw.material || '').trim(),
      colors: normalizeColors(raw.colors),
      seasons: seasons.length ? seasons : ['primavera', 'tardor'],
      styles: styles.length ? styles : ['casual'],
      occasions: occasions.length ? occasions : ['dia-a-dia'],
      warmth: warmthNum,
      notes: String(raw.notes || '').trim()
    };
  }

  function buildGarmentSystemPrompt(isMultiple) {
    const colorList = MW.COLOR_PALETTE.map(c => c.name).join(', ');
    const shape = isMultiple
      ? 'Retorna un ARRAY JSON amb un objecte per a cada foto (en el mateix ordre).'
      : 'Retorna NOMÉS un objecte JSON vàlid (sense text extra ni comentaris).';

    return [
      'Ets un estilista i catalogador de moda expert. Analitza la foto de roba i respon en català.',
      shape,
      'Camps exactes de cada objecte:',
      '{',
      '  "name": "Nom curt i descriptiu en català (ex: Jersei de punt verd oliva)",',
      '  "category": "tshirt | top | bottom | outerwear | shoes | dress | accessory (tshirt=camisetes/samarretes, top=dessuadores/jerseis/camises, dress=conjunts)",',
      '  "subCategory": "Tipus concret (ex: Samarreta, Texans, Vambes, Americana)",',
      '  "fit": "slim | normal | oversize (cadena buida si és shoes o accessory)",',
      '  "cropped": "true si és tall curt/cropped, false si és llargada normal (booleà)",',
      '  "colors": ["1 a 3 colors de la llista: ' + colorList + '"],',
      '  "seasons": ["primavera", "estiu", "tardor", "hivern"],',
      '  "styles": ["casual", "streetwear", "elegant", "minimal", "comfy", "esportiu"],',
      '  "occasions": ["dia-a-dia", "feina-uni", "sopar-sortir", "esport", "formal", "cita"],',
      '  "warmth": 1-5 (1 molt estiu, 3 entretems, 5 molt fred),',
      '  "material": "Teixit probable (ex: Cotó, Denim, Llana, Pell)",',
      '  "brand": "Marca visible o cadena buida",',
      '  "notes": "Breu nota d\'estil o combinació"',
      '}'
    ].join('\n');
  }

  function buildChatGPTGarmentPrompt(count) {
    return [
      'Adjunto ' + (count > 1 ? count + ' fotos de roba' : 'la foto d\'una peça de roba') + ' del meu armari.',
      buildGarmentSystemPrompt(count > 1)
    ].join('\n\n');
  }

  function buildChatGPTStudioPhotoPrompt(count) {
    return [
      'Adjunto ' + (count > 1 ? count + ' fotos de roba' : 'una foto d\'una peça de roba') + ' del meu armari (pot sortir una persona, un mirall o un fons real).',
      'Fes dues coses:',
      '1. Genera una imatge de catàleg tipus botiga online (flat-lay net) amb NOMÉS la peça de roba principal aïllada al centre, sense persona, sense mans i sense fons real, sobre un fons llis càlid (#EFECE6) amb il·luminació suau d\'estudi.',
      '2. A sota de la imatge, retorna el bloc JSON en català per catalogar-la:',
      buildGarmentSystemPrompt(count > 1)
    ].join('\n\n');
  }

  function buildOutfitPromptText(items, prefs) {
    const compactCatalog = items.map(it => ({
      id: it.id,
      name: it.name,
      category: it.category,
      subCategory: it.subCategory,
      fit: MW.FIT_CATEGORIES.includes(it.category) ? (it.fit || 'normal') : '',
      cropped: MW.FIT_CATEGORIES.includes(it.category) ? !!it.cropped : false,
      colors: it.colors,
      seasons: it.seasons,
      styles: it.styles,
      occasions: it.occasions,
      warmth: it.warmth
    }));

    const hero = prefs.heroItemId ? items.find(i => i.id === prefs.heroItemId) : null;

    return [
      'Ets el meu estilista personal. Tria combinacions reals fent servir NOMÉS els "id" d\'aquest armari:',
      JSON.stringify(compactCatalog),
      '',
      'Context per avui:',
      '- Ocasió: ' + (prefs.occasion || 'dia-a-dia'),
      '- Clima: ' + (prefs.weather || 'suau'),
      '- Estil buscat: ' + (prefs.style || 'casual'),
      hero ? '- Peça protagonista OBLIGATÒRIA a tots els outfits: ' + hero.id + ' (' + hero.name + ')' : '- Peça protagonista: cap preferència',
      prefs.notes ? '- Indicacions extres: ' + prefs.notes : '',
      '',
      'Proposa fins a 3 outfits complets i coherents (combinació de colors i capes adient al clima).',
      'Respon NOMÉS amb un JSON vàlid amb aquesta estructura en català:',
      '{',
      '  "outfits": [',
      '    {',
      '      "title": "Títol atractiu del look",',
      '      "vibe": "2-3 paraules de resum",',
      '      "itemIds": ["id_1", "id_2", "id_3"],',
      '      "reasoning": "Per què combina bé en colors, proporcions i clima",',
      '      "stylingTip": "Consell pràctic per portar-ho millor"',
      '    }',
      '  ]',
      '}'
    ].filter(Boolean).join('\n');
  }

  function buildChatGPTOutfitPrompt(items, prefs) {
    return buildOutfitPromptText(items, prefs);
  }

  async function callOpenAIChat(payload, settings) {
    const isLocalServer = MW.storage.getBackendMode() === 'local-files';
    const headers = { 'Content-Type': 'application/json' };

    if (isLocalServer) {
      if (settings.openaiKey) headers['X-Api-Key'] = settings.openaiKey;
      const res = await fetch('/api/ai/openai', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!res.ok) throw new Error((json.error && json.error.message) || 'Error amb OpenAI API');
      return json;
    }

    if (!settings.openaiKey) {
      throw new Error('Cal configurar la clau OpenAI API a Configuració.');
    }
    headers['Authorization'] = 'Bearer ' + settings.openaiKey;
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    if (!res.ok) throw new Error((json.error && json.error.message) || 'Error amb OpenAI API');
    return json;
  }

  async function callGeminiAPI(payload, settings) {
    const isLocalServer = MW.storage.getBackendMode() === 'local-files';
    let model = settings.geminiModel || 'gemini-3.5-flash-lite';
    if (model === 'gemini-2.5-flash' || model === 'gemini-2.5-pro') {
      model = 'gemini-3.5-flash-lite';
    }

    if (isLocalServer) {
      const headers = { 'Content-Type': 'application/json' };
      if (settings.geminiKey) headers['X-Api-Key'] = settings.geminiKey;
      const res = await fetch('/api/ai/gemini', {
        method: 'POST',
        headers,
        body: JSON.stringify({ model, ...payload })
      });
      const json = await res.json();
      if (!res.ok) throw new Error((json.error && json.error.message) || 'Error amb Gemini API');
      return json;
    }

    if (!settings.geminiKey) {
      throw new Error('Cal configurar la clau Gemini API a Configuració.');
    }
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(settings.geminiKey);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    if (!res.ok) throw new Error((json.error && json.error.message) || 'Error amb Gemini API');
    return json;
  }

  async function analyzeWithOpenAI(dataUrl, settings) {
    const prompt = buildGarmentSystemPrompt(false);
    const data = await callOpenAIChat({
      model: settings.openaiModel || 'gpt-4o-mini',
      response_format: { type: 'json_object' },
      max_tokens: 500,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: dataUrl, detail: 'low' } }
          ]
        }
      ]
    }, settings);
    const content = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    return normalizeGarmentDraft(parseAIJson(content));
  }

  async function analyzeWithGemini(dataUrl, settings) {
    if (!dataUrl) throw new Error('Cal una imatge per analitzar amb Gemini.');
    let mimeType;
    let base64;
    if (dataUrl.startsWith('data:')) {
      const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
      if (!m) throw new Error('Cal una imatge en format DataURL per analitzar amb Gemini.');
      mimeType = m[1];
      base64 = m[2];
    } else {
      const converted = await urlToInlineBase64(dataUrl);
      mimeType = converted.mimeType;
      base64 = converted.data;
    }
    const prompt = buildGarmentSystemPrompt(false);

    const data = await callGeminiAPI({
      contents: [
        {
          parts: [
            { text: prompt },
            { inlineData: { mimeType, data: base64 } }
          ]
        }
      ],
      generationConfig: { responseMimeType: 'application/json' }
    }, settings);

    const text = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts && data.candidates[0].content.parts[0] && data.candidates[0].content.parts[0].text;
    return normalizeGarmentDraft(parseAIJson(text));
  }

  async function generateOutfitsWithOpenAI(items, prefs, settings) {
    const prompt = buildOutfitPromptText(items, prefs);
    const data = await callOpenAIChat({
      model: settings.openaiModel || 'gpt-4o-mini',
      response_format: { type: 'json_object' },
      max_tokens: 900,
      messages: [{ role: 'user', content: prompt }]
    }, settings);
    const content = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    const parsed = parseAIJson(content);
    return Array.isArray(parsed.outfits) ? parsed.outfits : [];
  }

  async function generateOutfitsWithGemini(items, prefs, settings) {
    const prompt = buildOutfitPromptText(items, prefs);
    const data = await callGeminiAPI({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json' }
    }, settings);
    const text = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts && data.candidates[0].content.parts[0] && data.candidates[0].content.parts[0].text;
    const parsed = parseAIJson(text);
    return Array.isArray(parsed.outfits) ? parsed.outfits : [];
  }

  function formatImageApiError(rawMsg, fallback) {
    const msg = rawMsg || fallback;
    if (/billing|quota|limit|free tier|credit|payment|exceeded/i.test(msg)) {
      return msg + ' (Nota: la generació d\'imatges requereix tenir facturació activada a l\'API; costa ~0,03 € per imatge)';
    }
    return msg;
  }

  function buildCatalogExtractionPrompt(draft) {
    const colorsStr = (draft && draft.colors || []).join(', ') || '';
    const desc = [draft && draft.name, draft && draft.subCategory, colorsStr, draft && draft.material].filter(Boolean).join(', ');
    return [
      'Extract ONLY the main clothing garment from this photo' + (desc ? ' (' + desc + ')' : '') + '.',
      'Completely remove any person, model, face, hands, body, hanger, mirror, or room background.',
      'Render ONLY the isolated garment as a crisp flat-lay e-commerce product photograph centered on a uniform solid warm off-white alabaster background (#EFECE6), preserving the exact color, fabric texture, logos, and prints, with soft diffused studio lighting.'
    ].join(' ');
  }

  async function generateCatalogPhotoGemini(dataUrl, draft, settings) {
    const imgData = await urlToInlineBase64(dataUrl);
    return callGeminiInteractions([
      { type: 'image', mime_type: imgData.mimeType, data: imgData.data },
      { type: 'text', text: buildCatalogExtractionPrompt(draft) }
    ], settings, 'Error generant foto de catàleg amb Gemini.');
  }

  async function generateCatalogPhotoOpenAI(dataUrl, draft, settings) {
    const isLocalServer = MW.storage.getBackendMode() === 'local-files';
    const prompt = buildCatalogExtractionPrompt(draft);

    if (dataUrl && settings && settings.openaiKey) {
      const form = new FormData();
      form.append('model', 'gpt-image-1');
      form.append('prompt', prompt);
      const blob = await (await fetch(dataUrl)).blob();
      form.append('image[]', blob, 'garment.png');
      const res = await fetch('https://api.openai.com/v1/images/edits', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + settings.openaiKey },
        body: form
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(formatImageApiError(json.error && json.error.message, 'Error generant foto de catàleg amb OpenAI.'));
      }
      const first = json.data && json.data[0];
      if (first && first.b64_json) return 'data:image/png;base64,' + first.b64_json;
      if (first && first.url) return first.url;
      throw new Error('Resposta inesperada del generador d\'imatges.');
    }

    const payload = {
      model: 'gpt-image-1',
      prompt,
      size: '1024x1024'
    };

    const headers = { 'Content-Type': 'application/json' };
    let res;
    if (isLocalServer) {
      if (settings.openaiKey) headers['X-Api-Key'] = settings.openaiKey;
      res = await fetch('/api/ai/openai-image', { method: 'POST', headers, body: JSON.stringify(payload) });
    } else {
      if (!settings.openaiKey) throw new Error('Falta la clau OpenAI API.');
      headers['Authorization'] = 'Bearer ' + settings.openaiKey;
      res = await fetch('https://api.openai.com/v1/images/generations', { method: 'POST', headers, body: JSON.stringify(payload) });
    }
    const json = await res.json();
    if (!res.ok) throw new Error(formatImageApiError(json.error && json.error.message, 'Error generant foto de catàleg amb OpenAI.'));
    const first = json.data && json.data[0];
    if (first && first.b64_json) {
      return 'data:image/png;base64,' + first.b64_json;
    }
    if (first && first.url) return first.url;
    throw new Error('Resposta inesperada del generador d\'imatges.');
  }

  const SCENE_PROMPTS = {
    studio: 'Fons llis uniforme d\'estudi càlid (#EFECE6) amb il·luminació suau de catàleg.',
    street: 'Carrer urbà europeu lluminós de dia (estil street-style editorial), llum natural realista i fons lleugerament desenfocat.',
    cafe: 'Interior modern i càlid d\'una cafeteria o loft de disseny, llum natural de finestra, ambient lifestyle realista.',
    night: 'Ambient elegant de vespre/nit a la ciutat amb llums càlides suaus de fons (estil sopar o sortir), il·luminació realista.',
    mirror: 'Foto natural realista de cos sencer davant d\'un mirall d\'habitació moderna i ordenada, llum suau natural.'
  };

  function buildChatGPTTryOnPrompt(placedItems, hasUserPhoto, options = {}) {
    const listText = (placedItems || []).map((it, idx) => {
      const cols = (it.colors || []).join(', ');
      const parts = [MW.CATEGORY_MAP[it.category] || it.category];
      if (cols) parts.push('color ' + cols);
      if (it.material) parts.push(it.material);
      if (MW.FIT_CATEGORIES.includes(it.category)) {
        const fitVal = it.fit || 'normal';
        let fitText = 'tall NORMAL / REGULAR FIT (caiguda clàssica estàndard, ni cenyit ni ample)';
        if (fitVal === 'slim') {
          fitText = 'tall SLIM FIT (ajustat al cos, silueta cenyida i entallada)';
        } else if (fitVal === 'oversize') {
          fitText = it.category === 'bottom'
            ? 'tall OVERSIZE / BAGGY (camals amples i caiguda folgada)'
            : 'tall OVERSIZE (ample, folgat, espatlles caigudes i volum generós)';
        }
        let cropText = 'llargada normal (NO cropped)';
        if (it.cropped) {
          if (it.category === 'bottom') cropText = 'LLARGADA CROPPED (curt per sobre del turmell)';
          else if (it.category === 'dress') cropText = 'LLARGADA CROPPED / CURT';
          else cropText = 'LLARGADA CROPPED (tall curt per la cintura, acabant a l\'alçada de la cintura/melic, sense baixar pels malucs)';
        }
        parts.push(fitText, cropText);
      }
      return `- Peça ${idx + 1}: ${it.name} (${parts.join(', ')})`;
    }).join('\n');

    const sceneKey = (options && options.scene) || 'studio';
    const sceneLine = SCENE_PROMPTS[sceneKey] || SCENE_PROMPTS.studio;
    const extraNotes = (options && options.stylingNotes) ? String(options.stylingNotes).trim() : '';

    return [
      hasUserPhoto
        ? 'Adjunto la meva foto de cos sencer (Imatge 1: el meu maniquí personal) i les fotos de les peces de roba del meu armari:'
        : 'Adjunto la imatge base del maniquí (Imatge 1) i les fotos de les peces de roba del meu armari:',
      listText || '- Peces adjuntes',
      '',
      'REGLA CRÍTICA: Si alguna foto de les peces de roba mostra una altra persona/model, cara, mans o fons d\'habitació, IGNORA COMPLETAMENT aquella altra persona i postura, i extreu NOMÉS la peça de roba.',
      'Genera una imatge fotorrealista de cos sencer on la persona REAL de la Imatge 1 porti posades EXACTAMENT aquestes peces de roba combinades juntes, adaptades de manera natural a la seva anatomia, espatlles, braços relaxats i postura.',
      'Respecta fidelment el tall (slim fit / normal / oversize) i la llargada (cropped o llargada normal) indicats per a cada peça.',
      'Mantingues fidels al 100% la cara real, els cabells, les arracades, la barbeta i les proporcions del cos de la Imatge 1, amb plecs de tela naturals i ombres coherents.',
      'Escenari i il·luminació: ' + sceneLine,
      extraNotes ? ('Detall d\'estil desitjat: ' + extraNotes) : ''
    ].filter(Boolean).join('\n');
  }

  async function urlToInlineBase64(src) {
    let dataUrl = src;
    if (!src.startsWith('data:')) {
      const res = await fetch(src);
      const blob = await res.blob();
      dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Error convertint imatge a base64.'));
        reader.readAsDataURL(blob);
      });
    }
    const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('No s\'ha pogut carregar la imatge per a Gemini.'));
      im.src = dataUrl;
    });
    const natW = img.naturalWidth || img.width || 512;
    const natH = img.naturalHeight || img.height || 512;
    const maxDim = 1024;
    if (m && m[1] !== 'image/svg+xml' && natW <= maxDim && natH <= maxDim && m[2].length < 1800000) {
      return { mimeType: m[1], data: m[2] };
    }
    const ratio = Math.min(1, maxDim / Math.max(natW, natH));
    const w = Math.max(1, Math.round(natW * ratio));
    const h = Math.max(1, Math.round(natH * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);

    let hasAlpha = false;
    try {
      const sample = ctx.getImageData(0, 0, w, h).data;
      const step = Math.max(4, Math.floor(sample.length / 4000) * 4);
      for (let i = 3; i < sample.length; i += step) {
        if (sample[i] < 245) { hasAlpha = true; break; }
      }
    } catch {}

    const outMime = hasAlpha ? 'image/png' : 'image/jpeg';
    const outUrl = hasAlpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.9);
    const pm = outUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
    return { mimeType: outMime, data: pm[2] };
  }

  function extractInteractionImageDataUrl(json) {
    if (!json || typeof json !== 'object') return '';
    if (json.output_image && json.output_image.data) {
      const mime = json.output_image.mime_type || 'image/png';
      return 'data:' + mime + ';base64,' + json.output_image.data;
    }
    const scanBlocks = (blocks) => {
      if (!Array.isArray(blocks)) return '';
      for (const b of blocks) {
        if (!b || typeof b !== 'object') continue;
        if (b.type === 'image' && b.data) {
          return 'data:' + (b.mime_type || 'image/png') + ';base64,' + b.data;
        }
        if (b.imageContent && b.imageContent.data) {
          return 'data:' + (b.imageContent.mimeType || 'image/png') + ';base64,' + b.imageContent.data;
        }
        if (b.inlineData && b.inlineData.data) {
          return 'data:' + (b.inlineData.mimeType || 'image/png') + ';base64,' + b.inlineData.data;
        }
      }
      return '';
    };
    const fromOutputs = scanBlocks(json.outputs);
    if (fromOutputs) return fromOutputs;
    if (Array.isArray(json.steps)) {
      for (const st of json.steps) {
        const c = (st && st.modelOutputStep && st.modelOutputStep.content) || (st && st.content);
        const found = scanBlocks(c);
        if (found) return found;
      }
    }
    if (Array.isArray(json.candidates)) {
      for (const cand of json.candidates) {
        const parts = cand && cand.content && cand.content.parts;
        const found = scanBlocks(parts);
        if (found) return found;
      }
    }
    return '';
  }

  async function callGeminiInteractions(input, settings, fallbackErr) {
    const isLocalServer = MW.storage.getBackendMode() === 'local-files';
    if (!isLocalServer && (!settings || !settings.geminiKey)) {
      throw new Error('Cal configurar la Gemini API Key a Configuració.');
    }

    const modelsToTry = ['gemini-nano-banana-2.1', 'gemini-3.1-flash-image'];
    let lastErr = null;

    for (let i = 0; i < modelsToTry.length; i++) {
      const model = modelsToTry[i];
      const payload = { model, input };
      let res;
      if (isLocalServer) {
        const headers = { 'Content-Type': 'application/json' };
        if (settings && settings.geminiKey) headers['X-Api-Key'] = settings.geminiKey;
        res = await fetch('/api/ai/gemini-image', {
          method: 'POST',
          headers,
          body: JSON.stringify(payload)
        });
      } else {
        res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': settings.geminiKey
          },
          body: JSON.stringify(payload)
        });
      }

      const rawText = await res.text();
      let json = null;
      try { json = JSON.parse(rawText); } catch {}

      if (res.ok) {
        const imgOut = extractInteractionImageDataUrl(json);
        if (!imgOut) throw new Error('Gemini no ha retornat cap imatge en aquesta resposta.');
        return imgOut;
      }

      const msg = (json && json.error && json.error.message) || rawText || fallbackErr;
      lastErr = new Error(formatImageApiError(msg, fallbackErr));
      if (res.status === 404 && i < modelsToTry.length - 1) {
        continue;
      }
      throw lastErr;
    }
    throw lastErr || new Error(fallbackErr);
  }

  async function generateTryOnGemini(mannequinSrc, placedItems, settings, options = {}) {
    const input = [];
    const manImg = await urlToInlineBase64(mannequinSrc);
    input.push({ type: 'image', mime_type: manImg.mimeType, data: manImg.data });

    for (const item of (placedItems || [])) {
      if (!item || !item.imageUrl) continue;
      const gImg = await urlToInlineBase64(item.imageUrl);
      input.push({ type: 'image', mime_type: gImg.mimeType, data: gImg.data });
    }

    input.push({ type: 'text', text: buildChatGPTTryOnPrompt(placedItems, true, options) });
    return callGeminiInteractions(input, settings, 'Error generant el Try-On amb Gemini.');
  }

  async function generateTryOnOpenAI(mannequinSrc, placedItems, settings, options = {}) {
    if (!settings.openaiKey) {
      throw new Error('Per generar el Try-On directe dins la web cal la teva OpenAI API Key a Configuració (o fes servir Mode ChatGPT Plus a 0 €!).');
    }
    const form = new FormData();
    form.append('model', 'gpt-image-1');
    form.append('prompt', buildChatGPTTryOnPrompt(placedItems, true, options));

    const manBlob = await (await fetch(mannequinSrc)).blob();
    form.append('image[]', manBlob, 'mannequin.png');

    for (let i = 0; i < placedItems.length; i++) {
      const item = placedItems[i];
      if (!item || !item.imageUrl) continue;
      const b = await (await fetch(item.imageUrl)).blob();
      form.append('image[]', b, `garment_${i + 1}.png`);
    }

    const res = await fetch('https://api.openai.com/v1/images/edits', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + settings.openaiKey
      },
      body: form
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(formatImageApiError(json.error && json.error.message, 'Error generant el Try-On amb OpenAI.'));
    }
    const first = json.data && json.data[0];
    if (first && first.b64_json) {
      return 'data:image/png;base64,' + first.b64_json;
    }
    if (first && first.url) return first.url;
    throw new Error('Resposta inesperada del generador Try-On.');
  }

  async function analyzeLocally(dataUrl, fileName) {
    const colors = dataUrl ? await MW.imageStudio.extractDominantColors(dataUrl, 2) : ['Negre'];
    const baseName = (fileName || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    let category = 'top';
    let subCategory = '';
    const low = baseName.toLowerCase();
    if (/(texan|pantal|jean|faldilla|short)/.test(low)) { category = 'bottom'; subCategory = 'Pantaló'; }
    else if (/(abric|jaqueta|cazadora|coat|jacket|blazer)/.test(low)) { category = 'outerwear'; subCategory = 'Jaqueta'; }
    else if (/(vamba|sabata|bota|sneaker|shoe|boot)/.test(low)) { category = 'shoes'; subCategory = 'Calçat'; }
    else if (/(camiseta|samarreta|tshirt|t-shirt|tee|polo)/.test(low)) { category = 'tshirt'; subCategory = 'Camiseta'; }
    else if (/(vestit|dress|conjunt|xandall|tracksuit)/.test(low)) { category = 'dress'; subCategory = 'Conjunt'; }
    else if (/(bossa|gorra|cintur|bufanda|bag|hat)/.test(low)) { category = 'accessory'; subCategory = 'Accessori'; }
    else if (/(jersei|dessuadora|camisa|shirt|hoodie)/.test(low)) { category = 'top'; subCategory = 'Part de dalt'; }

    const catLabel = subCategory || (MW.CATEGORY_MAP[category] || 'Peça');
    const isGenericFile = !baseName || baseName.length <= 2 || /^\d+$/.test(baseName) ||
      /^(img|dsc|pxl|photo|image|descarga|download|whatsapp|screenshot|captura|unnamed|untitled|media|foto|file|temp|snap|picture|p\d)\b/i.test(baseName);
    const cleanName = !isGenericFile
      ? baseName.charAt(0).toUpperCase() + baseName.slice(1)
      : catLabel + ' ' + colors[0].toLowerCase();

    let fit = 'normal';
    if (/(oversiz|baggy|ample|loose)/.test(low)) fit = 'oversize';
    else if (/(slim|skinny|fitted)/.test(low)) fit = 'slim';
    const cropped = /(crop|cropped)/.test(low);

    return normalizeGarmentDraft({
      name: cleanName,
      category,
      subCategory,
      fit,
      cropped,
      colors,
      seasons: ['primavera', 'tardor'],
      styles: ['casual'],
      occasions: ['dia-a-dia'],
      warmth: category === 'outerwear' ? 4 : 3,
      notes: 'Colors detectats automàticament en local.'
    });
  }

  async function testConnection(provider, settings) {
    if (provider === 'openai') {
      const res = await callOpenAIChat({
        model: settings.openaiModel || 'gpt-4o-mini',
        max_tokens: 10,
        messages: [{ role: 'user', content: 'Respon només OK' }]
      }, settings);
      return !!(res && res.choices);
    }
    if (provider === 'gemini') {
      const res = await callGeminiAPI({
        contents: [{ parts: [{ text: 'Respon només OK' }] }]
      }, settings);
      return !!(res && res.candidates);
    }
    return false;
  }

  MW.aiService = {
    parseAIJson,
    normalizeGarmentDraft,
    buildChatGPTGarmentPrompt,
    buildChatGPTStudioPhotoPrompt,
    buildChatGPTTryOnPrompt,
    buildChatGPTOutfitPrompt,
    analyzeWithOpenAI,
    analyzeWithGemini,
    generateOutfitsWithOpenAI,
    generateOutfitsWithGemini,
    generateCatalogPhotoOpenAI,
    generateCatalogPhotoGemini,
    generateTryOnOpenAI,
    generateTryOnGemini,
    analyzeLocally,
    testConnection
  };
})(window.MW = window.MW || {});
