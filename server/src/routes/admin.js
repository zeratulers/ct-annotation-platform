// 管理员：总览（哪个医生标了哪些 CT/平面、耗时）+ 用户增删改。
import { Router } from 'express';
import { getDb, hashPassword } from '../db.js';
import { requireAdmin } from '../auth.js';

const router = Router();
router.use(requireAdmin);

/** 总览：按医生聚合 标注平面数 / 覆盖的 CT(series) / 总耗时 / 明细。 */
router.get('/overview', (req, res) => {
  const db = getDb();
  const rows = db.prepare(`
    SELECT who, plane_id, series, timing_sec, n_contours, updated_at FROM labels
    ORDER BY who, series, plane_id
  `).all();
  const byWho = {};
  for (const r of rows) {
    const w = (byWho[r.who] ||= { who: r.who, n_planes: 0, series: new Set(), total_sec: 0, planes: [] });
    w.n_planes += 1;
    if (r.series) w.series.add(r.series);
    w.total_sec += r.timing_sec || 0;
    w.planes.push({ plane_id: r.plane_id, series: r.series, timing_sec: Math.round((r.timing_sec || 0) * 10) / 10, n_contours: r.n_contours, updated_at: r.updated_at });
  }
  const doctors = Object.values(byWho).map(w => ({
    who: w.who, n_planes: w.n_planes, n_series: w.series.size,
    series: [...w.series].sort(), total_sec: Math.round(w.total_sec * 10) / 10, planes: w.planes,
  }));
  res.json({ ok: true, doctors });
});

/** 用户列表（不含散列）。 */
router.get('/users', (req, res) => {
  const users = getDb().prepare(`SELECT username, role, created_at FROM users ORDER BY role DESC, username`).all();
  res.json({ ok: true, users });
});

/** 新增或修改用户：有 password 则(重)设密码；role 缺省 doctor。 */
router.post('/users', (req, res) => {
  const { username, password, role } = req.body || {};
  const name = String(username || '').trim();
  if (!name) return res.status(400).json({ ok: false, error: 'missing_username' });
  const r = role === 'admin' ? 'admin' : 'doctor';
  const db = getDb();
  const exist = db.prepare(`SELECT username FROM users WHERE username=?`).get(name);
  if (!exist && !password) return res.status(400).json({ ok: false, error: 'new_user_needs_password' });
  if (password) {
    const { salt, hash } = hashPassword(password);
    db.prepare(`INSERT INTO users(username,pw_hash,salt,role,created_at) VALUES(?,?,?,?,?)
                ON CONFLICT(username) DO UPDATE SET pw_hash=excluded.pw_hash, salt=excluded.salt, role=excluded.role`)
      .run(name, hash, salt, r, Date.now());
  } else {
    db.prepare(`UPDATE users SET role=? WHERE username=?`).run(r, name);
  }
  res.json({ ok: true });
});

/** 删除用户（不能删最后一个 admin）。 */
router.delete('/users/:username', (req, res) => {
  const db = getDb();
  const name = req.params.username;
  const u = db.prepare(`SELECT role FROM users WHERE username=?`).get(name);
  if (!u) return res.json({ ok: true, deleted: false });
  if (u.role === 'admin') {
    const nAdmin = db.prepare(`SELECT COUNT(*) c FROM users WHERE role='admin'`).get().c;
    if (nAdmin <= 1) return res.status(400).json({ ok: false, error: 'cannot_delete_last_admin' });
  }
  db.prepare(`DELETE FROM users WHERE username=?`).run(name);
  res.json({ ok: true, deleted: true });
});

export default router;
