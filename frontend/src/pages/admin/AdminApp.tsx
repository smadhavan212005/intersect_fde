import { NavLink, Route, Routes } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { Logo } from '../../components/icons';
import { useLabelledTables } from '../../lib/stackTables';
import Overview from './Overview';
import Visits from './Visits';
import Priorities from './Priorities';
import OldLog from './OldLog';
import Team from './Team';
import Setup from './Setup';
import Stickers from './Stickers';

const NAV = [
  { to: '/', label: 'This week', end: true },
  { to: '/visits', label: 'Visits' },
  { to: '/priorities', label: 'Shops that matter' },
  { to: '/old-log', label: 'Old visit log' },
  { to: '/team', label: 'Team' },
  { to: '/setup', label: 'Setup' },
];

export default function AdminApp() {
  const { user, signOut } = useAuth();
  useLabelledTables();
  return (
    <div className="mgr">
      <header className="mgr-top no-print">
        <div className="inner">
          <div className="brand">
            <Logo size={28} /> Beat
          </div>
          <nav className="mgr-nav" aria-label="Manager">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'active' : '')}>
                {n.label}
              </NavLink>
            ))}
          </nav>
          <span className="small" style={{ color: '#c9bea8' }}>
            {user!.name}
            {user!.title && user!.title !== user!.name ? ` · ${user!.title}` : ''}
          </span>
          <button className="btn sm" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
        <div className="stripe" style={{ borderBottom: 0 }} />
      </header>
      <main className="mgr-main">
        <Routes>
          <Route index element={<Overview />} />
          <Route path="visits" element={<Visits />} />
          <Route path="priorities" element={<Priorities />} />
          <Route path="old-log" element={<OldLog />} />
          <Route path="team" element={<Team />} />
          <Route path="setup" element={<Setup />} />
          <Route path="stickers" element={<Stickers />} />
          <Route path="*" element={<Overview />} />
        </Routes>
      </main>
    </div>
  );
}
