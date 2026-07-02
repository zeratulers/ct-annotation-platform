import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, auth } from '../lib/api';
import { LangSwitch, LogoutButton } from '../App';
import CanvasStage, { StageHandle } from '../components/CanvasStage';

const DATA = '/data/';
const ROLES = [{ id: 'inner_wall', col: '#00e5ff' }, { id: 'outer_wall', col: '#ff4081' }];
const PRESETS = [['wall', -450, 1200], ['sharp', -450, 1000], ['lung', -500, 1400], ['soft', -40, 400]] as const;

function fmt(sec: number) { const s = Math.round(sec); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${s % 60}s`; }

export default function Annotator() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const stage = useRef<StageHandle>(null);

  const [man, setMan] = useState<any[]>([]);
  const [series, setSeries] = useState('');
  const [viewPos, setViewPos] = useState(0);
  const [role, setRole] = useState('inner_wall');
  const [snap, setSnap] = useState<'fwhm' | 'edge' | null>(null);
  const [wl, setWl] = useState(-450); const [ww, setWw] = useState(1200);
  const [nnMode, setNn] = useState(false);
  const [showGuide, setGuide] = useState(false);
  const [showFwhm, setFwhm] = useState(false);
  const [fillWall, setFill] = useState(true);
  const [hideAnn, setHide] = useState(false);
  const [contours, setContours] = useState<any[]>([]);
  const [initial, setInitial] = useState<any[]>([]);
  const [resetToken, setReset] = useState(0);
  const [labelStat, setLabelStat] = useState('');
  const [saveStat, setSaveStat] = useState('');
  const [pre, setPre] = useState({ done: 0, total: 0, active: false });
  const [elapsed, setElapsed] = useState(0);

  // 计时：本平面已用秒 = baseSec + (now-openTs)
  const openTs = useRef(Date.now());
  const baseSec = useRef(0);
  const preToken = useRef(0);

  // 按 series 分组
  const seriesList = useMemo(() => [...new Set(man.map((m) => m.series || m.id.split('_b')[0]))].sort(), [man]);
  const serIdx = useMemo(() => man.map((m, i) => [m, i]).filter(([m]: any) => (m.series || m.id.split('_b')[0]) === series).map(([, i]: any) => i), [man, series]);
  const plane = man[serIdx[viewPos]] || null;
  const localKey = (id: string) => `ct_ann_${auth.user}_${id}`;

  // 载入 manifest
  useEffect(() => {
    (async () => {
      const r = await api.manifest();
      if (!r.ok) { setSaveStat('manifest 不可用'); return; }
      const j = await r.json();
      setMan(j);
      const first = (j[0]?.series) || (j[0]?.id?.split('_b')[0]) || '';
      setSeries(first);
    })();
  }, []);

  // 切 series → 预加载 + 回到第一张
  useEffect(() => { if (series) { setViewPos(0); preloadSeries(); } /* eslint-disable-next-line */ }, [series]);

  // 平面变化：本地缓存作为初值 + 复位计时 + 非阻塞校验服务器
  useEffect(() => {
    if (!plane) return;
    let local: any[] = [];
    try { const s = localStorage.getItem(localKey(plane.id)); if (s) local = JSON.parse(s); } catch { /* */ }
    setInitial(local); setContours(local); setReset((x) => x + 1);
    baseSec.current = 0; openTs.current = Date.now(); setElapsed(0);
    checkServerLabel(plane.id);
    /* eslint-disable-next-line */
  }, [plane?.id]);

  // 计时器 tick
  useEffect(() => {
    const h = setInterval(() => setElapsed(baseSec.current + (Date.now() - openTs.current) / 1000), 1000);
    return () => clearInterval(h);
  }, []);

  async function preloadSeries() {
    const planes = man.filter((m) => (m.series || m.id.split('_b')[0]) === series);
    const urls: string[] = [];
    for (const m of planes) { [m.ct, m.guide, m.hu, m.hu_nn].forEach((u) => { if (u) urls.push(DATA + u); }); }
    if (!urls.length) return;
    const myTok = ++preToken.current;
    setPre({ done: 0, total: urls.length, active: true });
    let done = 0, next = 0;
    const worker = async () => {
      while (true) {
        const k = next++; if (k >= urls.length) return;
        const u = urls[k];
        try {
          if (u.endsWith('.png')) await new Promise<void>((res) => { const im = new Image(); im.onload = () => res(); im.onerror = () => res(); im.src = u; });
          else await fetch(u).then((r) => r.arrayBuffer()).catch(() => {});
        } catch { /* */ }
        done++; if (preToken.current === myTok) setPre({ done, total: urls.length, active: true });
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    if (preToken.current === myTok) setPre({ done: urls.length, total: urls.length, active: false });
  }

  function payloadFor(id: string, cs: any[]) {
    const m = man[serIdx[viewPos]] || {};
    const total = baseSec.current + (Date.now() - openTs.current) / 1000;
    return { id, series: m.series || id.split('_b')[0], generation: m.generation, pixel_size_mm: m.pixel_size_mm, fov_mm: m.fov_mm, center_phys: m.center_phys, smoothing: 'catmull_closed', contours: cs, timing_sec: total };
  }

  async function uploadPlane(id: string, cs: any[]) {
    if (!cs.length) return;
    setSaveStat(t('ops.uploading'));
    const total = baseSec.current + (Date.now() - openTs.current) / 1000;
    try {
      const r = await api.saveLabel(id, payloadFor(id, cs));
      if (r.ok) { baseSec.current = total; openTs.current = Date.now(); setSaveStat(t('ops.uploaded')); }
      else setSaveStat(t('ops.uploadFail') + ' (' + r.status + ')');
    } catch (e: any) { setSaveStat(t('ops.uploadFail') + ': ' + e.message); }
  }

  async function checkServerLabel(id: string) {
    setLabelStat(t('labelstat.checking'));
    try {
      const r = await api.getLabel(id);
      if (!plane || plane.id !== id) return;
      if (r.ok) {
        const j = await r.json();
        if (j.ok && j.data?.contours) {
          const cur = stage.current?.getContours() || [];
          if (!cur.length) { setInitial(j.data.contours); setContours(j.data.contours); setReset((x) => x + 1); }
          baseSec.current = Number(j.data.timing_sec) || 0; openTs.current = Date.now();
          setLabelStat(t('labelstat.serverHas')); return;
        }
      }
      const s = localStorage.getItem(localKey(id));
      setLabelStat(s && JSON.parse(s).length ? t('labelstat.localOnly') : t('labelstat.none'));
    } catch { setLabelStat(t('labelstat.offline')); }
  }

  function onContours(cs: any[]) {
    setContours(cs);
    if (plane) { try { localStorage.setItem(localKey(plane.id), JSON.stringify(cs)); } catch { /* */ } }
  }

  async function goTo(pos: number) {
    const n = serIdx.length; if (!n) return;
    const cur = stage.current?.getContours() || [];
    if (plane && cur.length) uploadPlane(plane.id, cur);   // 切图前回传
    setViewPos(((pos % n) + n) % n);
  }

  async function deleteCase() {
    if (!plane) return;
    if (!confirm(t('ops.confirmDelete'))) return;
    await api.deleteLabel(plane.id);
    localStorage.removeItem(localKey(plane.id));
    setInitial([]); setContours([]); setReset((x) => x + 1);
    baseSec.current = 0; openTs.current = Date.now();
    setSaveStat(t('ops.deleted')); setLabelStat(t('labelstat.none'));
  }

  // 键盘快捷键
  useEffect(() => {
    const typing = (e: KeyboardEvent) => { const el = e.target as any; const n = el?.tagName; return n === 'INPUT' || n === 'TEXTAREA' || n === 'SELECT' || el?.isContentEditable; };
    const kd = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); stage.current?.undoPoint(); return; }
      if (e.key === '1') setRole('inner_wall');
      else if (e.key === '2') setRole('outer_wall');
      else if (e.key === 'Enter') stage.current?.closeCur();
      else if (e.key === 'Backspace') { e.preventDefault(); stage.current?.undoPoint(); }
      else if (e.key === 'Escape') stage.current?.cancelCur();
      else if (e.key === 'Delete') stage.current?.deleteSelected();
      else if (e.key === '0') stage.current?.fitView();
      else if (e.key === ' ') (window as any)._spaceDown = true;
      else if (e.key === 'w' || e.key === 'W') setSnap('fwhm');
      else if (e.key === 's' || e.key === 'S') setSnap('edge');
      else if (e.key === 'a' || e.key === 'A') goTo(viewPos - 1);
      else if (e.key === 'd' || e.key === 'D') goTo(viewPos + 1);
    };
    const ku = (e: KeyboardEvent) => { if (e.key === ' ') (window as any)._spaceDown = false; if (['w', 'W', 's', 'S'].includes(e.key)) setSnap(null); };
    window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
    return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); };
  });

  return (
    <div className="app">
      <header className="bar">
        <b>{t('app.title')}</b>
        <span>{t('header.ct')} <select value={series} onChange={(e) => setSeries(e.target.value)}>{seriesList.map((s) => <option key={s} value={s}>{s}</option>)}</select></span>
        <span className="nav">
          <button onClick={() => goTo(viewPos - 1)}>◀A</button>
          <span>{serIdx.length ? viewPos + 1 : 0}/{serIdx.length}</span>
          <button onClick={() => goTo(viewPos + 1)}>D▶</button>
        </span>
        <select value={viewPos} onChange={(e) => goTo(Number(e.target.value))}>
          {serIdx.map((gi, pos) => <option key={gi} value={pos}>{pos + 1}. {man[gi].id}</option>)}
        </select>
        {plane && <span className="muted">{plane.id} · gen{plane.generation} · {plane.pixel_size_mm}mm/px</span>}
        <span className="muted">{labelStat}</span>
        <span className="muted">{t('header.elapsed')}: {fmt(elapsed)}</span>
        <span style={{ flex: 1 }} />
        <span className="muted">{auth.user}</span>
        {auth.role === 'admin' && <button onClick={() => nav('/admin')}>{t('nav.admin')}</button>}
        <LangSwitch />
        <LogoutButton />
      </header>

      <div id="main">
        <aside id="leftbar">
          <div className="grp">
            <h4>{t('roles.title')}</h4>
            <div className="roles">
              {ROLES.map((r, i) => (
                <button key={r.id} className={role === r.id ? 'on' : ''} onClick={() => setRole(r.id)}>
                  <span className="sw" style={{ background: r.col }} />{i + 1} {t(i === 0 ? 'roles.inner' : 'roles.outer')}
                </button>
              ))}
            </div>
            <div className="muted">{t('roles.flow')}</div>
          </div>
          <div className="grp">
            <h4>{t('ops.title')}</h4>
            <div className="row">
              <button onClick={() => stage.current?.deleteSelected()}>{t('ops.delSel')}</button>
              <button onClick={() => stage.current?.fitView()}>{t('ops.fit')}</button>
            </div>
            <div className="row" style={{ marginTop: 6 }}>
              <button onClick={() => plane && uploadPlane(plane.id, stage.current?.getContours() || [])}>{t('ops.manualUpload')}</button>
              <button className="danger" onClick={deleteCase}>{t('ops.deleteCase')}</button>
            </div>
            <div className="muted" style={{ marginTop: 4 }}>{saveStat || t('ops.saveIdle')}</div>
          </div>
        </aside>

        {plane
          ? <CanvasStage ref={stage} plane={plane} dataBase={DATA} wl={wl} ww={ww} nnMode={nnMode}
              showGuide={showGuide} showFwhm={showFwhm} fillWall={fillWall} hideAnn={hideAnn}
              role={role} snap={snap} initialContours={initial} resetToken={resetToken} onContoursChange={onContours} />
          : <div id="panes"><div className="pane"><div className="cap">{t('common.loading')}</div></div></div>}

        <aside id="rightbar">
          <h3>{t('visual.title')}</h3>
          <div className="grp">
            <h4>{t('visual.window')}</h4>
            <div className="row">{PRESETS.map(([k, a, b]) => <button key={k} onClick={() => { setWl(a as number); setWw(b as number); }}>{t('preset.' + k)}</button>)}</div>
            <div className="row">WL <input type="range" min={-1000} max={300} value={wl} onChange={(e) => setWl(+e.target.value)} /><input type="number" style={{ width: 64 }} value={wl} onChange={(e) => setWl(+e.target.value)} /></div>
            <div className="row">WW <input type="range" min={1} max={2000} value={ww} onChange={(e) => setWw(+e.target.value)} /><input type="number" style={{ width: 64 }} value={ww} onChange={(e) => setWw(Math.max(1, +e.target.value))} /></div>
          </div>
          <div className="grp">
            <h4>{t('visual.display')}</h4>
            <label className="row"><input type="checkbox" checked={showFwhm} onChange={(e) => setFwhm(e.target.checked)} /> {t('display.fwhm')}</label>
            <label className="row"><input type="checkbox" checked={nnMode} onChange={(e) => setNn(e.target.checked)} /> {t('display.rawVox')}</label>
            <label className="row"><input type="checkbox" checked={showGuide} onChange={(e) => setGuide(e.target.checked)} /> {t('display.mask3d')}</label>
            <label className="row"><input type="checkbox" checked={fillWall} onChange={(e) => setFill(e.target.checked)} /> {t('display.wallFill')}</label>
            <label className="row"><input type="checkbox" checked={hideAnn} onChange={(e) => setHide(e.target.checked)} /> {t('display.hideAnn')}</label>
          </div>
          <div className="grp">
            <h4>{t('contours.title')}</h4>
            <div id="clist">
              {contours.map((c, i) => (
                <div key={i} onClick={() => stage.current?.select(i)}>
                  <span><span className="sw" style={{ background: ROLES.find((r) => r.id === c.role)?.col || '#fff' }} />{c.role}</span>
                  <span className="muted">{c.pts.length} {t('contours.points')}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="grp"><h4>{t('visual.tips')}</h4><div className="muted" style={{ lineHeight: 1.8 }}>{t('tips.body')}</div></div>
        </aside>
      </div>

      {pre.active && (
        <div className="overlay">
          <div className="card">
            <b>{t('preload.loading', { done: pre.done, total: pre.total })}</b>
            <div className="progress"><div style={{ width: `${pre.total ? (pre.done / pre.total) * 100 : 0}%` }} /></div>
          </div>
        </div>
      )}
    </div>
  );
}
