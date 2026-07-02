# CT 数据标注平台 · CT Annotation Platform

面向胸部 CT 法平面轮廓标注的多用户平台，前后端分离：**Node.js + Express + SQLite** 后端，**React + Vite + i18n** 前端。医生在浏览器里对着 CT + 3D 引导描画气道内/外壁轮廓，标注实时回传服务器；管理员可管理医生账号、查看各医生标注进度与耗时。

A multi-user platform for annotating airway wall contours on chest-CT reformatted planes. Backend: **Node.js + Express + SQLite**; Frontend: **React + Vite + i18n**. Doctors trace inner/outer wall contours against the CT and a 3D-segmentation guide; annotations sync to the server. Admins manage doctor accounts and review per-doctor progress and time spent.

> ⚠️ **患者影像数据不入库 / No patient data in this repo.** 原始 CT/manifest 由后端环境变量 `DATA_DIR` 指向仓库外目录，已在 `.gitignore` 中排除。

## 功能 / Features
- 🔐 账号登录 + token 鉴权；医生 / 管理员两种角色 / Login + token auth; doctor / admin roles
- 🖊️ 画布标注引擎：HU 窗宽窗位、FWHM/边缘吸附、Catmull-Rom 平滑、缩放平移、右键删轮廓、Ctrl+Z 撤销 / Canvas engine: window level/width, FWHM & edge snapping, smoothing, pan/zoom, right-click delete, Ctrl+Z undo
- 🗂️ 多 CT 切换 + 平面下拉 / Multi-CT switch + plane dropdown
- ⏱️ 逐平面计时，随标注回传，管理员可查 / Per-plane timing, uploaded with labels, visible to admin
- 🚀 进入某 CT 时预加载全部影像到浏览器缓存（进度条），切面丝滑 / Preload a CT's images (progress bar) for smooth navigation
- 👁️ 显示开关：FWHM 参考线 / 原始体素 / 叠加 3D mask / 壁填充 / 隐藏标注 / Display toggles
- 🌐 中英文 i18n / Chinese & English i18n
- 🧑‍💼 管理员：增删改医生用户 + 标注总览 / Admin: user CRUD + annotation overview

## 快速开始 / Quick start
```bash
# 1) 装依赖 / install deps
npm run install:all

# 2) 后端配置 / configure backend
cp server/.env.example server/.env
#   编辑 server/.env，把 DATA_DIR 指向含 manifest.json + images/ + hu/ + guides/ 的数据目录

# 3) 起后端 / run backend  (默认 http://localhost:8000，首次自动播种 admin/admin)
npm run dev:server

# 4) 起前端 / run frontend (http://localhost:5173，已代理 /api /data)
npm run dev:client
```
浏览器打开 http://localhost:5173 ，用 `admin / admin` 登录后到「管理」新建医生账号；医生登录即可标注。**首次登录请立刻改掉默认管理员密码。**

## 目录 / Layout
```
server/   Express + better-sqlite3（鉴权 / 标注 / 管理 API；静态发 DATA_DIR）
client/   React + Vite（登录 / 标注画布 / 管理后台；react-i18next）
```

## 数据模型 / Data
SQLite（`server/data/app.sqlite`，已 gitignore）：`users` / `sessions` / `labels`。标注轮廓以 JSON 存于 `labels.payload`，附 `timing_sec`。患者影像不入库、不入仓。

## License
MIT
