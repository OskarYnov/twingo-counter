import { useState } from "react";
import { useAuth } from "../context/AuthContext";
import { TWINGO_PALETTE } from "../utils/format";
import { LockIcon, TwingoFaceIcon } from "../components/Icons";

export default function AuthPage() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState("login");
  const [identifier, setIdentifier] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [favoriteColor, setFavoriteColor] = useState("indien");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (mode === "login") {
        await login({ identifier, password });
      } else {
        await register({ username, email, password, favoriteColor });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="container container-narrow">
      <div className="auth-hero">
        <div
          className="brand-badge"
          style={{
            width: 72,
            height: 72,
            margin: "0 auto",
            background: "var(--indien)",
            boxShadow: "var(--shadow-md)",
          }}
        >
          <TwingoFaceIcon size={48} />
        </div>
        <h1 className="auth-title">COMPTEUR DE TWINGOS</h1>
        <p className="auth-subtitle">
          Crée une salle privée avec mot de passe, joue en duel ou entre potes sur la route.
        </p>
        <div className="row-gap" style={{ justifyContent: "center", marginTop: 10 }}>
          <span className="nb-sticker nb-sticker-tilt" style={{ background: "var(--coriandre)" }}>
            DOUBLE COULEUR +2
          </span>
          <span className="nb-sticker" style={{ background: "var(--indien)" }}>
            FLOCAGE +2
          </span>
          <span className="nb-sticker nb-sticker-tilt" style={{ background: "var(--corail)", color: "#fff" }}>
            SUITE 2^X
          </span>
        </div>
      </div>

      <section className="nb-card">
        <div className="nb-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            className={`nb-tab ${mode === "login" ? "active" : ""}`}
            onClick={() => {
              setMode("login");
              setError("");
            }}
          >
            CONNEXION
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            className={`nb-tab ${mode === "register" ? "active" : ""}`}
            onClick={() => {
              setMode("register");
              setError("");
            }}
          >
            INSCRIPTION
          </button>
        </div>

        {error && <div className="nb-alert nb-alert-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          {mode === "login" ? (
            <div className="field">
              <label className="field-label" htmlFor="login-id">
                EMAIL OU PSEUDO
              </label>
              <input
                id="login-id"
                className="nb-input"
                autoComplete="username"
                required
                placeholder="oskar@exemple.fr ou Oskar"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
              />
            </div>
          ) : (
            <>
              <div className="field">
                <label className="field-label" htmlFor="reg-username">
                  PSEUDO
                </label>
                <input
                  id="reg-username"
                  className="nb-input"
                  autoComplete="username"
                  required
                  minLength={2}
                  maxLength={24}
                  placeholder="Ex. : Oskar"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="reg-email">
                  ADRESSE EMAIL
                </label>
                <input
                  id="reg-email"
                  type="email"
                  className="nb-input"
                  autoComplete="email"
                  required
                  placeholder="toi@exemple.fr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </>
          )}

          <div className="field">
            <label className="field-label" htmlFor="auth-pwd">
              MOT DE PASSE
            </label>
            <input
              id="auth-pwd"
              type="password"
              className="nb-input"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              required
              minLength={mode === "register" ? 8 : 1}
              maxLength={128}
              placeholder={mode === "register" ? "Minimum 8 caractères" : "Ton mot de passe"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {mode === "register" && (
              <span className="field-hint">
                Chiffré côté serveur en scrypt (KDF memory-hard, 32 MiB) avec sel unique.
              </span>
            )}
          </div>

          {mode === "register" && (
            <div className="field">
              <span className="field-label">TA COULEUR TWINGO MK1</span>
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
          )}

          <div style={{ marginTop: 18 }}>
            <button
              type="submit"
              className="nb-btn nb-btn-primary nb-btn-lg nb-btn-block"
              disabled={busy}
            >
              <LockIcon size={18} />
              {busy
                ? "CHARGEMENT..."
                : mode === "login"
                ? "SE CONNECTER"
                : "CRÉER MON COMPTE"}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
