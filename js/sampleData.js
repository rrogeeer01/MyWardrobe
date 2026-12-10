(function (MW) {
  'use strict';

  function svgToDataUrl(svgBody) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 460" width="400" height="460">
      <rect width="400" height="460" fill="#EFECE6"/>
      <ellipse cx="200" cy="412" rx="108" ry="16" fill="rgba(22,22,21,0.10)"/>
      ${svgBody}
    </svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function getSampleItems() {
    const now = new Date().toISOString();
    return [
      {
        id: 'sample_tshirt_white',
        name: 'Samarreta bàsica blanca',
        category: 'tshirt',
        subCategory: 'Samarreta',
        brand: 'Uniqlo',
        material: 'Cotó orgànic',
        colors: ['Blanc'],
        seasons: ['primavera', 'estiu', 'tardor'],
        styles: ['minimal', 'casual'],
        occasions: ['dia-a-dia', 'feina-uni'],
        warmth: 1,
        favorite: true,
        wearCount: 6,
        notes: 'Fons d\'armari imprescindible, tall recte.',
        createdAt: now,
        imageUrl: svgToDataUrl(`
          <path d="M128 86 L164 72 Q200 94 236 72 L272 86 L328 148 L292 184 L264 156 L264 366 L136 366 L136 156 L108 184 L72 148 Z" fill="#FFFFFF" stroke="#D7D2C8" stroke-width="4" stroke-linejoin="round"/>
          <path d="M164 72 Q200 104 236 72" fill="none" stroke="#D7D2C8" stroke-width="4"/>
        `)
      },
      {
        id: 'sample_knit_olive',
        name: 'Jersei de punt verd oliva',
        category: 'top',
        subCategory: 'Jersei',
        brand: 'COS',
        material: 'Llana merina',
        colors: ['Verd oliva'],
        seasons: ['tardor', 'hivern', 'primavera'],
        styles: ['minimal', 'elegant', 'comfy'],
        occasions: ['feina-uni', 'sopar-sortir', 'dia-a-dia'],
        warmth: 4,
        favorite: true,
        wearCount: 4,
        notes: 'Punt fi ideal per portar sobre samarreta.',
        createdAt: now,
        imageUrl: svgToDataUrl(`
          <path d="M132 82 L166 68 Q200 90 234 68 L268 82 L336 226 L296 244 L264 158 L264 366 L136 366 L136 158 L104 244 L64 226 Z" fill="#5D6B4B" stroke="#465238" stroke-width="4" stroke-linejoin="round"/>
          <rect x="136" y="346" width="128" height="20" fill="#4D593E"/>
        `)
      },
      {
        id: 'sample_jeans_blue',
        name: 'Texans rectes blau clàssic',
        category: 'bottom',
        subCategory: 'Texans',
        brand: 'Levi\'s',
        material: 'Denim 100% cotó',
        colors: ['Blau texà'],
        seasons: ['primavera', 'tardor', 'hivern', 'estiu'],
        styles: ['casual', 'streetwear'],
        occasions: ['dia-a-dia', 'feina-uni', 'sopar-sortir'],
        warmth: 3,
        favorite: true,
        wearCount: 9,
        notes: 'Tall recte molt versàtil.',
        createdAt: now,
        imageUrl: svgToDataUrl(`
          <path d="M134 74 L266 74 L282 378 L216 378 L200 184 L184 378 L118 378 Z" fill="#4B729E" stroke="#365578" stroke-width="4" stroke-linejoin="round"/>
          <line x1="136" y1="98" x2="264" y2="98" stroke="#365578" stroke-width="3"/>
          <line x1="200" y1="74" x2="200" y2="146" stroke="#365578" stroke-width="3"/>
        `)
      },
      {
        id: 'sample_chino_beige',
        name: 'Pantaló xino beix càlid',
        category: 'bottom',
        subCategory: 'Pantaló xino',
        brand: 'Massimo Dutti',
        material: 'Sarga de cotó',
        colors: ['Beix'],
        seasons: ['primavera', 'estiu', 'tardor'],
        styles: ['elegant', 'minimal', 'casual'],
        occasions: ['feina-uni', 'sopar-sortir', 'cita', 'formal'],
        warmth: 2,
        favorite: false,
        wearCount: 3,
        notes: 'Molt fàcil de combinar amb blanc, oliva o negre.',
        createdAt: now,
        imageUrl: svgToDataUrl(`
          <path d="M138 74 L262 74 L274 376 L212 376 L200 182 L188 376 L126 376 Z" fill="#D8C7AE" stroke="#B6A387" stroke-width="4" stroke-linejoin="round"/>
          <line x1="140" y1="96" x2="260" y2="96" stroke="#B6A387" stroke-width="3"/>
        `)
      },
      {
        id: 'sample_jacket_black',
        name: 'Jaqueta bomber negra',
        category: 'outerwear',
        subCategory: 'Jaqueta',
        brand: 'Carhartt',
        material: 'Cotó encerat / Lona',
        colors: ['Negre'],
        seasons: ['tardor', 'hivern', 'primavera'],
        styles: ['streetwear', 'casual'],
        occasions: ['dia-a-dia', 'sopar-sortir', 'feina-uni'],
        warmth: 4,
        favorite: true,
        wearCount: 5,
        notes: 'Resistent al vent i a la pluja lleugera.',
        createdAt: now,
        imageUrl: svgToDataUrl(`
          <path d="M134 76 L166 64 L234 64 L266 76 L338 228 L296 248 L266 164 L266 356 L134 356 L134 164 L104 248 L62 228 Z" fill="#232322" stroke="#111110" stroke-width="4" stroke-linejoin="round"/>
          <line x1="200" y1="74" x2="200" y2="356" stroke="#444442" stroke-width="3"/>
          <rect x="134" y="336" width="132" height="20" fill="#181817"/>
        `)
      },
      {
        id: 'sample_sneakers_white',
        name: 'Vambes blanques minimalistes',
        category: 'shoes',
        subCategory: 'Vambes',
        brand: 'Veja',
        material: 'Pell llisa',
        colors: ['Blanc', 'Beix'],
        seasons: ['primavera', 'estiu', 'tardor', 'hivern'],
        styles: ['minimal', 'casual', 'streetwear'],
        occasions: ['dia-a-dia', 'feina-uni', 'sopar-sortir'],
        warmth: 2,
        favorite: true,
        wearCount: 11,
        notes: 'Queden bé tant amb texans com amb pantaló xino.',
        createdAt: now,
        imageUrl: svgToDataUrl(`
          <path d="M84 260 Q92 198 148 192 L192 228 Q250 242 316 266 Q336 274 334 302 L78 302 Q76 280 84 260 Z" fill="#FFFFFF" stroke="#D5D0C6" stroke-width="4" stroke-linejoin="round"/>
          <rect x="78" y="294" width="256" height="20" rx="6" fill="#E8E1D5" stroke="#D5D0C6" stroke-width="3"/>
        `)
      }
    ];
  }

  function getFallbackMannequinSvgUrl() {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 640" width="420" height="640">
      <rect width="420" height="640" fill="#EFECE6"/>
      <ellipse cx="210" cy="602" rx="92" ry="14" fill="rgba(22,22,21,0.10)"/>
      <!-- Head & Neck -->
      <ellipse cx="210" cy="76" rx="26" ry="32" fill="#DDD5C8" stroke="#C6BCAE" stroke-width="2.5"/>
      <path d="M196 105 L196 132 L224 132 L224 105 Z" fill="#DDD5C8"/>
      <!-- Torso & Arms -->
      <path d="M196 128 L142 146 Q128 152 126 172 L114 316 Q113 332 126 334 Q138 334 142 318 L156 202 L162 328 L258 328 L264 202 L278 318 Q282 334 294 334 Q307 332 306 316 L294 172 Q292 152 278 146 L224 128 Z" fill="#E3DCD0" stroke="#C6BCAE" stroke-width="2.5" stroke-linejoin="round"/>
      <!-- Legs -->
      <path d="M162 326 L154 548 Q154 560 168 560 L186 560 Q196 560 198 546 L208 378 L212 378 L222 546 Q224 560 234 560 L252 560 Q266 560 266 548 L258 326 Z" fill="#DDD5C8" stroke="#C6BCAE" stroke-width="2.5" stroke-linejoin="round"/>
      <!-- Feet -->
      <ellipse cx="176" cy="574" rx="22" ry="11" fill="#D4CBBD" stroke="#C6BCAE" stroke-width="2"/>
      <ellipse cx="244" cy="574" rx="22" ry="11" fill="#D4CBBD" stroke="#C6BCAE" stroke-width="2"/>
      <!-- Subtle center tailor seam -->
      <line x1="210" y1="138" x2="210" y2="326" stroke="#CEC5B7" stroke-width="1.5" stroke-dasharray="5 5"/>
    </svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function getDefaultMannequinUrl() {
    return 'assets/mannequin.png?v=2';
  }

  MW.sampleData = {
    getSampleItems,
    getDefaultMannequinUrl,
    getFallbackMannequinSvgUrl
  };
})(window.MW = window.MW || {});
