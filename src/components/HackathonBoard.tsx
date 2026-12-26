import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import {
  Search,
  SlidersHorizontal,
  X,
  Check,
  RefreshCw,
  CalendarClock,
  Inbox,
  ArrowRight,
  LayoutGrid,
  List,
  ExternalLink,
  Sparkles,
} from 'lucide-react';
import { apiFetch, ApiError, formatDateShort, formatRelativeTime, safeExternalHref } from '../lib/api';
import { LiveCountdown } from './LiveCountdown';
import { TicketRow } from './TicketRow';
import { ScrollReveal, SpotlightCard } from './MotionEffects';
import type { BoardMeta, Hackathon } from '../types';

interface HackathonBoardProps {
  hackathons: Hackathon[];
  meta: BoardMeta | null;
  loading: boolean;
  isAdmin: boolean;
  onRefresh: () => Promise<void>;
  onOpenTeamSpace: (hackathonId: number) => void;
  onOpenVotes?: () => void;
  onGoToAdmin: () => void;
  onToast: (msg: string, tone?: 'ok' | 'warn' | 'error') => void;
}

type SortKey = 'major' | 'deadline' | 'newest' | 'votes' | 'prize';
type FormatFilter = 'all' | 'online' | 'in-person';

function readInitialParam(key: string, fallback = ''): string {
  try {
    return new URLSearchParams(window.location.search).get(key) ?? fallback;
  } catch {
    return fallback;
  }
}

export function HackathonBoard({
  hackathons,
  meta,
  loading,
  isAdmin,
  onRefresh,
  onOpenTeamSpace,
  onOpenVotes,
  onGoToAdmin,
  onToast,
}: HackathonBoardProps) {
  const [tab, setTab] = useState<'open' | 'archive'>(() =>
    readInitialParam('tab') === 'archive' ? 'archive' : 'open'
  );
  const [search, setSearch] = useState(() => readInitialParam('q'));
  const [selectedCategories, setSelectedCategories] = useState<string[]>(() => {
    const raw = readInitialParam('cat');
    return raw ? raw.split(',').filter(Boolean) : [];
  });
  const [format, setFormat] = useState<FormatFilter>(() => {
    const f = readInitialParam('fmt');
    return f === 'online' || f === 'in-person' ? f : 'all';
  });
  const [dateRange, setDateRange] = useState(() => readInitialParam('when', 'all'));
  const [prizeRange, setPrizeRange] = useState(() => readInitialParam('prize', 'all'));
  const [openOnly, setOpenOnly] = useState(() => readInitialParam('openReg') === '1');
  const [majorOnly, setMajorOnly] = useState(() => readInitialParam('major') === '1');
  const [sortOpen, setSortOpen] = useState<SortKey>(() => {
    const s = readInitialParam('sort');
    return ['major', 'deadline', 'newest', 'votes', 'prize'].includes(s) ? (s as SortKey) : 'major';
  });
  const [sortArchive, setSortArchive] = useState<SortKey>('deadline');
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [visibleCount, setVisibleCount] = useState(25);
  const [viewMode, setViewMode] = useState<'list' | 'grid'>(() => {
    try {
      return localStorage.getItem('hackcrew_board_view') === 'grid' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });
  const [reviewedOnly, setReviewedOnly] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const celebratedRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    try {
      localStorage.setItem('hackcrew_board_view', viewMode);
    } catch {
      // ignore storage errors
    }
  }, [viewMode]);

  useEffect(() => {
    setVisibleCount(25);
  }, [tab, search, selectedCategories, format, dateRange, prizeRange, openOnly, majorOnly, reviewedOnly, sortOpen, sortArchive]);

  useEffect(() => {
    // Tick once per minute — individual <LiveCountdown /> leaves handle <24h seconds cleanly
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        setNowMs(Date.now());
      }
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const setOrDel = (k: string, v: string) => (v ? params.set(k, v) : params.delete(k));
    setOrDel('tab', tab === 'open' ? '' : tab);
    setOrDel('q', search.trim());
    setOrDel('cat', selectedCategories.join(','));
    setOrDel('fmt', format === 'all' ? '' : format);
    setOrDel('when', dateRange === 'all' ? '' : dateRange);
    setOrDel('prize', prizeRange === 'all' ? '' : prizeRange);
    setOrDel('openReg', openOnly ? '1' : '');
    setOrDel('major', majorOnly ? '1' : '');
    setOrDel('sort', tab === 'open' && sortOpen !== 'major' ? sortOpen : '');
    const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
    window.history.replaceState({}, '', nextUrl);
  }, [tab, search, selectedCategories, format, dateRange, prizeRange, openOnly, majorOnly, sortOpen]);

  const voteThreshold = meta?.voteThreshold ?? 4;

  const allCategories = useMemo(() => {
    const set = new Set<string>();
    for (const h of hackathons) {
      for (const c of h.categories) set.add(c);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [hackathons]);

  const urgentSelected = useMemo(
    () =>
      hackathons
        .filter((h) => !h.isClosed && h.isSelected && h.isUrgent && h.submissionDeadline)
        .sort((a, b) => new Date(a.submissionDeadline!).getTime() - new Date(b.submissionDeadline!).getTime())[0] ||
      null,
    [hackathons]
  );

  // Team Picks: full-width horizontal row, 280px wide cards, no wrapping
  const teamPicks = useMemo(
    () =>
      hackathons
        .filter((h) => !h.isClosed && (h.isSelected || h.voteCount > 0))
        .sort((a, b) => {
          if (a.isSelected !== b.isSelected) return a.isSelected ? -1 : 1;
          return b.voteCount - a.voteCount;
        }),
    [hackathons]
  );

  // Recommended for you: up to 4 compact cards in one row below Team Picks
  const recommended = useMemo(() => {
    const open = hackathons.filter((h) => !h.isClosed);
    if (open.length === 0) return [];
    const votedCats = new Map<string, number>();
    for (const h of hackathons) {
      if (h.voteCount > 0) {
        for (const c of h.categories) {
          votedCats.set(c.toLowerCase(), (votedCats.get(c.toLowerCase()) || 0) + h.voteCount);
        }
      }
    }

    return open
      .filter((h) => !h.isSelected)
      .map((h) => {
        let score = 0;
        const matchedCats: string[] = [];
        for (const c of h.categories) {
          const w = votedCats.get(c.toLowerCase()) || 0;
          if (w > 0) {
            score += w * 12;
            matchedCats.push(c);
          }
        }
        let daysLeft: number | null = null;
        if (h.submissionDeadline) {
          const diffDays = (new Date(h.submissionDeadline).getTime() - nowMs) / 86400000;
          if (diffDays > 0 && diffDays <= 30) {
            daysLeft = Math.ceil(diffDays);
            score += (31 - daysLeft) * 1.4;
          }
        }
        if (h.prizeAmount) score += Math.min(30, h.prizeAmount / 1000);
        if (h.isMajor) score += 10;

        const parts: string[] = [];
        if (matchedCats.length > 0) parts.push(`Matches your ${matchedCats.slice(0, 2).join(' and ')} votes`);
        if (daysLeft !== null) parts.push(`closes in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`);
        else if (h.prizeText) parts.push(h.prizeText);
        else if (h.isMajor) parts.push('Major season event');
        return { h, score, reason: parts.length > 0 ? `${parts.join(', ')}.` : 'Upcoming open hackathon.' };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);
  }, [hackathons, nowMs]);

  const activeSort = tab === 'open' ? sortOpen : sortArchive;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = hackathons.filter((h) => {
      if (tab === 'open' && h.isClosed) return false;
      if (tab === 'archive' && !h.isClosed) return false;
      if (format !== 'all' && h.format !== format) return false;
      if (majorOnly && !h.isMajor) return false;
      if (reviewedOnly && !h.aiReview) return false;
      if (openOnly && h.isClosed) return false;
      if (selectedCategories.length > 0) {
        const lower = h.categories.map((c) => c.toLowerCase());
        if (!selectedCategories.some((sc) => lower.includes(sc.toLowerCase()))) return false;
      }
      if (dateRange !== 'all' && h.submissionDeadline) {
        const days = (new Date(h.submissionDeadline).getTime() - nowMs) / 86400000;
        if (dateRange === '7d' && (days < 0 || days > 7)) return false;
        if (dateRange === '30d' && (days < 0 || days > 30)) return false;
        if (dateRange === '90d' && (days < 0 || days > 90)) return false;
      }
      if (prizeRange !== 'all') {
        const amt = h.prizeAmount ?? 0;
        if (prizeRange === '1k' && amt < 1000) return false;
        if (prizeRange === '10k' && amt < 10000) return false;
        if (prizeRange === '25k' && amt < 25000) return false;
      }
      if (q) {
        const hay = `${h.name} ${h.organiser} ${h.categories.join(' ')} ${h.location}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      if (activeSort === 'major') {
        if (a.isSelected !== b.isSelected) return a.isSelected ? -1 : 1;
        if (a.isMajor !== b.isMajor) return a.isMajor ? -1 : 1;
        const da = a.submissionDeadline ? new Date(a.submissionDeadline).getTime() : Number.MAX_SAFE_INTEGER;
        const db = b.submissionDeadline ? new Date(b.submissionDeadline).getTime() : Number.MAX_SAFE_INTEGER;
        return da - db;
      }
      if (activeSort === 'deadline') {
        const da = a.submissionDeadline ? new Date(a.submissionDeadline).getTime() : Number.MAX_SAFE_INTEGER;
        const db = b.submissionDeadline ? new Date(b.submissionDeadline).getTime() : Number.MAX_SAFE_INTEGER;
        return tab === 'archive' ? db - da : da - db;
      }
      if (activeSort === 'votes') return b.voteCount - a.voteCount;
      if (activeSort === 'prize') return (b.prizeAmount ?? -1) - (a.prizeAmount ?? -1);
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [hackathons, tab, format, majorOnly, reviewedOnly, openOnly, selectedCategories, dateRange, prizeRange, search, activeSort, nowMs]);

  const hasActiveFilters =
    search.trim().length > 0 ||
    selectedCategories.length > 0 ||
    format !== 'all' ||
    dateRange !== 'all' ||
    prizeRange !== 'all' ||
    openOnly ||
    majorOnly ||
    reviewedOnly;

  function clearFilters() {
    setSearch('');
    setSelectedCategories([]);
    setFormat('all');
    setDateRange('all');
    setPrizeRange('all');
    setOpenOnly(false);
    setMajorOnly(false);
    setReviewedOnly(false);
  }

  function toggleCategory(cat: string) {
    setSelectedCategories((prev) => (prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]));
  }

  const handleVote = useCallback(
    async (id: number) => {
      try {
        const res = await apiFetch<{ hackathon: Hackathon; voted: boolean; becameSelected: boolean }>(
          `/api/hackathons/${id}/vote`,
          { method: 'POST' }
        );
        if (res.becameSelected && !celebratedRef.current.has(id)) {
          celebratedRef.current.add(id);
          confetti({
            particleCount: 70,
            angle: 60,
            spread: 65,
            origin: { x: 0.15, y: 0.7 },
            colors: ['#F0805A', '#F59E0B', '#F3F1EE', '#5BB8AE'],
          });
          confetti({
            particleCount: 70,
            angle: 120,
            spread: 65,
            origin: { x: 0.85, y: 0.7 },
            colors: ['#F0805A', '#F59E0B', '#F3F1EE', '#5BB8AE'],
          });
          onToast(`${res.hackathon.name} is now Selected!`, 'ok');
        } else {
          onToast(res.voted ? 'Vote added.' : 'Vote removed.', 'ok');
        }
        await onRefresh();
      } catch (err) {
        onToast(err instanceof ApiError ? err.message : 'Could not update vote.', 'error');
      }
    },
    [onRefresh, onToast]
  );

  async function handleAddTag(id: number, tag: string) {
    try {
      const res = await apiFetch<{ status: string; moderation: { reason: string } }>(
        `/api/hackathons/${id}/tags`,
        { method: 'POST', body: JSON.stringify({ tag }) }
      );
      onToast(
        res.status === 'approved' ? `Tag "${tag}" added.` : `Tag saved as ${res.status} for Admin review.`,
        res.status === 'approved' ? 'ok' : 'warn'
      );
      await onRefresh();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Tag rejected.', 'error');
    }
  }

  async function handleRunSync() {
    setSyncing(true);
    try {
      const res = await apiFetch<{ fetchedCount: number; sources: string[] }>('/api/admin/sync', { method: 'POST' });
      await onRefresh();
      onToast(
        res.fetchedCount > 0
          ? `Synced ${res.fetchedCount} live events from ${res.sources.join(', ')}.`
          : 'Live sync finished with no events returned.',
        res.fetchedCount > 0 ? 'ok' : 'warn'
      );
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Sync failed.', 'error');
    } finally {
      setSyncing(false);
    }
  }

  const openCount = hackathons.filter((h) => !h.isClosed).length;
  const archiveCount = hackathons.filter((h) => h.isClosed).length;

  const filterSheetFields = (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--muted)]">Format</label>
          <select
            aria-label="Format filter"
            value={format}
            onChange={(e) => setFormat(e.target.value as FormatFilter)}
            className="w-full min-h-[40px] px-3 rounded-lg border border-[var(--line)] bg-[var(--bg)] text-sm text-[var(--ink)]"
          >
            <option value="all">All formats</option>
            <option value="online">Online</option>
            <option value="in-person">In-person</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--muted)]">Deadline</label>
          <select
            aria-label="Date range filter"
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value)}
            className="w-full min-h-[40px] px-3 rounded-lg border border-[var(--line)] bg-[var(--bg)] text-sm text-[var(--ink)]"
          >
            <option value="all">Any deadline</option>
            <option value="7d">Next 7 days</option>
            <option value="30d">Next 30 days</option>
            <option value="90d">Next 90 days</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--muted)]">Prize pool</label>
          <select
            aria-label="Prize range filter"
            value={prizeRange}
            onChange={(e) => setPrizeRange(e.target.value)}
            className="w-full min-h-[40px] px-3 rounded-lg border border-[var(--line)] bg-[var(--bg)] text-sm text-[var(--ink)]"
          >
            <option value="all">Any prize</option>
            <option value="1k">$1,000+</option>
            <option value="10k">$10,000+</option>
            <option value="25k">$25,000+</option>
          </select>
        </div>
      </div>

      <div className="flex flex-wrap gap-5 text-sm text-[var(--ink)]">
        <label className="flex items-center gap-2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={majorOnly}
            onChange={(e) => setMajorOnly(e.target.checked)}
            className="accent-[var(--ink)]"
          />
          <span>Major only</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={openOnly}
            onChange={(e) => setOpenOnly(e.target.checked)}
            className="accent-[var(--ink)]"
          />
          <span>Open for registration</span>
        </label>
      </div>

      {allCategories.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-medium text-[var(--muted)]">Categories</div>
          <div className="flex flex-wrap gap-1.5">
            {allCategories.map((cat) => {
              const active = selectedCategories.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => toggleCategory(cat)}
                  className={`px-2.5 py-1 rounded-md text-xs border cursor-pointer transition-colors ${
                    active
                      ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--surface)] font-medium'
                      : 'border-[var(--line)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-8 pb-8">
      {/* 1. Deadline banner (full width, only when Selected closes within 48h) */}
      {urgentSelected && (
        <div className="w-full rounded-lg px-5 py-3.5 bg-[var(--surface)] border border-[var(--urgent)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="font-semibold text-[var(--urgent)]">Closing soon</span>
            <span className="font-display font-bold text-[var(--ink)]">{urgentSelected.name}</span>
            <LiveCountdown
              iso={urgentSelected.submissionDeadline}
              fallbackNowMs={nowMs}
              className="font-mono font-bold text-[var(--urgent)] tabular-nums"
            />
          </div>
          <button
            type="button"
            onClick={() => onOpenTeamSpace(urgentSelected.id)}
            className="text-sm font-semibold text-[var(--ink)] underline cursor-pointer whitespace-nowrap"
          >
            Open Team space
          </button>
        </div>
      )}

      {/* Sync failed snapshot notice */}
      {meta && meta.lastSyncStatus === 'failed' && hackathons.length > 0 && !meta.demoMode && (
        <div className="rounded-lg px-4 py-3 bg-[var(--surface)] border border-[var(--line)] text-sm text-[var(--muted)] flex flex-wrap items-center justify-between gap-2">
          <span>
            Live sync could not refresh. Showing last good snapshot — last updated{' '}
            {formatRelativeTime(meta.lastGoodSyncAt)}.
          </span>
          {isAdmin && (
            <button
              type="button"
              onClick={handleRunSync}
              disabled={syncing}
              className="text-[var(--ink)] font-medium underline cursor-pointer disabled:opacity-60"
            >
              {syncing ? 'Syncing...' : 'Retry sync'}
            </button>
          )}
        </div>
      )}

      {/* 2. Team Picks: full-width horizontal row, 280px wide cards, no wrapping */}
      {teamPicks.length > 0 && (
        <ScrollReveal>
          <section className="space-y-3">
            <h2 className="font-display text-[28px] font-bold tracking-tight leading-tight text-[var(--ink)]">
              Team Picks
            </h2>
            <div className="flex flex-nowrap gap-4 overflow-x-auto no-scrollbar pb-2">
              {teamPicks.map((h) => (
                <SpotlightCard
                  key={h.id}
                  className="w-[280px] shrink-0 rounded-xl p-4 hc-glass border border-[var(--line)] transition-transform duration-200 hover:-translate-y-1 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-display font-bold text-[var(--ink)] tabular-nums">
                        {h.voteCount} / {voteThreshold} votes
                      </span>
                      {h.isSelected && (
                        <span className="accent-badge inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold">
                          <Check className="w-3 h-3" />
                          Selected
                        </span>
                      )}
                    </div>
                    <div className="font-display font-bold text-lg text-[var(--ink)] truncate">{h.name}</div>
                    <div className="text-xs text-[var(--muted)] truncate">
                      {h.organiser} · {h.submissionDeadline ? formatDateShort(h.submissionDeadline) : 'TBD'}
                    </div>
                  </div>
                  {h.isSelected && (
                    <button
                      type="button"
                      onClick={() => onOpenTeamSpace(h.id)}
                      className="self-start text-xs font-semibold text-[var(--ink)] underline cursor-pointer mt-2"
                    >
                      Team space
                    </button>
                  )}
                </SpotlightCard>
              ))}
            </div>
          </section>
        </ScrollReveal>
      )}

      {/* 3. Recommended for you: up to 4 compact cards in one row */}
      {recommended.length > 0 && (
        <ScrollReveal delay={0.06}>
          <section className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-[28px] font-bold tracking-tight leading-tight text-[var(--ink)]">
                Recommended for you
              </h2>
              <span className="text-xs text-[var(--muted)]">Based on votes, deadlines within 30 days, and prize size</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {recommended.map(({ h, reason }) => (
                <SpotlightCard
                  key={h.id}
                  className="rounded-xl p-4 hc-glass border border-[var(--line)] transition-transform duration-200 hover:-translate-y-1 flex flex-col justify-between gap-3 h-full"
                >
                  <div className="flex flex-col justify-between gap-3 h-full">
                    <div className="space-y-1">
                      <div className="text-xs text-[var(--muted)] truncate">{h.organiser}</div>
                      <h3 className="font-display font-bold text-base leading-snug text-[var(--ink)] line-clamp-2">
                        {h.name}
                      </h3>
                      <p className="text-xs text-[var(--muted)] leading-relaxed">{reason}</p>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-xs font-display font-semibold tabular-nums text-[var(--muted)]">
                        {h.voteCount} / {voteThreshold}
                      </span>
                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.05 }}
                        whileTap={{ scale: 0.94 }}
                        onClick={() => handleVote(h.id)}
                        className={`min-h-[32px] px-3 rounded-md text-xs font-medium cursor-pointer border transition-colors ${
                          h.hasVoted
                            ? 'border-[var(--ink)] text-[var(--ink)] bg-[var(--surface)]/80'
                            : 'border-[var(--line)] text-[var(--ink)] hover:border-[var(--accent-1)]'
                        }`}
                      >
                        {h.hasVoted ? 'Voted' : 'Vote'}
                      </motion.button>
                    </div>
                  </div>
                </SpotlightCard>
              ))}
            </div>
          </section>
        </ScrollReveal>
      )}

      {/* 4. Sticky Filter Bar (one row, 56px high) + Tabs + Ticket List */}
      <section className="space-y-4">
        {/* Sticky 56px frosted row */}
        <div className="sticky top-[64px] z-20 h-[56px] hc-header-glass border-y border-[var(--line)] flex items-center justify-between gap-3 -mx-2 px-2 rounded-b-lg">
          {/* Search left */}
          <div className="relative flex-1 max-w-md min-w-0">
            <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, organiser, or tags..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-sm text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--ink)]"
            />
          </div>

          {/* Filters & Sort right */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setFiltersOpen(true)}
              className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] inline-flex items-center gap-1.5 hover:border-[var(--ink)] cursor-pointer whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filters</span>
            </button>
            <select
              aria-label="Sort hackathons"
              value={activeSort}
              onChange={(e) =>
                tab === 'open' ? setSortOpen(e.target.value as SortKey) : setSortArchive(e.target.value as SortKey)
              }
              className="hidden sm:block h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] cursor-pointer"
            >
              <option value="major">Major first</option>
              <option value="deadline">Soonest deadline</option>
              <option value="votes">Most votes</option>
              <option value="prize">Biggest prize</option>
              <option value="newest">Newest</option>
            </select>
            <div className="hidden sm:flex items-center rounded-lg border border-[var(--line)] bg-[var(--surface)] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="Ticket list view"
                aria-pressed={viewMode === 'list'}
                className={`w-8 h-8 rounded-md flex items-center justify-center cursor-pointer transition-colors ${
                  viewMode === 'list' ? 'bg-[var(--surface-elevated)] text-[var(--ink)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <List className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Compact grid view"
                aria-pressed={viewMode === 'grid'}
                className={`w-8 h-8 rounded-md flex items-center justify-center cursor-pointer transition-colors ${
                  viewMode === 'grid' ? 'bg-[var(--surface-elevated)] text-[var(--ink)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Fast one-click segmented filter strip */}
        {tab === 'open' && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setDateRange((v) => (v === '7d' ? 'all' : '7d'));
              }}
              className={`h-8 px-3 rounded-lg border font-medium cursor-pointer transition-colors whitespace-nowrap ${
                dateRange === '7d'
                  ? 'border-[var(--accent-1)] text-[var(--ink)] bg-[var(--accent-1)]/12'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Closing &lt;7d
            </button>
            <button
              type="button"
              onClick={() => setFormat((v) => (v === 'online' ? 'all' : 'online'))}
              className={`h-8 px-3 rounded-lg border font-medium cursor-pointer transition-colors whitespace-nowrap ${
                format === 'online'
                  ? 'border-[var(--accent-1)] text-[var(--ink)] bg-[var(--accent-1)]/12'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Online only
            </button>
            <button
              type="button"
              onClick={() => setMajorOnly((v) => !v)}
              className={`h-8 px-3 rounded-lg border font-medium cursor-pointer transition-colors whitespace-nowrap ${
                majorOnly
                  ? 'border-[var(--accent-1)] text-[var(--ink)] bg-[var(--accent-1)]/12'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Major events
            </button>
            <button
              type="button"
              onClick={() => setReviewedOnly((v) => !v)}
              className={`h-8 px-3 rounded-lg border font-medium cursor-pointer inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                reviewedOnly
                  ? 'border-[var(--teal)] text-[var(--ink)] bg-[var(--teal)]/12'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Sparkles className="w-3 h-3 text-[var(--teal)]" />
              CrewPilot reviewed
            </button>
          </div>
        )}

        {/* Active filter chips ONLY when filters are set */}
        {hasActiveFilters && (
          <div className="flex flex-wrap items-center gap-2">
            {search.trim() && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--line)] bg-[var(--surface)] text-xs text-[var(--ink)] cursor-pointer"
              >
                Search: {search.trim()}
                <X className="w-3 h-3 text-[var(--muted)]" />
              </button>
            )}
            {format !== 'all' && (
              <button
                type="button"
                onClick={() => setFormat('all')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--line)] bg-[var(--surface)] text-xs text-[var(--ink)] cursor-pointer"
              >
                {format}
                <X className="w-3 h-3 text-[var(--muted)]" />
              </button>
            )}
            {dateRange !== 'all' && (
              <button
                type="button"
                onClick={() => setDateRange('all')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--line)] bg-[var(--surface)] text-xs text-[var(--ink)] cursor-pointer"
              >
                Due ≤ {dateRange}
                <X className="w-3 h-3 text-[var(--muted)]" />
              </button>
            )}
            {prizeRange !== 'all' && (
              <button
                type="button"
                onClick={() => setPrizeRange('all')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--line)] bg-[var(--surface)] text-xs text-[var(--ink)] cursor-pointer"
              >
                Prize {prizeRange}+
                <X className="w-3 h-3 text-[var(--muted)]" />
              </button>
            )}
            {majorOnly && (
              <button
                type="button"
                onClick={() => setMajorOnly(false)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--line)] bg-[var(--surface)] text-xs text-[var(--ink)] cursor-pointer"
              >
                Major only
                <X className="w-3 h-3 text-[var(--muted)]" />
              </button>
            )}
            {openOnly && (
              <button
                type="button"
                onClick={() => setOpenOnly(false)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--line)] bg-[var(--surface)] text-xs text-[var(--ink)] cursor-pointer"
              >
                Open for reg
                <X className="w-3 h-3 text-[var(--muted)]" />
              </button>
            )}
            {selectedCategories.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => toggleCategory(c)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--line)] bg-[var(--surface)] text-xs text-[var(--ink)] cursor-pointer"
              >
                {c}
                <X className="w-3 h-3 text-[var(--muted)]" />
              </button>
            ))}
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] underline cursor-pointer ml-1"
            >
              Clear all
            </button>
          </div>
        )}

        {/* Open / Archive Tabs with accent active underline */}
        <div className="flex items-center justify-between gap-4 border-b border-[var(--line)]">
          <div className="flex items-center gap-6">
            {(['open', 'archive'] as const).map((t) => {
              const active = tab === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={`relative pb-3 text-[15px] font-semibold cursor-pointer tabular-nums transition-colors ${
                    active ? 'text-[var(--ink)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {t === 'open' ? `Open (${openCount})` : `Archive (${archiveCount})`}
                  {active && (
                    <motion.span
                      layoutId="board-tab-underline"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="accent-underline absolute bottom-[-1px] left-0 right-0 h-[2px]"
                    />
                  )}
                </button>
              );
            })}
          </div>
          {onOpenVotes && (
            <button
              type="button"
              onClick={onOpenVotes}
              className="pb-3 text-xs sm:text-sm font-medium text-[var(--muted)] hover:text-[var(--ink)] inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
            >
              <span>Votes hub</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Single-column Ticket List (16px gap) */}
        {loading ? (
          <div className="space-y-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-[118px] rounded-[10px] bg-[var(--surface)] border border-[var(--line)] flex overflow-hidden"
              >
                <div className="w-[4px] skeleton-pulse" />
                <div className="flex-1 p-5 space-y-2.5">
                  <div className="h-3 w-40 rounded skeleton-pulse" />
                  <div className="h-6 w-64 max-w-full rounded skeleton-pulse" />
                  <div className="h-2.5 w-full rounded skeleton-pulse mt-4" />
                </div>
                <div className="hidden md:flex w-[180px] border-l border-dashed border-[var(--line)] p-4 flex-col justify-between">
                  <div className="h-6 w-14 rounded skeleton-pulse" />
                  <div className="h-9 w-full rounded skeleton-pulse" />
                </div>
              </div>
            ))}
          </div>
        ) : hackathons.length === 0 ? (
          <div className="rounded-[10px] border border-[var(--line)] bg-[var(--surface)] p-10 text-center space-y-4">
            <CalendarClock className="w-7 h-7 text-[var(--muted)] mx-auto" />
            <div className="space-y-1 max-w-md mx-auto">
              <h3 className="font-display text-2xl font-bold text-[var(--ink)]">No hackathons yet.</h3>
              <p className="text-[15px] text-[var(--muted)]">
                The next sync runs at{' '}
                <strong className="text-[var(--ink)]">
                  {meta?.nextSyncAt ? new Date(meta.nextSyncAt).toLocaleString() : 'the next 4-hour cycle'}
                </strong>
                .
              </p>
              {meta?.lastSyncSummary && <p className="text-xs text-[var(--muted)] pt-1">{meta.lastSyncSummary}</p>}
            </div>
            {isAdmin && (
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleRunSync}
                  disabled={syncing}
                  className="accent-btn min-h-[42px] px-5 rounded-lg text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                  {syncing ? 'Syncing...' : 'Run live sync now'}
                </button>
                <button
                  type="button"
                  onClick={onGoToAdmin}
                  className="min-h-[42px] px-4 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] hover:border-[var(--ink)] cursor-pointer"
                >
                  Sync diagnostics
                </button>
              </div>
            )}
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-[10px] border border-[var(--line)] bg-[var(--surface)] p-10 text-center space-y-3">
            <Inbox className="w-7 h-7 text-[var(--muted)] mx-auto" />
            <h3 className="font-display text-xl font-bold text-[var(--ink)]">
              {tab === 'archive' ? 'No archived hackathons match' : 'No matching hackathons'}
            </h3>
            <p className="text-[15px] text-[var(--muted)]">
              {hasActiveFilters
                ? 'Try removing a filter or clearing the search box.'
                : tab === 'archive'
                ? 'Closed hackathons will appear here once their deadlines pass.'
                : 'No open events right now.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="accent-btn min-h-[40px] px-4 rounded-lg text-sm font-semibold cursor-pointer"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.slice(0, visibleCount).map((h) => {
              const officialHref = safeExternalHref(h.officialUrl);
              return (
                <article
                  key={h.id}
                  className="rounded-xl border border-[var(--line)] bg-[var(--surface)] hover:border-[var(--muted)]/55 p-4 flex flex-col justify-between gap-3 transition-colors"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
                      <span className="truncate font-medium text-[var(--ink)]/90">{h.organiser}</span>
                      <span className="shrink-0 font-mono tabular-nums">
                        {h.voteCount}/{voteThreshold}
                      </span>
                    </div>
                    <h3 className="font-display font-bold text-lg leading-snug text-[var(--ink)] line-clamp-2">
                      {h.name}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--muted)]">
                      <span>{h.format === 'online' ? 'Online' : h.location || 'In-person'}</span>
                      {h.prizeText && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[var(--ink)] tabular-nums">{h.prizeText}</span>
                        </>
                      )}
                      {h.isSelected && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[var(--teal)]">Selected</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="space-y-2.5">
                    <div className="text-xs font-mono tabular-nums text-[var(--muted)]">
                      {tab === 'archive' ? (
                        `Closed ${formatDateShort(h.closedAt || h.submissionDeadline)}`
                      ) : h.submissionDeadline ? (
                        <LiveCountdown iso={h.submissionDeadline} fallbackNowMs={nowMs} />
                      ) : (
                        'Deadline TBD'
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--line)]/70">
                      <div className="flex items-center gap-3 text-xs">
                        {h.isSelected && (
                          <button
                            type="button"
                            onClick={() => onOpenTeamSpace(h.id)}
                            className="font-semibold text-[var(--ink)] underline cursor-pointer"
                          >
                            Team
                          </button>
                        )}
                        {officialHref && (
                          <a
                            href={officialHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[var(--muted)] hover:text-[var(--ink)] inline-flex items-center gap-1"
                          >
                            Rules
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                      {tab !== 'archive' && (
                        <button
                          type="button"
                          onClick={() => handleVote(h.id)}
                          className={`min-h-[34px] px-3.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                            h.hasVoted
                              ? 'border border-[var(--ink)] text-[var(--ink)] bg-[var(--surface-elevated)]'
                              : 'accent-btn'
                          }`}
                        >
                          {h.hasVoted ? 'Voted' : 'Vote'}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="space-y-4">
            {filtered.slice(0, visibleCount).map((h, idx) => (
              <div
                key={h.id}
                className="hc-ticket-enter"
                style={{ animationDelay: `${Math.min(idx, 10) * 35}ms` }}
              >
                <TicketRow
                  hackathon={h}
                  nowMs={nowMs}
                  voteThreshold={voteThreshold}
                  archiveMode={tab === 'archive'}
                  onVote={handleVote}
                  onOpenTeamSpace={onOpenTeamSpace}
                  onDragStartHackathon={setDraggingId}
                  onDragEndHackathon={() => {
                    setDraggingId(null);
                    setDropActive(false);
                  }}
                  onAddTag={handleAddTag}
                  onMysteryToast={onToast}
                />
              </div>
            ))}

            {filtered.length > visibleCount && (
              <div className="pt-2 flex flex-col items-center gap-2">
                <p className="text-xs text-[var(--muted)] tabular-nums">
                  Showing {Math.min(visibleCount, filtered.length)} of {filtered.length} events
                </p>
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + 25)}
                  className="min-h-[42px] px-6 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] hover:border-[var(--ink)] cursor-pointer"
                >
                  Load more ({Math.min(25, filtered.length - visibleCount)} more)
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Footer attribution */}
      <footer className="pt-4 border-t border-[var(--line)] text-xs text-[var(--muted)] flex flex-wrap items-center justify-between gap-2">
        <span>
          Sourced from{' '}
          {meta?.demoMode
            ? 'Demo Dataset'
            : meta?.lastSyncSources?.length
            ? meta.lastSyncSources.join(' & ')
            : 'MLH & Devpost'}
          , updated {meta?.lastGoodSyncAt ? formatRelativeTime(meta.lastGoodSyncAt) : 'not yet synced'}. This list may
          not include every hackathon.
        </span>
        <span className="tabular-nums">
          Next sync:{' '}
          {meta?.nextSyncAt
            ? new Date(meta.nextSyncAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : '—'}
        </span>
      </footer>

      {/* Drag-to-Vote Floating Drop Zone */}
      <AnimatePresence>
        {draggingId !== null && (
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: dropActive ? 1.06 : 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 420, damping: 26 }}
            onDragOver={(e) => {
              e.preventDefault();
              setDropActive(true);
            }}
            onDragLeave={() => setDropActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              const raw = e.dataTransfer.getData('text/plain');
              const id = Number(raw || draggingId);
              setDraggingId(null);
              setDropActive(false);
              if (id) handleVote(id);
            }}
            className={`fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-7 py-3.5 rounded-xl border border-dashed flex items-center gap-2.5 shadow-xl ${
              dropActive
                ? 'accent-btn border-transparent'
                : 'hc-glass border-[var(--accent-1)] text-[var(--ink)]'
            }`}
          >
            <Check className="w-4 h-4" />
            <span className="font-display font-bold text-sm whitespace-nowrap">
              {dropActive ? 'Release to toggle vote' : 'Drop ticket here to Vote'}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Filter Bottom Sheet (mobile & desktop advanced filters) */}
      <AnimatePresence>
        {filtersOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/45 backdrop-blur-sm p-0 md:p-6"
            onClick={() => setFiltersOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 380, damping: 28 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full md:max-w-lg rounded-t-2xl md:rounded-2xl hc-glass border border-[var(--line)] p-6 space-y-5 max-h-[82vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-xl font-bold text-[var(--ink)]">Filters & sort</h3>
                <button
                  type="button"
                  onClick={() => setFiltersOpen(false)}
                  aria-label="Close filters"
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-[var(--line)] text-[var(--ink)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="sm:hidden space-y-1">
                <label className="text-xs font-medium text-[var(--muted)]">Sort</label>
                <select
                  aria-label="Sort hackathons mobile"
                  value={activeSort}
                  onChange={(e) =>
                    tab === 'open' ? setSortOpen(e.target.value as SortKey) : setSortArchive(e.target.value as SortKey)
                  }
                  className="w-full min-h-[40px] px-3 rounded-lg border border-[var(--line)] bg-[var(--bg)] text-sm text-[var(--ink)]"
                >
                  <option value="major">Major first</option>
                  <option value="deadline">Soonest deadline</option>
                  <option value="votes">Most votes</option>
                  <option value="prize">Biggest prize</option>
                  <option value="newest">Newest</option>
                </select>
              </div>

              {filterSheetFields}

              <div className="flex gap-3 pt-2 border-t border-[var(--line)]">
                <button
                  type="button"
                  onClick={() => {
                    clearFilters();
                    setFiltersOpen(false);
                  }}
                  className="flex-1 min-h-[42px] rounded-lg border border-[var(--line)] bg-[var(--surface)]/80 text-sm font-medium text-[var(--ink)] cursor-pointer"
                >
                  Clear all
                </button>
                <button
                  type="button"
                  onClick={() => setFiltersOpen(false)}
                  className="flex-1 min-h-[42px] rounded-lg accent-btn text-sm font-semibold cursor-pointer"
                >
                  Apply filters
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
