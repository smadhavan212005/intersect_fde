import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { REGIONS } from '@shared/regions';
import type { AuthConfig, DirectoryEntry, Role } from '@shared/types';
import { api, ApiFailure } from '../api/client';
import { ErrorBox, Loading } from '../components/ui';
import { IconLeft } from '../components/icons';
import { RoleArt, ShopArt } from '../components/art';
import { initials } from '../lib/format';

const ROLES: { id: Role; title: string; sub: string; tint: string }[] = [
  { id: 'bdm', title: 'BDM', sub: 'Field team. Plan the beat, run the visit.', tint: '#fbe2db' },
  { id: 'store', title: 'Store', sub: 'Your shop. Say yes or no to a visit.', tint: '#fdebb8' },
  { id: 'admin', title: 'Admin', sub: 'Manager, TA and the head office team.', tint: '#e4e5f6' },
];

/**
 * Three ways in. A BDM and a shop both pick a region, then themselves, then type a PIN.
 * Admin members are one short list. If the site has an access code, nothing is listed until it is entered.
 */
export default function Login() {
  const config = useQuery({ queryKey: ['auth-config'], queryFn: () => api.get<AuthConfig>('/api/auth/config') });
  const [role, setRole] = useState<Role | null>(null);

  return (
    <main className="login">
      <aside className="login-aside" aria-hidden="true">
        <div className="stripe" />
        <div className="pitch">
          <div className="brand"><img src="/icons/icon.svg" alt="" /> Beat</div>
          <ShopArt className="big-art" />
          <h2>Know where the visit time is going.</h2>
          <p>Plan the beat. Run the counter conversation. And let the shop itself say the visit happened.</p>
        </div>
      </aside>
      <div className="login-main">
      <div className="stripe" />
      <div className="hero">
        <ShopArt className="art" />
        <div className="hello" lang="ta">வணக்கம்</div>
        <h1>{role ? ROLES.find((r) => r.id === role)!.title + ' sign-in' : 'Who is signing in?'}</h1>
      </div>

      <div className="body stack loose">
        {config.isPending && <Loading rows={3} />}
        {config.error && <ErrorBox error={config.error} retry={() => config.refetch()} />}

        {config.data && config.data.gateRequired && !config.data.gateOpen && <Gate onOpen={() => void config.refetch()} />}

        {config.data && (!config.data.gateRequired || config.data.gateOpen) && !role && (
          <div className="roles rise">
            {ROLES.map((r) => (
              <button key={r.id} className="role" onClick={() => setRole(r.id)}>
                <span className="pic" style={{ background: r.tint }}>
                  <RoleArt kind={r.id as 'bdm' | 'store' | 'admin'} />
                </span>
                <span>
                  <span className="t">{r.title}</span>
                  <br />
                  <span className="s">{r.sub}</span>
                </span>
              </button>
            ))}
          </div>
        )}

        {config.data && (!config.data.gateRequired || config.data.gateOpen) && role && (
          <>
            <button className="back" onClick={() => setRole(null)}>
              <IconLeft /> Not you? Choose again
            </button>
            <Picker key={role} role={role} pinHint={config.data.pinHint} />
          </>
        )}
      </div>
      </div>
    </main>
  );
}

function Gate({ onOpen }: { onOpen: () => void }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/auth/gate', { code });
      onOpen();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not check the code');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        void go();
      }}
    >
      <div className="banner">This sign-in is private to the team and our shops. Enter the access code you were given.</div>
      <div className="field">
        <label htmlFor="gate">Access code</label>
        <input id="gate" className="input big" type="password" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" autoFocus />
      </div>
      {error && <div className="banner bad" role="alert">{error}</div>}
      <button className="btn primary lg block" disabled={!code || busy}>
        Continue
      </button>
    </form>
  );
}

function Picker({ role, pinHint }: { role: Role; pinHint: string | null }) {
  const qc = useQueryClient();
  const needsRegion = role !== 'admin';
  const [region, setRegion] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<DirectoryEntry | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const list = useQuery({
    queryKey: ['directory', role, region],
    queryFn: () => api.get<DirectoryEntry[]>(`/api/auth/directory?role=${role}${region ? `&region=${region}` : ''}`),
    enabled: !needsRegion || !!region,
  });

  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (list.data ?? []).filter((p) => !needle || p.name.toLowerCase().includes(needle) || p.id.toLowerCase() === needle);
  }, [list.data, search]);

  async function signIn() {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/auth/login', { role, id: selected.id, pin });
      await qc.invalidateQueries({ queryKey: ['me'] });
    } catch (e) {
      setPin('');
      setError(e instanceof ApiFailure ? e.message : 'Could not sign in. Check your signal.');
    } finally {
      setBusy(false);
    }
  }

  const noun = role === 'store' ? 'shop' : 'name';

  return (
    <div className="stack loose">
      {needsRegion && (
        <section className="stack tight">
          <span className="label">1 · Your region</span>
          <div className="chips" role="group" aria-label="Region">
            {REGIONS.map((r) => (
              <button
                key={r.id}
                className={`chip ${region === r.id ? 'on' : ''}`}
                aria-pressed={region === r.id}
                onClick={() => {
                  setRegion(r.id);
                  setSelected(null);
                  setSearch('');
                  setPin('');
                }}
              >
                {r.name}
              </button>
            ))}
          </div>
          {region && <p className="tiny muted">{REGIONS.find((r) => r.id === region)!.towns.join(' · ')}</p>}
        </section>
      )}

      {(!needsRegion || region) && (
        <section className="stack tight">
          <span className="label">
            {needsRegion ? `2 · Your ${noun}` : 'Who are you?'}
          </span>
          {role === 'store' && <input className="input" type="search" placeholder="Search your shop" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search shops" />}
          {list.isPending && <Loading rows={3} />}
          {list.error && <ErrorBox error={list.error} retry={() => list.refetch()} />}
          {list.data && shown.length === 0 && <p className="muted">No {role === 'store' ? 'shop' : 'one'} found.</p>}
          <div className="pickerlist rise">
            {shown.map((p) => (
              <button
                key={p.id}
                className={`person ${selected?.id === p.id ? 'on' : ''}`}
                aria-pressed={selected?.id === p.id}
                onClick={() => {
                  setSelected(p);
                  setPin('');
                  setError(null);
                }}
              >
                <span className="avatar">{initials(p.name)}</span>
                <span className="grow">
                  <span className="strong">{p.name}</span>
                  <br />
                  <span className="muted small">{p.detail}{role === 'store' ? ` · ${p.id}` : ''}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {selected && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void signIn();
          }}
        >
          <div className="field">
            <label htmlFor="pin">{needsRegion ? '3 · ' : ''}PIN for {selected.name}</label>
            <input
              id="pin"
              className="input pin"
              type="password"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={8}
              autoComplete="current-password"
              placeholder="••••"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              autoFocus
            />
            {pinHint && <p className="tiny muted">For now, every PIN is {pinHint}.</p>}
          </div>
          {error && <div className="banner bad" role="alert">{error}</div>}
          <button className="btn primary lg block" disabled={pin.length < 4 || busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      )}
    </div>
  );
}
