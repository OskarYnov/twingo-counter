import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "../api/client";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadSession = useCallback(async () => {
    try {
      const data = await api.getMe();
      setUser(data.user);
      setStats(data.stats);
    } catch {
      setUser(null);
      setStats(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  const register = useCallback(async (payload) => {
    const data = await api.register(payload);
    setUser(data.user);
    setStats({ roomsCount: 0, totalCaptures: 0, totalPoints: 0 });
    return data.user;
  }, []);

  const login = useCallback(async (payload) => {
    const data = await api.login(payload);
    setUser(data.user);
    await loadSession();
    return data.user;
  }, [loadSession]);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      setUser(null);
      setStats(null);
    }
  }, []);

  const logoutAll = useCallback(async () => {
    try {
      await api.logoutAll();
    } finally {
      setUser(null);
      setStats(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        stats,
        loading,
        setUser,
        refreshProfile: loadSession,
        register,
        login,
        logout,
        logoutAll,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth doit être utilisé dans AuthProvider");
  return ctx;
}
