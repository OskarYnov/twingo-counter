import { useEffect, useState } from "react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import AuthPage from "./pages/AuthPage";
import LobbyPage from "./pages/LobbyPage";
import ProfilePage from "./pages/ProfilePage";
import RoomPage from "./pages/RoomPage";
import { TwingoFaceIcon, UserIcon } from "./components/Icons";

function parseHashRoute() {
  const hash = window.location.hash.replace(/^#\/?/, "");
  if (hash.startsWith("room/")) {
    const code = hash.slice(5).trim().toUpperCase();
    if (code) return { view: "room", code };
  }
  if (hash === "profile") return { view: "profile" };
  return { view: "lobby" };
}

function AppShell() {
  const { user, loading, logout } = useAuth();
  const [route, setRoute] = useState(parseHashRoute);

  useEffect(() => {
    const onHash = () => setRoute(parseHashRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  function navigate(next) {
    if (next.view === "room") {
      window.location.hash = `#/room/${next.code}`;
    } else if (next.view === "profile") {
      window.location.hash = "#/profile";
    } else {
      window.location.hash = "#/";
    }
    setRoute(next);
  }

  if (loading) {
    return (
      <div className="app-shell">
        <main className="container container-narrow">
          <div className="nb-card nb-card-yellow" style={{ textAlign: "center", marginTop: 40 }}>
            <strong>DÉMARRAGE DU COMPTEUR DE TWINGOS...</strong>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <button
          type="button"
          className="brand-btn"
          onClick={() => navigate({ view: "lobby" })}
        >
          <span className="brand-badge">
            <TwingoFaceIcon size={26} />
          </span>
          <span>
            <span className="brand-title">TWINGO COUNTER</span>
            <span className="brand-sub">ROADTRIP EDITION</span>
          </span>
        </button>

        {user && (
          <div className="topbar-actions">
            <button
              type="button"
              className="nb-btn nb-btn-sm"
              onClick={() => navigate({ view: "profile" })}
            >
              <UserIcon size={15} />
              {user.username}
            </button>
            <button type="button" className="nb-btn nb-btn-sm nb-btn-dark" onClick={logout}>
              SORTIR
            </button>
          </div>
        )}
      </header>

      {!user ? (
        <AuthPage />
      ) : route.view === "profile" ? (
        <ProfilePage onBack={() => navigate({ view: "lobby" })} />
      ) : route.view === "room" ? (
        <RoomPage code={route.code} onBack={() => navigate({ view: "lobby" })} />
      ) : (
        <LobbyPage onOpenRoom={(code) => navigate({ view: "room", code })} />
      )}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}
