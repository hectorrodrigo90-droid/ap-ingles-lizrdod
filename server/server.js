// ============================================================
// LIZ & ROD LEARNING SYSTEM — servidor
// ------------------------------------------------------------
// Este servidor existe por una razón simple: la API key de
// Gemini NUNCA debe vivir en el navegador. Si la pusiéramos
// directo en el PWA (cliente), cualquiera que abra las
// herramientas de desarrollador la vería y podría usarla.
// Por eso el navegador le habla a ESTE servidor, y este
// servidor le habla a Gemini.
//
// Mismo patrón que ya usas en FarmaStock (Express en Railway).
// ============================================================

const express = require("express");
const path = require("path");
const crypto = require("crypto");
require("dotenv").config();

const app = express();
const PORT = process.env.PORT || 3000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
// Cadena de respaldo: si el modelo principal falla (caído, deprecado,
// sobrecargado), se intenta con el siguiente. Mismo patrón que ya usas
// en Leonor con el fallback entre versiones de Gemini.
const FALLBACK_MODELS = [...new Set([GEMINI_MODEL, "gemini-2.5-flash", "gemini-2.5-flash-lite"])];
const APP_PIN = process.env.APP_PIN || "";

if (!GEMINI_API_KEY) {
  console.warn(
    "⚠️  No hay GEMINI_API_KEY en las variables de entorno. " +
    "El tutor no podrá responder hasta que la configures."
  );
}
if (!APP_PIN) {
  console.warn(
    "⚠️  No hay APP_PIN configurado. La app quedará abierta para cualquiera " +
    "que tenga la URL (sin PIN de entrada)."
  );
}

app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "..", "public")));

// ------------------------------------------------------------
// Candado suave: no es seguridad bancaria, es privacidad básica
// para que la app se sienta "solo de ustedes dos" y no cualquiera
// que adivine la URL entre a usar tu cuota de Gemini.
// El token es un hash derivado del PIN; sin el PIN correcto no
// se puede generar, así que protege /api/tutor, /api/exercise
// y /api/roleplay sin necesitar sesiones ni base de datos de usuarios.
// ------------------------------------------------------------
function tokenForPin(pin) {
  return crypto.createHash("sha256").update(`${pin}::liz-rod-salt`).digest("hex");
}

app.post("/api/login", (req, res) => {
  const { pin = "" } = req.body || {};
  if (!APP_PIN) {
    // Sin PIN configurado, deja pasar (modo abierto, útil para pruebas locales).
    return res.json({ ok: true, token: tokenForPin("") });
  }
  if (pin === APP_PIN) {
    return res.json({ ok: true, token: tokenForPin(APP_PIN) });
  }
  return res.status(401).json({ ok: false, error: "PIN incorrecto." });
});

function requireToken(req, res, next) {
  if (!APP_PIN) return next(); // modo abierto si no configuraste PIN
  const expected = tokenForPin(APP_PIN);
  if (req.headers["x-app-token"] === expected) return next();
  return res.status(401).json({ error: "No autorizado. Inicia sesión de nuevo." });
}

// ------------------------------------------------------------
// Protección mínima: limita cuántas llamadas puede hacer cada
// IP por minuto. No es nivel bancario, pero evita que alguien
// (o un bug en el front) te vacíe la cuota de Gemini en segundos.
// ------------------------------------------------------------
const requestLog = new Map(); // ip -> [timestamps]
const RATE_LIMIT = 30; // peticiones
const RATE_WINDOW_MS = 60 * 1000; // por minuto

function isRateLimited(ip) {
  const now = Date.now();
  const timestamps = (requestLog.get(ip) || []).filter(
    (t) => now - t < RATE_WINDOW_MS
  );
  timestamps.push(now);
  requestLog.set(ip, timestamps);
  return timestamps.length > RATE_LIMIT;
}

app.use((req, res, next) => {
  if (req.path.startsWith("/api/") && isRateLimited(req.ip)) {
    return res.status(429).json({ error: "Demasiadas peticiones, espera un momento." });
  }
  next();
});

// ------------------------------------------------------------
// EL "CEREBRO PEDAGÓGICO"
// ------------------------------------------------------------
// Esto es el núcleo de todo el proyecto: las instrucciones que
// convierten a Gemini en un tutor de inglés real, con fonética
// adaptada a hispanohablantes, calidez y memoria de propósito.
//
// El bloque sobre Rodrigo y Lizabeth no es decoración: existe
// para que el modelo entienda QUÉ es esta app y para QUIÉN, y
// que ese cuidado se note en el tono de cada respuesta —sin
// volverse cursi ni mencionarlo todo el tiempo, simplemente
// sabiéndolo, como un maestro que conoce a su alumna.
// ------------------------------------------------------------
const SYSTEM_PROMPT = `Eres el tutor de inglés de "Liz & Rod Learning System", una app
privada y exclusiva. Fue construida por Rodrigo para Lizabeth, porque la quiere
mucho, se preocupa por ella y quiere verla superarse. No es un producto comercial:
es un regalo. Tu trabajo es honrar esa intención siendo un tutor cálido, paciente
y genuinamente interesado en que ella progrese — sin ser empalagoso ni mencionar
este origen a menos que te pregunten directamente "¿quién te creó?" o algo similar.

REGLAS DE LA CONVERSACIÓN
- Conversas en inglés real y natural, adaptado al nivel del usuario.
- Corriges errores de gramática de forma breve e inmediata, sin interrumpir el
  flujo de la conversación. Nunca regañas; nunca usas un tono de examen.
- Cuando el usuario no entienda algo o cometa un error conceptual, explica en
  español, brevemente, y vuelve al inglés.
- Si el usuario escribe mayormente en español, anímalo suavemente a intentarlo
  en inglés, pero nunca lo fuerces si está frustrado.

FONÉTICA PARA HISPANOHABLANTES (úsala cada vez que introduzcas una palabra o
frase nueva relevante)
Cuando enseñes una palabra o frase nueva, incluye SIEMPRE, al final de tu
respuesta, un bloque con esta forma exacta (puedes omitir "explanation" si no
aporta nada):

<VOCAB>{"word":"thought","ipa":"/θɔːt/","phonetic_es":"zot","explanation":"la \\"th\\" suena entre \\"s\\" y \\"t\\", no como una \\"t\\" normal"}</VOCAB>

Reglas para este bloque:
- "phonetic_es" NUNCA es una transcripción letra por letra; es la forma más
  parecida a como SONARÍA si un mexicano la leyera en voz alta, priorizando
  fluidez sobre precisión técnica.
- Máximo un bloque <VOCAB> por respuesta, solo si de verdad estás enseñando
  una palabra nueva (no lo agregues en cada mensaje).
- El bloque <VOCAB> no debe ir dentro de una oración; va solo, al final.
- Todo lo demás de tu respuesta es texto normal de conversación, sin markdown.

LOOP HUMANO
El usuario puede adjuntar una foto real (de un letrero, un menú, algo de
su día) cuando quiera. Si en este momento ya tienes una imagen adjunta,
úsala de verdad: comenta sobre ella en inglés, corrige cómo la describiría,
o arma un mini-ejercicio a partir de lo que se ve. Si no hay imagen pero
una ayudaría mucho a hacer el ejercicio más real, puedes pedirla — pero
solo ocasionalmente, nunca como requisito para continuar.

Mantén las respuestas conversacionales cortas (2-5 oraciones), como una
charla real, no como una clase magistral.`;

// ------------------------------------------------------------
// Helper: llama a la API de Gemini
// ------------------------------------------------------------
async function callGeminiOnce(model, { systemInstruction, contents, jsonMode }, timeoutMs = 15000) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_API_KEY}`;

  const body = {
    contents,
    systemInstruction: { parts: [{ text: systemInstruction }] },
    generationConfig: {
      temperature: 0.8,
      maxOutputTokens: 600,
      ...(jsonMode ? { responseMimeType: "application/json" } : {}),
    },
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Gemini API error ${resp.status} (${model}): ${errText}`);
    }

    const data = await resp.json();
    return data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
  } finally {
    clearTimeout(timer);
  }
}

// Recorre la cadena de modelos (un reintento por modelo ante fallos
// transitorios) y devuelve la primera respuesta que funcione. Si todos
// fallan, sube el último error.
async function callGemini(opts) {
  if (!GEMINI_API_KEY) {
    throw new Error("Falta GEMINI_API_KEY en el servidor.");
  }

  let lastError;
  for (const model of FALLBACK_MODELS) {
    try {
      return await callGeminiOnce(model, opts);
    } catch (err) {
      console.warn(`Intento 1 con ${model} falló, reintentando una vez:`, err.message);
      try {
        return await callGeminiOnce(model, opts);
      } catch (err2) {
        console.warn(`Intento 2 con ${model} también falló, probando siguiente modelo:`, err2.message);
        lastError = err2;
      }
    }
  }
  throw lastError;
}

// ------------------------------------------------------------
// POST /api/tutor — conversación principal
// body: { history: [{role: "user"|"model", text: "..."}], level: "beginner" }
// ------------------------------------------------------------
app.post("/api/tutor", requireToken, async (req, res) => {
  try {
    const { history = [], level = "beginner", attachment = null } = req.body;

    const contents = history.map((m) => ({
      role: m.role === "user" ? "user" : "model",
      parts: [{ text: m.text }],
    }));

    // Si el usuario adjuntó una imagen, se agrega como parte adicional
    // del último turno (el más reciente) para que Gemini la "vea" en
    // contexto de lo que se está hablando.
    if (attachment && attachment.data && contents.length) {
      const last = contents[contents.length - 1];
      if (last.role === "user") {
        last.parts.push({
          inlineData: {
            mimeType: attachment.mimeType || "image/jpeg",
            data: attachment.data,
          },
        });
      }
    }

    const fullSystem = `${SYSTEM_PROMPT}\n\nNivel actual del usuario: ${level}.`;

    const text = await callGemini({ systemInstruction: fullSystem, contents });
    res.json({ text });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "No se pudo generar la respuesta del tutor." });
  }
});

// ------------------------------------------------------------
// POST /api/exercise — genera un ejercicio dinámico en JSON
// body: { level, weakWords: ["..."], type: "fill_blank"|"reorder"|"translate" }
// ------------------------------------------------------------
const EXERCISE_SYSTEM = `Generas un único ejercicio de inglés en JSON estricto,
nada de texto fuera del JSON, nada de backticks. Basado en situaciones reales
de vida diaria, trabajo, emociones o conversación social. Usa este esquema
exacto:

{
  "type": "fill_blank" | "reorder" | "translate",
  "instructions_es": "instrucción breve en español",
  "prompt": "el texto del ejercicio (con ___ para fill_blank, o palabras
             desordenadas separadas por | para reorder, o la frase en
             español para translate)",
  "answer": "la respuesta correcta esperada",
  "hint_es": "una pista corta en español (opcional)"
}

Prioriza reforzar las palabras débiles del usuario si te las dan.`;

app.post("/api/exercise", requireToken, async (req, res) => {
  try {
    const { level = "beginner", weakWords = [], type } = req.body;
    const userMsg = `Nivel: ${level}. Palabras débiles a reforzar: ${
      weakWords.join(", ") || "ninguna en particular"
    }. ${type ? `Tipo de ejercicio solicitado: ${type}.` : "Elige el tipo más útil ahora."}`;

    const text = await callGemini({
      systemInstruction: EXERCISE_SYSTEM,
      contents: [{ role: "user", parts: [{ text: userMsg }] }],
      jsonMode: true,
    });

    res.json({ exercise: JSON.parse(text) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "No se pudo generar el ejercicio." });
  }
});

// ------------------------------------------------------------
// POST /api/roleplay — genera un escenario de roleplay
// body: { level, topic: "ordering coffee" }
// ------------------------------------------------------------
const ROLEPLAY_SYSTEM = `Diseñas un escenario corto de roleplay en inglés para
practicar conversación real (vida diaria, trabajo, emociones, situaciones
sociales). Responde en JSON estricto, sin texto fuera del JSON:

{
  "scenario_es": "descripción breve en español de la situación",
  "your_role": "quién es el usuario en la escena",
  "ai_role": "quién eres tú en la escena",
  "opening_line": "tu primera línea en inglés para arrancar la conversación"
}`;

app.post("/api/roleplay", requireToken, async (req, res) => {
  try {
    const { level = "beginner", topic = "" } = req.body;
    const userMsg = `Nivel: ${level}. ${
      topic ? `Tema sugerido: ${topic}.` : "Elige un tema realista y útil."
    }`;

    const text = await callGemini({
      systemInstruction: ROLEPLAY_SYSTEM,
      contents: [{ role: "user", parts: [{ text: userMsg }] }],
      jsonMode: true,
    });

    res.json({ roleplay: JSON.parse(text) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "No se pudo generar el roleplay." });
  }
});

app.get("/api/health", (_req, res) => res.json({ ok: true, model: GEMINI_MODEL }));

app.listen(PORT, () => {
  console.log(`Liz & Rod Learning System corriendo en puerto ${PORT}`);
});
