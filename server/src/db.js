// SQLite 数据层（better-sqlite3，同步 API）：用户 / 会话 token / 标注元数据。
// 患者影像不进库；库只存 用户、token、标注轮廓(JSON) 与计时，便于统计与鉴权。
import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

let db;

/** 口令散列：scrypt(node 内置)，返回 saltHex。校验用 timingSafeEqual。 */
export function hashPassword(password, saltHex) {
  const salt = saltHex ? Buffer.from(saltHex, 'hex') : crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 32);
  return { salt: salt.toString('hex'), hash: hash.toString('hex') };
}
export function verifyPassword(password, saltHex, hashHex) {
  const { hash } = hashPassword(password, saltHex);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(hashHex, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function initDb(dbDir, seed) {
  fs.mkdirSync(dbDir, { recursive: true });
  db = new Database(path.join(dbDir, 'app.sqlite'));
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      username   TEXT PRIMARY KEY,
      pw_hash    TEXT NOT NULL,
      salt       TEXT NOT NULL,
      role       TEXT NOT NULL DEFAULT 'doctor',   -- doctor | admin
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token      TEXT PRIMARY KEY,
      username   TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS labels (
      who         TEXT NOT NULL,
      plane_id    TEXT NOT NULL,
      series      TEXT,
      payload     TEXT NOT NULL,          -- 完整标注 JSON(含 contours)
      timing_sec  REAL NOT NULL DEFAULT 0,
      n_contours  INTEGER NOT NULL DEFAULT 0,
      updated_at  INTEGER NOT NULL,
      PRIMARY KEY (who, plane_id)
    );
  `);
  // 播种管理员（仅当一个 admin 都没有时）
  const nAdmin = db.prepare(`SELECT COUNT(*) c FROM users WHERE role='admin'`).get().c;
  if (nAdmin === 0 && seed?.user && seed?.password) {
    const { salt, hash } = hashPassword(seed.password);
    db.prepare(`INSERT OR REPLACE INTO users(username,pw_hash,salt,role,created_at) VALUES(?,?,?,?,?)`)
      .run(seed.user, hash, salt, 'admin', Date.now());
    console.log(`[db] 已播种默认管理员 ${seed.user} / ${seed.password}（请尽快改密）`);
  }
  return db;
}

export function getDb() {
  if (!db) throw new Error('DB 未初始化');
  return db;
}

export function newToken() {
  return crypto.randomBytes(24).toString('hex');
}
