export const TWINGO_PALETTE = {
  indien: { label: "Jaune Indien", bg: "#FFD400", ink: "#111111" },
  coriandre: { label: "Vert Coriandre", bg: "#4CE062", ink: "#111111" },
  corail: { label: "Rouge Corail", bg: "#FF5449", ink: "#FFFFFF" },
  outremer: { label: "Bleu Outremer", bg: "#4D7CFF", ink: "#FFFFFF" },
  benetton: { label: "Violet Benetton", bg: "#C77DFF", ink: "#111111" },
  mangue: { label: "Orange Mangue", bg: "#FF922B", ink: "#111111" },
};

export function getColorMeta(id) {
  return TWINGO_PALETTE[id] || TWINGO_PALETTE.indien;
}

export function formatPoints(value) {
  const n = Math.round(Number(value ?? 0) * 100) / 100;
  return String(n).replace(".", ",");
}

export function computeRulePreviewPoints(rule, streakCount = 2) {
  if (rule.type === "exponential") {
    return Math.pow(rule.base ?? 2, streakCount);
  }
  return rule.points ?? 1;
}

export function formatRuleBadge(rule) {
  if (rule.type === "exponential") {
    return `${rule.base ?? 2}^x PTS`;
  }
  return `+${formatPoints(rule.points)} PT${rule.points > 1 ? "S" : ""}`;
}

export function timeAgo(timestamp) {
  const sec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (sec < 45) return "À l'instant";
  const min = Math.floor(sec / 60);
  if (min < 60) return `Il y a ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `Il y a ${h} h`;
  return new Date(timestamp).toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "short",
  });
}

export function formatKb(bytes) {
  if (!bytes) return "0 Ko";
  return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
}
