import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, mediaUrl } from "../api/client";
import { createAuthenticatedSocket } from "../api/socket";
import { useAuth } from "../context/AuthContext";
import { formatPoints, getColorMeta, timeAgo } from "../utils/format";
import Odometer from "../components/Odometer";
import CaptureModal from "../components/CaptureModal";
import RulesModal from "../components/RulesModal";
import {
  ArrowLeftIcon,
  CopyIcon,
  FlagIcon,
  PlusIcon,
  SlidersIcon,
} from "../components/Icons";

export default function RoomPage({ code, onBack }) {
  const { user } = useAuth();
  const [room, setRoom] = useState(null);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [showCaptureModal, setShowCaptureModal] = useState(false);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [lightboxCapture, setLightboxCapture] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const toastTimer = useRef(null);

  const notify = useCallback((msg) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3500);
  }, []);

  const fetchRoom = useCallback(async () => {
    try {
      const data = await api.getRoom(code);
      setRoom(data.room);
      setHasMore((data.room.captures?.length || 0) >= 40);
      setError("");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [code]);

  useEffect(() => {
    fetchRoom();
  }, [fetchRoom]);

  // Connexion temps réel Socket.io authentifiée avec mises à jour delta
  useEffect(() => {
    const socket = createAuthenticatedSocket();

    socket.on("connect", () => {
      setConnected(true);
      socket.emit("room:subscribe", { code }, (res) => {
        if (res?.members) {
          setRoom((prev) => (prev ? { ...prev, members: res.members } : prev));
        }
      });
    });

    socket.on("disconnect", () => setConnected(false));

    socket.on("room:members", ({ code: evCode, members }) => {
      if (evCode !== code) return;
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              members,
              totalPoints:
                Math.round(members.reduce((s, m) => s + m.score, 0) * 100) / 100,
            }
          : prev
      );
    });

    socket.on("capture:created", ({ capture, members }) => {
      setRoom((prev) => {
        if (!prev) return prev;
        const exists = prev.captures.some((c) => c.id === capture.id);
        const captures = exists ? prev.captures : [capture, ...prev.captures];
        return {
          ...prev,
          members,
          totalPoints:
            Math.round(members.reduce((s, m) => s + m.score, 0) * 100) / 100,
          captures,
        };
      });
    });

    socket.on("capture:updated", ({ capture, members }) => {
      setRoom((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          members,
          totalPoints:
            Math.round(members.reduce((s, m) => s + m.score, 0) * 100) / 100,
          captures: prev.captures.map((c) => (c.id === capture.id ? capture : c)),
        };
      });
    });

    socket.on("vote:resolved", ({ rejected }) => {
      notify(
        rejected
          ? "Vote terminé : capture refusée, points retirés !"
          : "Vote terminé : capture validée !"
      );
    });

    socket.on("room:rules_updated", ({ code: evCode, rules }) => {
      if (evCode !== code) return;
      setRoom((prev) => (prev ? { ...prev, rules } : prev));
      notify("Les règles de la salle ont été mises à jour.");
    });

    socket.on("room:settings_updated", ({ code: evCode, name, requirePhoto }) => {
      if (evCode !== code) return;
      setRoom((prev) => (prev ? { ...prev, name, requirePhoto } : prev));
    });

    socket.on("room:deleted", ({ code: evCode }) => {
      if (evCode !== code) return;
      onBack();
    });

    return () => {
      socket.emit("room:unsubscribe", { code });
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [code, notify, onBack]);

  const myMember = useMemo(
    () => room?.members.find((m) => m.id === user.id),
    [room, user.id]
  );
  const isHost = Boolean(myMember?.isHost);

  async function handleCopyCode() {
    const shareText = `Rejoins ma salle "${room.name}" sur Compteur de Twingos — Code : ${room.code}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Compteur de Twingos", text: shareText });
        return;
      }
      await navigator.clipboard.writeText(room.code);
      notify(`Code ${room.code} copié ! Partage-le avec le mot de passe.`);
    } catch {
      notify(`Code de la salle : ${room.code}`);
    }
  }

  async function handleContest(capture) {
    if (
      !window.confirm(
        `Contester la capture de ${capture.username} (+${formatPoints(capture.points)} pts) ?`
      )
    ) {
      return;
    }
    try {
      await api.contestCapture(room.code, capture.id);
    } catch (err) {
      notify(err.message);
    }
  }

  async function handleVote(captureId, vote) {
    try {
      await api.voteCapture(room.code, captureId, vote);
    } catch (err) {
      notify(err.message);
    }
  }

  async function handleLoadMore() {
    if (!room?.captures.length) return;
    setLoadingMore(true);
    try {
      const oldest = room.captures[room.captures.length - 1].createdAt;
      const data = await api.getMoreCaptures(room.code, oldest);
      const older = data.captures || [];
      setHasMore(older.length >= 30);
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              captures: [
                ...prev.captures,
                ...older.filter((o) => !prev.captures.some((c) => c.id === o.id)),
              ],
            }
          : prev
      );
    } catch (err) {
      notify(err.message);
    } finally {
      setLoadingMore(false);
    }
  }

  async function handleLeave() {
    if (!window.confirm("Quitter cette salle ?")) return;
    await api.leaveRoom(room.code);
    onBack();
  }

  async function handleDeleteRoom() {
    if (!window.confirm("Supprimer définitivement cette salle et tout son historique ?")) return;
    await api.deleteRoom(room.code);
    onBack();
  }

  if (loading) {
    return (
      <main className="container">
        <div className="empty-box">Chargement de la salle...</div>
      </main>
    );
  }

  if (error || !room) {
    return (
      <main className="container">
        <div className="nb-alert nb-alert-error">{error || "Salle introuvable"}</div>
        <button type="button" className="nb-btn" onClick={onBack}>
          <ArrowLeftIcon size={16} /> RETOUR AU LOBBY
        </button>
      </main>
    );
  }

  return (
    <main className="container container-room">
      <div className="row-gap" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <button type="button" className="nb-btn nb-btn-sm" onClick={onBack}>
          <ArrowLeftIcon size={16} /> SALLES
        </button>
        <div className="row-gap">
          <span
            className="nb-sticker"
            style={{ background: connected ? "var(--coriandre)" : "var(--corail)", color: connected ? "#111" : "#fff" }}
          >
            {connected ? "● LIVE" : "● HORS LIGNE"}
          </span>
          <button
            type="button"
            className="nb-btn nb-btn-sm"
            onClick={() => setShowRulesModal(true)}
          >
            <SlidersIcon size={15} /> RÈGLES
          </button>
        </div>
      </div>

      {toast && <div className="nb-alert nb-alert-success">{toast}</div>}

      {/* Bandeau Salle + Odomètre Global */}
      <section className="room-banner">
        <div className="room-banner-top">
          <div>
            <h1 className="room-title">{room.name}</h1>
            <div className="row-gap" style={{ marginTop: 4 }}>
              <span className="nb-sticker">SALLE PRIVÉE</span>
              {room.requirePhoto && <span className="nb-sticker">PHOTO OBLIGATOIRE</span>}
            </div>
          </div>
          <button
            type="button"
            className="code-pill"
            onClick={handleCopyCode}
            title="Partager le code"
          >
            {room.code}
            <CopyIcon size={15} />
          </button>
        </div>

        <div className="odometer-wrap">
          <div>
            <div className="field-label">TOTAL TWINGOS SALLE</div>
            <div className="field-hint">
              {room.members.length} joueur{room.members.length > 1 ? "s" : ""} ·{" "}
              {room.rules.filter((r) => r.enabled).length} règles actives
            </div>
          </div>
          <Odometer value={room.totalPoints} />
        </div>
      </section>

      {/* Compteurs Individuels (Chacun son compteur !) */}
      <div className="section-header">
        <h2 className="section-title">COMPTEURS INDIVIDUELS</h2>
      </div>

      <section
        className={`counters-grid ${room.members.length === 1 ? "single-col-xs" : ""}`}
      >
        {room.members.map((member, index) => {
          const tint = getColorMeta(member.color);
          const isMe = member.id === user.id;
          const isLeader = index === 0 && member.score > 0;
          return (
            <article key={member.id} className="player-counter-card">
              <div className="player-counter-bar" style={{ background: tint.bg }} />
              <div className="player-counter-head">
                <span className="player-name" title={member.username}>
                  {member.username} {isMe ? "(TOI)" : ""}
                </span>
                <span
                  className={`online-dot ${member.online ? "on" : ""}`}
                  title={member.online ? "En ligne" : "Hors ligne"}
                />
              </div>

              <div className="player-big-score">{formatPoints(member.score)}</div>

              <div className="player-counter-foot">
                <span>
                  {member.captureCount} PRISE{member.captureCount > 1 ? "S" : ""}
                </span>
                {isLeader ? (
                  <span className="nb-sticker" style={{ background: "var(--indien)", padding: "1px 6px" }}>
                    #1 LEADER
                  </span>
                ) : (
                  <span>#{index + 1}</span>
                )}
              </div>
            </article>
          );
        })}
      </section>

      {/* Journal des captures */}
      <div className="section-header">
        <h2 className="section-title">JOURNAL DE ROUTE ({room.captures.length})</h2>
      </div>

      {room.captures.length === 0 ? (
        <div className="empty-box">
          Aucune Twingo repérée pour le moment. Appuie sur <strong>+ TWINGO REPÉRÉE</strong> en bas
          dès que tu en croises une !
        </div>
      ) : (
        <div className="feed-list">
          {room.captures.map((cap) => {
            const tint = getColorMeta(cap.playerColor);
            const isMine = cap.userId === user.id;
            const isContested = cap.status === "contested";
            const isRejected = cap.status === "rejected";
            const votes = cap.votes || {};
            const eligible = cap.eligibleVoters || [];
            const canVote = isContested && eligible.includes(user.id) && !votes[user.id];

            return (
              <article
                key={cap.id}
                className={`capture-card ${isContested ? "contested" : ""} ${
                  isRejected ? "rejected" : ""
                }`}
              >
                <div className="capture-row">
                  {cap.photoUrl && (
                    <img
                      src={mediaUrl(cap.photoUrl)}
                      alt={`Twingo par ${cap.username}`}
                      className="capture-thumb"
                      loading="lazy"
                      decoding="async"
                      onClick={() => setLightboxCapture(cap)}
                    />
                  )}

                  <div className="capture-body">
                    <div className="capture-author">
                      <span
                        className="swatch-dot"
                        style={{ background: tint.bg, width: 12, height: 12 }}
                      />
                      <span>{isMine ? "Toi" : cap.username}</span>
                    </div>

                    <div className="capture-meta">
                      <span className="nb-sticker">
                        {cap.ruleLabel}
                        {cap.streakCount ? ` (2^${cap.streakCount})` : ""}
                      </span>
                      <span>{timeAgo(cap.createdAt)}</span>
                      {isRejected && (
                        <span
                          className="nb-sticker"
                          style={{ background: "var(--corail)", color: "#fff" }}
                        >
                          REFUSÉE
                        </span>
                      )}
                    </div>

                    {cap.note && <p className="capture-note">« {cap.note} »</p>}
                  </div>

                  <div className="row-gap" style={{ flexDirection: "column", alignItems: "flex-end" }}>
                    <span className={`capture-points ${isRejected ? "rejected" : ""}`}>
                      {isRejected ? "0" : `+${formatPoints(cap.points)}`}
                    </span>
                    {cap.status === "valid" && !isMine && (
                      <button
                        type="button"
                        className="nb-btn nb-btn-sm"
                        onClick={() => handleContest(cap)}
                        title="Contester cette prise"
                      >
                        <FlagIcon size={13} /> CONTESTER
                      </button>
                    )}
                  </div>
                </div>

                {isContested && (
                  <div className="vote-box">
                    <div style={{ fontWeight: 800, fontSize: "0.85rem" }}>
                      CONTESTATION EN COURS ({Object.keys(votes).length}/{eligible.length} votes)
                    </div>
                    {canVote ? (
                      <div className="vote-actions">
                        <button
                          type="button"
                          className="nb-btn nb-btn-sm nb-btn-primary"
                          onClick={() => handleVote(cap.id, "keep")}
                        >
                          ✓ VALIDER LA TWINGO
                        </button>
                        <button
                          type="button"
                          className="nb-btn nb-btn-sm nb-btn-danger"
                          onClick={() => handleVote(cap.id, "reject")}
                        >
                          ✕ REFUSER (-{formatPoints(cap.points)})
                        </button>
                      </div>
                    ) : (
                      <div className="field-hint">
                        {isMine
                          ? "Les autres joueurs jugent ta prise..."
                          : "Ton vote est enregistré, en attente des autres joueurs."}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}

          {hasMore && (
            <button
              type="button"
              className="nb-btn nb-btn-block"
              onClick={handleLoadMore}
              disabled={loadingMore}
            >
              {loadingMore ? "CHARGEMENT..." : "CHARGER PLUS DE CAPTURES"}
            </button>
          )}
        </div>
      )}

      {/* Actions bas de page salle */}
      <hr className="divider-line" />
      <div className="row-gap" style={{ justifyContent: "space-between" }}>
        <button type="button" className="nb-btn nb-btn-sm" onClick={handleLeave}>
          QUITTER LA SALLE
        </button>
        {isHost && (
          <button type="button" className="nb-btn nb-btn-sm nb-btn-danger" onClick={handleDeleteRoom}>
            SUPPRIMER LA SALLE
          </button>
        )}
      </div>

      {/* Bouton flottant tactile mobile */}
      <div className="spot-dock">
        <div className="spot-dock-inner">
          <button
            type="button"
            className="spot-main-btn"
            onClick={() => setShowCaptureModal(true)}
          >
            <PlusIcon size={22} /> TWINGO REPÉRÉE !
          </button>
        </div>
      </div>

      {showCaptureModal && (
        <CaptureModal
          room={room}
          onClose={() => setShowCaptureModal(false)}
          onSubmitted={({ capture, members }) => {
            setRoom((prev) => {
              if (!prev) return prev;
              const exists = prev.captures.some((c) => c.id === capture.id);
              return {
                ...prev,
                members,
                totalPoints:
                  Math.round(members.reduce((s, m) => s + m.score, 0) * 100) / 100,
                captures: exists ? prev.captures : [capture, ...prev.captures],
              };
            });
          }}
        />
      )}

      {showRulesModal && (
        <RulesModal
          room={room}
          isHost={isHost}
          onClose={() => setShowRulesModal(false)}
          onUpdated={(patch) =>
            setRoom((prev) => (prev ? { ...prev, ...patch } : prev))
          }
        />
      )}

      {lightboxCapture && (
        <div className="modal-backdrop" onClick={() => setLightboxCapture(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">
                PREUVE — {lightboxCapture.username} (+{formatPoints(lightboxCapture.points)} PTS)
              </h2>
              <button
                type="button"
                className="nb-btn nb-btn-sm"
                onClick={() => setLightboxCapture(null)}
              >
                FERMER
              </button>
            </div>
            <img
              src={mediaUrl(lightboxCapture.photoUrl)}
              alt="Preuve Twingo"
              className="lightbox-img"
            />
            {lightboxCapture.note && (
              <p style={{ marginTop: 10, fontWeight: 700 }}>{lightboxCapture.note}</p>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
