import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";
import { formatPoints, getColorMeta } from "../utils/format";
import { LockIcon, PlusIcon } from "../components/Icons";

export default function LobbyPage({ onOpenRoom }) {
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Création salle privée
  const [createName, setCreateName] = useState("");
  const [createPwd, setCreatePwd] = useState("");
  const [requirePhoto, setRequirePhoto] = useState(false);
  const [creating, setCreating] = useState(false);

  // Rejoindre salle privée
  const [joinCode, setJoinCode] = useState("");
  const [joinPwd, setJoinPwd] = useState("");
  const [joining, setJoining] = useState(false);

  const fetchRooms = useCallback(async () => {
    try {
      const data = await api.listRooms();
      setRooms(data.rooms || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRooms();
  }, [fetchRooms]);

  async function handleCreate(e) {
    e.preventDefault();
    setError("");
    setCreating(true);
    try {
      const res = await api.createRoom({
        name: createName.trim(),
        password: createPwd,
        requirePhoto,
      });
      onOpenRoom(res.room.code);
    } catch (err) {
      setError(err.message);
    } finally {
      setCreating(false);
    }
  }

  async function handleJoin(e) {
    e.preventDefault();
    setError("");
    setJoining(true);
    try {
      const res = await api.joinRoom({
        code: joinCode.trim().toUpperCase(),
        password: joinPwd,
      });
      onOpenRoom(res.room.code);
    } catch (err) {
      setError(err.message);
    } finally {
      setJoining(false);
    }
  }

  return (
    <main className="container">
      {error && <div className="nb-alert nb-alert-error">{error}</div>}

      <div className="lobby-grid">
        <section className="nb-card">
          <div className="row-gap" style={{ justifyContent: "space-between", marginBottom: 12 }}>
            <h2 style={{ margin: 0, fontSize: "1.15rem", textTransform: "uppercase" }}>
              CRÉER UNE SALLE PRIVÉE
            </h2>
            <span className="nb-sticker" style={{ background: "var(--coriandre)" }}>
              <LockIcon size={13} /> PRIVÉE
            </span>
          </div>

          <form onSubmit={handleCreate}>
            <div className="field">
              <label className="field-label" htmlFor="create-room-name">
                NOM DE LA PARTIE
              </label>
              <input
                id="create-room-name"
                className="nb-input"
                required
                minLength={2}
                maxLength={40}
                placeholder="Ex. : Roadtrip avec ma copine"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="create-room-pwd">
                MOT DE PASSE DE LA SALLE
              </label>
              <input
                id="create-room-pwd"
                type="password"
                className="nb-input"
                required
                minLength={4}
                maxLength={64}
                placeholder="Min. 4 caractères"
                value={createPwd}
                onChange={(e) => setCreatePwd(e.target.value)}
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
                  <div style={{ fontWeight: 800, fontSize: "0.9rem" }}>Photo obligatoire</div>
                  <div className="field-hint">Sinon la preuve photo reste optionnelle</div>
                </div>
                <div className={`toggle-box ${requirePhoto ? "checked" : ""}`}>
                  {requirePhoto ? "✓" : ""}
                </div>
              </div>
            </div>

            <div style={{ marginTop: 14 }}>
              <button
                type="submit"
                className="nb-btn nb-btn-primary nb-btn-block"
                disabled={creating}
              >
                <PlusIcon size={18} />
                {creating ? "CRÉATION..." : "CRÉER LA SALLE"}
              </button>
            </div>
          </form>
        </section>

        <section className="nb-card">
          <div className="row-gap" style={{ justifyContent: "space-between", marginBottom: 12 }}>
            <h2 style={{ margin: 0, fontSize: "1.15rem", textTransform: "uppercase" }}>
              REJOINDRE UNE SALLE
            </h2>
            <span className="nb-sticker" style={{ background: "var(--outremer)", color: "#fff" }}>
              CODE + MDP
            </span>
          </div>

          <form onSubmit={handleJoin}>
            <div className="field">
              <label className="field-label" htmlFor="join-room-code">
                CODE DE LA SALLE
              </label>
              <input
                id="join-room-code"
                className="nb-input nb-input-code"
                required
                maxLength={8}
                placeholder="EX: TW93AB"
                value={joinCode}
                onChange={(e) =>
                  setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))
                }
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="join-room-pwd">
                MOT DE PASSE
              </label>
              <input
                id="join-room-pwd"
                type="password"
                className="nb-input"
                required
                placeholder="Mot de passe défini par l'hôte"
                value={joinPwd}
                onChange={(e) => setJoinPwd(e.target.value)}
              />
            </div>

            <div style={{ marginTop: 14 }}>
              <button
                type="submit"
                className="nb-btn nb-btn-blue nb-btn-block"
                disabled={joining}
              >
                <LockIcon size={16} />
                {joining ? "CONNEXION..." : "ENTRER DANS LA SALLE"}
              </button>
            </div>
          </form>
        </section>
      </div>

      <div className="section-header">
        <h2 className="section-title">MES SALLES ({rooms.length})</h2>
      </div>

      {loading ? (
        <div className="empty-box">Chargement de tes salles...</div>
      ) : rooms.length === 0 ? (
        <div className="empty-box">
          Aucune salle pour l'instant. Crée une salle privée ci-dessus et partage le code + mot de
          passe à ta copine ou tes potes !
        </div>
      ) : (
        <div className="room-list">
          {rooms.map((r) => {
            const color = getColorMeta(r.myColor);
            return (
              <button
                key={r.id}
                type="button"
                className="room-item"
                onClick={() => onOpenRoom(r.code)}
              >
                <div>
                  <div className="room-item-title">{r.name}</div>
                  <div className="room-item-meta">
                    <span className="nb-sticker" style={{ background: "var(--ink)", color: "var(--indien)" }}>
                      {r.code}
                    </span>
                    <span className="nb-sticker" style={{ background: color.bg, color: color.ink }}>
                      {r.memberCount} JOUEUR{r.memberCount > 1 ? "S" : ""}
                    </span>
                    {r.isHost && (
                      <span className="nb-sticker" style={{ background: "var(--indien)" }}>
                        HÔTE
                      </span>
                    )}
                    {r.requirePhoto && <span className="nb-sticker">PHOTO OBLIGATOIRE</span>}
                  </div>
                </div>
                <div className="room-item-score">
                  <div className="room-item-score-num">{formatPoints(r.myScore)}</div>
                  <div className="field-hint">
                    MON SCORE / {formatPoints(r.totalPoints)} TOT.
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </main>
  );
}
