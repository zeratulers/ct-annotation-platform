// 法平面标注画布引擎（从原单文件 annotator 移植到 React）。
// 左图=CT+3D引导(只看)，右图=CT(可描)。HU 窗宽窗位实时渲染、FWHM/边缘吸附、平滑、拖点、缩放平移。
// 内部用可变 ref 持有引擎状态，命令式渲染；轮廓变更经 onContoursChange 上报父组件。
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

export interface StageHandle {
  closeCur(): void;
  cancelCur(): void;
  undoPoint(): void;
  deleteSelected(): void;
  fitView(): void;
  select(i: number): void;
  getContours(): any[];
}
interface Props {
  plane: any;
  dataBase: string;
  wl: number; ww: number;
  nnMode: boolean; showGuide: boolean; showFwhm: boolean; fillWall: boolean; hideAnn: boolean;
  role: string;
  snap: 'fwhm' | 'edge' | null;
  initialContours: any[];
  resetToken: number;                 // 变化即让画布采用 initialContours（换面/服务器恢复/删除）
  onContoursChange: (c: any[]) => void;
}

const ROLE_COL: Record<string, string> = { inner_wall: '#00e5ff', outer_wall: '#ff4081', artery: '#f4a259', vein: '#3da9fc' };
const GUIDE_COL: Record<number, number[]> = { 1: [0, 200, 90], 2: [160, 90, 230], 3: [244, 162, 89], 4: [61, 169, 252] };

const CanvasStage = forwardRef<StageHandle, Props>((props, ref) => {
  const workRef = useRef<HTMLCanvasElement>(null);
  const refRef = useRef<HTMLCanvasElement>(null);
  const P = useRef(props); P.current = props;
  const S = useRef<any>({
    contours: [], cur: [], sel: -1, view: { s: 1, ox: 0, oy: 0 }, IMG: 256,
    img: null as any, guide: null as any, gcv: null as any, ctCanvas: null as any,
    HU: null, HU_NN: null, gradMap: null, mousePos: null,
    panning: false, panStart: null, dragVert: null, hoverVert: null, planeId: null,
  });
  if (!S.current.img) {
    S.current.img = new Image();
    S.current.guide = new Image();
    S.current.gcv = document.createElement('canvas');
    S.current.ctCanvas = document.createElement('canvas');
  }

  const notify = () => P.current.onContoursChange(JSON.parse(JSON.stringify(S.current.contours)));

  function smooth(pts: number[][]) {
    const n = pts.length; if (n < 3) return pts.slice();
    const out: number[][] = [], K = 16;
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      for (let t = 0; t < K; t++) {
        const u = t / K, u2 = u * u, u3 = u2 * u;
        out.push([
          0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * u + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * u2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * u3),
          0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * u + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3),
        ]);
      }
    }
    return out;
  }
  const s2i = (e: MouseEvent) => {
    const cv = workRef.current!, r = cv.getBoundingClientRect(), v = S.current.view;
    return [(e.clientX - r.left - v.ox) / v.s, (e.clientY - r.top - v.oy) / v.s];
  };
  function buildGrad() {
    const { HU, IMG } = S.current;
    if (!HU || !HU.length) { S.current.gradMap = null; return; }
    const n = IMG, g = new Float32Array(n * n);
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
      const i = y * n + x; const gx = HU[i + 1] - HU[i - 1], gy = HU[i + n] - HU[i - n];
      g[i] = Math.hypot(gx, gy);
    }
    S.current.gradMap = g;
  }
  function snapFwhm(p: number[]) {
    const ps = P.current.plane?.fwhm_inner; if (!ps || ps.length < 2) return p;
    let best = p, bd = 1e18;
    for (const q of ps) { const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2; if (d < bd) { bd = d; best = q; } }
    return [best[0], best[1]];
  }
  function snapEdge(p: number[]) {
    const g = S.current.gradMap; if (!g) return p;
    const n = S.current.IMG, R = 7, cx = Math.round(p[0]), cy = Math.round(p[1]);
    let bx = p[0], by = p[1], bg = -1;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      if (dx * dx + dy * dy > R * R) continue;
      const x = cx + dx, y = cy + dy; if (x < 1 || y < 1 || x >= n - 1 || y >= n - 1) continue;
      const gg = g[y * n + x]; if (gg > bg) { bg = gg; bx = x; by = y; }
    }
    return bg > 0 ? [bx, by] : p;
  }
  const placeAt = (p: number[]) => P.current.snap === 'fwhm' ? snapFwhm(p) : P.current.snap === 'edge' ? snapEdge(p) : p;

  function hitVert(e: MouseEvent) {
    const cv = workRef.current!, r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const v = S.current.view; let best: any = null, bd = 9;
    S.current.contours.forEach((c: any, ci: number) => c.pts.forEach((p: number[], pi: number) => {
      const sx = p[0] * v.s + v.ox, sy = p[1] * v.s + v.oy, d = Math.hypot(sx - mx, sy - my);
      if (d < bd) { bd = d; best = { ci, pi }; }
    }));
    return best;
  }
  function pointInPoly(p: number[], poly: number[][]) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if (((yi > p[1]) !== (yj > p[1])) && (p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }

  function buildCT() {
    const st = S.current, src = (P.current.nnMode && st.HU_NN && st.HU_NN.length) ? st.HU_NN : st.HU;
    if (!src || !src.length) { st.ctCanvas.width = 0; return; }
    const n = st.IMG; st.ctCanvas.width = st.ctCanvas.height = n;
    const o = st.ctCanvas.getContext('2d')!, im = o.createImageData(n, n);
    const lo = P.current.wl - P.current.ww / 2, sc = 255 / Math.max(P.current.ww, 1);
    for (let p = 0; p < n * n; p++) { let g = (src[p] - lo) * sc; g = g < 0 ? 0 : g > 255 ? 255 : g; im.data[p * 4] = im.data[p * 4 + 1] = im.data[p * 4 + 2] = g; im.data[p * 4 + 3] = 255; }
    o.putImageData(im, 0, 0);
  }
  function buildGuide() {
    const st = S.current, guide = st.guide;
    if (!(guide.complete && guide.naturalWidth)) { st.gcv.width = 0; return; }
    const n = guide.naturalWidth; st.gcv.width = st.gcv.height = n;
    const tmp = document.createElement('canvas'); tmp.width = tmp.height = n; const t = tmp.getContext('2d')!;
    t.drawImage(guide, 0, 0);
    let d; try { d = t.getImageData(0, 0, n, n); } catch { st.gcv.width = 0; return; }
    const o = st.gcv.getContext('2d')!, out = o.createImageData(n, n);
    for (let p = 0; p < n * n; p++) { const c = GUIDE_COL[d.data[p * 4]]; if (c) { out.data[p * 4] = c[0]; out.data[p * 4 + 1] = c[1]; out.data[p * 4 + 2] = c[2]; out.data[p * 4 + 3] = 170; } }
    o.putImageData(out, 0, 0);
  }

  function fitView() {
    const cv = workRef.current; if (!cv) return;
    const r = cv.getBoundingClientRect(), s = Math.min(r.width, r.height) / S.current.IMG * 0.96;
    S.current.view = { s, ox: (r.width - S.current.IMG * s) / 2, oy: (r.height - S.current.IMG * s) / 2 };
    draw();
  }
  function resize() {
    [refRef.current, workRef.current].forEach((c) => { if (!c) return; const r = c.getBoundingClientRect(); c.width = r.width; c.height = r.height; });
    fitView();
  }

  function poly(ctx: CanvasRenderingContext2D, pts: number[][]) { ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); }

  function drawOne(ctx: CanvasRenderingContext2D, withGuide: boolean, withContours: boolean) {
    const st = S.current, v = st.view, pr = P.current;
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.save(); ctx.translate(v.ox, v.oy); ctx.scale(v.s, v.s);
    ctx.imageSmoothingEnabled = !pr.nnMode;
    if (st.ctCanvas.width) ctx.drawImage(st.ctCanvas, 0, 0, st.IMG, st.IMG);
    else if (st.img.complete && st.img.naturalWidth) ctx.drawImage(st.img, 0, 0, st.IMG, st.IMG);
    if (withGuide && st.gcv.width) { ctx.imageSmoothingEnabled = false; ctx.drawImage(st.gcv, 0, 0, st.IMG, st.IMG); ctx.imageSmoothingEnabled = true; }
    const lw = 1.6 / v.s, hr = 3.5 / v.s;
    if (withContours) {
      const showAnn = !pr.hideAnn;
      const inn = st.contours.find((c: any) => c.role === 'inner_wall'), out = st.contours.find((c: any) => c.role === 'outer_wall');
      if (showAnn && pr.fillWall && inn && out) {
        const so = smooth(out.pts), si = smooth(inn.pts);
        ctx.beginPath(); poly(ctx, so); poly(ctx, si.slice().reverse()); ctx.fillStyle = 'rgba(160,90,230,.35)'; ctx.fill('evenodd');
      }
      if (showAnn) st.contours.forEach((c: any, ci: number) => {
        const sm = smooth(c.pts); ctx.beginPath(); poly(ctx, sm); ctx.closePath();
        ctx.strokeStyle = ROLE_COL[c.role] || '#fff'; ctx.lineWidth = ci === st.sel ? lw * 2 : lw; ctx.stroke();
        c.pts.forEach((p: number[], pi: number) => {
          const isH = st.hoverVert && st.hoverVert.ci === ci && st.hoverVert.pi === pi;
          ctx.beginPath(); ctx.arc(p[0], p[1], isH ? hr * 1.7 : hr * 0.8, 0, 7);
          ctx.fillStyle = isH ? '#ffff00' : (ROLE_COL[c.role] || '#fff'); ctx.fill();
          if (isH) { ctx.lineWidth = 0.8 / v.s; ctx.strokeStyle = '#000'; ctx.stroke(); }
        });
      });
      if (pr.showFwhm && pr.plane) {
        [['fwhm_inner', '#00e5ff'], ['fwhm_outer', '#ff4081']].forEach(([k, col]) => {
          const ps = pr.plane[k as string];
          if (ps && ps.length > 2) { ctx.setLineDash([4 / v.s, 3 / v.s]); ctx.strokeStyle = col as string; ctx.lineWidth = 1.3 / v.s; ctx.beginPath(); poly(ctx, ps); ctx.closePath(); ctx.stroke(); ctx.setLineDash([]); }
        });
      }
      if (st.cur.length) {
        ctx.strokeStyle = ROLE_COL[pr.role] || '#fff'; ctx.lineWidth = lw; ctx.beginPath();
        ctx.moveTo(st.cur[0][0], st.cur[0][1]); st.cur.slice(1).forEach((p: number[]) => ctx.lineTo(p[0], p[1])); ctx.stroke();
        st.cur.forEach((p: number[], i: number) => { ctx.beginPath(); ctx.arc(p[0], p[1], hr, 0, 7); ctx.fillStyle = i === 0 ? '#ff0' : '#fff'; ctx.fill(); });
      }
      if (st.mousePos) {
        const ip = placeAt(st.mousePos);
        const col = pr.snap === 'fwhm' ? '#00e5ff' : pr.snap === 'edge' ? '#ffd54f' : '#ffffff';
        if (pr.snap) { ctx.setLineDash([2 / v.s, 2 / v.s]); ctx.globalAlpha = 0.5; ctx.strokeStyle = col; ctx.lineWidth = 1 / v.s; ctx.beginPath(); ctx.moveTo(st.mousePos[0], st.mousePos[1]); ctx.lineTo(ip[0], ip[1]); ctx.stroke(); ctx.globalAlpha = 1; ctx.setLineDash([]); }
        ctx.strokeStyle = col; ctx.lineWidth = 1.4 / v.s; ctx.beginPath(); ctx.arc(ip[0], ip[1], hr * 1.5, 0, 7); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(ip[0] - hr * 0.8, ip[1]); ctx.lineTo(ip[0] + hr * 0.8, ip[1]); ctx.moveTo(ip[0], ip[1] - hr * 0.8); ctx.lineTo(ip[0], ip[1] + hr * 0.8); ctx.stroke();
      }
    }
    ctx.strokeStyle = 'rgba(0,224,255,.6)'; ctx.lineWidth = 0.8 / v.s;
    ctx.beginPath(); ctx.moveTo(st.IMG / 2, st.IMG / 2 - 6 / v.s); ctx.lineTo(st.IMG / 2, st.IMG / 2 + 6 / v.s); ctx.moveTo(st.IMG / 2 - 6 / v.s, st.IMG / 2); ctx.lineTo(st.IMG / 2 + 6 / v.s, st.IMG / 2); ctx.stroke();
    ctx.restore();
    const m = pr.plane;
    if (m && m.pixel_size_mm) {
      const bar = (10 / m.pixel_size_mm) * v.s;
      if (bar > 8 && bar < ctx.canvas.width * 0.85) {
        const y = ctx.canvas.height - 16, x = 14;
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + bar, y); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.font = '12px sans-serif'; ctx.fillText('10 mm', x, y - 5);
      }
    }
  }
  function draw() {
    const wx = workRef.current?.getContext('2d'), rx = refRef.current?.getContext('2d');
    if (rx) drawOne(rx, true, false);          // 左图：始终显示引导，不画标注
    if (wx) drawOne(wx, P.current.showGuide, true);
  }

  function closeCur() {
    const st = S.current;
    if (st.cur.length >= 3) {
      const role = P.current.role;
      if (['inner_wall', 'outer_wall'].includes(role)) st.contours = st.contours.filter((c: any) => c.role !== role);
      st.contours.push({ role, pts: st.cur.slice() }); st.cur = []; draw(); notify();
    }
  }
  function loadImg(o: HTMLImageElement, src: string) { return new Promise<void>((res) => { o.onload = () => res(); o.onerror = () => res(); o.src = src; }); }
  async function loadPlane() {
    const st = S.current, m = P.current.plane, base = P.current.dataBase;
    if (!m) return;
    st.planeId = m.id;
    await loadImg(st.img, base + m.ct); await loadImg(st.guide, base + m.guide);
    st.IMG = st.img.naturalWidth || 256;
    buildGuide();
    st.HU = null;
    try { const r = await fetch(base + (m.hu || `hu/${m.id}.i16`)); if (r.ok) { const buf = await r.arrayBuffer(); if (buf.byteLength === st.IMG * st.IMG * 2) st.HU = new Int16Array(buf); } } catch { /* ignore */ }
    st.HU_NN = null;
    try { const r = await fetch(base + (m.hu_nn || `hu/${m.id}_nn.i16`)); if (r.ok) { const buf = await r.arrayBuffer(); if (buf.byteLength === st.IMG * st.IMG * 2) st.HU_NN = new Int16Array(buf); } } catch { /* ignore */ }
    buildCT(); buildGrad();
    st.contours = JSON.parse(JSON.stringify(P.current.initialContours || []));
    st.cur = []; st.sel = -1; st.hoverVert = null; st.dragVert = null; st.mousePos = null;
    fitView();
  }

  // ---- 事件（挂一次，读 P.current / S.current 保证最新）----
  useEffect(() => {
    const work = workRef.current!;
    const onDown = (e: MouseEvent) => {
      const st = S.current;
      if (e.button === 1 || (window as any)._spaceDown) { st.panning = true; st.panStart = [e.clientX, e.clientY]; return; }
      if (e.button === 0) {
        if (st.cur.length === 0 && !P.current.snap) { const hv = hitVert(e); if (hv) { st.dragVert = hv; st.sel = hv.ci; draw(); return; } }
        const p = placeAt(s2i(e));
        if (st.cur.length >= 3) { const d = Math.hypot(p[0] - st.cur[0][0], p[1] - st.cur[0][1]); if (d * st.view.s < 8) { closeCur(); return; } }
        st.cur.push(p); draw();
      }
    };
    const onMove = (e: MouseEvent) => {
      const st = S.current;
      if (st.panning && st.panStart) { st.view.ox += e.clientX - st.panStart[0]; st.view.oy += e.clientY - st.panStart[1]; st.panStart = [e.clientX, e.clientY]; draw(); return; }
      if (st.dragVert) { st.contours[st.dragVert.ci].pts[st.dragVert.pi] = placeAt(s2i(e)); draw(); return; }
      const over = e.target === work, prev = st.mousePos;
      st.mousePos = over ? s2i(e) : null;
      st.hoverVert = (over && st.cur.length === 0 && !P.current.snap) ? hitVert(e) : null;
      if (over || prev) draw();
    };
    const onUp = () => { const st = S.current; st.panning = false; st.panStart = null; if (st.dragVert) { st.dragVert = null; notify(); } };
    const onDbl = (e: MouseEvent) => { e.preventDefault(); closeCur(); };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return; e.preventDefault();
      const st = S.current, r = work.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      const f = e.deltaY < 0 ? 1.15 : 1 / 1.15; st.view.ox = mx - (mx - st.view.ox) * f; st.view.oy = my - (my - st.view.oy) * f; st.view.s *= f; draw();
    };
    const onCtx = (e: MouseEvent) => {
      e.preventDefault(); const st = S.current; const hv = hitVert(e);
      let ci = hv ? hv.ci : -1;
      if (ci < 0) { const p = s2i(e); for (let k = st.contours.length - 1; k >= 0; k--) if (pointInPoly(p, smooth(st.contours[k].pts))) { ci = k; break; } }
      if (ci < 0) return; st.contours.splice(ci, 1); if (st.sel === ci) st.sel = -1; else if (st.sel > ci) st.sel--; draw(); notify();
    };
    const onWinWheel = (e: WheelEvent) => { if (e.ctrlKey) e.preventDefault(); };   // 禁浏览器缩放
    work.addEventListener('mousedown', onDown);
    work.addEventListener('dblclick', onDbl);
    work.addEventListener('wheel', onWheel, { passive: false });
    work.addEventListener('contextmenu', onCtx);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('wheel', onWinWheel, { passive: false });
    const ro = new ResizeObserver(() => resize());
    ro.observe(work);
    resize();
    return () => {
      work.removeEventListener('mousedown', onDown); work.removeEventListener('dblclick', onDbl);
      work.removeEventListener('wheel', onWheel); work.removeEventListener('contextmenu', onCtx);
      window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp);
      window.removeEventListener('wheel', onWinWheel); ro.disconnect();
    };
  }, []);

  useEffect(() => { loadPlane(); /* eslint-disable-next-line */ }, [props.plane?.id]);
  useEffect(() => { // 服务器恢复/删除：采用新 initialContours（同一平面）
    const st = S.current; st.contours = JSON.parse(JSON.stringify(P.current.initialContours || [])); st.cur = []; st.sel = -1; draw();
    /* eslint-disable-next-line */
  }, [props.resetToken]);
  useEffect(() => { buildCT(); draw(); /* eslint-disable-next-line */ }, [props.wl, props.ww, props.nnMode]);
  useEffect(() => { draw(); /* eslint-disable-next-line */ }, [props.showGuide, props.showFwhm, props.fillWall, props.hideAnn, props.role, props.snap]);

  useImperativeHandle(ref, () => ({
    closeCur, cancelCur: () => { S.current.cur = []; draw(); },
    undoPoint: () => { const st = S.current; if (st.cur.length) { st.cur.pop(); draw(); } else if (st.contours.length) { const c = st.contours[st.contours.length - 1]; c.pts.pop(); if (c.pts.length < 3) st.contours.pop(); draw(); notify(); } },
    deleteSelected: () => { const st = S.current; if (st.sel >= 0) { st.contours.splice(st.sel, 1); st.sel = -1; draw(); notify(); } },
    fitView, select: (i: number) => { S.current.sel = i; draw(); },
    getContours: () => JSON.parse(JSON.stringify(S.current.contours)),
  }));

  return (
    <div id="panes">
      <div className="pane"><div className="cap">CT + 3D guide</div><canvas ref={refRef} /></div>
      <div className="pane"><div className="cap">CT</div><canvas ref={workRef} className="work" /></div>
    </div>
  );
});

export default CanvasStage;
