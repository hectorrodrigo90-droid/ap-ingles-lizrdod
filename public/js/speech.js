// speech.js — reconocimiento y síntesis de voz en el navegador.
// Nota honesta: esto usa Web Speech API (gratis, nativo del navegador,
// funciona muy bien en Chrome/Edge). Da feedback de pronunciación
// comparando lo que el usuario dijo contra la palabra objetivo. No es
// análisis fonético profesional a nivel de fonemas individuales —si
// algún día se necesita eso, el siguiente paso natural es mandar el
// audio grabado al backend para que Gemini lo analice directamente
// (ya soporta audio), pero para aprender a hablar con confianza esto
// es más que suficiente y no cuesta nada.

const Speech = {
  recognitionSupported: "webkitSpeechRecognition" in window || "SpeechRecognition" in window,
  synthesisSupported: "speechSynthesis" in window,

  speak(text, { lang = "en-US", rate = 0.95 } = {}) {
    if (!Speech.synthesisSupported) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang;
    utter.rate = rate;
    window.speechSynthesis.speak(utter);
  },

  // Devuelve una promesa que resuelve con el texto reconocido.
  listen({ lang = "en-US", timeoutMs = 8000 } = {}) {
    return new Promise((resolve, reject) => {
      if (!Speech.recognitionSupported) {
        reject(new Error("Este navegador no soporta reconocimiento de voz."));
        return;
      }
      const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      const recognition = new Recognition();
      recognition.lang = lang;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      const timer = setTimeout(() => {
        recognition.stop();
      }, timeoutMs);

      recognition.onresult = (event) => {
        clearTimeout(timer);
        const transcript = event.results[0][0].transcript;
        resolve(transcript);
      };

      recognition.onerror = (event) => {
        clearTimeout(timer);
        reject(new Error(event.error || "Error de reconocimiento de voz."));
      };

      recognition.onend = () => clearTimeout(timer);

      recognition.start();
    });
  },

  normalize(str) {
    return str
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, "")
      .trim();
  },

  // Distancia de Levenshtein -> score de similitud 0..1
  similarity(a, b) {
    a = Speech.normalize(a);
    b = Speech.normalize(b);
    if (a === b) return 1;
    if (!a.length || !b.length) return 0;

    const dp = Array.from({ length: a.length + 1 }, (_, i) =>
      Array(b.length + 1).fill(0).map((_, j) => (i === 0 ? j : j === 0 ? i : 0))
    );

    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        dp[i][j] =
          a[i - 1] === b[j - 1]
            ? dp[i - 1][j - 1]
            : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
      }
    }

    const distance = dp[a.length][b.length];
    return 1 - distance / Math.max(a.length, b.length);
  },

  // Convierte similitud 0..1 en una calidad SM-2 (0..5) para el SRS.
  similarityToQuality(score) {
    if (score >= 0.95) return 5;
    if (score >= 0.85) return 4;
    if (score >= 0.7) return 3;
    if (score >= 0.5) return 2;
    if (score >= 0.25) return 1;
    return 0;
  },
};

window.Speech = Speech;
