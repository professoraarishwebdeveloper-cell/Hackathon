import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  Compass,
  Vote,
  Users,
  Bot,
  KanbanSquare,
  UserCircle,
  Sun,
  Moon,
  Bell,
  X,
  Check,
  Menu,
  Sparkles,
  Search,
} from 'lucide-react';
import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import { apiFetch, ApiError, formatRelativeTime } from './lib/api';
import { HackathonBoard } from './components/HackathonBoard';
import { TabErrorBoundary } from './components/TabErrorBoundary';
import { CommandPalette } from './components/CommandPalette';
import { AmbientBackdrop, ScrollProgressBar, SecretVaultModal } from './components/MotionEffects';

const AuthGate = lazy(() => import('./components/AuthGate').then((m) => ({ default: m.AuthGate })));
const LoginMotion = lazy(() => import('./components/LoginMotion').then((m) => ({ default: m.LoginMotion })));
const VotesView = lazy(() => import('./components/VotesView').then((m) => ({ default: m.VotesView })));
const TeamSpace = lazy(() => import('./components/TeamSpace').then((m) => ({ default: m.TeamSpace })));
const ResearchChat = lazy(() => import('./components/ResearchChat').then((m) => ({ default: m.ResearchChat })));
const TasksKanban = lazy(() => import('./components/TasksKanban').then((m) => ({ default: m.TasksKanban })));
const ProfileView = lazy(() => import('./components/ProfileView').then((m) => ({ default: m.ProfileView })));
const AdminPanel = lazy(() => import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel })));
import type {
  AuthStatus,
  BoardMeta,
  Hackathon,
  Member,
  NavTab,
  NotificationItem,
  TaskItem,
} from './types';

interface Toast {
  id: number;
  message: string;
  tone: 'ok' | 'warn' | 'error';
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const [authLoading, setAuthLoading] = useState(true);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [user, setUser] = useState<Member | null>(null);
  const [isClassicRoute, setIsClassicRoute] = useState<boolean>(() => {
    try {
      return window.location.pathname === '/login-classic';
    } catch {
      return false;
    }
  });
  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    try {
      const page = new URLSearchParams(window.location.search).get('page');
      if (page === 'votes') return 'votes';
    } catch {
      // ignore
    }
    return 'board';
  });
  const [teamSpaceHackId, setTeamSpaceHackId] = useState<number | null>(null);

  const [hackathons, setHackathons] = useState<Hackathon[]>([]);
  const [boardMeta, setBoardMeta] = useState<BoardMeta | null>(null);
  const [boardLoading, setBoardLoading] = useState(true);
  const [members, setMembers] = useState<Member[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pollTick, setPollTick] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [overdrive, setOverdrive] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const logoClicksRef = useRef<{ count: number; lastMs: number }>({ count: 0, lastMs: 0 });
  const konamiIdxRef = useRef(0);

  const pushToast = useCallback((message: string, tone: 'ok' | 'warn' | 'error' = 'ok') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.classList.toggle('dark', next === 'dark');
    try {
      localStorage.setItem('hackcrew_theme', next);
    } catch {
      // ignore storage errors
    }
  }

  const refreshAuth = useCallback(async () => {
    try {
      const res = await apiFetch<AuthStatus>('/api/auth/status');
      setAuthStatus(res);
      setUser(res.user);
    } catch {
      setAuthStatus({ memberCount: 0, maxMembers: 6, isFull: false, members: [], user: null });
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const refreshWorkspace = useCallback(async () => {
    try {
      const [hRes, tRes, teamRes, nRes] = await Promise.all([
        apiFetch<{ hackathons: Hackathon[]; meta: BoardMeta }>('/api/hackathons'),
        apiFetch<{ tasks: TaskItem[] }>('/api/tasks'),
        apiFetch<{ members: Member[] }>('/api/team'),
        apiFetch<{ notifications: NotificationItem[]; unreadCount: number }>('/api/notifications'),
      ]);
      setHackathons(hRes.hackathons);
      setBoardMeta(hRes.meta);
      setTasks(tRes.tasks);
      setMembers(teamRes.members);
      setNotifications(nRes.notifications);
      setUnreadCount(nRes.unreadCount);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
      }
    } finally {
      setBoardLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  useEffect(() => {
    const onPopState = () => {
      setIsClassicRoute(window.location.pathname === '/login-classic');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!user) return;
    try {
      const params = new URLSearchParams(window.location.search);
      if (activeTab === 'votes') {
        params.set('page', 'votes');
      } else {
        params.delete('page');
      }
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', nextUrl);
    } catch {
      // ignore history errors
    }
  }, [activeTab, user]);

  function navigateLogin(toClassic: boolean) {
    const nextPath = toClassic ? '/login-classic' : '/';
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setIsClassicRoute(toClassic);
  }

  useEffect(() => {
    if (!user) return;
    setBoardLoading(true);
    refreshWorkspace();

    const pollId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshWorkspace();
        setPollTick((n) => n + 1);
      }
    }, 20_000);

    apiFetch('/api/heartbeat', { method: 'POST' }).catch(() => {});
    const hbId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        apiFetch('/api/heartbeat', { method: 'POST' }).catch(() => {});
      }
    }, 60000);

    return () => {
      window.clearInterval(pollId);
      window.clearInterval(hbId);
    };
  }, [user?.id, refreshWorkspace]);

  // Hidden mystery: Konami code anywhere in the authenticated app opens the Crew Vault
  useEffect(() => {
    if (!user) return;
    const seq = [
      'ArrowUp',
      'ArrowUp',
      'ArrowDown',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'ArrowLeft',
      'ArrowRight',
      'b',
      'a',
    ];
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (key === seq[konamiIdxRef.current]) {
        konamiIdxRef.current += 1;
        if (konamiIdxRef.current === seq.length) {
          konamiIdxRef.current = 0;
          setVaultOpen(true);
          pushToast('Transmission unlocked: The Crew Vault.', 'ok');
        }
      } else {
        konamiIdxRef.current = key === seq[0] ? 1 : 0;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, pushToast]);

  // Global Cmd/Ctrl+K command palette shortcut
  useEffect(() => {
    if (!user) return;
    const onShortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [user]);

  function handleLogoClick() {
    const now = Date.now();
    if (now - logoClicksRef.current.lastMs < 700) {
      logoClicksRef.current.count += 1;
    } else {
      logoClicksRef.current.count = 1;
    }
    logoClicksRef.current.lastMs = now;
    if (logoClicksRef.current.count >= 3) {
      logoClicksRef.current.count = 0;
      setVaultOpen(true);
      pushToast('Transmission unlocked: The Crew Vault.', 'ok');
      return;
    }
    setActiveTab('board');
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setUser(null);
    setActiveTab('board');
    setNotifOpen(false);
    setMobileMenuOpen(false);
    await refreshAuth();
  }

  async function handleDisableDemo() {
    try {
      await apiFetch('/api/admin/demo', { method: 'POST', body: JSON.stringify({ enabled: false }) });
      pushToast('Demo Mode turned off.', 'ok');
      await refreshWorkspace();
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : 'Admin access required.', 'error');
    }
  }

  async function markAllRead() {
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      // ignore
    }
  }

  if (authLoading || !authStatus) {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center p-6">
        <div className="w-full max-w-md h-36 rounded-xl skeleton-pulse border border-[var(--line)]" />
      </div>
    );
  }

  if (!user) {
    const handleAuthed = (member: Member) => {
      if (
        window.location.pathname === '/login-classic' ||
        window.location.pathname === '/login-motion'
      ) {
        window.history.replaceState({}, '', '/');
        setIsClassicRoute(false);
      }
      setUser(member);
      refreshAuth();
    };

    const routeFallback = (
      <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center p-6">
        <div className="w-full max-w-md h-36 rounded-xl skeleton-pulse border border-[var(--line)]" />
      </div>
    );

    if (isClassicRoute) {
      return (
        <Suspense fallback={routeFallback}>
          <AuthGate
            authStatus={authStatus}
            theme={theme}
            onToggleTheme={toggleTheme}
            onAuthenticated={handleAuthed}
            onOpenMotion={() => navigateLogin(false)}
          />
        </Suspense>
      );
    }

    return (
      <Suspense fallback={routeFallback}>
        <LoginMotion
          authStatus={authStatus}
          theme={theme}
          onToggleTheme={toggleTheme}
          onAuthenticated={handleAuthed}
          onSwitchToClassic={() => navigateLogin(true)}
        />
      </Suspense>
    );
  }

  const selectedHackathons = hackathons.filter((h) => h.isSelected && !h.isClosed);
  const waitingOnYouCount = hackathons.filter((h) => !h.isClosed && !h.hasVoted && h.voteCount > 0).length;
  const statusDotColor =
    user.status === 'free' ? 'var(--teal)' : user.status === 'busy' ? 'var(--urgent)' : 'var(--muted)';

  const desktopNav: Array<{ id: NavTab; label: string; badge?: number }> = [
    { id: 'board', label: 'Board' },
    { id: 'votes', label: 'Votes', badge: waitingOnYouCount },
    { id: 'team', label: 'Team' },
    { id: 'chat', label: 'CrewPilot' },
    { id: 'tasks', label: 'Tasks' },
    { id: 'profile', label: 'Profile' },
    ...(user.isAdmin ? [{ id: 'admin' as NavTab, label: 'Admin' }] : []),
  ];

  const mobileNav: Array<{ id: NavTab; label: string; icon: typeof Compass; badge?: number }> = [
    { id: 'board', label: 'Board', icon: Compass },
    { id: 'votes', label: 'Votes', icon: Vote, badge: waitingOnYouCount },
    { id: 'team', label: 'Team', icon: Users },
    { id: 'chat', label: 'AI', icon: Bot },
    { id: 'tasks', label: 'Tasks', icon: KanbanSquare },
    { id: 'profile', label: 'Me', icon: UserCircle },
  ];

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={`relative min-h-screen bg-[var(--bg)] text-[var(--ink)] flex flex-col transition-colors duration-300 ${
          overdrive ? 'hc-overdrive' : ''
        }`}
      >
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-3 focus:py-2 focus:rounded-lg focus:bg-[var(--surface)] focus:text-[var(--ink)] focus:border focus:border-[var(--accent-1)] focus:text-sm focus:font-semibold"
        >
          Skip to content
        </a>
        <ScrollProgressBar />
        <AmbientBackdrop />

        {/* Demo Mode Banner (only when Admin opts in) */}
        {boardMeta?.demoMode && (
          <div className="relative z-30 hc-header-glass border-b border-[var(--line)] px-4 py-2 text-xs sm:text-sm text-[var(--ink)] flex flex-wrap items-center justify-center gap-3">
            <span className="font-semibold">Demo data is active.</span>
            {user.isAdmin && (
              <button
                type="button"
                onClick={handleDisableDemo}
                className="underline font-semibold cursor-pointer"
              >
                Turn off demo mode
              </button>
            )}
          </div>
        )}

        {/* Top Bar: 64px frosted glass with gliding accent hairline */}
        <header className="sticky top-0 z-30 h-[64px] hc-header-glass border-b border-[var(--line)] overflow-visible">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-[-1px] h-[1px] overflow-hidden"
          >
            <div
              className="lm-header-glider w-52 h-full"
              style={{
                background: 'linear-gradient(90deg, transparent, var(--accent-1), var(--teal), transparent)',
              }}
            />
          </div>

          <div className="w-full max-w-[1200px] mx-auto h-full px-6 flex items-center justify-between gap-6">
            {/* Left: Wordmark (triple-click unlocks secret vault) */}
            <motion.button
              type="button"
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.96 }}
              onClick={handleLogoClick}
              title="HackCrew"
              className="font-display text-2xl font-bold tracking-tight whitespace-nowrap shrink-0 cursor-pointer text-[var(--ink)] inline-flex items-center gap-2"
            >
              <span>HackCrew</span>
              {overdrive && <Sparkles className="w-4 h-4 text-[var(--accent-1)] animate-pulse" />}
            </motion.button>

            {/* Centre: Desktop section links with sliding accent active underline */}
            <nav className="hidden md:flex items-center gap-6 text-[15px] font-medium h-full">
              {desktopNav.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`relative h-full flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      active ? 'text-[var(--ink)] font-semibold' : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <span>{item.label}</span>
                    {item.badge && item.badge > 0 ? (
                      <span
                        title={`${item.badge} event${item.badge === 1 ? '' : 's'} with crew votes waiting on you`}
                        className="min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--accent-1)]/15 text-[var(--accent-1)] text-[11px] font-bold inline-flex items-center justify-center tabular-nums"
                      >
                        {item.badge > 99 ? '99+' : item.badge}
                      </span>
                    ) : null}
                    {active && (
                      <motion.span
                        layoutId="nav-underline-desktop"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="accent-underline absolute bottom-0 left-0 right-0 h-[2px]"
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Right: Desktop search trigger, notifications, dark toggle & user chip */}
            <div className="hidden md:flex items-center gap-2 shrink-0">
              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.96 }}
                onClick={() => setCmdOpen(true)}
                aria-label="Open quick command palette"
                title="Quick search (⌘K)"
                className="h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--surface)]/85 backdrop-blur flex items-center gap-2 hover:border-[var(--accent-1)] cursor-pointer text-[var(--muted)] hover:text-[var(--ink)] transition-colors"
              >
                <Search className="w-3.5 h-3.5" />
                <span className="font-mono text-[11px]">⌘K</span>
              </motion.button>

              <div className="relative">
                <motion.button
                  type="button"
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.94 }}
                  onClick={() => setNotifOpen((v) => !v)}
                  aria-label="Notifications"
                  className="hc-bell-hover w-9 h-9 rounded-lg border border-[var(--line)] bg-[var(--surface)]/85 backdrop-blur flex items-center justify-center relative hover:border-[var(--accent-1)] cursor-pointer text-[var(--ink)] transition-colors"
                >
                  <Bell className="hc-bell-icon w-4 h-4" />
                  <AnimatePresence>
                    {unreadCount > 0 && (
                      <motion.span
                        key={unreadCount}
                        initial={{ scale: 0.4, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0.4, opacity: 0 }}
                        transition={{ type: 'spring', stiffness: 520, damping: 18 }}
                        className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[var(--urgent)] text-[var(--surface)] text-[10px] font-bold flex items-center justify-center tabular-nums shadow-sm"
                      >
                        {unreadCount > 9 ? '9+' : unreadCount}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </motion.button>

                <AnimatePresence>
                  {notifOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 8, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.97 }}
                      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute right-0 mt-2 w-80 rounded-xl hc-glass border border-[var(--line)] z-50 overflow-hidden"
                    >
                      <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between">
                        <span className="font-display font-bold text-sm text-[var(--ink)]">Notifications</span>
                        {unreadCount > 0 && (
                          <button
                            type="button"
                            onClick={markAllRead}
                            className="text-xs font-medium text-[var(--ink)] underline cursor-pointer inline-flex items-center gap-1"
                          >
                            <Check className="w-3 h-3" />
                            Mark all read
                          </button>
                        )}
                      </div>
                      <div className="max-h-72 overflow-y-auto divide-y divide-[var(--line)]">
                        {notifications.length === 0 ? (
                          <p className="p-4 text-xs text-[var(--muted)] text-center">No notifications yet.</p>
                        ) : (
                          notifications.map((n) => (
                            <button
                              key={n.id}
                              type="button"
                              onClick={async () => {
                                if (!n.isRead) {
                                  await apiFetch(`/api/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {});
                                  await refreshWorkspace();
                                }
                                setActiveTab(n.linkTab || 'board');
                                setNotifOpen(false);
                              }}
                              className="w-full text-left p-3.5 text-xs space-y-0.5 hover:bg-[var(--bg)]/70 cursor-pointer transition-colors"
                            >
                              <div className={`text-[var(--ink)] ${!n.isRead ? 'font-bold' : 'font-medium'}`}>
                                {n.title}
                              </div>
                              {n.body && <div className="text-[var(--muted)]">{n.body}</div>}
                              <div className="text-[11px] text-[var(--muted)]">{formatRelativeTime(n.createdAt)}</div>
                            </button>
                          ))
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.92 }}
                onClick={toggleTheme}
                aria-label="Toggle dark mode"
                className="w-9 h-9 rounded-lg border border-[var(--line)] bg-[var(--surface)]/85 backdrop-blur flex items-center justify-center hover:border-[var(--accent-1)] cursor-pointer text-[var(--ink)] transition-colors overflow-hidden"
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={theme}
                    initial={{ rotate: -60, opacity: 0, scale: 0.6 }}
                    animate={{ rotate: 0, opacity: 1, scale: 1 }}
                    exit={{ rotate: 60, opacity: 0, scale: 0.6 }}
                    transition={{ duration: 0.18 }}
                    className="flex items-center justify-center"
                  >
                    {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                  </motion.span>
                </AnimatePresence>
              </motion.button>

              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.96 }}
                onClick={() => setActiveTab('profile')}
                className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--surface)]/85 backdrop-blur text-sm font-medium text-[var(--ink)] flex items-center gap-2 hover:border-[var(--accent-1)] cursor-pointer max-w-[150px] transition-colors"
              >
                <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                  {user.status === 'free' && (
                    <span
                      className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-65"
                      style={{ backgroundColor: statusDotColor }}
                    />
                  )}
                  <span
                    className="relative inline-flex rounded-full h-2 w-2"
                    style={{ backgroundColor: statusDotColor }}
                  />
                </span>
                <span className="truncate">{user.displayName}</span>
              </motion.button>
            </div>

            {/* Mobile: Logo left, Menu button right */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Open menu"
              className="md:hidden w-9 h-9 rounded-lg border border-[var(--line)] bg-[var(--surface)]/85 flex items-center justify-center text-[var(--ink)] cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>

          {/* Mobile menu dropdown */}
          <AnimatePresence>
            {mobileMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
                className="md:hidden border-b border-[var(--line)] hc-glass px-6 py-4 space-y-3"
              >
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 font-medium text-[var(--ink)]">
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: statusDotColor }} />
                    {user.displayName}
                  </span>
                  <button
                    type="button"
                    onClick={toggleTheme}
                    className="h-8 px-3 rounded-md border border-[var(--line)] text-xs font-medium text-[var(--ink)] flex items-center gap-1.5 cursor-pointer"
                  >
                    {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                    {theme === 'dark' ? 'Light mode' : 'Dark mode'}
                  </button>
                </div>
                {user.isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('admin');
                      setMobileMenuOpen(false);
                    }}
                    className="w-full text-left py-2 text-sm font-medium text-[var(--ink)] border-t border-[var(--line)] cursor-pointer"
                  >
                    Admin panel
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full text-left py-2 text-sm font-medium text-[var(--muted)] border-t border-[var(--line)] cursor-pointer"
                >
                  Sign out
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </header>

        {/* Main Content (1200px max width, 24px side padding) */}
        <main id="main-content" className="relative z-10 flex-1 w-full max-w-[1200px] mx-auto px-6 pt-8 pb-24 md:pb-12">
          <TabErrorBoundary resetKey={activeTab}>
            <Suspense
              fallback={
                <div className="space-y-4">
                  <div className="h-10 w-60 rounded-lg skeleton-pulse border border-[var(--line)]" />
                  <div className="h-32 rounded-xl skeleton-pulse border border-[var(--line)]" />
                  <div className="h-32 rounded-xl skeleton-pulse border border-[var(--line)]" />
                </div>
              }
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0, y: 12, scale: 0.994 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.994 }}
                  transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                >
                  {activeTab === 'board' && (
                    <HackathonBoard
                      hackathons={hackathons}
                      meta={boardMeta}
                      loading={boardLoading}
                      isAdmin={user.isAdmin}
                      onRefresh={refreshWorkspace}
                      onOpenTeamSpace={(id) => {
                        setTeamSpaceHackId(id);
                        setActiveTab('team');
                      }}
                      onOpenVotes={() => setActiveTab('votes')}
                      onGoToAdmin={() => setActiveTab('admin')}
                      onToast={pushToast}
                    />
                  )}

                  {activeTab === 'votes' && (
                    <VotesView
                      hackathons={hackathons}
                      members={members}
                      meta={boardMeta}
                      loading={boardLoading}
                      onRefresh={refreshWorkspace}
                      onOpenTeamSpace={(id) => {
                        setTeamSpaceHackId(id);
                        setActiveTab('team');
                      }}
                      onBackToBoard={() => setActiveTab('board')}
                      onToast={pushToast}
                    />
                  )}

                  {activeTab === 'team' && (
                    <TeamSpace
                      initialHackathonId={teamSpaceHackId}
                      currentUser={user}
                      onToast={pushToast}
                      pollTick={pollTick}
                    />
                  )}

                  {activeTab === 'chat' && (
                    <ResearchChat
                      hackathons={hackathons}
                      isAdmin={user.isAdmin}
                      onGoToAdmin={() => setActiveTab('admin')}
                      onWorkspaceChanged={refreshWorkspace}
                      onToast={pushToast}
                    />
                  )}

                  {activeTab === 'tasks' && (
                    <TasksKanban
                      tasks={tasks}
                      members={members}
                      selectedHackathons={selectedHackathons}
                      onRefresh={refreshWorkspace}
                      onToast={pushToast}
                    />
                  )}

                  {activeTab === 'profile' && (
                    <ProfileView
                      user={user}
                      members={members}
                      onUserUpdated={setUser}
                      onRefreshTeam={refreshWorkspace}
                      onGoToAdmin={() => setActiveTab('admin')}
                      onLogout={handleLogout}
                      onToast={pushToast}
                    />
                  )}

                  {activeTab === 'admin' && user.isAdmin && (
                    <AdminPanel onGlobalRefresh={refreshWorkspace} onToast={pushToast} />
                  )}
                </motion.div>
              </AnimatePresence>
            </Suspense>
          </TabErrorBoundary>
        </main>

        {/* Mobile Bottom Nav */}
        <nav
          aria-label="Primary navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 hc-header-glass border-t border-[var(--line)] grid grid-cols-6 items-center"
        >
          {mobileNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id || (item.id === 'profile' && activeTab === 'admin');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer relative ${
                  active ? 'text-[var(--ink)] font-semibold' : 'text-[var(--muted)]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="nav-underline-mobile"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="accent-underline absolute top-0 left-2 right-2 h-[2px]"
                  />
                )}
                <span className="relative inline-flex">
                  <Icon className="w-5 h-5" />
                  {item.badge && item.badge > 0 ? (
                    <span className="absolute -top-1 -right-2 min-w-[14px] h-[14px] px-0.5 rounded-full bg-[var(--accent-1)] text-[var(--surface)] text-[9px] font-bold flex items-center justify-center tabular-nums">
                      {item.badge > 9 ? '9+' : item.badge}
                    </span>
                  ) : null}
                </span>
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Animated Toasts */}
        <div className="fixed bottom-20 md:bottom-5 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
          <AnimatePresence>
            {toasts.map((t) => (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 18, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, x: 24, scale: 0.94 }}
                transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                className={`pointer-events-auto px-4 py-3 rounded-xl border hc-glass text-sm font-medium flex items-center justify-between gap-3 ${
                  t.tone === 'error'
                    ? 'border-[var(--urgent)] text-[var(--urgent)]'
                    : 'border-[var(--line)] text-[var(--ink)]'
                }`}
              >
                <span>{t.message}</span>
                <button
                  type="button"
                  onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                  className="cursor-pointer text-[var(--muted)] hover:text-[var(--ink)] shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>

        {/* Global Cmd/Ctrl+K Command Palette */}
        <CommandPalette
          open={cmdOpen}
          onClose={() => setCmdOpen(false)}
          hackathons={hackathons}
          isAdmin={user.isAdmin}
          theme={theme}
          onNavigate={(tab) => setActiveTab(tab)}
          onOpenTeamSpace={(id) => {
            setTeamSpaceHackId(id);
            setActiveTab('team');
          }}
          onToggleTheme={toggleTheme}
          onRefresh={refreshWorkspace}
        />

        {/* Hidden Crew Vault Mystery Modal */}
        <SecretVaultModal
          open={vaultOpen}
          overdrive={overdrive}
          onToggleOverdrive={() => {
            setOverdrive((v) => {
              const next = !v;
              pushToast(next ? 'Overdrive Glow activated!' : 'Overdrive Glow turned off.', 'ok');
              return next;
            });
          }}
          onClose={() => setVaultOpen(false)}
        />
      </div>
    </MotionConfig>
  );
}
