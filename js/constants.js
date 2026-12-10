(function (MW) {
  'use strict';

  MW.CATEGORIES = [
    { id: 'tshirt', label: 'Camisetes', short: 'Camiseta' },
    { id: 'top', label: 'Parts de dalt', short: 'Dalt' },
    { id: 'bottom', label: 'Parts de baix', short: 'Baix' },
    { id: 'outerwear', label: 'Abrics i jaquetes', short: 'Abric' },
    { id: 'shoes', label: 'Calçat', short: 'Calçat' },
    { id: 'dress', label: 'Conjunts', short: 'Conjunt' },
    { id: 'accessory', label: 'Accessoris', short: 'Accessori' }
  ];

  MW.CATEGORY_MAP = Object.fromEntries(MW.CATEGORIES.map(c => [c.id, c.label]));

  MW.FITS = [
    { id: 'slim', label: 'Slim fit' },
    { id: 'normal', label: 'Normal' },
    { id: 'oversize', label: 'Oversize' }
  ];

  MW.FIT_MAP = Object.fromEntries(MW.FITS.map(f => [f.id, f.label]));
  MW.FIT_CATEGORIES = ['tshirt', 'top', 'bottom', 'outerwear', 'dress'];

  MW.SEASONS = [
    { id: 'primavera', label: 'Primavera' },
    { id: 'estiu', label: 'Estiu' },
    { id: 'tardor', label: 'Tardor' },
    { id: 'hivern', label: 'Hivern' }
  ];

  MW.STYLES = [
    { id: 'casual', label: 'Casual' },
    { id: 'streetwear', label: 'Streetwear' },
    { id: 'elegant', label: 'Elegant' },
    { id: 'minimal', label: 'Minimal' },
    { id: 'comfy', label: 'Comfy' },
    { id: 'esportiu', label: 'Esportiu' }
  ];

  MW.OCCASIONS = [
    { id: 'dia-a-dia', label: 'Dia a dia' },
    { id: 'feina-uni', label: 'Feina / Uni' },
    { id: 'sopar-sortir', label: 'Sopar / Sortir' },
    { id: 'esport', label: 'Esport' },
    { id: 'formal', label: 'Formal' },
    { id: 'cita', label: 'Cita' }
  ];

  MW.WEATHER_OPTIONS = [
    { id: 'fred', label: 'Fred (<12°C)', minWarmth: 4, maxWarmth: 5, seasons: ['hivern', 'tardor'] },
    { id: 'fresc', label: 'Fresc (12–18°C)', minWarmth: 3, maxWarmth: 4, seasons: ['tardor', 'primavera'] },
    { id: 'suau', label: 'Suau (18–24°C)', minWarmth: 2, maxWarmth: 3, seasons: ['primavera', 'tardor', 'estiu'] },
    { id: 'calor', label: 'Calor (>24°C)', minWarmth: 1, maxWarmth: 2, seasons: ['estiu'] },
    { id: 'pluja', label: 'Pluja', minWarmth: 3, maxWarmth: 5, seasons: ['tardor', 'hivern', 'primavera'] }
  ];

  MW.WARMTH_LABELS = {
    1: '1 (Molt lleuger / Estiu)',
    2: '2 (Fresc)',
    3: '3 (Entretems)',
    4: '4 (Calentet)',
    5: '5 (Molt d\'abric / Hivern)'
  };

  MW.COLOR_PALETTE = [
    { name: 'Negre', hex: '#1E1E1E', rgb: [30, 30, 30], family: 'neutral' },
    { name: 'Blanc', hex: '#F6F5F0', rgb: [246, 245, 240], family: 'neutral' },
    { name: 'Gris', hex: '#8A8D91', rgb: [138, 141, 145], family: 'neutral' },
    { name: 'Beix', hex: '#D8C7AE', rgb: [216, 199, 174], family: 'earth' },
    { name: 'Marró', hex: '#7A5236', rgb: [122, 82, 54], family: 'earth' },
    { name: 'Blau marí', hex: '#23354D', rgb: [35, 53, 77], family: 'cool' },
    { name: 'Blau texà', hex: '#4B729E', rgb: [75, 114, 158], family: 'cool' },
    { name: 'Blau cel', hex: '#8FB5D9', rgb: [143, 181, 217], family: 'cool' },
    { name: 'Verd oliva', hex: '#5D6B4B', rgb: [93, 107, 75], family: 'earth' },
    { name: 'Verd fosc', hex: '#284A39', rgb: [40, 74, 57], family: 'cool' },
    { name: 'Vermell', hex: '#B43A3A', rgb: [180, 58, 58], family: 'warm' },
    { name: 'Bordeus', hex: '#6B2430', rgb: [107, 36, 48], family: 'warm' },
    { name: 'Rosa', hex: '#DF9AA8', rgb: [223, 154, 168], family: 'warm' },
    { name: 'Terracota', hex: '#B96444', rgb: [185, 100, 68], family: 'earth' },
    { name: 'Groc / Mostassa', hex: '#D4A843', rgb: [212, 168, 67], family: 'warm' },
    { name: 'Lila', hex: '#77598B', rgb: [119, 89, 139], family: 'cool' }
  ];

  MW.AI_MODE_LABELS = {
    'chatgpt-plus': 'Mode ChatGPT Plus',
    'openai': 'OpenAI API',
    'gemini': 'Gemini API',
    'local': 'Mode Local'
  };

  MW.uid = function (prefix) {
    const rnd = Math.random().toString(36).slice(2, 8);
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + rnd;
  };
})(window.MW = window.MW || {});
