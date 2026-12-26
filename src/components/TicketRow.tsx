import { memo, useRef, useState, type FormEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion';
import confetti from 'canvas-confetti';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  CalendarPlus,
  Check,
  GripVertical,
  Plus,
  Sparkles,
} from 'lucide-react';
import { formatDateShort, safeExternalHref } from '../lib/api';
import { LiveCountdown } from './LiveCountdown';
import type { Hackathon } from '../types';

interface TicketRowProps {
  hackathon: Hackathon;
  nowMs: number;
  voteThreshold: number;
  archiveMode?: boolean;
  onVote: (id: number) => void;
  onOpenTeamSpace: (id: number) => void;
  onDragStartHackathon?: (id: number) => void;
  onDragEndHackathon?: () => void;
  onAddTag: (id: number, tag: string) => Promise<void>;
  onMysteryToast?: (msg: string, tone?: 'ok' | 'warn' | 'error') => void;
}

export const TicketRow = memo(function TicketRow({
  hackathon,
  nowMs,
  voteThreshold,
  archiveMode = false,
  onVote,
  onOpenTeamSpace,
  onDragStartHackathon,
  onDragEndHackathon,
  onAddTag,
  onMysteryToast,
}: TicketRowProps) {
  const prefersReduced = !!useReducedMotion();
  const [expanded, setExpanded] = useState(false);
  const [addingTag, setAddingTag] = useState(false);
  const [newTag, setNewTag] = useState('');
  const [tagBusy, setTagBusy] = useState(false);
  const [goldenUnlocked, setGoldenUnlocked] = useState(false);
  const majorClicksRef = useRef<{ count: number; lastMs: number }>({ count: 0, lastMs: 0 });
  const cardRef = useRef<HTMLElement>(null);
  const mx = useMotionValue(50);
  const my = useMotionValue(50);
  const spotOpacity = useMotionValue(0);
  const spotBg = useTransform(
    [mx, my],
    ([x, y]) =>
      `radial-gradient(280px circle at ${x}% ${y}%, color-mix(in srgb, ${goldenUnlocked ? '#F59E0B' : 'var(--accent-1)'} 12%, transparent), transparent 68%)`
  );

  function handleCardMove(e: ReactMouseEvent<HTMLElement>) {
    if (prefersReduced || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    mx.set(((e.clientX - rect.left) / rect.width) * 100);
    my.set(((e.clientY - rect.top) / rect.height) * 100);
    spotOpacity.set(1);
  }

  function handleMajorClick() {
    if (goldenUnlocked) return;
    const now = Date.now();
    if (now - majorClicksRef.current.lastMs < 1400) {
      majorClicksRef.current.count += 1;
    } else {
      majorClicksRef.current.count = 1;
    }
    majorClicksRef.current.lastMs = now;
    if (majorClicksRef.current.count >= 5) {
      setGoldenUnlocked(true);
      confetti({
        particleCount: 55,
        spread: 70,
        origin: { y: 0.6 },
        colors: ['#F59E0B', '#FDE68A', '#F0805A', '#FFFFFF'],
      });
      onMysteryToast?.(`Golden Ticket awakened for ${hackathon.name}!`, 'ok');
    }
  }

  const officialHref = safeExternalHref(hackathon.officialUrl);

  let timelinePct = 0;
  if (hackathon.submissionDeadline && !archiveMode) {
    const endMs = new Date(hackathon.submissionDeadline).getTime();
    const startMs = hackathon.startDate ? new Date(hackathon.startDate).getTime() : endMs - 14 * 86400 * 1000;
    const total = Math.max(1, endMs - startMs);
    timelinePct = Math.min(100, Math.max(4, Math.round(((nowMs - startMs) / total) * 100)));
  } else if (archiveMode) {
    timelinePct = 100;
  }

  async function submitTag(e: FormEvent) {
    e.preventDefault();
    if (!newTag.trim()) return;
    setTagBusy(true);
    try {
      await onAddTag(hackathon.id, newTag.trim());
      setNewTag('');
      setAddingTag(false);
    } finally {
      setTagBusy(false);
    }
  }

  // Left edge: 4px, accent gradient for Major, teal otherwise (urgent when <48h, muted when archived)
  const leftEdgeClass = !archiveMode && hackathon.isMajor && !hackathon.isUrgent ? 'accent-bar' : '';
  const leftEdgeStyle = archiveMode
    ? { backgroundColor: 'var(--muted)' }
    : hackathon.isUrgent
    ? { backgroundColor: 'var(--urgent)' }
    : hackathon.isMajor
    ? undefined
    : { backgroundColor: 'var(--teal)' };

  return (
    <article
      ref={cardRef}
      onMouseMove={handleCardMove}
      onMouseLeave={() => spotOpacity.set(0)}
      draggable={!archiveMode}
      onDragStart={(e) => {
        if (archiveMode) return;
        e.dataTransfer.setData('text/plain', String(hackathon.id));
        e.dataTransfer.effectAllowed = 'copyMove';
        onDragStartHackathon?.(hackathon.id);
      }}
      onDragEnd={() => onDragEndHackathon?.()}
      className={`hc-ticket hc-glass relative overflow-hidden min-h-[96px] flex flex-col md:flex-row items-stretch transition-transform duration-200 hover:-translate-y-[2px] ${
        goldenUnlocked ? 'hc-gold-shimmer' : ''
      } ${archiveMode ? 'opacity-75' : ''}`}
    >
      {/* Cursor-tracking subtle spotlight sheen */}
      {!prefersReduced && (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 transition-opacity duration-200"
          style={{ background: spotBg, opacity: spotOpacity }}
        />
      )}

      {/* 4px left edge (top strip on stacked mobile) */}
      <div
        className={`relative z-10 w-full h-[4px] md:w-[4px] md:h-auto shrink-0 rounded-t-[9px] md:rounded-t-none md:rounded-l-[9px] ${
          goldenUnlocked ? '' : leftEdgeClass
        }`}
        style={goldenUnlocked ? { background: 'linear-gradient(180deg, #F59E0B, #FDE68A, #D97706)' } : leftEdgeStyle}
        aria-hidden="true"
      />

      {/* Half-circle perforation notches on desktop seam */}
      <span className="hidden md:block hc-notch-top z-20" aria-hidden="true" />
      <span className="hidden md:block hc-notch-bottom z-20" aria-hidden="true" />

      {/* Left: Event Details */}
      <div className="relative z-10 flex-1 min-w-0 px-5 py-4 flex flex-col justify-between gap-2.5">
        <div className="space-y-1.5">
          {/* Meta line */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--muted)]">
            {!archiveMode && (
              <span
                className="hidden md:inline-flex items-center text-[var(--muted)] cursor-grab active:cursor-grabbing"
                title="Drag onto Vote zone"
              >
                <GripVertical className="w-3.5 h-3.5" />
              </span>
            )}
            <span className="font-medium text-[var(--ink)]">{hackathon.organiser}</span>
            <span aria-hidden="true">·</span>
            <span>{hackathon.format === 'online' ? 'Online' : hackathon.location || 'In-person'}</span>
            <span aria-hidden="true">·</span>
            <span>{hackathon.source}</span>
            {hackathon.isMajor && !archiveMode && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={handleMajorClick}
                  title="Major hackathon"
                  className={`font-semibold cursor-pointer inline-flex items-center gap-1 select-none transition-colors ${
                    goldenUnlocked ? 'text-amber-500' : 'text-[var(--ink)] hover:text-[var(--accent-1)]'
                  }`}
                >
                  {goldenUnlocked && <Sparkles className="w-3 h-3 animate-pulse" />}
                  {goldenUnlocked ? 'Golden Ticket' : 'Major'}
                </button>
              </>
            )}
            {hackathon.isSelected && !archiveMode && (
              <span className="accent-badge inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold">
                <Check className="w-3 h-3" />
                Selected
              </span>
            )}
            {hackathon.isUrgent && !archiveMode && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[var(--urgent)] inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--urgent)] animate-ping" />
                  Under 48h
                </span>
              </>
            )}
          </div>

          {/* Large Display Name */}
          <h3 className="font-display text-[22px] sm:text-[26px] font-bold tracking-tight leading-snug text-[var(--ink)]">
            {hackathon.name}
          </h3>

          {/* Prize, Participants, Rules, Tags */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-[var(--muted)]">
            {hackathon.prizeText && (
              <span className="font-display font-semibold text-[var(--ink)] tabular-nums">{hackathon.prizeText}</span>
            )}
            {hackathon.participantCount !== null && hackathon.participantCount > 0 && (
              <>
                {hackathon.prizeText && <span aria-hidden="true">·</span>}
                <span className="tabular-nums">{hackathon.participantCount.toLocaleString()} participants</span>
              </>
            )}
            {officialHref && (
              <>
                {(hackathon.prizeText || (hackathon.participantCount !== null && hackathon.participantCount > 0)) && (
                  <span aria-hidden="true">·</span>
                )}
                <a
                  href={officialHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--ink)] underline decoration-[var(--line)] hover:decoration-[var(--ink)] inline-flex items-center gap-1"
                >
                  Rules
                  <ExternalLink className="w-3 h-3" />
                </a>
              </>
            )}
            {hackathon.categories.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-xs">{hackathon.categories.join(' · ')}</span>
              </>
            )}
            {!archiveMode && !addingTag && (
              <button
                type="button"
                onClick={() => setAddingTag(true)}
                className="inline-flex items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                Add tag
              </button>
            )}
          </div>

          {addingTag && (
            <form onSubmit={submitTag} className="flex items-center gap-2 pt-1 max-w-xs">
              <input
                type="text"
                value={newTag}
                maxLength={28}
                onChange={(e) => setNewTag(e.target.value)}
                placeholder="e.g. DevTools"
                className="flex-1 min-h-[32px] px-2.5 rounded-md border border-[var(--line)] bg-[var(--bg)] text-xs text-[var(--ink)]"
              />
              <button
                type="submit"
                disabled={tagBusy}
                className="min-h-[32px] px-3 rounded-md bg-[var(--ink)] text-[var(--surface)] text-xs font-medium cursor-pointer disabled:opacity-60"
              >
                {tagBusy ? '...' : 'Save'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddingTag(false);
                  setNewTag('');
                }}
                className="min-h-[32px] px-2 text-xs text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                Cancel
              </button>
            </form>
          )}
        </div>

        {/* Thin Timeline + Countdown + Expand */}
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between gap-4 text-xs">
            <span
              className={`tabular-nums font-medium ${
                archiveMode
                  ? 'text-[var(--muted)]'
                  : hackathon.isUrgent
                  ? 'text-[var(--urgent)]'
                  : 'text-[var(--muted)]'
              }`}
            >
              {archiveMode ? (
                `Closed ${formatDateShort(hackathon.closedAt || hackathon.submissionDeadline)}`
              ) : hackathon.submissionDeadline ? (
                <>
                  <LiveCountdown iso={hackathon.submissionDeadline} fallbackNowMs={nowMs} className="font-mono" />
                  {` · due ${formatDateShort(hackathon.submissionDeadline)}`}
                </>
              ) : (
                'Deadline TBD'
              )}
            </span>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>{expanded ? 'Less' : 'Details'}</span>
              {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
          <div className="w-full h-[3px] rounded-full bg-[var(--line)] overflow-hidden">
            <div
              className={`h-full transition-all duration-500 ${hackathon.isUrgent && !archiveMode ? 'animate-pulse' : ''}`}
              style={{
                width: `${timelinePct}%`,
                backgroundColor: archiveMode
                  ? 'var(--muted)'
                  : hackathon.isUrgent
                  ? 'var(--urgent)'
                  : goldenUnlocked
                  ? '#F59E0B'
                  : 'var(--teal)',
                boxShadow:
                  hackathon.isUrgent && !archiveMode
                    ? '0 0 8px var(--urgent)'
                    : goldenUnlocked
                    ? '0 0 8px #F59E0B'
                    : 'none',
              }}
            />
          </div>
        </div>

        <AnimatePresence initial={false}>
          {expanded && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div className="pt-3 mt-1 border-t border-[var(--line)] space-y-2.5 text-sm">
                {hackathon.summary && <p className="text-[var(--muted)] leading-relaxed">{hackathon.summary}</p>}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--muted)] tabular-nums">
                  <span>Start: {formatDateShort(hackathon.startDate)}</span>
                  <span>Deadline: {formatDateShort(hackathon.submissionDeadline)}</span>
                  {hackathon.submissionDeadline && (
                    <a
                      href={`/api/hackathons/${hackathon.id}/calendar.ics`}
                      className="inline-flex items-center gap-1 text-[var(--ink)] underline decoration-[var(--line)] hover:decoration-[var(--ink)]"
                    >
                      <CalendarPlus className="w-3.5 h-3.5" />
                      Add to calendar (.ics)
                    </a>
                  )}
                </div>
                <div className="space-y-1">
                  <div className="text-xs font-medium text-[var(--muted)]">
                    Member votes ({hackathon.voteCount} / {voteThreshold} to select)
                  </div>
                  {hackathon.voters.length === 0 ? (
                    <p className="text-xs text-[var(--muted)]">No crew votes yet.</p>
                  ) : (
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--ink)]">
                      {hackathon.voters.map((v) => (
                        <span key={v.id}>
                          {v.displayName} ({v.role})
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Right Stub (~180px wide desktop, bottom strip mobile) */}
      <div className="hc-perf relative z-10 md:w-[180px] shrink-0 px-4 py-4 flex flex-row md:flex-col items-center md:items-stretch justify-between gap-2.5">
        <div className="flex md:flex-col items-baseline md:items-start gap-1.5">
          <motion.span
            key={hackathon.voteCount}
            initial={{ scale: 1.25, color: 'var(--accent-1)' }}
            animate={{ scale: 1, color: 'var(--ink)' }}
            transition={{ duration: 0.25 }}
            className="font-display text-2xl font-bold tabular-nums leading-none text-[var(--ink)]"
          >
            {hackathon.voteCount}
          </motion.span>
          <span className="text-xs text-[var(--muted)] tabular-nums">
            of {voteThreshold} votes
          </span>
        </div>

        <div className="flex flex-row md:flex-col gap-2 shrink-0">
          {!archiveMode && (
            <motion.button
              type="button"
              whileHover={{ scale: 1.03, y: -1 }}
              whileTap={{ scale: 0.95 }}
              onClick={() => onVote(hackathon.id)}
              className={`min-h-[38px] px-3.5 rounded-lg text-sm font-semibold cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 transition-shadow ${
                hackathon.hasVoted
                  ? 'border border-[var(--ink)] bg-[var(--surface)]/80 text-[var(--ink)]'
                  : 'accent-btn hover:shadow-md'
              }`}
            >
              {hackathon.hasVoted ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Voted
                </>
              ) : (
                'Vote'
              )}
            </motion.button>
          )}

          {hackathon.isSelected && !archiveMode ? (
            <button
              type="button"
              onClick={() => onOpenTeamSpace(hackathon.id)}
              className="min-h-[38px] px-3 rounded-lg border border-[var(--line)] bg-[var(--bg)] text-[var(--ink)] text-sm font-medium hover:border-[var(--ink)] transition-colors cursor-pointer whitespace-nowrap"
            >
              Team space
            </button>
          ) : (
            !archiveMode &&
            officialHref && (
              <a
                href={officialHref}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[38px] px-3 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] text-sm font-medium hover:border-[var(--ink)] transition-colors flex items-center justify-center gap-1 whitespace-nowrap"
              >
                Sign up
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )
          )}

          {archiveMode && (
            <span className="text-xs text-[var(--muted)] text-center">Read-only</span>
          )}
        </div>
      </div>
    </article>
  );
});
