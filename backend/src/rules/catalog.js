/**
 * Moteur de règles extensible du Compteur de Twingos.
 *
 * Chaque salle hérite de ce barème par défaut et son hôte peut activer/désactiver
 * des règles ou ajouter ses propres règles personnalisées au fur et à mesure.
 *
 * Types supportés :
 * - "fixed"       : points fixes (ex. normale = 1, bicolore = 2, flocage = 2, twizy = 0.5)
 * - "exponential" : base^x pour x Twingos qui se suivent (ex. 2^2 = 4, 2^3 = 8, 2^4 = 16...)
 */

export const TWINGO_COLORS = [
  { id: "indien", label: "Jaune Indien", hex: "#FFD400" },
  { id: "coriandre", label: "Vert Coriandre", hex: "#4CE062" },
  { id: "corail", label: "Rouge Corail", hex: "#FF5449" },
  { id: "outremer", label: "Bleu Outremer", hex: "#4D7CFF" },
  { id: "benetton", label: "Violet Benetton", hex: "#C77DFF" },
  { id: "mangue", label: "Orange Mangue", hex: "#FF922B" },
];

export const DEFAULT_RULES = [
  {
    id: "twingo_normale",
    label: "Twingo classique",
    description: "Une bonne vieille Twingo repérée sur la route.",
    type: "fixed",
    points: 1,
    color: "coriandre",
    builtin: true,
    enabled: true,
  },
  {
    id: "twingo_bicolore",
    label: "Twingo double couleur",
    description: "Carrosserie, capot ou portière d'une autre couleur.",
    type: "fixed",
    points: 2,
    color: "indien",
    builtin: true,
    enabled: true,
  },
  {
    id: "twingo_flocage",
    label: "Twingo flocage / pub",
    description: "Flocage pro, auto-école, pub ou stickers bien visibles.",
    type: "fixed",
    points: 2,
    color: "outremer",
    builtin: true,
    enabled: true,
  },
  {
    id: "twingo_serie",
    label: "Twingos qui se suivent (2^x)",
    description: "Combo de x Twingos à la suite ou côte à côte : 2 puissance x points !",
    type: "exponential",
    base: 2,
    minCount: 2,
    maxCount: 8,
    color: "corail",
    builtin: true,
    enabled: true,
  },
  {
    id: "twingo_toit_ouvrant",
    label: "Toit ouvrant / découvrable",
    description: "Twingo avec toit en toile ou panoramique ouvert.",
    type: "fixed",
    points: 2,
    color: "mangue",
    builtin: true,
    enabled: true,
  },
  {
    id: "twingo_collector",
    label: "Série limitée / Tunée",
    description: "Benetton, Kenzo, Initiale, RS ou tuning légendaire.",
    type: "fixed",
    points: 3,
    color: "benetton",
    builtin: true,
    enabled: true,
  },
  {
    id: "twizy",
    label: "Twizy (demi-Twingo)",
    description: "La petite cousine électrique compte pour un demi-point.",
    type: "fixed",
    points: 0.5,
    color: "outremer",
    builtin: true,
    enabled: true,
  },
];

export function cloneDefaultRules() {
  return DEFAULT_RULES.map((r) => ({ ...r }));
}

export function computeRulePoints(rule, streakCount = null) {
  if (!rule || !rule.enabled) {
    throw new Error("Règle introuvable ou désactivée dans cette salle");
  }
  if (rule.type === "exponential") {
    const x = Number(streakCount);
    const min = rule.minCount ?? 2;
    const max = rule.maxCount ?? 8;
    if (!Number.isInteger(x) || x < min || x > max) {
      throw new Error(`Le nombre de Twingos qui se suivent doit être un entier entre ${min} et ${max}`);
    }
    const base = Number(rule.base ?? 2);
    return Math.pow(base, x);
  }
  const pts = Number(rule.points);
  if (!Number.isFinite(pts) || pts <= 0 || pts > 100) {
    throw new Error("Barème de règle invalide");
  }
  return Math.round(pts * 100) / 100;
}

export function sanitizeRoomRules(rawRules) {
  if (!Array.isArray(rawRules) || rawRules.length === 0 || rawRules.length > 25) {
    throw new Error("Une salle doit contenir entre 1 et 25 règles");
  }
  const seen = new Set();
  const validColorIds = new Set(TWINGO_COLORS.map((c) => c.id));
  const cleaned = [];

  for (const r of rawRules) {
    const id = String(r.id || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
    if (!id || id.length > 40 || seen.has(id)) {
      throw new Error(`Identifiant de règle invalide ou dupliqué : ${r.id}`);
    }
    seen.add(id);

    const label = String(r.label || "").trim().slice(0, 48);
    if (label.length < 2) {
      throw new Error("Chaque règle doit avoir un nom (min 2 caractères)");
    }
    const description = String(r.description || "").trim().slice(0, 140);
    const type = r.type === "exponential" ? "exponential" : "fixed";
    const color = validColorIds.has(r.color) ? r.color : "indien";
    const enabled = Boolean(r.enabled);
    const builtin = Boolean(r.builtin);

    if (type === "exponential") {
      const base = Number(r.base ?? 2);
      const minCount = Number(r.minCount ?? 2);
      const maxCount = Number(r.maxCount ?? 8);
      if (
        !Number.isInteger(base) || base < 2 || base > 3 ||
        !Number.isInteger(minCount) || minCount < 2 ||
        !Number.isInteger(maxCount) || maxCount < minCount || maxCount > 10
      ) {
        throw new Error(`Paramètres exponentiels invalides pour "${label}"`);
      }
      cleaned.push({ id, label, description, type, base, minCount, maxCount, color, builtin, enabled });
    } else {
      const points = Math.round(Number(r.points) * 100) / 100;
      if (!Number.isFinite(points) || points < 0.5 || points > 50) {
        throw new Error(`Points invalides (0,5 à 50) pour "${label}"`);
      }
      cleaned.push({ id, label, description, type, points, color, builtin, enabled });
    }
  }

  if (!cleaned.some((r) => r.enabled)) {
    throw new Error("Au moins une règle doit rester activée");
  }
  return cleaned;
}
