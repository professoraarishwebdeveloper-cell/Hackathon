import { useState, type FormEvent } from 'react';
import { Moon, Sun, ShieldCheck, Lock } from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';
import type { AuthStatus, Member } from '../types';

interface AuthGateProps {
  authStatus: AuthStatus;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onAuthenticated: (user: Member) => void;
  onOpenMotion?: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

export function AuthGate({ authStatus, theme, onToggleTheme, onAuthenticated, onOpenMotion }: AuthGateProps) {
  const [mode, setMode] = useState<'login' | 'signup'>(
    authStatus.memberCount === 0 && !authStatus.isFull ? 'signup' : 'login'
  );
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const slotsLeft = Math.max(0, authStatus.maxMembers - authStatus.memberCount);
  const firstEmptyIndex = authStatus.members.length < authStatus.maxMembers ? authStatus.members.length : -1;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'signup') {
        const res = await apiFetch<{ user: Member }>('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify({ displayName, password, role }),
        });
        onAuthenticated(res.user);
      } else {
        const res = await apiFetch<{ user: Member }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ displayName, password }),
        });
        onAuthenticated(res.user);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Something went wrong. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--ink)]">
      {/* Top Bar: 64px high, wordmark left, theme toggle right */}
      <header className="w-full h-[64px] border-b border-[var(--line)]">
        <div className="w-full max-w-[1200px] mx-auto px-6 h-full flex items-center justify-between">
          <span className="font-display text-2xl font-bold tracking-tight text-[var(--ink)]">HackCrew</span>
          <div className="flex items-center gap-2.5">
            {onOpenMotion && (
              <button
                type="button"
                onClick={onOpenMotion}
                className="text-xs sm:text-sm font-medium px-2.5 py-1.5 rounded-lg border border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)] hover:border-[var(--muted)] cursor-pointer transition-colors duration-150"
              >
                Motion version
              </button>
            )}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] flex items-center gap-2 hover:border-[var(--muted)] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--accent-1)]"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-[var(--ink)]" />
              ) : (
                <Moon className="w-4 h-4 text-[var(--ink)]" />
              )}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Split */}
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-6 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        {/* Left Copy + 6-Circle Crew Roster */}
        <section className="hc-fade-rise lg:col-span-7 space-y-6">
          <h1 className="font-display text-[34px] sm:text-[44px] lg:text-[48px] font-bold tracking-tight leading-[1.08] text-[var(--ink)] max-w-[460px]">
            One lively home
            <br />
            for your <span className="whitespace-nowrap">six-person</span>
            <br />
            <span style={{ color: 'var(--accent-1)' }}>hackathon crew.</span>
          </h1>

          <p className="text-[16px] text-[var(--muted)] max-w-xl leading-relaxed">
            Sync live hackathons automatically, vote together, research with AI, track tasks, and ship your demo before
            the deadline closes.
          </p>

          {/* Crew roster: six 12px hollow circles in one row */}
          <div className="pt-2 space-y-3">
            <h2 className="text-sm font-medium text-[var(--ink)]">Crew roster</h2>
            <div className="flex flex-nowrap items-start gap-4 sm:gap-5">
              {Array.from({ length: authStatus.maxMembers }).map((_, idx) => {
                const member = authStatus.members[idx];
                const isFirstEmpty = !member && idx === firstEmptyIndex && idx === 0;
                return (
                  <div key={idx} className="flex flex-col items-center gap-1.5 min-w-[36px] shrink-0">
                    <span
                      title={member ? `${member.displayName} (${member.role})` : isFirstEmpty ? 'Admin seat' : 'Open seat'}
                      className="w-3 h-3 rounded-full block"
                      style={
                        member
                          ? { backgroundColor: 'var(--ink)' }
                          : isFirstEmpty
                          ? { border: '1.5px solid var(--accent-1)', backgroundColor: 'transparent' }
                          : { border: '1.5px solid var(--muted)', backgroundColor: 'transparent' }
                      }
                    />
                    {member ? (
                      <span className="text-[11px] font-semibold text-[var(--ink)] leading-none tabular-nums">
                        {getInitials(member.displayName)}
                      </span>
                    ) : isFirstEmpty ? (
                      <span className="text-[11px] font-medium text-[var(--muted)] leading-none">Admin</span>
                    ) : (
                      <span className="text-[11px] text-[var(--muted)] leading-none opacity-0" aria-hidden="true">
                        —
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="text-sm text-[var(--muted)] tabular-nums">
              {authStatus.memberCount} of {authStatus.maxMembers} seats claimed.
            </p>
          </div>
        </section>

        {/* Right Form Card (1px --line border, 16px corner radius, 32px padding) */}
        <section className="hc-fade-rise lg:col-span-5">
          <div className="rounded-[16px] bg-[var(--surface)] border border-[var(--line)] p-8">
            {/* Mode Switcher */}
            <div className="grid grid-cols-2 border-b border-[var(--line)] mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={`relative pb-3 text-sm font-semibold cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-1)] rounded-t-sm ${
                  mode === 'login' ? 'text-[var(--ink)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                Sign in
                {mode === 'login' && (
                  <span className="accent-underline absolute bottom-[-1px] left-0 right-0 h-[2px]" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError('');
                }}
                className={`relative pb-3 text-sm font-semibold cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-1)] rounded-t-sm ${
                  mode === 'signup' ? 'text-[var(--ink)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                Create account
                {mode === 'signup' && (
                  <span className="accent-underline absolute bottom-[-1px] left-0 right-0 h-[2px]" />
                )}
              </button>
            </div>

            {mode === 'signup' && authStatus.isFull ? (
              <div className="space-y-4">
                <div className="flex items-start gap-3 p-4 rounded-lg border border-[var(--urgent)] text-[var(--urgent)]">
                  <Lock className="w-5 h-5 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="font-display font-bold text-lg">Team is full</h2>
                    <p className="text-sm mt-1 text-[var(--ink)]">
                      All 6 HackCrew seats have been claimed. Sign in with an existing teammate account.
                    </p>
                  </div>
                </div>
                <ul className="divide-y divide-[var(--line)] border border-[var(--line)] rounded-lg">
                  {authStatus.members.map((m) => (
                    <li key={m.id} className="px-3.5 py-2.5 flex items-center justify-between text-sm">
                      <span className="font-medium text-[var(--ink)]">{m.displayName}</span>
                      <span className="text-xs text-[var(--muted)] truncate max-w-[160px]">{m.role}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <h2 className="font-display text-[28px] font-bold tracking-tight leading-tight text-[var(--ink)]">
                    {mode === 'signup' ? 'Claim your seat' : 'Welcome back'}
                  </h2>
                  <p className="text-[15px] text-[var(--muted)] mt-1">
                    {mode === 'signup'
                      ? authStatus.memberCount === 0
                        ? 'First account automatically becomes the team Admin.'
                        : `${slotsLeft} seat${slotsLeft === 1 ? '' : 's'} remaining. No email required.`
                      : 'Enter your display name and password to jump back in.'}
                  </p>
                </div>

                {mode === 'signup' && authStatus.memberCount === 0 && (
                  <div className="inline-flex items-center gap-2 text-xs font-medium px-3 py-2 rounded-lg border border-[var(--line)] bg-[var(--bg)] text-[var(--ink)]">
                    <ShieldCheck className="w-4 h-4 shrink-0 text-[var(--muted)]" />
                    <span>You are setting up Seat 1 (Admin account).</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="auth-name" className="block text-sm font-medium text-[var(--ink)]">
                    Display name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={32}
                    autoComplete="username"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Priya"
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--bg)] text-[var(--ink)] placeholder:text-[var(--muted)] text-[15px] transition-colors duration-150 focus:outline-none focus:border-[var(--accent-1)]"
                  />
                </div>

                {mode === 'signup' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label htmlFor="auth-role" className="block text-sm font-medium text-[var(--ink)]">
                        Your role
                      </label>
                      <span className="text-xs text-[var(--muted)] tabular-nums">{role.length}/40</span>
                    </div>
                    <input
                      id="auth-role"
                      type="text"
                      required
                      maxLength={40}
                      value={role}
                      onChange={(e) => setRole(e.target.value)}
                      placeholder="e.g. Frontend dev or Pitch lead"
                      className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--bg)] text-[var(--ink)] placeholder:text-[var(--muted)] text-[15px] transition-colors duration-150 focus:outline-none focus:border-[var(--accent-1)]"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="auth-pass" className="block text-sm font-medium text-[var(--ink)]">
                    Password
                  </label>
                  <input
                    id="auth-pass"
                    type="password"
                    required
                    minLength={mode === 'signup' ? 6 : 1}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'signup' ? 'At least 6 characters' : 'Your password'}
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--bg)] text-[var(--ink)] placeholder:text-[var(--muted)] text-[15px] transition-colors duration-150 focus:outline-none focus:border-[var(--accent-1)]"
                  />
                </div>

                {error && (
                  <div
                    role="alert"
                    className="px-3.5 py-2.5 rounded-lg border border-[var(--urgent)] text-[var(--urgent)] text-sm font-medium"
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="accent-btn w-full min-h-[46px] rounded-lg font-semibold text-[15px] cursor-pointer disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-1)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)]"
                >
                  {busy ? 'Please wait...' : mode === 'signup' ? 'Create account' : 'Sign in'}
                </button>
              </form>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
