const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

let refreshPromise = null;

async function refreshSession() {
  if (!refreshPromise) {
    refreshPromise = fetch(`${API_BASE}/api/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: { "X-Requested-With": "TwingoApp" },
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

export async function apiRequest(path, { method = "GET", body, retryAuth = true } = {}) {
  const headers = {
    "X-Requested-With": "TwingoApp",
  };
  let payload;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    credentials: "include",
    headers,
    body: payload,
  });

  // Tentative silencieuse de refresh sur 401 (sauf routes auth)
  if (res.status === 401 && retryAuth && !path.startsWith("/api/auth/")) {
    const ok = await refreshSession();
    if (ok) {
      return apiRequest(path, { method, body, retryAuth: false });
    }
  }

  const isJson = res.headers.get("content-type")?.includes("application/json");
  const data = isJson ? await res.json() : null;

  if (!res.ok) {
    const err = new Error(data?.error || `Erreur serveur (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  // Auth
  register: (payload) => apiRequest("/api/auth/register", { method: "POST", body: payload }),
  login: (payload) => apiRequest("/api/auth/login", { method: "POST", body: payload }),
  logout: () => apiRequest("/api/auth/logout", { method: "POST" }),
  logoutAll: () => apiRequest("/api/auth/logout-all", { method: "POST" }),

  // User CRUD
  getMe: () => apiRequest("/api/users/me"),
  updateProfile: (payload) => apiRequest("/api/users/me", { method: "PATCH", body: payload }),
  changePassword: (payload) =>
    apiRequest("/api/users/me/password", { method: "PATCH", body: payload }),
  deleteAccount: (password) =>
    apiRequest("/api/users/me", { method: "DELETE", body: { password } }),

  // Catalog
  getRulesCatalog: () => apiRequest("/api/rules/catalog"),

  // Rooms
  listRooms: () => apiRequest("/api/rooms"),
  createRoom: (payload) => apiRequest("/api/rooms", { method: "POST", body: payload }),
  joinRoom: (payload) => apiRequest("/api/rooms/join", { method: "POST", body: payload }),
  getRoom: (code) => apiRequest(`/api/rooms/${encodeURIComponent(code)}`),
  getMoreCaptures: (code, before) =>
    apiRequest(`/api/rooms/${encodeURIComponent(code)}/captures?limit=30&before=${before}`),
  addCapture: (code, payload) =>
    apiRequest(`/api/rooms/${encodeURIComponent(code)}/captures`, { method: "POST", body: payload }),
  contestCapture: (code, captureId) =>
    apiRequest(`/api/rooms/${encodeURIComponent(code)}/captures/${captureId}/contest`, {
      method: "POST",
    }),
  voteCapture: (code, captureId, vote) =>
    apiRequest(`/api/rooms/${encodeURIComponent(code)}/captures/${captureId}/vote`, {
      method: "POST",
      body: { vote },
    }),
  updateRoomRules: (code, rules) =>
    apiRequest(`/api/rooms/${encodeURIComponent(code)}/rules`, {
      method: "PATCH",
      body: { rules },
    }),
  updateRoomSettings: (code, payload) =>
    apiRequest(`/api/rooms/${encodeURIComponent(code)}/settings`, {
      method: "PATCH",
      body: payload,
    }),
  leaveRoom: (code) =>
    apiRequest(`/api/rooms/${encodeURIComponent(code)}/leave`, { method: "POST" }),
  deleteRoom: (code) =>
    apiRequest(`/api/rooms/${encodeURIComponent(code)}`, { method: "DELETE" }),

  // Uploads sécurisés
  uploadPhoto: (code, blob, filename = "twingo.webp") => {
    const form = new FormData();
    form.append("photo", blob, filename);
    return apiRequest(`/api/uploads/${encodeURIComponent(code)}`, { method: "POST", body: form });
  },
};

export function mediaUrl(path) {
  if (!path) return null;
  return `${API_BASE}${path}`;
}
