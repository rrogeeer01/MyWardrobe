// Configuració de Supabase per a la sincronització al núvol de MyWardrobe
// 1. Crea un projecte gratuït a https://supabase.com
// 2. Obre Project Settings -> API (o Data API / API Keys)
// 3. Enganxa aquí la Project URL i la clau pública (anon / publishable key)
(function (MW) {
  'use strict';

  MW.SUPABASE_CONFIG = {
    url: '',
    anonKey: '',
    bucket: 'wardrobe-images'
  };
})(window.MW = window.MW || {});
