// CT 数据标注平台 · 后端入口
// Express + better-sqlite3。静态发患者影像(DATA_DIR，仓库外) + REST API(鉴权/标注/管理)。
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDb } from './db.js';
import authRoutes from './routes/auth.js';
import labelRoutes from './routes/labels.js';
import adminRoutes from './routes/admin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8000);
const DATA_DIR = path.resolve(process.env.DATA_DIR || '');
const DB_DIR = path.resolve(process.env.DB_DIR || path.join(__dirname, '..', 'data'));

initDb(DB_DIR, { user: process.env.SEED_ADMIN_USER, password: process.env.SEED_ADMIN_PASSWORD });

const app = express();
app.use(cors());
app.use(express.json({ limit: '8mb' }));

// 患者影像数据集（仓库外目录）：/data/images/... /data/hu/... /data/guides/...
if (DATA_DIR && fs.existsSync(DATA_DIR)) {
  app.use('/data', express.static(DATA_DIR, { maxAge: '7d' }));   // 大文件允许浏览器缓存 → 切面丝滑
  console.log(`[data] 影像目录: ${DATA_DIR}`);
} else {
  console.warn(`[data] ⚠ DATA_DIR 无效或不存在: ${DATA_DIR}（设置 server/.env 的 DATA_DIR）`);
}

// manifest：清单（平面列表 + 每平面的 ct/guide/hu 相对路径 + 几何/FWHM）
app.get('/api/manifest', (req, res) => {
  const mf = path.join(DATA_DIR, 'manifest.json');
  if (!DATA_DIR || !fs.existsSync(mf)) return res.status(404).json({ ok: false, error: 'no_manifest' });
  res.setHeader('Cache-Control', 'no-store');
  res.type('application/json').send(fs.readFileSync(mf, 'utf-8'));
});

app.use('/api/auth', authRoutes);
app.use('/api/labels', labelRoutes);
app.use('/api/admin', adminRoutes);

// 生产：若已构建前端(client/dist)则一并托管（开发用 vite dev server + 代理）
const clientDist = path.join(__dirname, '..', '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/data')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`CT 数据标注平台 后端: http://localhost:${PORT}`);
});
