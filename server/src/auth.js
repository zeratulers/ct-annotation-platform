// 鉴权中间件：从 Authorization: Bearer <token> 取会话，挂到 req.user。
import { getDb } from './db.js';

export function authFromToken(token) {
  if (!token) return null;
  const db = getDb();
  const sess = db.prepare(`SELECT username FROM sessions WHERE token=?`).get(token);
  if (!sess) return null;
  const u = db.prepare(`SELECT username, role FROM users WHERE username=?`).get(sess.username);
  return u || null;
}

function bearer(req) {
  const h = req.headers['authorization'] || '';
  if (h.startsWith('Bearer ')) return h.slice(7).trim();
  return req.query.token || null;
}

/** 需要登录（任意角色）。 */
export function requireAuth(req, res, next) {
  const user = authFromToken(bearer(req));
  if (!user) return res.status(401).json({ ok: false, error: 'unauthorized' });
  req.user = user;
  next();
}

/** 需要管理员。 */
export function requireAdmin(req, res, next) {
  const user = authFromToken(bearer(req));
  if (!user) return res.status(401).json({ ok: false, error: 'unauthorized' });
  if (user.role !== 'admin') return res.status(403).json({ ok: false, error: 'forbidden' });
  req.user = user;
  next();
}
