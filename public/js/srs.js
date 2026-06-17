// srs.js — repetición espaciada simplificada (variante de SM-2).
// quality: 0 (fallo total) a 5 (perfecto). La app la deriva de
// "acertó/falló" en ejercicios y pronunciación.

const SRS = {
  newCard(word, extra = {}) {
    return {
      word,
      ipa: extra.ipa || "",
      phonetic_es: extra.phonetic_es || "",
      explanation: extra.explanation || "",
      interval: 0,
      easeFactor: 2.5,
      repetitions: 0,
      timesCorrect: 0,
      timesWrong: 0,
      dueDate: Date.now(),
      createdAt: Date.now(),
    };
  },

  review(card, quality) {
    const updated = { ...card };

    if (quality < 3) {
      updated.repetitions = 0;
      updated.interval = 1;
      updated.timesWrong = (card.timesWrong || 0) + 1;
    } else {
      updated.repetitions = (card.repetitions || 0) + 1;
      updated.timesCorrect = (card.timesCorrect || 0) + 1;

      if (updated.repetitions === 1) updated.interval = 1;
      else if (updated.repetitions === 2) updated.interval = 6;
      else updated.interval = Math.round((card.interval || 1) * (card.easeFactor || 2.5));
    }

    let ef = (card.easeFactor || 2.5) + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
    updated.easeFactor = Math.max(1.3, ef);

    updated.dueDate = Date.now() + updated.interval * 24 * 60 * 60 * 1000;
    return updated;
  },
};

window.SRS = SRS;
