import { Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { setLang } from './i18n';
import { auth } from './lib/api';
import Login from './pages/Login';
import Annotator from './pages/Annotator';
import Admin from './pages/Admin';

function RequireAuth({ children, admin }: { children: JSX.Element; admin?: boolean }) {
  if (!auth.token) return <Navigate to="/login" replace />;
  if (admin && auth.role !== 'admin') return <Navigate to="/" replace />;
  return children;
}

export function LangSwitch() {
  const { i18n } = useTranslation();
  return (
    <select value={i18n.language} onChange={(e) => setLang(e.target.value)} title="language">
      <option value="zh">中文</option>
      <option value="en">English</option>
    </select>
  );
}

export function LogoutButton() {
  const nav = useNavigate();
  const { t } = useTranslation();
  return (
    <button onClick={() => { auth.clear(); nav('/login'); }}>{t('nav.logout')}</button>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/" element={<RequireAuth><Annotator /></RequireAuth>} />
      <Route path="/admin" element={<RequireAuth admin><Admin /></RequireAuth>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
