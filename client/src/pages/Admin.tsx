import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, auth } from '../lib/api';
import { LangSwitch, LogoutButton } from '../App';

function fmtTime(sec: number) {
  const s = Math.round(sec || 0);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m${s % 60}s`;
}

export default function Admin() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [doctors, setDoctors] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [form, setForm] = useState({ username: '', password: '', role: 'doctor' });
  const [expanded, setExpanded] = useState<string | null>(null);

  async function reload() {
    const o = await (await api.adminOverview()).json();
    if (o.ok) setDoctors(o.doctors);
    const u = await (await api.adminUsers()).json();
    if (u.ok) setUsers(u.users);
  }
  useEffect(() => { reload(); }, []);

  async function saveUser(e: React.FormEvent) {
    e.preventDefault();
    if (!form.username.trim()) return;
    await api.adminUserSet(form.username.trim(), form.password || undefined, form.role);
    setForm({ username: '', password: '', role: 'doctor' });
    reload();
  }
  async function delUser(name: string) {
    if (!confirm(t('admin.confirmDelUser', { user: name }))) return;
    await api.adminUserDel(name);
    reload();
  }

  return (
    <div className="app">
      <header className="bar">
        <b>{t('admin.title')}</b>
        <span className="muted">{auth.user}</span>
        <span style={{ flex: 1 }} />
        <button onClick={() => nav('/')}>{t('common.backToAnnotator')}</button>
        <LangSwitch />
        <LogoutButton />
      </header>
      <div className="admin">
        <h3>{t('admin.overview')}</h3>
        <table>
          <thead>
            <tr>
              <th>{t('admin.doctor')}</th><th>{t('admin.nPlanes')}</th><th>{t('admin.nSeries')}</th>
              <th>{t('admin.seriesList')}</th><th>{t('admin.totalTime')}</th><th>{t('admin.detail')}</th>
            </tr>
          </thead>
          <tbody>
            {doctors.map((d) => (
              <>
                <tr key={d.who}>
                  <td>{d.who}</td><td>{d.n_planes}</td><td>{d.n_series}</td>
                  <td>{d.series.join(', ')}</td><td>{fmtTime(d.total_sec)}</td>
                  <td><button onClick={() => setExpanded(expanded === d.who ? null : d.who)}>
                    {expanded === d.who ? '▲' : '▼'}</button></td>
                </tr>
                {expanded === d.who && (
                  <tr key={d.who + '_x'}>
                    <td colSpan={6}>
                      <table>
                        <thead><tr><th>plane</th><th>CT</th><th>{t('contours.title')}</th><th>{t('admin.totalTime')}</th></tr></thead>
                        <tbody>
                          {d.planes.map((p: any) => (
                            <tr key={p.plane_id}><td>{p.plane_id}</td><td>{p.series}</td><td>{p.n_contours}</td><td>{fmtTime(p.timing_sec)}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </td>
                  </tr>
                )}
              </>
            ))}
          </tbody>
        </table>

        <h3 style={{ marginTop: 24 }}>{t('admin.users')}</h3>
        <table style={{ maxWidth: 620 }}>
          <thead><tr><th>{t('admin.username')}</th><th>{t('admin.role')}</th><th>{t('admin.created')}</th><th></th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.username}>
                <td>{u.username}</td>
                <td>{u.role === 'admin' ? t('admin.roleAdmin') : t('admin.roleDoctor')}</td>
                <td>{u.created_at ? new Date(u.created_at).toLocaleString() : ''}</td>
                <td><button className="danger" onClick={() => delUser(u.username)}>{t('admin.del')}</button></td>
              </tr>
            ))}
          </tbody>
        </table>

        <h4 style={{ marginTop: 16 }}>{t('admin.addOrEdit')}</h4>
        <form className="row" onSubmit={saveUser} style={{ maxWidth: 620 }}>
          <input placeholder={t('admin.username')} value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })} />
          <input placeholder={t('admin.password')} type="password" value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            <option value="doctor">{t('admin.roleDoctor')}</option>
            <option value="admin">{t('admin.roleAdmin')}</option>
          </select>
          <button className="primary" type="submit">{t('admin.save')}</button>
        </form>
      </div>
    </div>
  );
}
