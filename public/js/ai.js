// ai.js — llamadas al backend propio (nunca directo a Gemini desde
// el navegador: la API key vive solo en el servidor).

function authHeaders() {
  const token = localStorage.getItem("lr_token") || "";
  return { "Content-Type": "application/json", "x-app-token": token };
}

const AI = {
  async login(pin) {
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin }),
    });
    const data = await res.json();
    if (data.ok && data.token) {
      localStorage.setItem("lr_token", data.token);
      return true;
    }
    return false;
  },

  async tutorReply(history, level, attachment = null) {
    const res = await fetch("/api/tutor", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ history, level, attachment }),
    });
    if (res.status === 401) throw new AuthError();
    if (!res.ok) throw new Error("El tutor no respondió.");
    const data = await res.json();
    return data.text;
  },

  async generateExercise(level, weakWords, type) {
    const res = await fetch("/api/exercise", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ level, weakWords, type }),
    });
    if (res.status === 401) throw new AuthError();
    if (!res.ok) throw new Error("No se pudo generar el ejercicio.");
    const data = await res.json();
    return data.exercise;
  },

  async generateRoleplay(level, topic) {
    const res = await fetch("/api/roleplay", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ level, topic }),
    });
    if (res.status === 401) throw new AuthError();
    if (!res.ok) throw new Error("No se pudo generar el roleplay.");
    const data = await res.json();
    return data.roleplay;
  },

  // Extrae un bloque <VOCAB>{...}</VOCAB> del texto del tutor, si existe.
  // Devuelve { cleanText, vocab } donde vocab es null si no había bloque.
  extractVocab(rawText) {
    const match = rawText.match(/<VOCAB>([\s\S]*?)<\/VOCAB>/);
    if (!match) return { cleanText: rawText.trim(), vocab: null };

    let vocab = null;
    try {
      vocab = JSON.parse(match[1]);
    } catch (e) {
      vocab = null;
    }

    const cleanText = rawText.replace(match[0], "").trim();
    return { cleanText, vocab };
  },
};

function AuthError() {
  this.name = "AuthError";
  this.message = "No autorizado";
}
AuthError.prototype = Object.create(Error.prototype);

window.AI = AI;
window.AuthError = AuthError;

