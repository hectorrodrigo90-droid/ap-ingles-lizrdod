# Liz & Rod Learning System

PWA privada de inglés conversacional. Tutor con Gemini, fonética adaptada
a hispanohablantes, pronunciación con Web Speech API, repetición espaciada
estilo Anki, ejercicios y roleplay dinámicos.

## Estructura

```
liz-rod-english/
├── server/          → backend Express (el único que toca Gemini)
│   ├── server.js
│   ├── package.json
│   └── .env.example
└── public/           → el PWA (lo que ve el navegador)
    ├── index.html
    ├── manifest.json
    ├── sw.js
    ├── css/styles.css
    ├── js/{app,db,srs,speech,ai}.js
    └── icons/
```

## Correrlo local

```bash
cd server
npm install
cp .env.example .env        # y pega tu GEMINI_API_KEY + elige un APP_PIN
npm start
```

Abre `http://localhost:3000`. Te va a pedir el PIN que pusiste en `.env`
antes de dejarte entrar (ver sección "Quién puede entrar" más abajo).

## Desplegarlo (mismo patrón que FarmaStock: Railway)

1. Sube la carpeta `server/` (que ya sirve `public/`) a un repo o directo a Railway.
2. En Railway: New Project → Deploy from repo (o `railway up` desde la carpeta `server/`).
3. En las variables de entorno del servicio, agrega:
   - `GEMINI_API_KEY` → tu key de https://aistudio.google.com/app/apikey
   - `GEMINI_MODEL` → `gemini-2.5-flash` (o el que prefieras)
   - `APP_PIN` → el PIN que van a usar Lizabeth y tú para entrar
4. Railway detecta `npm start` solo. Listo, ya queda público con su propia URL
   (o le conectas tu dominio, igual que con rezaelrosario.com).
5. Para que Lizabeth lo instale como app: abre la URL en Chrome (Android) o
   Safari (iPhone) y usa "Agregar a pantalla de inicio".

## Por qué hay un backend y no se llama a Gemini directo desde el navegador

Si la API key estuviera en el código del PWA, cualquiera que abra el
inspector del navegador la vería y la podría usar a tu costo. El backend
es el único que la conoce; el navegador solo le habla a tu propio servidor.

## Quién puede entrar

La app pide un PIN (definido en `APP_PIN` en el `.env`) antes de mostrar
nada. El navegador guarda un token derivado del PIN en `localStorage` para
no pedirlo cada vez. Esto es un candado de privacidad básico — suficiente
para que no entre cualquiera que adivine la URL — pero no es seguridad de
nivel bancario: alguien con acceso técnico al teléfono podría ver el token
guardado. Si algún día quieren algo más fuerte, lo siguiente sería sesiones
reales con expiración.

Si cambias el `APP_PIN` en el servidor, los tokens viejos dejan de servir
y la app regresa solita a la pantalla de PIN la próxima vez que alguien
intente hablar con el tutor.

## La conversación ya no se pierde al recargar

El chat y las tarjetas de vocabulario se guardan en IndexedDB (`transcript`
y `modelHistory` en `db.js`/`app.js`). Si cierras la app y la vuelves a
abrir, sigue donde la dejaste. Los ejercicios y el roleplay, en cambio, son
actividades puntuales de la sesión y no se reconstruyen al recargar — son
los "próximos pasos" más obvios si quieren que también persistan.

## Resiliencia: cadena de modelos de respaldo

Si `GEMINI_MODEL` falla (caído, deprecado, sobrecargado), el servidor prueba
automáticamente con otros modelos antes de rendirse (`FALLBACK_MODELS` en
`server.js`) — mismo patrón que ya usas en Leonor con el fallback entre
versiones de Gemini. Cada modelo se reintenta una vez antes de pasar al
siguiente.

## Loop humano real: adjuntar fotos

El ícono junto al micrófono abre la cámara/galería. La imagen se redimensiona
en el navegador (máx. 1024px, JPEG) antes de mandarse, para no gastar de más.
El tutor la "ve" de verdad (Gemini es multimodal) y puede comentarla, corregir
cómo la describirías en inglés, o armar un mini-ejercicio a partir de ella.
Las imágenes no se guardan en IndexedDB (pesarían mucho con el tiempo); si
recargas la página, el texto de esa conversación queda pero la miniatura no.

## Cómo funciona la fonética

Cuando el tutor (Gemini) introduce una palabra nueva, su respuesta incluye
un bloque oculto `<VOCAB>{...}</VOCAB>` con la palabra, el IPA, la fonética
simplificada en español y una explicación corta. El frontend lo detecta,
lo separa del texto de la conversación, y lo muestra como una tarjeta —
además la guarda en IndexedDB para repasos futuros (`js/ai.js` función
`extractVocab`, `js/app.js` función `renderVocabCard`).

## Cómo funciona la pronunciación

`js/speech.js` usa la Web Speech API nativa del navegador (gratis, sin
backend) para:
- decir las palabras en voz alta (síntesis)
- escuchar al usuario (reconocimiento)
- comparar lo dicho contra la palabra objetivo con distancia de Levenshtein

Esto no es análisis fonético profesional a nivel de fonema individual.
Si más adelante quieres ese nivel de precisión, el siguiente paso natural
es grabar el audio y mandarlo al backend para que Gemini lo analice
directamente — pero para perder el miedo a hablar, esto ya funciona bien
y no cuesta nada extra.

## Repetición espaciada

`js/srs.js` implementa una versión simplificada de SM-2 (el algoritmo de
Anki). Cada palabra enseñada se guarda como tarjeta con su propio
intervalo; el botón "Repasar" en la app solo trae las que ya vencieron.

## Personalizar el mensaje de bienvenida

Está en `public/js/app.js`, primera línea con contenido:
```js
const WELCOME_MESSAGE = "Hecho con cariño, solo para ti.";
```
Cámbialo por lo que quieras que Lizabeth vea la primera vez que abra la app.

## Qué falta / próximos pasos sugeridos

- Iconos: hay un set placeholder generado (monograma "L·R" en navy/oro).
  Si quieres algo más personal, se reemplazan en `public/icons/`.
- Los ejercicios y el roleplay no persisten entre sesiones (el chat y el
  vocabulario sí). Si quieren que también sigan ahí al recargar, es una
  extensión directa del mismo patrón de `transcript` que ya existe.
- El PIN es un candado de privacidad básico, no seguridad fuerte (ver
  sección "Quién puede entrar"). Suficiente para el uso que le van a dar.
- Si Gemini cambia de modelo o lo retiran, solo hay que actualizar
  `GEMINI_MODEL` en las variables de entorno — no hace falta tocar código.
