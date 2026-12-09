import { useState } from "react";
import { api } from "../api/client";
import { formatRuleBadge, getColorMeta, TWINGO_PALETTE } from "../utils/format";

const COLOR_KEYS = Object.keys(TWINGO_PALETTE);

export default function RulesModal({ room, isHost, onClose, onUpdated }) {
  const [rules, setRules] = useState(() => room.rules.map((r) => ({ ...r })));
  const [roomName, setRoomName] = useState(room.name);
  const [requirePhoto, setRequirePhoto] = useState(Boolean(room.requirePhoto));
  const [newPassword, setNewPassword] = useState("");

  // Formulaire nouvelle règle custom ("d'autres règles au fur et à mesure")
  const [customLabel, setCustomLabel] = useState("");
  const [customDesc, setCustomDesc] = useState("");
  const [customType, setCustomType] = useState("fixed");
  const [customPoints, setCustomPoints] = useState("2");
  const [customColor, setCustomColor] = useState("benetton");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  function toggleRule(id) {
    setRules((prev) =>
      prev.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r))
    );
  }

  function removeCustomRule(id) {
    setRules((prev) => prev.filter((r) => r.id !== id));
  }

  function addCustomRule(e) {
    e.preventDefault();
    setError("");
    const label = customLabel.trim();
    if (label.length < 2) {
      setError("Donne un nom d'au moins 2 caractères à ta nouvelle règle.");
      return;
    }
    const slug =
      "custom_" +
      label
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_|_$/g, "")
        .slice(0, 24) +
      "_" +
      Math.floor(Math.random() * 900 + 100);

    const newRule =
      customType === "exponential"
        ? {
            id: slug,
            label,
            description: customDesc.trim() || "Règle exponentielle personnalisée",
            type: "exponential",
            base: 2,
            minCount: 2,
            maxCount: 8,
            color: customColor,
            builtin: false,
            enabled: true,
          }
        : {
            id: slug,
            label,
            description: customDesc.trim() || "Règle personnalisée de la salle",
            type: "fixed",
            points: Number(customPoints) || 2,
            color: customColor,
            builtin: false,
            enabled: true,
          };

    setRules((prev) => [...prev, newRule]);
    setCustomLabel("");
    setCustomDesc("");
    setCustomPoints("2");
  }

  async function saveAll() {
    setError("");
    setSuccess("");
    setSaving(true);
    try {
      const rulesRes = await api.updateRoomRules(room.code, rules);
      const settingsPayload = { name: roomName.trim(), requirePhoto };
      if (newPassword.trim()) settingsPayload.newPassword = newPassword.trim();
      const settingsRes = await api.updateRoomSettings(room.code, settingsPayload);
      setNewPassword("");
      setSuccess("Règles et paramètres mis à jour en temps réel !");
      onUpdated?.({
        rules: rulesRes.rules,
        name: settingsRes.name,
        requirePhoto: settingsRes.requirePhoto,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-header">
          <h2 className="modal-title">RÈGLES & PARAMÈTRES</h2>
          <button type="button" className="nb-btn nb-btn-sm" onClick={onClose}>
            FERMER
          </button>
        </div>

        {error && <div className="nb-alert nb-alert-error">{error}</div>}
        {success && <div className="nb-alert nb-alert-success">{success}</div>}

        <div className="field">
          <span className="field-label">BARÈME DE LA SALLE</span>
          <div className="rule-list">
            {rules.map((r) => {
              const tint = getColorMeta(r.color);
              return (
                <div
                  key={r.id}
                  className="rule-option"
                  style={{ opacity: r.enabled ? 1 : 0.48, cursor: "default" }}
                >
                  <div style={{ flex: 1 }}>
                    <div className="rule-option-title">{r.label}</div>
                    {r.description && <div className="rule-option-desc">{r.description}</div>}
                  </div>
                  <div className="row-gap">
                    <span
                      className="nb-sticker"
                      style={{ background: tint.bg, color: tint.ink }}
                    >
                      {formatRuleBadge(r)}
                    </span>
                    {isHost && (
                      <>
                        <button
                          type="button"
                          className={`nb-btn nb-btn-sm ${r.enabled ? "nb-btn-primary" : ""}`}
                          onClick={() => toggleRule(r.id)}
                        >
                          {r.enabled ? "ON" : "OFF"}
                        </button>
                        {!r.builtin && (
                          <button
                            type="button"
                            className="nb-btn nb-btn-sm nb-btn-danger"
                            onClick={() => removeCustomRule(r.id)}
                          >
                            ✕
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {isHost && (
          <>
            <hr className="divider-line" />
            <form onSubmit={addCustomRule}>
              <span className="field-label">AJOUTER UNE RÈGLE PERSO</span>
              <div className="field" style={{ marginTop: 8 }}>
                <input
                  className="nb-input"
                  placeholder="Ex. : Twingo jaune canari, Twingo garée n'importe comment..."
                  maxLength={48}
                  value={customLabel}
                  onChange={(e) => setCustomLabel(e.target.value)}
                />
              </div>
              <div className="field">
                <input
                  className="nb-input"
                  placeholder="Description courte (optionnelle)"
                  maxLength={120}
                  value={customDesc}
                  onChange={(e) => setCustomDesc(e.target.value)}
                />
              </div>
              <div className="row-gap" style={{ marginTop: 10 }}>
                <select
                  className="nb-input"
                  style={{ width: "auto", flex: 1 }}
                  value={customType}
                  onChange={(e) => setCustomType(e.target.value)}
                >
                  <option value="fixed">Points fixes</option>
                  <option value="exponential">Puissance (2^x)</option>
                </select>
                {customType === "fixed" && (
                  <input
                    className="nb-input"
                    type="number"
                    step="0.5"
                    min="0.5"
                    max="50"
                    style={{ width: 96 }}
                    value={customPoints}
                    onChange={(e) => setCustomPoints(e.target.value)}
                  />
                )}
                <select
                  className="nb-input"
                  style={{ width: "auto" }}
                  value={customColor}
                  onChange={(e) => setCustomColor(e.target.value)}
                >
                  {COLOR_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {TWINGO_PALETTE[k].label}
                    </option>
                  ))}
                </select>
                <button type="submit" className="nb-btn nb-btn-yellow nb-btn-sm">
                  + AJOUTER
                </button>
              </div>
            </form>

            <hr className="divider-line" />

            <div className="field">
              <label className="field-label" htmlFor="room-name-edit">
                NOM DE LA SALLE
              </label>
              <input
                id="room-name-edit"
                className="nb-input"
                value={roomName}
                maxLength={40}
                onChange={(e) => setRoomName(e.target.value)}
              />
            </div>

            <div className="field">
              <div
                className="toggle-row"
                role="checkbox"
                aria-checked={requirePhoto}
                tabIndex={0}
                onClick={() => setRequirePhoto((v) => !v)}
                onKeyDown={(e) => e.key === "Enter" && setRequirePhoto((v) => !v)}
              >
                <div>
                  <div style={{ fontWeight: 800 }}>Preuve photo obligatoire</div>
                  <div className="field-hint">Si activé, impossible de compter sans photo</div>
                </div>
                <div className={`toggle-box ${requirePhoto ? "checked" : ""}`}>
                  {requirePhoto ? "✓" : ""}
                </div>
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="room-pwd-edit">
                CHANGER LE MOT DE PASSE DE LA SALLE (OPTIONNEL)
              </label>
              <input
                id="room-pwd-edit"
                type="password"
                className="nb-input"
                placeholder="Laisser vide pour garder l'actuel"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>

            <div style={{ marginTop: 16 }}>
              <button
                type="button"
                className="nb-btn nb-btn-primary nb-btn-lg nb-btn-block"
                onClick={saveAll}
                disabled={saving}
              >
                {saving ? "ENREGISTREMENT..." : "ENREGISTRER LES MODIFICATIONS"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
