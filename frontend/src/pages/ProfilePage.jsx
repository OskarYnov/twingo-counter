import { useState } from "react";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { formatPoints, TWINGO_PALETTE } from "../utils/format";
import { ArrowLeftIcon } from "../components/Icons";

export default function ProfilePage({ onBack }) {
  const { user, stats, setUser, logout, logoutAll } = useAuth();

  const [username, setUsername] = useState(user.username);
  const [email, setEmail] = useState(user.email);
  const [favoriteColor, setFavoriteColor] = useState(user.favoriteColor || "indien");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [deletePassword, setDeletePassword] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function handleUpdateProfile(e) {
    e.preventDefault();
    setError("");
    setSuccess("");
    setBusy(true);
    try {
      const res = await api.updateProfile({ username, email, favoriteColor });
      setUser(res.user);
      setSuccess("Profil mis à jour !");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePassword(e) {
    e.preventDefault();
    setError("");
    setSuccess("");
    setBusy(true);
    try {
      await api.changePassword({ currentPassword, newPassword });
      await logout();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function handleDeleteAccount(e) {
    e.preventDefault();
    if (!window.confirm("Supprimer définitivement ton compte et toutes tes captures ?")) {
      return;
    }
    setError("");
    setBusy(true);
    try {
      await api.deleteAccount(deletePassword);
      setUser(null);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <main className="container container-narrow">
      <div className="row-gap" style={{ marginBottom: 16 }}>
        <button type="button" className="nb-btn nb-btn-sm" onClick={onBack}>
          <ArrowLeftIcon size={16} /> RETOUR
        </button>
        <h1 style={{ margin: 0, fontSize: "1.4rem", textTransform: "uppercase" }}>MON COMPTE</h1>
      </div>

      {stats && (
        <div className="stats-grid">
          <div className="stat-card" style={{ background: "var(--indien)" }}>
            <div className="stat-num">{formatPoints(stats.totalPoints)}</div>
            <div className="stat-label">PTS TOTAL</div>
          </div>
          <div className="stat-card">
            <div className="stat-num">{stats.totalCaptures}</div>
            <div className="stat-label">CAPTURES</div>
          </div>
          <div className="stat-card">
            <div className="stat-num">{stats.roomsCount}</div>
            <div className="stat-label">SALLES</div>
          </div>
        </div>
      )}

      {error && <div className="nb-alert nb-alert-error">{error}</div>}
      {success && <div className="nb-alert nb-alert-success">{success}</div>}

      <section className="nb-card">
        <h2 style={{ marginTop: 0, fontSize: "1.05rem", textTransform: "uppercase" }}>
          INFORMATIONS DU PROFIL
        </h2>
        <form onSubmit={handleUpdateProfile}>
          <div className="field">
            <label className="field-label" htmlFor="prof-username">
              PSEUDO
            </label>
            <input
              id="prof-username"
              className="nb-input"
              required
              minLength={2}
              maxLength={24}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="prof-email">
              EMAIL
            </label>
            <input
              id="prof-email"
              type="email"
              className="nb-input"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="field">
            <span className="field-label">COULEUR PRÉFÉRÉE</span>
            <div className="swatch-grid">
              {Object.entries(TWINGO_PALETTE).map(([key, meta]) => (
                <button
                  key={key}
                  type="button"
                  className={`swatch-btn ${favoriteColor === key ? "selected" : ""}`}
                  onClick={() => setFavoriteColor(key)}
                >
                  <span className="swatch-dot" style={{ background: meta.bg }} />
                  {meta.label}
                </button>
              ))}
            </div>
          </div>
          <div style={{ marginTop: 14 }}>
            <button type="submit" className="nb-btn nb-btn-primary nb-btn-block" disabled={busy}>
              ENREGISTRER LE PROFIL
            </button>
          </div>
        </form>
      </section>

      <section className="nb-card">
        <h2 style={{ marginTop: 0, fontSize: "1.05rem", textTransform: "uppercase" }}>
          SÉCURITÉ & MOT DE PASSE
        </h2>
        <form onSubmit={handleChangePassword}>
          <div className="field">
            <label className="field-label" htmlFor="pwd-current">
              MOT DE PASSE ACTUEL
            </label>
            <input
              id="pwd-current"
              type="password"
              className="nb-input"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="pwd-new">
              NOUVEAU MOT DE PASSE
            </label>
            <input
              id="pwd-new"
              type="password"
              className="nb-input"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <div className="row-gap" style={{ marginTop: 14 }}>
            <button type="submit" className="nb-btn nb-btn-yellow" disabled={busy}>
              MODIFIER LE MOT DE PASSE
            </button>
            <button type="button" className="nb-btn" onClick={logoutAll}>
              DÉCONNECTER TOUS LES APPAREILS
            </button>
          </div>
        </form>
      </section>

      <section className="nb-card" style={{ background: "#fff0ef" }}>
        <h2 style={{ marginTop: 0, fontSize: "1.05rem", textTransform: "uppercase" }}>
          ZONE DANGER — SUPPRIMER MON COMPTE
        </h2>
        <form onSubmit={handleDeleteAccount}>
          <div className="field">
            <label className="field-label" htmlFor="del-pwd">
              CONFIRME TON MOT DE PASSE
            </label>
            <input
              id="del-pwd"
              type="password"
              className="nb-input"
              required
              placeholder="Mot de passe actuel"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
            />
          </div>
          <div style={{ marginTop: 12 }}>
            <button type="submit" className="nb-btn nb-btn-danger nb-btn-block" disabled={busy}>
              SUPPRIMER DÉFINITIVEMENT MON COMPTE
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
