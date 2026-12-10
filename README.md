# MyWardrobe — El teu armari virtual amb IA

Aplicació web lleugera (zero dependències, sense Node.js ni Python) per fotografiar la teva roba, treure'n el fons en estil catàleg de botiga, catalogar cada peça amb IA i rebre combinacions d'outfits personalitzades (*"Què em poso avui?"*).

## Funcionalitats principals

- **Catalogació de roba**: Puja una o diverses fotos de cop, detecta colors automàticament o deixa que la IA ompli nom, categoria, temporada, estil, ocasió, teixit i nivell d'abric.
- **Estudi de fons (Catàleg)**:
  - **Retall ràpid local**: Eliminació de fons instantània directament al navegador amb suavitzat de vores, retall automàtic i emmarcat tipus catàleg.
  - **Retall IA avançat**: Segmentació neuronal al navegador per a fons complexos.
  - Fons seleccionables: pedra càlida, blanc pur o transparent.
- **Estilista IA ("Què em poso avui?")**: Proposa fins a 3 outfits complets segons ocasió, clima, estil i peça protagonista opcional.
- **Lookbook i seguiment d'ús**: Desa combinacions preferides i registra quan les portes per veure quines peces fas servir més.
- **Emmagatzematge híbrid**:
  - En local amb `obrir-mywardrobe.bat` / `server.ps1`: desa les dades a `data/wardrobe.json` i les fotos a `data/images/` (ignorat a Git).
  - En estàtic (GitHub Pages o `file://`): desa automàticament a `IndexedDB` del navegador i permet exportar/importar còpies `.json`.

## Com arrencar-ho en local (Windows, 1 clic)

No cal instal·lar Node.js, Python ni cap paquet:

1. Fes doble clic a **`obrir-mywardrobe.bat`** (o executa `.\server.ps1` amb PowerShell).
2. S'obrirà automàticament **`http://127.0.0.1:8765/`** al navegador.

## Modes d'IA (i com aprofitar ChatGPT Plus)

La subscripció de **ChatGPT Plus** (chatgpt.com) no inclou crèdits de l'API d'OpenAI, per això MyWardrobe inclou 4 modes configurables a la pestanya **Configuració**:

1. **Mode ChatGPT Plus (0 € extra · per defecte)**: Botons d'1 clic per copiar el prompt/armari, obrir ChatGPT amb les teves fotos i enganxar el JSON perquè la web renderitzi les fitxes o els outfits visuals.
2. **OpenAI API (`gpt-4o-mini` / `gpt-4o`)**: Catalogació i generació d'outfits 100% automàtica dins la web (i generador opcional de foto d'estudi amb `gpt-image-1`).
3. **Gemini API (`gemini-3.5-flash-lite`)**: Alternativa automàtica amb capa gratuïta via Google AI Studio.
4. **Mode Local intel·ligent**: Funciona sense internet ni API, amb detecció de colors i motor propi d'harmonia cromàtica i capes.

### Configuració opcional amb `.env`

Si vols usar OpenAI API o Gemini API sense introduir la clau al navegador:

```powershell
Copy-Item .env.example .env
```

Edita `.env` i posa-hi la teva `OPENAI_API_KEY` o `GEMINI_API_KEY`. El servidor local `server.ps1` farà de proxy segur i el fitxer `.env` no es pujarà mai a Git.

## Publicar a GitHub Pages

Com que el frontend és 100% HTML/CSS/JS estàtic i fa fallback automàtic a `IndexedDB`, pots activar **GitHub Pages** directament des de la branca `main` sense cap pas de compilació.

## Sincronització al núvol entre portàtils i mòbil (Supabase)

Perquè tota la roba, fotos, maniquí i outfits es guardin al núvol i apareguin igual en qualsevol portàtil o mòbil:

1. **Crea un projecte gratuït a [supabase.com](https://supabase.com)**.
2. Obre el **SQL Editor** del teu projecte a Supabase i executa el contingut complet de `supabase/schema.sql` (crea les taules `user_wardrobes` i `app_health`, les polítiques RLS per usuari i el bucket privat `wardrobe-images`).
3. Ves a **Project Settings → API** (o *Data API / API Keys*), copia la **Project URL** i la clau pública (**anon / publishable key**), enganxa-les a `js/supabaseConfig.js` i fes `git push` (o introdueix-les directament des de la web clicant **☁ Connectar núvol**).

### Evitar que Supabase es pausi (Keep-Alive automàtic)

El pla gratuït de Supabase pausa el projecte si passen 7 dies seguits sense activitat. Aquest repositori inclou `.github/workflows/keep-supabase-alive.yml`, una tasca gratuïta de **GitHub Actions** que s'executa cada **5 dies** i fa una consulta lleugera a `app_health` perquè el projecte no s'adormi mai.

- Si ja has posat la URL i la clau a `js/supabaseConfig.js`, el workflow les llegeix automàticament.
- Si prefereixes no posar-les al codi, pots afegir els secrets `SUPABASE_URL` i `SUPABASE_ANON_KEY` a **Settings → Secrets and variables → Actions** del teu repositori de GitHub.
