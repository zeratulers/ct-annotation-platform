// 登录 / 登出 / whoami。token 存 sessions 表，前端放 localStorage 后每请求带 Bearer。
import { Router } from 'express';
import { getDb, verifyPassword, newToken } from '../db.js';
import { requireAuth } from '../auth.js';

const router = Router();

router.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ ok: false, error: 'missing_fields' });
  const db = getDb();
  const u = db.prepare(`SELECT * FROM users WHERE username=?`).get(String(username).trim());
  if (!u || !verifyPassword(password, u.salt, u.pw_hash)) {
    return res.status(401).json({ ok: false, error: 'bad_credentials' });
  }
  const token = newToken();
  db.prepare(`INSERT INTO sessions(token,username,created_at) VALUES(?,?,?)`).run(token, u.username, Date.now());
  res.json({ ok: true, token, username: u.username, role: u.role });
});

router.post('/logout', requireAuth, (req, res) => {
  const h = req.headers['authorization'] || '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : req.query.token;
  if (token) getDb().prepare(`DELETE FROM sessions WHERE token=?`).run(token);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ ok: true, username: req.user.username, role: req.user.role });
});

export default router;
