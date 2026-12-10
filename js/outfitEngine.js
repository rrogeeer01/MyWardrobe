(function (MW) {
  'use strict';

  const COLOR_FAMILY = Object.fromEntries(MW.COLOR_PALETTE.map(c => [c.name, c.family]));

  function getColorHarmonyScore(colorsA, colorsB) {
    const a = colorsA && colorsA.length ? colorsA : ['Negre'];
    const b = colorsB && colorsB.length ? colorsB : ['Negre'];

    let best = 0;
    for (const ca of a) {
      for (const cb of b) {
        const fa = COLOR_FAMILY[ca] || 'neutral';
        const fb = COLOR_FAMILY[cb] || 'neutral';
        if (ca === cb) best = Math.max(best, 8); // Tonal / monochrome
        else if (fa === 'neutral' || fb === 'neutral') best = Math.max(best, 10); // Neutrals match everything
        else if (fa === 'earth' && (fb === 'earth' || fb === 'cool')) best = Math.max(best, 8);
        else if (fb === 'earth' && fa === 'cool') best = Math.max(best, 8);
        else if (fa === fb) best = Math.max(best, 6);
        else if ((fa === 'warm' && fb === 'cool') || (fa === 'cool' && fb === 'warm')) best = Math.max(best, 4);
      }
    }
    return best;
  }

  function scoreItem(item, prefs, weatherSpec) {
    let score = 10;
    if (prefs.occasion && Array.isArray(item.occasions) && item.occasions.includes(prefs.occasion)) {
      score += 14;
    }
    if (prefs.style && prefs.style !== 'sorpren-me' && Array.isArray(item.styles) && item.styles.includes(prefs.style)) {
      score += 12;
    }
    if (weatherSpec) {
      const w = Number(item.warmth) || 3;
      if (w >= weatherSpec.minWarmth && w <= weatherSpec.maxWarmth) {
        score += 14;
      } else {
        score -= Math.abs(w - (weatherSpec.minWarmth + weatherSpec.maxWarmth) / 2) * 5;
      }
      if (Array.isArray(item.seasons) && item.seasons.some(s => weatherSpec.seasons.includes(s))) {
        score += 6;
      }
    }
    if (item.favorite) score += 3;
    // Slight variety jitter so repeated runs offer fresh combos
    score += Math.random() * 4;
    return score;
  }

  function pickBestPartner(candidates, anchorItems, prefs, weatherSpec, usedIds) {
    let best = null;
    let bestScore = -Infinity;
    for (const item of candidates) {
      if (usedIds.has(item.id)) continue;
      let s = scoreItem(item, prefs, weatherSpec);
      for (const anchor of anchorItems) {
        s += getColorHarmonyScore(anchor.colors, item.colors);
      }
      if (s > bestScore) {
        bestScore = s;
        best = item;
      }
    }
    return best;
  }

  function generateLocalOutfits(items, prefs) {
    if (!items || items.length === 0) return [];

    const weatherSpec = MW.WEATHER_OPTIONS.find(w => w.id === prefs.weather) || MW.WEATHER_OPTIONS[2];
    const hero = prefs.heroItemId ? items.find(i => i.id === prefs.heroItemId) : null;

    const byCat = {
      top: items.filter(i => i.category === 'top' || i.category === 'tshirt'),
      bottom: items.filter(i => i.category === 'bottom'),
      outerwear: items.filter(i => i.category === 'outerwear'),
      shoes: items.filter(i => i.category === 'shoes'),
      dress: items.filter(i => i.category === 'dress'),
      accessory: items.filter(i => i.category === 'accessory')
    };

    const outfits = [];
    const globalUsedSignatures = new Set();

    for (let attempt = 0; attempt < 6 && outfits.length < 3; attempt++) {
      const chosen = [];
      const usedInRun = new Set();
      // Gently discourage repeating the exact same non-hero primary items across suggestions
      const softBan = new Set();
      if (attempt > 0) {
        outfits.forEach(o => {
          o.itemIds.forEach(id => {
            if (!hero || id !== hero.id) softBan.add(id);
          });
        });
      }

      const poolFor = (cat) => {
        const all = byCat[cat] || [];
        const fresh = all.filter(i => !softBan.has(i.id));
        return fresh.length > 0 ? fresh : all;
      };

      if (hero) {
        chosen.push(hero);
        usedInRun.add(hero.id);
      }

      const hasDress = chosen.some(i => i.category === 'dress');
      const useDress = hasDress || (!hero && byCat.dress.length > 0 && attempt === 2 && byCat.top.length > 0);

      if (useDress && !hasDress) {
        const dress = pickBestPartner(poolFor('dress'), chosen, prefs, weatherSpec, usedInRun);
        if (dress) { chosen.push(dress); usedInRun.add(dress.id); }
      } else if (!hasDress) {
        if (!chosen.some(i => i.category === 'top' || i.category === 'tshirt')) {
          const top = pickBestPartner(poolFor('top'), chosen, prefs, weatherSpec, usedInRun);
          if (top) { chosen.push(top); usedInRun.add(top.id); }
        }
        if (!chosen.some(i => i.category === 'bottom')) {
          const bottom = pickBestPartner(poolFor('bottom'), chosen, prefs, weatherSpec, usedInRun);
          if (bottom) { chosen.push(bottom); usedInRun.add(bottom.id); }
        }
      }

      if (!chosen.some(i => i.category === 'shoes')) {
        const shoes = pickBestPartner(poolFor('shoes'), chosen, prefs, weatherSpec, usedInRun);
        if (shoes) { chosen.push(shoes); usedInRun.add(shoes.id); }
      }

      const needsLayer = ['fred', 'fresc', 'pluja'].includes(prefs.weather);
      if (!chosen.some(i => i.category === 'outerwear') && (needsLayer || (hero && hero.category === 'outerwear'))) {
        const outer = pickBestPartner(poolFor('outerwear'), chosen, prefs, weatherSpec, usedInRun);
        if (outer) { chosen.push(outer); usedInRun.add(outer.id); }
      }

      if (!chosen.some(i => i.category === 'accessory') && byCat.accessory.length > 0) {
        const acc = pickBestPartner(poolFor('accessory'), chosen, prefs, weatherSpec, usedInRun);
        if (acc) { chosen.push(acc); usedInRun.add(acc.id); }
      }

      if (chosen.length === 0) continue;

      const signature = chosen.map(i => i.id).sort().join('|');
      if (globalUsedSignatures.has(signature)) continue;
      globalUsedSignatures.add(signature);

      const occasionLabel = (MW.OCCASIONS.find(o => o.id === prefs.occasion) || { label: 'Dia a dia' }).label;
      const styleLabel = (MW.STYLES.find(s => s.id === prefs.style) || { label: 'Versàtil' }).label;
      const paletteSet = Array.from(new Set(chosen.flatMap(i => i.colors || []))).slice(0, 3);

      const titles = [
        `Look ${styleLabel} per a ${occasionLabel}`,
        `Combinació ${paletteSet.join(' i ') || 'equilibrada'}`,
        `Proposta ${weatherSpec.label.split(' ')[0].toLowerCase()} amb caràcter`
      ];

      const tipByWeather = {
        fred: 'Aprofita les capes perquè puguis treure\'t l\'abric còmodament en interiors.',
        fresc: 'Una peça exterior lleugera et permetrà adaptar-te als canvis de temperatura.',
        suau: 'Deixa el protagonisme als teixits naturals i mantingues els accessoris senzills.',
        calor: 'Porta les peces folgades per guanyar frescor i comoditat durant tot el dia.',
        pluja: 'Prioritza el calçat resistent i una capa exterior que protegeixi de la humitat.'
      };

      outfits.push({
        title: titles[outfits.length % titles.length],
        vibe: `${styleLabel} · ${occasionLabel}`,
        itemIds: chosen.map(i => i.id),
        reasoning: `Equilibra una paleta de ${paletteSet.join(', ') || 'tons neutres'} adaptada a un clima ${weatherSpec.label.toLowerCase()} i un context de ${occasionLabel.toLowerCase()}.`,
        stylingTip: tipByWeather[prefs.weather] || 'Ajusta els accessoris segons el moment del dia.'
      });
    }

    return outfits;
  }

  MW.outfitEngine = {
    generateLocalOutfits
  };
})(window.MW = window.MW || {});
