import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, auth } from '../lib/api';
import { LangSwitch } from '../App';

export default function Login() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [username, setU] = useState('');
  const [password, setP] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const res = await api.login(username.trim(), password);
      const j = await res.json();
      if (!res.ok || !j.ok) { setErr(t('login.error')); return; }
      auth.set(j.token, j.username, j.role);
      nav(j.role === 'admin' ? '/admin' : '/');
    } catch {
      setErr(t('login.error'));
    } finally { setBusy(false); }
  }

  return (
    <div className="overlay" style={{ background: 'var(--bg)' }}>
      <form className="card" onSubmit={submit}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <b style={{ fontSize: 16 }}>{t('app.title')}</b>
          <LangSwitch />
        </div>
        <div className="muted">{t('login.hint')}</div>
        <label>{t('login.username')}
          <input style={{ width: '100%' }} value={username} onChange={(e) => setU(e.target.value)} autoFocus />
        </label>
        <label>{t('login.password')}
          <input style={{ width: '100%' }} type="password" value={password} onChange={(e) => setP(e.target.value)} />
        </label>
        {err && <div className="warn">{err}</div>}
        <button className="big primary" disabled={busy} type="submit">{t('login.submit')}</button>
      </form>
    </div>
  );
}
