import { Router } from "express";
import { authLimiter } from "../middleware/rateLimit.js";
import { requireAuth } from "../middleware/auth.js";
import { clearAuthCookies, COOKIE_NAMES, setAuthCookies } from "../security/tokens.js";
import {
  loginUser,
  refreshUserSession,
  registerUser,
  revokeAllUserSessions,
  revokeSessionByRefreshToken,
} from "../services/authService.js";
import { loginSchema, registerSchema } from "../validation/schemas.js";

const router = Router();

router.post("/register", authLimiter, async (req, res, next) => {
  try {
    const data = registerSchema.parse(req.body);
    const { user, accessToken, refreshToken } = await registerUser(
      data,
      req.headers["user-agent"]
    );
    setAuthCookies(res, accessToken, refreshToken);
    res.status(201).json({ user, accessToken });
  } catch (err) {
    next(err);
  }
});

router.post("/login", authLimiter, async (req, res, next) => {
  try {
    const data = loginSchema.parse(req.body);
    const { user, accessToken, refreshToken } = await loginUser(
      data,
      req.headers["user-agent"]
    );
    setAuthCookies(res, accessToken, refreshToken);
    res.json({ user, accessToken });
  } catch (err) {
    next(err);
  }
});

router.post("/refresh", (req, res, next) => {
  try {
    const refreshToken = req.cookies?.[COOKIE_NAMES.refresh];
    const { user, accessToken, refreshToken: nextRefresh } = refreshUserSession(
      refreshToken,
      req.headers["user-agent"]
    );
    setAuthCookies(res, accessToken, nextRefresh);
    res.json({ user, accessToken });
  } catch (err) {
    clearAuthCookies(res);
    next(err);
  }
});

router.post("/logout", (req, res) => {
  const refreshToken = req.cookies?.[COOKIE_NAMES.refresh];
  revokeSessionByRefreshToken(refreshToken);
  clearAuthCookies(res);
  res.json({ ok: true });
});

router.post("/logout-all", requireAuth, (req, res) => {
  revokeAllUserSessions(req.user.id);
  clearAuthCookies(res);
  res.json({ ok: true });
});

export default router;
