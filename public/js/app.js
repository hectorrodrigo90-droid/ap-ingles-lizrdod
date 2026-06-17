// app.js — orquesta todo: PIN de acceso, chat con el tutor, tarjetas
// fonéticas, ejercicios, roleplay, pronunciación y repetición espaciada.

// Personaliza este mensaje como quieras: solo se muestra una vez,
// en la primera apertura de la app.
const WELCOME_MESSAGE = "Hecho con cariño, solo para ti.";

// Cuántos mensajes recientes se mandan a Gemini como contexto.
// El historial visible (transcript) puede ser más largo; esto solo
// limita cuánto se manda en cada llamada para no gastar de más.
const MAX_CONTEXT_MESSAGES = 24;
const MAX_TRANSCRIPT_LENGTH = 100;

const state = {
  history: [], // lo que se manda a Gemini: [{role:'user'|'model', text}]
  transcript: [], // lo que se renderiza: [{type:'user'|'ai'|'system'|'vocab', text|vocab}]
  level: "beginner",
  reviewQueue: [],
};

const LEVELS = ["beginner", "intermediate", "advanced"];
const LEVEL_LABEL = {
  beginner: "Nivel: principiante",
  intermediate: "Nivel: intermedio",
  advanced: "Nivel: avanzado",
};

const chatEl = document.getElementById("chat");
const textInput = document.getElementById("text-input");
const sendBtn = document.getElementById("send-btn");
const micBtn = document.getElementById("mic-btn");
const attachBtn = document.getElementById("attach-btn");
const attachInput = document.getElementById("attach-input");
const headerMeta = document.getElementById("header-meta");

const pinOverlay = document.getElementById("pin-overlay");
const pinInput = document.getElementById("pin-input");
const pinSubmit = document.getElementById("pin-submit");
const pinError = document.getElementById("pin-error");

const welcomeOverlay = document.getElementById("welcome-overlay");
const welcomeText = document.getElementById("welcome-text");
const welcomeDismiss = document.getElementById("welcome-dismiss");

const reviewChip = document.querySelector('.chip[data-action="review"]');

// ---------------- arranque ----------------

async function init() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
  bindEvents();
  await gateWithPin();
}

async function gateWithPin() {
  const savedToken = localStorage.getItem("lr_token");
  if (savedToken) {
    pinOverlay.classList.add("hidden");
    await boot();
    return;
  }
  pinOverlay.classList.remove("hidden");
  pinInput.focus();
}

async function attemptLogin() {
  const pin = pinInput.value.trim();
  pinError.textContent = "";
  const ok = await AI.login(pin);
  if (ok) {
    pinOverlay.classList.add("hidden");
    await boot();
  } else {
    pinError.textContent = "PIN incorrecto. Intenta de nuevo.";
    pinInput.value = "";
    pinInput.focus();
  }
}

async function boot() {
  state.level = (await DB.getMeta("level")) || "beginner";
  headerMeta.textContent = LEVEL_LABEL[state.level];
  await refreshDueBadge();

  const onboarded = await DB.getMeta("hasOnboarded", false);
  if (!onboarded) {
    welcomeText.textContent = WELCOME_MESSAGE;
    welcomeOverlay.classList.remove("hidden");
  }

  const savedTranscript = await DB.getMeta("transcript", []);
  const savedHistory = await DB.getMeta("modelHistory", []);

  if (savedTranscript.length) {
    state.transcript = savedTranscript;
    state.history = savedHistory;
    replayTranscript();
  } else {
    await startConversation();
  }
}

function bindEvents() {
  pinSubmit.addEventListener("click", attemptLogin);
  pinInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") attemptLogin();
  });

  welcomeDismiss.addEventListener("click", async () => {
    welcomeOverlay.classList.add("hidden");
    await DB.setMeta("hasOnboarded", true);
  });

  headerMeta.addEventListener("click", async () => {
    const idx = (LEVELS.indexOf(state.level) + 1) % LEVELS.length;
    state.level = LEVELS[idx];
    headerMeta.textContent = LEVEL_LABEL[state.level];
    await DB.setMeta("level", state.level);
  });

  sendBtn.addEventListener("click", handleSend);
  textInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") handleSend();
  });

  micBtn.addEventListener("click", handleMicTap);

  attachBtn.addEventListener("click", () => attachInput.click());
  attachInput.addEventListener("change", handleAttachmentSelected);

  document.getElementById("quick-actions").addEventListener("click", (e) => {
    const btn = e.target.closest(".chip");
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === "review") startReviewSession();
    if (action === "exercise") startExercise();
    if (action === "roleplay") startRoleplay();
  });
}

// Si el backend dice 401 (token inválido, ej. cambiaste el PIN en el
// servidor), regresamos amablemente a la pantalla de PIN.
function handleAuthError() {
  localStorage.removeItem("lr_token");
  pinError.textContent = "";
  pinInput.value = "";
  pinOverlay.classList.remove("hidden");
}

// ---------------- render helpers ----------------

function renderBubble(role, text, imageUrl) {
  const div = document.createElement("div");
  div.className = `bubble ${role}`;
  if (imageUrl) {
    const img = document.createElement("img");
    img.src = imageUrl;
    img.className = "bubble-image";
    div.appendChild(img);
  }
  if (text) {
    const p = document.createElement("p");
    p.className = "bubble-text";
    p.textContent = text;
    div.appendChild(p);
  }
  chatEl.appendChild(div);
  chatEl.scrollTop = chatEl.scrollHeight;
  return div;
}

function renderTyping() {
  const div = document.createElement("div");
  div.className = "bubble ai typing";
  div.innerHTML = "<span></span><span></span><span></span>";
  chatEl.appendChild(div);
  chatEl.scrollTop = chatEl.scrollHeight;
  return div;
}

function finishTyping() {
  const typing = chatEl.querySelector(".typing");
  if (typing) typing.remove();
}

function renderVocabCard(vocab) {
  const card = document.createElement("div");
  card.className = "vocab-card";
  card.innerHTML = `
    <div class="vocab-top">
      <span class="vocab-word">${escapeHtml(vocab.word)}</span>
      <button class="vocab-speak" type="button" aria-label="Escuchar pronunciación">▶</button>
    </div>
    ${vocab.ipa ? `<div class="vocab-ipa">${escapeHtml(vocab.ipa)}</div>` : ""}
    ${vocab.phonetic_es ? `<div class="vocab-phonetic">fonética: “${escapeHtml(vocab.phonetic_es)}”</div>` : ""}
    ${vocab.explanation ? `<div class="vocab-explanation">${escapeHtml(vocab.explanation)}</div>` : ""}
  `;
  card.querySelector(".vocab-speak").addEventListener("click", () => Speech.speak(vocab.word));
  chatEl.appendChild(card);
  chatEl.scrollTop = chatEl.scrollHeight;
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// Pinta de nuevo, sin volver a guardar, lo que ya estaba en el transcript
// persistido (se usa al reabrir la app). Las imágenes no se persisten
// (para no llenar IndexedDB), así que tras recargar solo queda el texto.
function replayTranscript() {
  for (const entry of state.transcript) {
    if (entry.type === "vocab") renderVocabCard(entry.vocab);
    else renderBubble(entry.type, entry.text);
  }
}

// Pinta Y guarda. Esto es lo que se usa durante una sesión en vivo.
function logAndRender(entry) {
  if (entry.type === "vocab") {
    renderVocabCard(entry.vocab);
  } else {
    renderBubble(entry.type, entry.text, entry.imageUrl);
  }

  // Al persistir, se quita la imagen (puede pesar varios cientos de KB);
  // el texto del mensaje sí se conserva.
  const { imageUrl, ...toPersist } = entry;
  state.transcript.push(toPersist);
  if (state.transcript.length > MAX_TRANSCRIPT_LENGTH) {
    state.transcript = state.transcript.slice(-MAX_TRANSCRIPT_LENGTH);
  }
  DB.setMeta("transcript", state.transcript);
}

function persistHistory() {
  DB.setMeta("modelHistory", state.history);
}

async function refreshDueBadge() {
  if (!reviewChip) return;
  const due = await DB.getDueCards();
  reviewChip.textContent = due.length ? `Repasar (${due.length})` : "Repasar";
}

// ---------------- conversación principal ----------------

async function startConversation() {
  renderTyping();
  try {
    const kickoff = [
      {
        role: "user",
        text:
          "(Start the lesson now. Greet me warmly in one short sentence and ask one simple question in English to see where I'm at.)",
      },
    ];
    const raw = await AI.tutorReply(kickoff, state.level);
    finishTyping();
    state.history = kickoff;
    await handleTutorResponse(raw);
  } catch (err) {
    finishTyping();
    if (err instanceof AuthError) return handleAuthError();
    logAndRender({ type: "system", text: "No pude conectar con el tutor. Revisa tu conexión o la API key del servidor." });
  }
}

async function handleTutorResponse(rawText) {
  const { cleanText, vocab } = AI.extractVocab(rawText);
  logAndRender({ type: "ai", text: cleanText || rawText });
  state.history.push({ role: "model", text: rawText });
  persistHistory();

  if (vocab && vocab.word) {
    logAndRender({ type: "vocab", vocab });
    const existing = await DB.getCard(vocab.word.toLowerCase());
    const card = existing || SRS.newCard(vocab.word.toLowerCase(), vocab);
    card.ipa = vocab.ipa || card.ipa;
    card.phonetic_es = vocab.phonetic_es || card.phonetic_es;
    card.explanation = vocab.explanation || card.explanation;
    await DB.upsertCard(card);
    await refreshDueBadge();
  }
}

async function handleSend() {
  const text = textInput.value.trim();
  if (!text) return;
  textInput.value = "";
  await sendUserMessage(text);
}

// Convierte la imagen elegida a un JPEG chico en base64 (sin el prefijo
// "data:..."), para no mandar fotos de varios MB a Gemini.
function resizeImageToBase64(file, maxDim = 1024, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const reader = new FileReader();
    reader.onload = () => {
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const scale = maxDim / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d").drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        resolve({ dataUrl, base64: dataUrl.split(",")[1] });
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function handleAttachmentSelected(e) {
  const file = e.target.files[0];
  attachInput.value = "";
  if (!file) return;

  try {
    const { dataUrl, base64 } = await resizeImageToBase64(file);
    const caption = textInput.value.trim();
    textInput.value = "";
    await sendUserMessage(caption || "(adjunto una imagen)", {
      attachment: { mimeType: "image/jpeg", data: base64 },
      previewUrl: dataUrl,
    });
  } catch (err) {
    logAndRender({ type: "system", text: "No pude procesar esa imagen." });
  }
}

async function sendUserMessage(text, opts = {}) {
  const { attachment = null, previewUrl = null } = opts;
  logAndRender({ type: "user", text, imageUrl: previewUrl });
  state.history.push({ role: "user", text });
  persistHistory();
  renderTyping();

  try {
    const contextSlice = state.history.slice(-MAX_CONTEXT_MESSAGES);
    const raw = await AI.tutorReply(contextSlice, state.level, attachment);
    finishTyping();
    await handleTutorResponse(raw);
  } catch (err) {
    finishTyping();
    if (err instanceof AuthError) return handleAuthError();
    logAndRender({ type: "system", text: "El tutor no respondió. Inténtalo otra vez en un momento." });
  }
}

// ---------------- voz (conversación libre) ----------------

async function handleMicTap() {
  if (!Speech.recognitionSupported) {
    logAndRender({ type: "system", text: "Tu navegador no soporta reconocimiento de voz. Prueba en Chrome." });
    return;
  }
  micBtn.classList.add("listening");
  try {
    const transcript = await Speech.listen({ lang: "en-US" });
    micBtn.classList.remove("listening");
    if (transcript) await sendUserMessage(transcript);
  } catch (err) {
    micBtn.classList.remove("listening");
    logAndRender({ type: "system", text: "No te escuché bien. Intenta de nuevo." });
  }
}

// ---------------- repaso de pronunciación (SRS) ----------------
// Nota: las tarjetas de repaso/ejercicio/roleplay son interactivas y no
// se reconstruyen al recargar la página (solo el chat y el vocabulario
// sí persisten). Son actividades puntuales de la sesión.

async function startReviewSession() {
  const due = await DB.getDueCards();
  if (!due.length) {
    logAndRender({ type: "system", text: "No tienes palabras pendientes de repaso por ahora." });
    return;
  }
  state.reviewQueue = due;
  logAndRender({ type: "system", text: `Repaso de pronunciación: ${due.length} palabra(s).` });
  await runNextReview();
}

async function runNextReview() {
  if (!state.reviewQueue.length) {
    logAndRender({ type: "system", text: "Repaso terminado. Buen trabajo." });
    await refreshDueBadge();
    return;
  }
  const card = state.reviewQueue.shift();

  const cardDiv = document.createElement("div");
  cardDiv.className = "task-card";
  cardDiv.innerHTML = `
    <p class="task-label">Pronuncia esta palabra</p>
    <p class="task-prompt">${escapeHtml(card.word)} ${card.phonetic_es ? `<span style="color:var(--gold)">(${escapeHtml(card.phonetic_es)})</span>` : ""}</p>
    <div class="task-row">
      <button class="btn-ghost" id="hear-btn" type="button">Escuchar</button>
      <button class="btn-primary" id="say-btn" type="button">Hablar</button>
    </div>
    <div class="task-feedback" id="review-feedback"></div>
  `;
  chatEl.appendChild(cardDiv);
  chatEl.scrollTop = chatEl.scrollHeight;

  cardDiv.querySelector("#hear-btn").addEventListener("click", () => Speech.speak(card.word));

  cardDiv.querySelector("#say-btn").addEventListener("click", async () => {
    const feedback = cardDiv.querySelector("#review-feedback");
    feedback.textContent = "Escuchando…";
    feedback.className = "task-feedback";
    try {
      const said = await Speech.listen({ lang: "en-US" });
      const score = Speech.similarity(said, card.word);
      const quality = Speech.similarityToQuality(score);
      const updated = SRS.review(card, quality);
      await DB.upsertCard(updated);

      if (quality >= 3) {
        feedback.textContent = `Bien. Dijiste: "${said}".`;
        feedback.className = "task-feedback correct";
      } else {
        feedback.textContent = `Casi. Dijiste: "${said}" — sigue practicando.`;
        feedback.className = "task-feedback incorrect";
      }
      setTimeout(runNextReview, 1200);
    } catch (err) {
      feedback.textContent = "No te escuché. Intenta otra vez.";
      feedback.className = "task-feedback incorrect";
    }
  });
}

// ---------------- ejercicios dinámicos ----------------

async function startExercise() {
  renderTyping();
  try {
    const weakWords = await DB.getWeakWords(5);
    const exercise = await AI.generateExercise(state.level, weakWords);
    finishTyping();
    renderExerciseCard(exercise);
  } catch (err) {
    finishTyping();
    if (err instanceof AuthError) return handleAuthError();
    logAndRender({ type: "system", text: "No se pudo generar el ejercicio." });
  }
}

function renderExerciseCard(exercise) {
  const card = document.createElement("div");
  card.className = "task-card";
  card.innerHTML = `
    <p class="task-label">Ejercicio</p>
    <p class="task-instructions">${escapeHtml(exercise.instructions_es || "")}</p>
    <p class="task-prompt">${escapeHtml(exercise.prompt || "")}</p>
    <div class="task-row">
      <input class="task-input" type="text" placeholder="Tu respuesta" />
      <button class="btn-primary" type="button">Revisar</button>
    </div>
    <div class="task-feedback"></div>
  `;
  const input = card.querySelector(".task-input");
  const button = card.querySelector(".btn-primary");
  const feedback = card.querySelector(".task-feedback");

  const check = () => {
    const score = Speech.similarity(input.value, exercise.answer || "");
    if (score >= 0.8) {
      feedback.textContent = "Correcto.";
      feedback.className = "task-feedback correct";
    } else {
      feedback.textContent = `Casi — la respuesta era: "${exercise.answer}".`;
      feedback.className = "task-feedback incorrect";
    }
  };

  button.addEventListener("click", check);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") check();
  });

  chatEl.appendChild(card);
  chatEl.scrollTop = chatEl.scrollHeight;
  input.focus();
}

// ---------------- roleplay ----------------

async function startRoleplay() {
  renderTyping();
  try {
    const roleplay = await AI.generateRoleplay(state.level);
    finishTyping();
    logAndRender({ type: "system", text: `Roleplay: ${roleplay.scenario_es} (tú: ${roleplay.your_role})` });
    logAndRender({ type: "ai", text: roleplay.opening_line });

    state.history.push({
      role: "user",
      text: `(Roleplay started. You are ${roleplay.ai_role}, I am ${roleplay.your_role}. Scenario: ${roleplay.scenario_es}. Stay in character and keep it natural.)`,
    });
    state.history.push({ role: "model", text: roleplay.opening_line });
    persistHistory();
  } catch (err) {
    finishTyping();
    if (err instanceof AuthError) return handleAuthError();
    logAndRender({ type: "system", text: "No se pudo generar el roleplay." });
  }
}

init();
