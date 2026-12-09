import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { compressImageFile } from "../utils/imageCompress";
import {
  computeRulePreviewPoints,
  formatKb,
  formatPoints,
  formatRuleBadge,
  getColorMeta,
} from "../utils/format";
import { CameraIcon } from "./Icons";

export default function CaptureModal({ room, onClose, onSubmitted }) {
  const enabledRules = room.rules.filter((r) => r.enabled);
  const [selectedRuleId, setSelectedRuleId] = useState(enabledRules[0]?.id || "twingo_normale");
  const [streakCount, setStreakCount] = useState(2);
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState(null);
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const fileInputRef = useRef(null);

  const selectedRule = enabledRules.find((r) => r.id === selectedRuleId) || enabledRules[0];
  const previewPoints = selectedRule ? computeRulePreviewPoints(selectedRule, streakCount) : 1;

  useEffect(() => {
    return () => {
      if (photo?.previewUrl) URL.revokeObjectURL(photo.previewUrl);
    };
  }, [photo]);

  async function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    setCompressing(true);
    try {
      const compressed = await compressImageFile(file);
      if (photo?.previewUrl) URL.revokeObjectURL(photo.previewUrl);
      setPhoto(compressed);
    } catch {
      setError("Impossible de traiter cette image. Essaie un autre cliché.");
    } finally {
      setCompressing(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!selectedRule) return;
    if (room.requirePhoto && !photo) {
      setError("Photo obligatoire dans cette salle ! Prends une photo avant de valider.");
      return;
    }

    setError("");
    setSubmitting(true);
    try {
      let photoFilename = null;
      if (photo) {
        const up = await api.uploadPhoto(room.code, photo.blob, photo.filename);
        photoFilename = up.filename;
      }
      const res = await api.addCapture(room.code, {
        ruleId: selectedRule.id,
        streakCount: selectedRule.type === "exponential" ? streakCount : null,
        photoFilename,
        note: note.trim() || null,
      });
      onSubmitted?.(res);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-header">
          <h2 className="modal-title">TWINGO REPÉRÉE !</h2>
          <button type="button" className="nb-btn nb-btn-sm" onClick={onClose}>
            FERMER
          </button>
        </div>

        {error && <div className="nb-alert nb-alert-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="field">
            <span className="field-label">1. CHOISIS LA RÈGLE</span>
            <div className="rule-list">
              {enabledRules.map((rule) => {
                const isSelected = rule.id === selectedRule?.id;
                const tint = getColorMeta(rule.color);
                return (
                  <button
                    key={rule.id}
                    type="button"
                    className={`rule-option ${isSelected ? "selected" : ""}`}
                    onClick={() => {
                      setSelectedRuleId(rule.id);
                      if (rule.type === "exponential") {
                        setStreakCount(Math.max(rule.minCount ?? 2, Math.min(streakCount, rule.maxCount ?? 8)));
                      }
                    }}
                  >
                    <div>
                      <div className="rule-option-title">{rule.label}</div>
                      {rule.description && <div className="rule-option-desc">{rule.description}</div>}
                    </div>
                    <span
                      className="nb-sticker"
                      style={{ background: tint.bg, color: tint.ink }}
                    >
                      {formatRuleBadge(rule)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {selectedRule?.type === "exponential" && (
            <div className="stepper-box">
              <div>
                <div className="field-label">COMBIEN À LA SUITE (X) ?</div>
                <div className="field-hint">
                  Formule : {selectedRule.base ?? 2}^{streakCount} ={" "}
                  <strong>{formatPoints(previewPoints)} PTS</strong>
                </div>
              </div>
              <div className="stepper-controls">
                <button
                  type="button"
                  className="nb-btn nb-btn-sm"
                  disabled={streakCount <= (selectedRule.minCount ?? 2)}
                  onClick={() => setStreakCount((n) => n - 1)}
                >
                  -
                </button>
                <span className="stepper-val">{streakCount}</span>
                <button
                  type="button"
                  className="nb-btn nb-btn-sm"
                  disabled={streakCount >= (selectedRule.maxCount ?? 8)}
                  onClick={() => setStreakCount((n) => n + 1)}
                >
                  +
                </button>
              </div>
            </div>
          )}

          <div className="field" style={{ marginTop: 14 }}>
            <span className="field-label">
              2. PREUVE PHOTO {room.requirePhoto ? "(OBLIGATOIRE)" : "(OPTIONNELLE)"}
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              style={{ display: "none" }}
            />
            <button
              type="button"
              className="nb-btn nb-btn-blue nb-btn-block"
              onClick={() => fileInputRef.current?.click()}
              disabled={compressing}
            >
              <CameraIcon size={18} />
              {compressing
                ? "COMPRESSION EN COURS..."
                : photo
                ? "CHANGER LA PHOTO"
                : "PRENDRE / AJOUTER UNE PHOTO"}
            </button>

            {photo && (
              <div className="photo-preview-box">
                <img src={photo.previewUrl} alt="Aperçu Twingo" className="photo-preview-img" />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 800, fontSize: "0.86rem" }}>Photo optimisée prête</div>
                  <div className="field-hint">
                    {formatKb(photo.originalBytes)} → <strong>{formatKb(photo.compressedBytes)}</strong>
                  </div>
                </div>
                <button
                  type="button"
                  className="nb-btn nb-btn-sm nb-btn-danger"
                  onClick={() => setPhoto(null)}
                >
                  SUPPR.
                </button>
              </div>
            )}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="capture-note">
              3. NOTE RAPIDE (OPTIONNEL)
            </label>
            <input
              id="capture-note"
              className="nb-input"
              maxLength={120}
              placeholder="Ex. : Twingo rose fluo garée devant la boulangerie"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <div style={{ marginTop: 18 }}>
            <button
              type="submit"
              className="nb-btn nb-btn-primary nb-btn-lg nb-btn-block"
              disabled={submitting || compressing}
            >
              {submitting
                ? "ENVOI EN COURS..."
                : `VALIDER +${formatPoints(previewPoints)} PT${previewPoints > 1 ? "S" : ""}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
