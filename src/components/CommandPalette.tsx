import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bot,
  Compass,
  ExternalLink,
  KanbanSquare,
  Moon,
  RefreshCw,
  Search,
  Shield,
  Sun,
  UserCircle,
  Users,
  Vote,
  X,
} from 'lucide-react';
import { formatDateShort, safeExternalHref } from '../lib/api';
import type { Hackathon, NavTab } from '../types';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  hackathons: Hackathon[];
  isAdmin: boolean;
  theme: 'light' | 'dark';
  onNavigate: (tab: NavTab) => void;
  onOpenTeamSpace: (hackathonId: number) => void;
  onToggleTheme: () => void;
  onRefresh: () => void;
}

interface ActionEntry {
  id: string;
  group: 'Navigation' | 'Actions' | 'Hackathons';
  label: string;
  hint: string;
  icon: typeof Compass;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  hackathons,
  isAdmin,
  theme,
  onNavigate,
  onOpenTeamSpace,
  onToggleTheme,
  onRefresh,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveIdx(0);
      return;
    }
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [open]);

  const entries = useMemo<ActionEntry[]>(() => {
    const q = query.trim().toLowerCase();

    const nav: ActionEntry[] = [
      {
        id: 'nav-board',
        group: 'Navigation',
        label: 'Hackathon Board',
        hint: 'Browse & filter events',
        icon: Compass,
        run: () => onNavigate('board'),
      },
      {
        id: 'nav-votes',
        group: 'Navigation',
        label: 'Votes Hub & Triage',
        hint: 'Voted vs not voted, AI pros & cons',
        icon: Vote,
        run: () => onNavigate('votes'),
      },
      {
        id: 'nav-team',
        group: 'Navigation',
        label: 'Team Space',
        hint: 'Chat, notes, polls, timer',
        icon: Users,
        run: () => onNavigate('team'),
      },
      {
        id: 'nav-chat',
        group: 'Navigation',
        label: 'CrewPilot Research',
        hint: 'Brainstorm, stack, MVP, pitch',
        icon: Bot,
        run: () => onNavigate('chat'),
      },
      {
        id: 'nav-tasks',
        group: 'Navigation',
        label: 'Tasks Kanban',
        hint: 'Track deliverables',
        icon: KanbanSquare,
        run: () => onNavigate('tasks'),
      },
      {
        id: 'nav-profile',
        group: 'Navigation',
        label: 'Profile & Status',
        hint: 'Skills, availability',
        icon: UserCircle,
        run: () => onNavigate('profile'),
      },
      ...(isAdmin
        ? [
            {
              id: 'nav-admin',
              group: 'Navigation' as const,
              label: 'Admin Console',
              hint: 'Moderation, sync & AI settings',
              icon: Shield,
              run: () => onNavigate('admin'),
            },
          ]
        : []),
    ];

    const actions: ActionEntry[] = [
      {
        id: 'act-theme',
        group: 'Actions',
        label: theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode',
        hint: 'Theme',
        icon: theme === 'dark' ? Sun : Moon,
        run: () => onToggleTheme(),
      },
      {
        id: 'act-refresh',
        group: 'Actions',
        label: 'Refresh workspace data',
        hint: 'Sync board, tasks, votes',
        icon: RefreshCw,
        run: () => onRefresh(),
      },
    ];

    const matchedNav = q
      ? nav.filter((n) => `${n.label} ${n.hint}`.toLowerCase().includes(q))
      : nav;
    const matchedAct = q
      ? actions.filter((a) => `${a.label} ${a.hint}`.toLowerCase().includes(q))
      : actions;

    const hackPool = q
      ? hackathons
          .filter((h) => `${h.name} ${h.organiser} ${h.location} ${h.categories.join(' ')}`.toLowerCase().includes(q))
          .slice(0, 8)
      : hackathons
          .filter((h) => !h.isClosed && (h.isSelected || h.voteCount > 0))
          .slice(0, 5);

    const hackEntries: ActionEntry[] = hackPool.map((h) => {
      const safeUrl = safeExternalHref(h.officialUrl);
      return {
        id: `hack-${h.id}`,
        group: 'Hackathons',
        label: h.name,
        hint: `${h.organiser} · ${h.isSelected ? 'Selected' : `${h.voteCount} votes`}${
          h.submissionDeadline ? ` · ${formatDateShort(h.submissionDeadline)}` : ''
        }`,
        icon: h.isSelected ? Users : ExternalLink,
        run: () => {
          if (h.isSelected) {
            onOpenTeamSpace(h.id);
          } else if (safeUrl) {
            window.open(safeUrl, '_blank', 'noopener,noreferrer');
          } else {
            onNavigate('votes');
          }
        },
      };
    });

    return [...matchedNav, ...matchedAct, ...hackEntries];
  }, [query, hackathons, isAdmin, theme, onNavigate, onOpenTeamSpace, onToggleTheme, onRefresh]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => (entries.length ? (i + 1) % entries.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => (entries.length ? (i - 1 + entries.length) % entries.length : 0));
      } else if (e.key === 'Enter' && entries[activeIdx]) {
        e.preventDefault();
        entries[activeIdx].run();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, entries, activeIdx, onClose]);

  const groups: Array<'Navigation' | 'Actions' | 'Hackathons'> = ['Navigation', 'Actions', 'Hackathons'];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onClick={onClose}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-start justify-center pt-[12vh] px-4"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Quick command palette"
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl rounded-xl border border-[var(--line)] bg-[var(--surface)] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center gap-3 px-4 h-12 border-b border-[var(--line)]">
              <Search className="w-4 h-4 text-[var(--muted)] shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to a view, action, or hackathon..."
                className="flex-1 bg-transparent text-sm text-[var(--ink)] placeholder:text-[var(--muted)] outline-none"
              />
              <button
                type="button"
                onClick={onClose}
                aria-label="Close palette"
                className="w-7 h-7 rounded-md text-[var(--muted)] hover:text-[var(--ink)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-[52vh] overflow-y-auto py-2">
              {entries.length === 0 ? (
                <div className="py-10 text-center text-sm text-[var(--muted)]">
                  No matching views or hackathons for &ldquo;{query.trim()}&rdquo;.
                </div>
              ) : (
                groups.map((group) => {
                  const items = entries.filter((e) => e.group === group);
                  if (items.length === 0) return null;
                  return (
                    <div key={group} className="mb-2 last:mb-0">
                      <div className="px-4 py-1 text-[11px] font-semibold text-[var(--muted)]">{group}</div>
                      {items.map((item) => {
                        const globalIndex = entries.indexOf(item);
                        const active = globalIndex === activeIdx;
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onMouseEnter={() => setActiveIdx(globalIndex)}
                            onClick={() => {
                              item.run();
                              onClose();
                            }}
                            className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left text-sm cursor-pointer transition-colors ${
                              active ? 'bg-[var(--surface-elevated)] text-[var(--ink)]' : 'text-[var(--ink)]/90'
                            }`}
                          >
                            <span className="flex items-center gap-3 min-w-0">
                              <Icon
                                className={`w-4 h-4 shrink-0 ${active ? 'text-[var(--accent-1)]' : 'text-[var(--muted)]'}`}
                              />
                              <span className="font-medium truncate">{item.label}</span>
                            </span>
                            <span className="text-xs text-[var(--muted)] truncate max-w-[200px] shrink-0">
                              {item.hint}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-4 py-2 border-t border-[var(--line)] flex items-center justify-between text-[11px] text-[var(--muted)] font-mono">
              <span>↑↓ navigate · ↵ select · esc close</span>
              <span>HackCrew</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
