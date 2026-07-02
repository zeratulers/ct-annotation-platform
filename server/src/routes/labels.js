// 标注读写：who=登录用户（不信任前端）。计时累加进 timing_sec。
import { Router } from 'express';
import { getDb } from '../db.js';
import { requireAuth } from '../auth.js';

const router = Router();
router.use(requireAuth);

/** 读当前用户对某平面的标注（无则 404）。 */
router.get('/:id', (req, res) => {
  const row = getDb().prepare(`SELECT payload, timing_sec FROM labels WHERE who=? AND plane_id=?`)
    .get(req.user.username, req.params.id);
  if (!row) return res.status(404).json({ ok: false });
  const data = JSON.parse(row.payload);
  data.timing_sec = row.timing_sec;
  res.json({ ok: true, data });
});

/** 存/覆盖当前用户对某平面的标注。body: {contours, series, timing_sec, ...meta} */
router.post('/:id', (req, res) => {
  const who = req.user.username;
  const planeId = req.params.id;
  const body = req.body || {};
  const contours = Array.isArray(body.contours) ? body.contours : [];
  const timing = Number(body.timing_sec) || 0;         // 前端传该平面累计秒数
  const payload = JSON.stringify({ ...body, who, plane_id: planeId, saved_at: Date.now() });
  getDb().prepare(`
    INSERT INTO labels(who,plane_id,series,payload,timing_sec,n_contours,updated_at)
    VALUES(@who,@plane_id,@series,@payload,@timing,@n,@t)
    ON CONFLICT(who,plane_id) DO UPDATE SET
      series=@series, payload=@payload, timing_sec=@timing, n_contours=@n, updated_at=@t
  `).run({ who, plane_id: planeId, series: body.series || null, payload, timing, n: contours.length, t: Date.now() });
  res.json({ ok: true });
});

/** 删除当前用户对某平面的标注（服务器端）。前端另清 localStorage。 */
router.delete('/:id', (req, res) => {
  const info = getDb().prepare(`DELETE FROM labels WHERE who=? AND plane_id=?`)
    .run(req.user.username, req.params.id);
  res.json({ ok: true, deleted: info.changes > 0 });
});

export default router;
