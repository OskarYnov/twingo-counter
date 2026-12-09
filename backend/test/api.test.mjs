import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { io as ioClient } from "socket.io-client";

// Configure l'environnement de test AVANT l'import de l'app
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "twingo-test-"));
process.env.NODE_ENV = "test";
process.env.DATA_DIR = tmpDir;
process.env.UPLOAD_DIR = path.join(tmpDir, "uploads");
process.env.DB_PATH = ":memory:";

const { createApp } = await import("../src/app.js");
const { closeDatabase, getDb } = await import("../src/db/database.js");
const { clearAllVoteTimers } = await import("../src/services/roomService.js");
const { hashPassword, verifyPassword } = await import("../src/security/crypto.js");

let httpServer;
let io;
let baseUrl;

function extractCookies(res) {
  const raw = res.headers.getSetCookie?.() || [];
  const jar = {};
  for (const line of raw) {
    const [pair] = line.split(";");
    const idx = pair.indexOf("=");
    if (idx !== -1) {
      jar[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
    }
  }
  return jar;
}

function cookieHeader(jar) {
  return Object.entries(jar)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

async function api(method, endpoint, { body, cookies, csrf = true, bearer } = {}) {
  const headers = {};
  if (csrf) headers["X-Requested-With"] = "TwingoApp";
  if (cookies) headers["Cookie"] = cookieHeader(cookies);
  if (bearer) headers["Authorization"] = `Bearer ${bearer}`;
  let payload;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${endpoint}`, { method, headers, body: payload });
  const nextCookies = { ...(cookies || {}), ...extractCookies(res) };
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const data = isJson ? await res.json() : await res.text();
  return { status: res.status, headers: res.headers, data, cookies: nextCookies };
}

before(async () => {
  const created = createApp({ dbPath: ":memory:" });
  httpServer = created.httpServer;
  io = created.io;
  await new Promise((resolve) => {
    httpServer.listen(0, "127.0.0.1", () => {
      const addr = httpServer.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  clearAllVoteTimers();
  await new Promise((resolve) => io.close(() => httpServer.close(resolve)));
  closeDatabase();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("Sécurité & Cryptographie", () => {
  it("hache les mots de passe en scrypt PHC avec sel unique", async () => {
    const h1 = await hashPassword("MonSuperMdp!2026");
    const h2 = await hashPassword("MonSuperMdp!2026");
    assert.match(h1, /^\$scrypt\$N=\d+,r=8,p=1\$/);
    assert.notEqual(h1, h2, "Deux hash du même mot de passe doivent avoir des sels différents");
    assert.equal(await verifyPassword("MonSuperMdp!2026", h1), true);
    assert.equal(await verifyPassword("MauvaisMdp", h1), false);
  });

  it("envoie les en-têtes Helmet et masque X-Powered-By", async () => {
    const res = await api("GET", "/api/health");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-powered-by"), null);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("x-frame-options"), "DENY");
  });

  it("autorise les origines externes valides (LAN / tunnels) en CORS mais rejette les origines invalides", async () => {
    const externalOrigin = "https://mon-test.trycloudflare.com";
    const ok = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: externalOrigin },
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("access-control-allow-origin"), externalOrigin);
    assert.equal(ok.headers.get("access-control-allow-credentials"), "true");

    const lanOrigin = "http://192.168.1.42:5173";
    const lanRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: lanOrigin },
    });
    assert.equal(lanRes.status, 200);
    assert.equal(lanRes.headers.get("access-control-allow-origin"), lanOrigin);

    const evilRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: "null" },
    });
    assert.equal(evilRes.status, 403);
  });

  it("bloque les mutations sans en-tête CSRF X-Requested-With", async () => {
    const res = await api("POST", "/api/auth/login", {
      body: { identifier: "nobody@test.fr", password: "Password123!" },
      csrf: false,
    });
    assert.equal(res.status, 403);
  });

  it("refuse les connexions Socket.io non authentifiées", async () => {
    const err = await new Promise((resolve) => {
      const socket = ioClient(baseUrl, { transports: ["websocket"], reconnection: false });
      socket.on("connect_error", (e) => {
        socket.disconnect();
        resolve(e);
      });
    });
    assert.match(err.message, /Authentification/i);
  });
});

describe("CRUD Utilisateur & Sessions rotatives", () => {
  let aliceCookies;
  let oldRefresh;

  it("inscrit un utilisateur, lit son profil, le modifie et détecte les doublons", async () => {
    const reg = await api("POST", "/api/auth/register", {
      body: {
        username: "Oskar",
        email: "oskar@twingo.fr",
        password: "SuperPassword123!",
        favoriteColor: "indien",
      },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.user.username, "Oskar");
    assert.ok(reg.cookies.twingo_access);
    assert.ok(reg.cookies.twingo_refresh);
    aliceCookies = reg.cookies;
    oldRefresh = reg.cookies.twingo_refresh;

    // Doublon refusé
    const dup = await api("POST", "/api/auth/register", {
      body: {
        username: "Oskar",
        email: "autre@twingo.fr",
        password: "SuperPassword123!",
      },
    });
    assert.equal(dup.status, 409);

    // Lecture profil
    const me = await api("GET", "/api/users/me", { cookies: aliceCookies });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.email, "oskar@twingo.fr");

    // Mise à jour profil
    const upd = await api("PATCH", "/api/users/me", {
      cookies: aliceCookies,
      body: { username: "Oskar93", favoriteColor: "coriandre" },
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.data.user.username, "Oskar93");
    assert.equal(upd.data.user.favoriteColor, "coriandre");
  });

  it("fait tourner le refresh token et révoque la famille en cas de réutilisation", async () => {
    const refreshed = await api("POST", "/api/auth/refresh", { cookies: aliceCookies });
    assert.equal(refreshed.status, 200);
    assert.notEqual(refreshed.cookies.twingo_refresh, oldRefresh);
    const validNewCookies = refreshed.cookies;

    // Rejeu de l'ancien refresh token (attaque par vol de token)
    const replay = await api("POST", "/api/auth/refresh", {
      cookies: { twingo_refresh: oldRefresh },
    });
    assert.equal(replay.status, 401);

    // Le nouveau token de la même famille doit aussi être révoqué !
    const afterReplay = await api("POST", "/api/auth/refresh", {
      cookies: validNewCookies,
    });
    assert.equal(afterReplay.status, 401);
  });

  it("verrouille un compte après 6 échecs de connexion consécutifs", async () => {
    await api("POST", "/api/auth/register", {
      body: {
        username: "LockTest",
        email: "lock@twingo.fr",
        password: "CorrectPassword123!",
      },
    });
    for (let i = 0; i < 6; i += 1) {
      const fail = await api("POST", "/api/auth/login", {
        body: { identifier: "lock@twingo.fr", password: "WrongPassword!" },
      });
      assert.equal(fail.status, 401);
    }
    const locked = await api("POST", "/api/auth/login", {
      body: { identifier: "lock@twingo.fr", password: "CorrectPassword123!" },
    });
    assert.equal(locked.status, 423);
  });

  it("permet de changer de mot de passe et supprimer son compte", async () => {
    const reg = await api("POST", "/api/auth/register", {
      body: {
        username: "TempUser",
        email: "temp@twingo.fr",
        password: "OldPassword123!",
      },
    });
    const pwdChange = await api("PATCH", "/api/users/me/password", {
      cookies: reg.cookies,
      body: { currentPassword: "OldPassword123!", newPassword: "NewPassword456!" },
    });
    assert.equal(pwdChange.status, 200);

    const loginNew = await api("POST", "/api/auth/login", {
      body: { identifier: "temp@twingo.fr", password: "NewPassword456!" },
    });
    assert.equal(loginNew.status, 200);

    // Suppression refusée avec mauvais mdp
    const badDel = await api("DELETE", "/api/users/me", {
      cookies: loginNew.cookies,
      body: { password: "WrongPassword!" },
    });
    assert.equal(badDel.status, 403);

    // Suppression acceptée avec le bon mdp
    const del = await api("DELETE", "/api/users/me", {
      cookies: loginNew.cookies,
      body: { password: "NewPassword456!" },
    });
    assert.equal(del.status, 200);
  });
});

describe("Rooms privées, Barème 2^x, Règles custom, Uploads sécurisés & Temps réel", () => {
  let hostCookies;
  let partnerCookies;
  let intruderCookies;
  let roomCode;

  before(async () => {
    hostCookies = (
      await api("POST", "/api/auth/register", {
        body: { username: "Léo", email: "leo@twingo.fr", password: "PasswordLeo123!", favoriteColor: "indien" },
      })
    ).cookies;
    partnerCookies = (
      await api("POST", "/api/auth/register", {
        body: { username: "Chloé", email: "chloe@twingo.fr", password: "PasswordChloe123!", favoriteColor: "corail" },
      })
    ).cookies;
    intruderCookies = (
      await api("POST", "/api/auth/register", {
        body: { username: "Intrus", email: "intrus@twingo.fr", password: "PasswordIntrus123!" },
      })
    ).cookies;
  });

  it("crée une room privée avec mot de passe haché et bloque les mauvais mots de passe", async () => {
    const created = await api("POST", "/api/rooms", {
      cookies: hostCookies,
      body: { name: "Roadtrip Bretagne", password: "twingo93", requirePhoto: false },
    });
    assert.equal(created.status, 201);
    roomCode = created.data.room.code;
    assert.equal(roomCode.length, 6);
    assert.equal(created.data.room.password_hash, undefined);

    // Vérifie en BDD que le mot de passe est bien haché en scrypt
    const row = getDb().prepare("SELECT password_hash FROM rooms WHERE code = ?").get(roomCode);
    assert.match(row.password_hash, /^\$scrypt\$/);

    // Mauvais mot de passe refusé
    const wrongJoin = await api("POST", "/api/rooms/join", {
      cookies: partnerCookies,
      body: { code: roomCode, password: "mauvais" },
    });
    assert.equal(wrongJoin.status, 403);

    // Intrus ne peut pas lire la salle
    const snoop = await api("GET", `/api/rooms/${roomCode}`, { cookies: intruderCookies });
    assert.equal(snoop.status, 403);

    // Partenaire rejoint avec le bon mot de passe
    const joined = await api("POST", "/api/rooms/join", {
      cookies: partnerCookies,
      body: { code: roomCode, password: "twingo93" },
    });
    assert.equal(joined.status, 200);
    assert.equal(joined.data.room.members.length, 2);
  });

  it("applique le barème : normale=1, double couleur=2, flocage=2, suite 2^x, et règles custom", async () => {
    // 1 pt normale
    let r = await api("POST", `/api/rooms/${roomCode}/captures`, {
      cookies: hostCookies,
      body: { ruleId: "twingo_normale" },
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.capture.points, 1);

    // 2 pts double couleur
    r = await api("POST", `/api/rooms/${roomCode}/captures`, {
      cookies: hostCookies,
      body: { ruleId: "twingo_bicolore" },
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.capture.points, 2);

    // 2 pts flocage
    r = await api("POST", `/api/rooms/${roomCode}/captures`, {
      cookies: hostCookies,
      body: { ruleId: "twingo_flocage" },
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.capture.points, 2);

    // 2^3 = 8 pts (3 Twingos qui se suivent)
    r = await api("POST", `/api/rooms/${roomCode}/captures`, {
      cookies: partnerCookies,
      body: { ruleId: "twingo_serie", streakCount: 3 },
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.capture.points, 8);

    // x=1 refusé
    const badStreak = await api("POST", `/api/rooms/${roomCode}/captures`, {
      cookies: partnerCookies,
      body: { ruleId: "twingo_serie", streakCount: 1 },
    });
    assert.equal(badStreak.status, 400);

    // Règle custom ajoutée par l'hôte (non-hôte refusé)
    const detail = await api("GET", `/api/rooms/${roomCode}`, { cookies: hostCookies });
    const customRules = [
      ...detail.data.room.rules,
      {
        id: "twingo_jaune_canari",
        label: "Twingo jaune canari",
        description: "Règle bonus du roadtrip",
        type: "fixed",
        points: 4,
        color: "indien",
        builtin: false,
        enabled: true,
      },
    ];
    const nonHostRule = await api("PATCH", `/api/rooms/${roomCode}/rules`, {
      cookies: partnerCookies,
      body: { rules: customRules },
    });
    assert.equal(nonHostRule.status, 403);

    const hostRule = await api("PATCH", `/api/rooms/${roomCode}/rules`, {
      cookies: hostCookies,
      body: { rules: customRules },
    });
    assert.equal(hostRule.status, 200);

    // Capture avec la nouvelle règle custom (+4 pts)
    const customCap = await api("POST", `/api/rooms/${roomCode}/captures`, {
      cookies: partnerCookies,
      body: { ruleId: "twingo_jaune_canari" },
    });
    assert.equal(customCap.status, 201);
    assert.equal(customCap.data.capture.points, 4);

    // Compteurs individuels : Léo = 1+2+2 = 5, Chloé = 8+4 = 12
    const finalDetail = await api("GET", `/api/rooms/${roomCode}`, { cookies: hostCookies });
    const leo = finalDetail.data.room.members.find((m) => m.username === "Léo");
    const chloe = finalDetail.data.room.members.find((m) => m.username === "Chloé");
    assert.equal(leo.score, 5);
    assert.equal(chloe.score, 12);
    assert.equal(finalDetail.data.room.totalPoints, 17);
  });

  it("valide les magic bytes à l'upload et empêche l'IDOR sur les photos privées", async () => {
    // Faux fichier image (SVG XSS déguisé en image/png) -> bloqué (415)
    const evilForm = new FormData();
    evilForm.append(
      "photo",
      new Blob(['<svg onload="alert(1)"></svg>'], { type: "image/png" }),
      "evil.png"
    );
    const evilRes = await api("POST", `/api/uploads/${roomCode}`, {
      cookies: hostCookies,
      body: evilForm,
    });
    assert.equal(evilRes.status, 415);

    // Vrai PNG 1x1 -> accepté
    const pngBuf = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64"
    );
    const okForm = new FormData();
    okForm.append("photo", new Blob([pngBuf], { type: "image/png" }), "twingo.png");
    const okRes = await api("POST", `/api/uploads/${roomCode}`, {
      cookies: hostCookies,
      body: okForm,
    });
    assert.equal(okRes.status, 201);
    const photoUrl = okRes.data.url;

    // Membre autorisé peut lire la photo avec en-têtes sécurisés
    const memberRead = await api("GET", photoUrl, { cookies: partnerCookies });
    assert.equal(memberRead.status, 200);
    assert.equal(memberRead.headers.get("x-content-type-options"), "nosniff");
    assert.equal(memberRead.headers.get("content-security-policy"), "default-src 'none'");

    // Intrus hors de la salle ne peut PAS lire la photo (anti-IDOR)
    const intruderRead = await api("GET", photoUrl, { cookies: intruderCookies });
    assert.equal(intruderRead.status, 404);
  });

  it("diffuse les captures et contestations en temps réel via Socket.io authentifié", async () => {
    const partnerSocket = ioClient(baseUrl, {
      transports: ["websocket"],
      extraHeaders: { Cookie: cookieHeader(partnerCookies) },
    });

    await new Promise((resolve, reject) => {
      partnerSocket.on("connect", resolve);
      partnerSocket.on("connect_error", reject);
    });

    const subAck = await new Promise((resolve) =>
      partnerSocket.emit("room:subscribe", { code: roomCode }, resolve)
    );
    assert.equal(subAck.ok, true);

    const createdEventP = new Promise((resolve) =>
      partnerSocket.once("capture:created", resolve)
    );
    const capRes = await api("POST", `/api/rooms/${roomCode}/captures`, {
      cookies: hostCookies,
      body: { ruleId: "twizy" },
    });
    assert.equal(capRes.status, 201);
    const createdEvent = await createdEventP;
    assert.equal(createdEvent.capture.points, 0.5);

    // Chloé conteste la capture de Léo -> en duel (1 votant éligible), résolu immédiatement !
    const voteResolvedP = new Promise((resolve) =>
      partnerSocket.once("vote:resolved", resolve)
    );
    const contestRes = await api(
      "POST",
      `/api/rooms/${roomCode}/captures/${capRes.data.capture.id}/contest`,
      { cookies: partnerCookies }
    );
    assert.equal(contestRes.status, 200);
    const resolved = await voteResolvedP;
    assert.equal(resolved.rejected, true);

    partnerSocket.disconnect();
  });
});
