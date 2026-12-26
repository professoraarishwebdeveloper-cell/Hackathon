import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleDashed,
  Copy,
  ExternalLink,
  Flame,
  Inbox,
  Layers,
  Loader2,
  RefreshCw,
  Scale,
  Search,
  SkipForward,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trophy,
  Users,
  CalendarPlus,
  X,
} from 'lucide-react';
import {
  apiFetch,
  ApiError,
  formatDateShort,
  formatRelativeTime,
  initials,
  safeExternalHref,
} from '../lib/api';
import { LiveCountdown } from './LiveCountdown';
import { ScrollReveal, SpotlightCard } from './MotionEffects';
import type { BoardMeta, Hackathon, HackathonAiReview, Member } from '../types';

interface VotesViewProps {
  hackathons: Hackathon[];
  members: Member[];
  meta: BoardMeta | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onOpenTeamSpace: (hackathonId: number) => void;
  onBackToBoard: () => void;
  onToast: (msg: string, tone?: 'ok' | 'warn' | 'error') => void;
}

type VotesTab = 'split' | 'voted' | 'unvoted' | 'selected' | 'triage';
type VotedScope = 'mine' | 'team';
type UnvotedScope = 'all' | 'waiting';
type SortKey = 'consensus' | 'deadline' | 'votes' | 'prize' | 'newest';
type FormatFilter = 'all' | 'online' | 'in-person';

function VoteProgressDots({
  hackathon,
  members,
  voteThreshold,
  maxMembers,
}: {
  hackathon: Hackathon;
  members: Member[];
  voteThreshold: number;
  maxMembers: number;
}) {
  const totalSeats = Math.max(voteThreshold, Math.min(6, maxMembers || 6));
  const voters = hackathon.voters;
  const remaining = Math.max(0, voteThreshold - hackathon.voteCount);

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5" aria-label={`${hackathon.voteCount} of ${voteThreshold} votes`}>
          {Array.from({ length: totalSeats }).map((_, idx) => {
            const voter = voters[idx];
            const isThresholdSlot = idx < voteThreshold;
            if (voter) {
              return (
                <span
                  key={voter.id}
                  title={`${voter.displayName} (${voter.role})`}
                  className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold bg-[var(--accent-1)] text-[#111214] shadow-sm select-none"
                >
                  {initials(voter.displayName)}
                </span>
              );
            }
            return (
              <span
                key={`empty-${idx}`}
                title={isThresholdSlot ? 'Open vote needed to select' : 'Optional crew seat'}
                className={`w-6 h-6 rounded-full border flex items-center justify-center text-[10px] select-none ${
                  isThresholdSlot
                    ? 'border-dashed border-[var(--accent-1)]/70 bg-[var(--accent-1)]/5'
                    : 'border-[var(--line)] bg-[var(--bg)]/40 opacity-60'
                }`}
              />
            );
          })}
        </div>
        <span
          className={`tabular-nums font-medium ${
            hackathon.isSelected
              ? 'text-[var(--teal)] font-semibold'
              : remaining === 1
                ? 'text-[var(--accent-1)] font-semibold'
                : 'text-[var(--muted)]'
          }`}
        >
          {hackathon.isSelected
            ? 'Selected for crew'
            : `${remaining} more vote${remaining === 1 ? '' : 's'} to select`}
        </span>
      </div>
      {members.length > 0 && (
        <div className="w-full h-1.5 rounded-full bg-[var(--line)] overflow-hidden">
          <motion.div
            initial={false}
            animate={{ width: `${Math.min(100, Math.round((hackathon.voteCount / Math.max(1, voteThreshold)) * 100))}%` }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="h-full rounded-full"
            style={{
              background: hackathon.isSelected
                ? 'var(--teal)'
                : 'linear-gradient(90deg, var(--accent-1), var(--accent-2))',
            }}
          />
        </div>
      )}
    </div>
  );
}

function AiReviewPanel({
  review,
  loading,
  onGenerate,
}: {
  review: HackathonAiReview | null;
  loading: boolean;
  onGenerate: (force: boolean) => void;
}) {
  const [open, setOpen] = useState(true);

  if (loading && !review) {
    return (
      <div className="rounded-lg border border-[var(--accent-1)]/35 bg-[var(--accent-1)]/5 px-3.5 py-3 flex items-center gap-2.5 text-xs text-[var(--ink)]">
        <Loader2 className="w-3.5 h-3.5 text-[var(--accent-1)] animate-spin shrink-0" />
        <span>CrewPilot is weighing why this hackathon could be good or bad...</span>
      </div>
    );
  }

  if (!review) {
    return (
      <div className="rounded-lg border border-dashed border-[var(--line)] bg-[var(--bg)]/45 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 text-[var(--muted)]">
          <Sparkles className="w-3.5 h-3.5 text-[var(--accent-1)] shrink-0" />
          <span>No CrewPilot pros &amp; cons yet for this voted event.</span>
        </span>
        <button
          type="button"
          onClick={() => onGenerate(false)}
          className="px-2.5 py-1 rounded-md border border-[var(--accent-1)]/50 bg-[var(--surface)] text-[var(--ink)] font-semibold hover:bg-[var(--accent-1)]/12 cursor-pointer transition-colors"
        >
          Analyze pros &amp; cons
        </button>
      </div>
    );
  }

  const verdictMeta =
    review.verdict === 'strong'
      ? { label: 'Strong pick', className: 'text-[var(--teal)] border-[var(--teal)]/45 bg-[var(--teal)]/10' }
      : review.verdict === 'risky'
        ? { label: 'Risky bet', className: 'text-[var(--urgent)] border-[var(--urgent)]/45 bg-[var(--urgent)]/10' }
        : {
            label: 'Balanced bet',
            className: 'text-[var(--accent-1)] border-[var(--accent-1)]/45 bg-[var(--accent-1)]/10',
          };

  return (
    <div className="rounded-lg border border-[var(--line)] bg-[var(--bg)]/55 overflow-hidden">
      <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)]/60">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex flex-wrap items-center gap-2 text-left cursor-pointer min-w-0"
        >
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
            <Sparkles className="w-3.5 h-3.5 text-[var(--accent-1)] shrink-0" />
            <span>CrewPilot reasoning</span>
          </span>
          <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold uppercase tracking-wide ${verdictMeta.className}`}>
            {verdictMeta.label}
          </span>
          <span className="text-[11px] text-[var(--muted)]">{formatRelativeTime(review.generatedAt)}</span>
        </button>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={() => onGenerate(true)}
            title="Regenerate pros & cons"
            className="w-7 h-7 rounded-md border border-[var(--line)] bg-[var(--surface)] inline-flex items-center justify-center text-[var(--muted)] hover:text-[var(--ink)] hover:border-[var(--accent-1)] cursor-pointer disabled:opacity-50 transition-colors"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-label={open ? 'Collapse AI reasoning' : 'Expand AI reasoning'}
            className="w-7 h-7 rounded-md border border-[var(--line)] bg-[var(--surface)] inline-flex items-center justify-center text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer transition-colors"
          >
            {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="p-3 space-y-2.5 text-xs">
              <p className="text-[var(--ink)] leading-relaxed">{review.summary}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="rounded-md border border-[var(--teal)]/35 bg-[var(--teal)]/6 p-2.5 space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 font-semibold text-[var(--teal)]">
                    <ThumbsUp className="w-3.5 h-3.5 shrink-0" />
                    <span>Why it&apos;s good</span>
                  </div>
                  <ul className="space-y-1 text-[var(--ink)]/90 leading-snug">
                    {review.pros.map((pro, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span className="text-[var(--teal)] mt-0.5 shrink-0">+</span>
                        <span>{pro}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-md border border-[var(--urgent)]/35 bg-[var(--urgent)]/6 p-2.5 space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 font-semibold text-[var(--urgent)]">
                    <ThumbsDown className="w-3.5 h-3.5 shrink-0" />
                    <span>Why it could be bad</span>
                  </div>
                  <ul className="space-y-1 text-[var(--ink)]/90 leading-snug">
                    {review.cons.map((con, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span className="text-[var(--urgent)] mt-0.5 shrink-0">−</span>
                        <span>{con}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
              {review.bestFit && (
                <div className="text-[11px] text-[var(--muted)] pt-0.5">
                  <span className="font-semibold text-[var(--ink)]">Best build angle:</span> {review.bestFit}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

interface VoteCardProps {
  hackathon: Hackathon;
  members: Member[];
  voteThreshold: number;
  maxMembers: number;
  nowMs: number;
  busy: boolean;
  review: HackathonAiReview | null;
  reviewLoading: boolean;
  showAiReview: boolean;
  isCompared: boolean;
  compact?: boolean;
  onVote: (id: number) => void;
  onAnalyze: (id: number, force: boolean) => void;
  onToggleCompare: (id: number) => void;
  onOpenTeamSpace: (id: number) => void;
}

const VoteCard = memo(function VoteCard({
  hackathon,
  members,
  voteThreshold,
  maxMembers,
  nowMs,
  busy,
  review,
  reviewLoading,
  showAiReview,
  isCompared,
  compact = false,
  onVote,
  onAnalyze,
  onToggleCompare,
  onOpenTeamSpace,
}: VoteCardProps) {
  const [expanded, setExpanded] = useState(false);
  const officialHref = safeExternalHref(hackathon.officialUrl);
  const voterIds = new Set(hackathon.voters.map((v) => v.id));
  const pendingMembers = members.filter((m) => !voterIds.has(m.id));
  const waitingOnYou = !hackathon.hasVoted && hackathon.voteCount > 0;

  return (
    <SpotlightCard
      className={`rounded-xl hc-glass border transition-transform duration-200 hover:-translate-y-[2px] overflow-hidden ${
        hackathon.isSelected
          ? 'border-[var(--teal)]/60'
          : waitingOnYou
            ? 'border-[var(--accent-1)]/50'
            : 'border-[var(--line)]'
      }`}
    >
      <div className="flex items-stretch">
        <div
          aria-hidden="true"
          className="w-1 shrink-0"
          style={{
            background: hackathon.isSelected
              ? 'var(--teal)'
              : hackathon.isUrgent
                ? 'var(--urgent)'
                : hackathon.hasVoted
                  ? 'linear-gradient(180deg, var(--accent-1), var(--accent-2))'
                  : waitingOnYou
                    ? 'var(--accent-1)'
                    : 'var(--line)',
          }}
        />
        <div className={`flex-1 min-w-0 ${compact ? 'p-4' : 'p-5'} space-y-3`}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--muted)]">
                <span className="font-medium text-[var(--ink)]">{hackathon.organiser}</span>
                <span aria-hidden="true">·</span>
                <span>{hackathon.format === 'online' ? 'Online' : hackathon.location || 'In-person'}</span>
                <span aria-hidden="true">·</span>
                <span>{hackathon.source}</span>
                {hackathon.isSelected && (
                  <span className="accent-badge inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-semibold">
                    <Check className="w-3 h-3" />
                    Selected
                  </span>
                )}
                {waitingOnYou && !hackathon.isSelected && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--accent-1)]/45 text-[var(--accent-1)] text-[11px] font-semibold">
                    Crew waiting
                  </span>
                )}
                {hackathon.isUrgent && (
                  <span className="inline-flex items-center gap-1 text-[var(--urgent)] font-semibold">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--urgent)] animate-ping" />
                    &lt;48h
                  </span>
                )}
              </div>
              <h3 className={`font-display font-bold tracking-tight text-[var(--ink)] leading-snug ${compact ? 'text-lg' : 'text-xl'}`}>
                {hackathon.name}
              </h3>
            </div>

            <motion.button
              type="button"
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.94 }}
              disabled={busy}
              onClick={() => onVote(hackathon.id)}
              className={`shrink-0 min-h-[38px] px-3.5 rounded-lg text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors ${
                hackathon.hasVoted
                  ? 'border border-[var(--ink)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--urgent)] hover:text-[var(--urgent)]'
                  : 'accent-btn'
              }`}
            >
              {hackathon.hasVoted ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Voted</span>
                </>
              ) : (
                <span>Vote</span>
              )}
            </motion.button>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--muted)] tabular-nums">
            <span className="font-medium text-[var(--ink)]">
              {hackathon.submissionDeadline ? (
                <>
                  <LiveCountdown iso={hackathon.submissionDeadline} fallbackNowMs={nowMs} className="font-mono" />
                  {` · ${formatDateShort(hackathon.submissionDeadline)}`}
                </>
              ) : (
                'Deadline TBD'
              )}
            </span>
            {hackathon.prizeText && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-display font-semibold text-[var(--ink)]">{hackathon.prizeText}</span>
              </>
            )}
            {hackathon.participantCount !== null && hackathon.participantCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{hackathon.participantCount.toLocaleString()} participants</span>
              </>
            )}
          </div>

          <VoteProgressDots
            hackathon={hackathon}
            members={members}
            voteThreshold={voteThreshold}
            maxMembers={maxMembers}
          />

          {showAiReview && (
            <AiReviewPanel
              review={review}
              loading={reviewLoading}
              onGenerate={(force) => onAnalyze(hackathon.id, force)}
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--line)]/70">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              {hackathon.isSelected && (
                <button
                  type="button"
                  onClick={() => onOpenTeamSpace(hackathon.id)}
                  className="font-semibold text-[var(--ink)] underline decoration-[var(--teal)] hover:text-[var(--teal)] cursor-pointer"
                >
                  Open Team space
                </button>
              )}
              {officialHref && (
                <a
                  href={officialHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--muted)] hover:text-[var(--ink)] inline-flex items-center gap-1 underline decoration-[var(--line)]"
                >
                  Rules
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
              {hackathon.submissionDeadline && (
                <a
                  href={`/api/hackathons/${hackathon.id}/calendar.ics`}
                  className="text-[var(--muted)] hover:text-[var(--ink)] inline-flex items-center gap-1 underline decoration-[var(--line)]"
                >
                  <CalendarPlus className="w-3 h-3" />
                  .ics
                </a>
              )}
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onToggleCompare(hackathon.id)}
                className={`inline-flex items-center gap-1 text-xs font-medium cursor-pointer transition-colors ${
                  isCompared ? 'text-[var(--accent-1)] font-semibold' : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Scale className="w-3.5 h-3.5" />
                <span>{isCompared ? 'Comparing' : 'Compare'}</span>
              </button>
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                <span>{expanded ? 'Hide details' : 'Details'}</span>
                {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          <AnimatePresence initial={false}>
            {expanded && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                <div className="pt-2 space-y-2.5 text-xs text-[var(--muted)] border-t border-[var(--line)]/60">
                  {hackathon.summary && <p className="leading-relaxed">{hackathon.summary}</p>}
                  {hackathon.categories.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {hackathon.categories.map((cat) => (
                        <span
                          key={cat}
                          className="px-2 py-0.5 rounded border border-[var(--line)] bg-[var(--bg)]/60 text-[var(--ink)]"
                        >
                          {cat}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <div className="font-semibold text-[var(--ink)] mb-1">
                        Voted ({hackathon.voters.length})
                      </div>
                      {hackathon.voters.length === 0 ? (
                        <p>No votes yet.</p>
                      ) : (
                        <ul className="space-y-0.5">
                          {hackathon.voters.map((v) => (
                            <li key={v.id} className="text-[var(--ink)]">
                              {v.displayName} <span className="text-[var(--muted)]">({v.role})</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    {members.length > 0 && (
                      <div>
                        <div className="font-semibold text-[var(--ink)] mb-1">
                          Hasn&apos;t voted ({pendingMembers.length})
                        </div>
                        {pendingMembers.length === 0 ? (
                          <p className="text-[var(--teal)]">Everyone on the crew voted.</p>
                        ) : (
                          <ul className="space-y-0.5">
                            {pendingMembers.map((m) => (
                              <li key={m.id}>
                                {m.displayName} <span className="opacity-75">({m.role})</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </SpotlightCard>
  );
});

export function VotesView({
  hackathons,
  members,
  meta,
  loading,
  onRefresh,
  onOpenTeamSpace,
  onBackToBoard,
  onToast,
}: VotesViewProps) {
  const [subTab, setSubTab] = useState<VotesTab>('split');
  const [votedScope, setVotedScope] = useState<VotedScope>('mine');
  const [unvotedScope, setUnvotedScope] = useState<UnvotedScope>('all');
  const [search, setSearch] = useState('');
  const [format, setFormat] = useState<FormatFilter>('all');
  const [majorOnly, setMajorOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>('consensus');
  const [includeArchive, setIncludeArchive] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [reviewOverrides, setReviewOverrides] = useState<Record<number, HackathonAiReview>>({});
  const [reviewBusyIds, setReviewBusyIds] = useState<Record<number, boolean>>({});
  const [batchBusy, setBatchBusy] = useState(false);
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const [skippedIds, setSkippedIds] = useState<number[]>([]);
  const [copied, setCopied] = useState(false);
  const [splitLimit, setSplitLimit] = useState(12);
  const [listLimit, setListLimit] = useState(25);
  const celebratedRef = useRef<Set<number>>(new Set());

  const voteThreshold = meta?.voteThreshold ?? 4;
  const maxMembers = meta?.maxMembers ?? 6;

  useEffect(() => {
    // Tick once per minute — individual <LiveCountdown /> leaves handle <24h seconds cleanly
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        setNowMs(Date.now());
      }
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const toggleCompare = useCallback(
    (id: number) => {
      setCompareIds((prev) => {
        if (prev.includes(id)) return prev.filter((x) => x !== id);
        if (prev.length >= 3) {
          onToast('You can compare up to 3 hackathons at a time.', 'warn');
          return prev;
        }
        return [...prev, id];
      });
    },
    [onToast]
  );

  const comparedHackathons = useMemo(
    () => compareIds.map((id) => hackathons.find((h) => h.id === id)).filter((h): h is Hackathon => Boolean(h)),
    [compareIds, hackathons]
  );

  useEffect(() => {
    setListLimit(25);
  }, [subTab, votedScope, unvotedScope, search, format, majorOnly, sortBy, includeArchive]);

  const baseList = useMemo(
    () => (includeArchive ? hackathons : hackathons.filter((h) => !h.isClosed)),
    [hackathons, includeArchive]
  );

  const openList = useMemo(() => hackathons.filter((h) => !h.isClosed), [hackathons]);

  const stats = useMemo(() => {
    const myVoted = openList.filter((h) => h.hasVoted).length;
    const teamVoted = openList.filter((h) => h.voteCount > 0).length;
    const notVoted = openList.filter((h) => !h.hasVoted).length;
    const waitingOnYou = openList.filter((h) => !h.hasVoted && h.voteCount > 0).length;
    const selected = openList.filter((h) => h.isSelected).length;
    const closeToSelected = openList.filter(
      (h) => !h.isSelected && h.voteCount >= Math.max(1, voteThreshold - 2)
    ).length;
    const pctVoted = openList.length > 0 ? Math.round((myVoted / openList.length) * 100) : 0;
    return {
      totalOpen: openList.length,
      myVoted,
      teamVoted,
      notVoted,
      waitingOnYou,
      selected,
      closeToSelected,
      pctVoted,
    };
  }, [openList, voteThreshold]);

  const matchesFilters = useCallback(
    (h: Hackathon) => {
      if (format !== 'all' && h.format !== format) return false;
      if (majorOnly && !h.isMajor) return false;
      const q = search.trim().toLowerCase();
      if (q) {
        const hay = `${h.name} ${h.organiser} ${h.location} ${h.categories.join(' ')} ${h.source}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    },
    [format, majorOnly, search]
  );

  const sortList = useCallback(
    (list: Hackathon[]) =>
      [...list].sort((a, b) => {
        if (sortBy === 'consensus') {
          if (a.isSelected !== b.isSelected) return a.isSelected ? -1 : 1;
          if (b.voteCount !== a.voteCount) return b.voteCount - a.voteCount;
          if (a.isMajor !== b.isMajor) return a.isMajor ? -1 : 1;
          const da = a.submissionDeadline ? new Date(a.submissionDeadline).getTime() : Number.MAX_SAFE_INTEGER;
          const db = b.submissionDeadline ? new Date(b.submissionDeadline).getTime() : Number.MAX_SAFE_INTEGER;
          return da - db;
        }
        if (sortBy === 'deadline') {
          const da = a.submissionDeadline ? new Date(a.submissionDeadline).getTime() : Number.MAX_SAFE_INTEGER;
          const db = b.submissionDeadline ? new Date(b.submissionDeadline).getTime() : Number.MAX_SAFE_INTEGER;
          return da - db;
        }
        if (sortBy === 'votes') return b.voteCount - a.voteCount;
        if (sortBy === 'prize') return (b.prizeAmount ?? -1) - (a.prizeAmount ?? -1);
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }),
    [sortBy]
  );

  const votedList = useMemo(
    () =>
      sortList(
        baseList.filter((h) => (votedScope === 'mine' ? h.hasVoted : h.voteCount > 0 || h.isSelected)).filter(matchesFilters)
      ),
    [baseList, votedScope, matchesFilters, sortList]
  );

  const unvotedList = useMemo(
    () =>
      sortList(
        baseList
          .filter((h) => !h.hasVoted && (unvotedScope === 'all' || h.voteCount > 0))
          .filter(matchesFilters)
      ),
    [baseList, unvotedScope, matchesFilters, sortList]
  );

  const selectedList = useMemo(
    () => sortList(baseList.filter((h) => h.isSelected).filter(matchesFilters)),
    [baseList, matchesFilters, sortList]
  );

  const triageQueue = useMemo(() => {
    const skippedSet = new Set(skippedIds);
    return sortList(openList.filter((h) => !h.hasVoted && !skippedSet.has(h.id) && matchesFilters(h)));
  }, [openList, skippedIds, matchesFilters, sortList]);

  const currentTriage = triageQueue[0] || null;

  const crewParticipation = useMemo(() => {
    const counts = new Map<number, number>();
    for (const h of openList) {
      for (const v of h.voters) {
        counts.set(v.id, (counts.get(v.id) || 0) + 1);
      }
    }
    return members.map((m) => ({
      member: m,
      votes: counts.get(m.id) || 0,
      pct: openList.length > 0 ? Math.round(((counts.get(m.id) || 0) / openList.length) * 100) : 0,
    }));
  }, [members, openList]);

  const getReviewFor = useCallback(
    (h: Hackathon): HackathonAiReview | null => reviewOverrides[h.id] ?? h.aiReview ?? null,
    [reviewOverrides]
  );

  const missingVotedReviewCount = useMemo(
    () => votedList.filter((h) => !h.isClosed && !getReviewFor(h)).length,
    [votedList, getReviewFor]
  );

  const missingSelectedReviewCount = useMemo(
    () => selectedList.filter((h) => !h.isClosed && !getReviewFor(h)).length,
    [selectedList, getReviewFor]
  );

  const handleAnalyze = useCallback(
    async (id: number, force = false, silentOnUnconfigured = false) => {
      setReviewBusyIds((prev) => ({ ...prev, [id]: true }));
      try {
        const res = await apiFetch<{ aiReview: HackathonAiReview; cached: boolean }>(
          `/api/hackathons/${id}/ai-review`,
          { method: 'POST', body: JSON.stringify({ force }) }
        );
        setReviewOverrides((prev) => ({ ...prev, [id]: res.aiReview }));
        if (!silentOnUnconfigured) {
          onToast(force ? 'CrewPilot reasoning updated.' : 'Pros & cons ready.', 'ok');
        }
        await onRefresh();
      } catch (err) {
        if (silentOnUnconfigured && err instanceof ApiError && err.status === 503) {
          return;
        }
        if (!silentOnUnconfigured) {
          onToast(err instanceof ApiError ? err.message : 'Could not analyze hackathon.', 'error');
        }
      } finally {
        setReviewBusyIds((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }
    },
    [onRefresh, onToast]
  );

  const handleBatchAnalyze = useCallback(
    async (scope: VotedScope = votedScope) => {
      setBatchBusy(true);
      try {
        const res = await apiFetch<{
          generated: number;
          failed: number;
          remaining: number;
          reviews: Record<string, HackathonAiReview>;
        }>('/api/hackathons/ai-review-batch', {
          method: 'POST',
          body: JSON.stringify({ scope, limit: 3 }),
        });
        const mapped: Record<number, HackathonAiReview> = {};
        for (const [k, v] of Object.entries(res.reviews || {})) {
          const id = Number(k);
          if (Number.isInteger(id) && v) mapped[id] = v;
        }
        if (Object.keys(mapped).length > 0) {
          setReviewOverrides((prev) => ({ ...prev, ...mapped }));
        }
        if (res.generated > 0) {
          const tail = res.remaining > 0 ? ` (${res.remaining} left — click again to continue)` : '';
          onToast(`Analyzed ${res.generated} voted hackathon${res.generated === 1 ? '' : 's'}${tail}.`, 'ok');
        } else {
          onToast('All matching voted hackathons already have pros & cons.', 'ok');
        }
        await onRefresh();
      } catch (err) {
        onToast(err instanceof ApiError ? err.message : 'Could not run batch analysis.', 'error');
      } finally {
        setBatchBusy(false);
      }
    },
    [votedScope, onRefresh, onToast]
  );

  const handleVote = useCallback(
    async (id: number) => {
      setBusyId(id);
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
          onToast(`${res.hackathon.name} reached ${voteThreshold} votes and is now Selected!`, 'ok');
        } else {
          onToast(res.voted ? 'Vote added.' : 'Vote removed.', 'ok');
        }
        await onRefresh();
        if (res.voted && !res.hackathon.aiReview && !reviewOverrides[id]) {
          void handleAnalyze(id, false, true);
        }
      } catch (err) {
        onToast(err instanceof ApiError ? err.message : 'Could not update vote.', 'error');
      } finally {
        setBusyId(null);
      }
    },
    [onRefresh, onToast, voteThreshold, handleAnalyze, reviewOverrides]
  );

  const handleSkipTriage = useCallback(() => {
    if (!currentTriage) return;
    setSkippedIds((prev) => [...prev, currentTriage.id]);
  }, [currentTriage]);

  const handleUndoSkip = useCallback(() => {
    setSkippedIds((prev) => prev.slice(0, -1));
  }, []);

  // Keyboard shortcuts when inside Quick Triage mode
  useEffect(() => {
    if (subTab !== 'triage') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (!currentTriage) {
        if (e.key === 'ArrowLeft' && skippedIds.length > 0) handleUndoSkip();
        return;
      }
      if (e.key.toLowerCase() === 'v' && busyId === null) {
        e.preventDefault();
        handleVote(currentTriage.id);
      } else if (e.key.toLowerCase() === 's' || e.key === 'ArrowRight') {
        e.preventDefault();
        handleSkipTriage();
      } else if (e.key === 'ArrowLeft' && skippedIds.length > 0) {
        e.preventDefault();
        handleUndoSkip();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [subTab, currentTriage, busyId, skippedIds.length, handleVote, handleSkipTriage, handleUndoSkip]);

  async function copyShortlist() {
    const picks = sortList(openList.filter((h) => h.isSelected || h.voteCount > 0)).slice(0, 12);
    if (picks.length === 0) {
      onToast('No voted hackathons to copy yet.', 'warn');
      return;
    }
    const lines = [
      'HackCrew Shortlist',
      `Threshold: ${voteThreshold} votes`,
      '',
      ...picks.map((h) => {
        const tag = h.isSelected ? '[Selected]' : `[${h.voteCount}/${voteThreshold}]`;
        const due = h.submissionDeadline ? formatDateShort(h.submissionDeadline) : 'TBD';
        const prize = h.prizeText ? ` · ${h.prizeText}` : '';
        return `- ${tag} ${h.name} (${h.organiser}) · due ${due}${prize}`;
      }),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      onToast('Shortlist copied to clipboard.', 'ok');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onToast('Could not access clipboard.', 'error');
    }
  }

  const hasFilters = search.trim().length > 0 || format !== 'all' || majorOnly || includeArchive;

  const tabs: Array<{ id: VotesTab; label: string; count?: number }> = [
    { id: 'split', label: 'Side-by-side' },
    { id: 'voted', label: 'Voted', count: votedList.length },
    { id: 'unvoted', label: 'Not voted', count: unvotedList.length },
    { id: 'selected', label: 'Selected', count: selectedList.length },
    { id: 'triage', label: 'Quick triage', count: triageQueue.length },
  ];

  return (
    <div className="space-y-7 pb-10">
      {/* Header */}
      <ScrollReveal>
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-1)]">
              Crew Voting Hub
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[var(--ink)]">
              Voted vs not voted
            </h1>
            <p className="text-sm text-[var(--muted)] max-w-2xl">
              Separate the events you&apos;ve backed from what still needs your call. {voteThreshold} of {maxMembers}{' '}
              crew votes locks a hackathon into <strong className="text-[var(--ink)]">Selected</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <motion.button
              type="button"
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.96 }}
              onClick={() => setSubTab('triage')}
              className="accent-btn min-h-[40px] px-4 rounded-lg text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              Quick triage
            </motion.button>
            <button
              type="button"
              onClick={copyShortlist}
              className="min-h-[40px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] hover:border-[var(--accent-1)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {copied ? <Check className="w-4 h-4 text-[var(--teal)]" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copied' : 'Copy shortlist'}
            </button>
            <button
              type="button"
              onClick={onBackToBoard}
              className="min-h-[40px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-sm font-medium text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer transition-colors"
            >
              Full board
            </button>
          </div>
        </div>
      </ScrollReveal>

      {/* Summary KPI Row */}
      <ScrollReveal delay={0.04}>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <button
            type="button"
            onClick={() => {
              setVotedScope('mine');
              setSubTab('voted');
            }}
            className="text-left rounded-xl hc-glass border border-[var(--line)] hover:border-[var(--accent-1)] p-4 space-y-1.5 transition-all hover:-translate-y-0.5 cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs text-[var(--muted)]">
              <span>You voted</span>
              <CheckCircle2 className="w-4 h-4 text-[var(--accent-1)]" />
            </div>
            <div className="font-display text-3xl font-bold tabular-nums text-[var(--ink)]">{stats.myVoted}</div>
            <div className="text-xs text-[var(--muted)] tabular-nums">
              {stats.pctVoted}% of {stats.totalOpen} open
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setUnvotedScope(stats.waitingOnYou > 0 ? 'waiting' : 'all');
              setSubTab('unvoted');
            }}
            className="text-left rounded-xl hc-glass border border-[var(--line)] hover:border-[var(--accent-1)] p-4 space-y-1.5 transition-all hover:-translate-y-0.5 cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs text-[var(--muted)]">
              <span>Not voted yet</span>
              <CircleDashed className="w-4 h-4 text-[var(--muted)]" />
            </div>
            <div className="font-display text-3xl font-bold tabular-nums text-[var(--ink)]">{stats.notVoted}</div>
            <div className="text-xs text-[var(--accent-1)] tabular-nums font-medium">
              {stats.waitingOnYou > 0
                ? `${stats.waitingOnYou} with crew votes waiting`
                : 'No crew votes waiting'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setVotedScope('team');
              setSortBy('consensus');
              setSubTab('voted');
            }}
            className="text-left rounded-xl hc-glass border border-[var(--line)] hover:border-[var(--accent-1)] p-4 space-y-1.5 transition-all hover:-translate-y-0.5 cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs text-[var(--muted)]">
              <span>Close to Selected</span>
              <Flame className="w-4 h-4 text-amber-500" />
            </div>
            <div className="font-display text-3xl font-bold tabular-nums text-[var(--ink)]">
              {stats.closeToSelected}
            </div>
            <div className="text-xs text-[var(--muted)] tabular-nums">
              {Math.max(1, voteThreshold - 2)}–{Math.max(1, voteThreshold - 1)} votes so far
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('selected')}
            className="text-left rounded-xl hc-glass border border-[var(--line)] hover:border-[var(--teal)] p-4 space-y-1.5 transition-all hover:-translate-y-0.5 cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs text-[var(--muted)]">
              <span>Selected</span>
              <Trophy className="w-4 h-4 text-[var(--teal)]" />
            </div>
            <div className="font-display text-3xl font-bold tabular-nums text-[var(--ink)]">{stats.selected}</div>
            <div className="text-xs text-[var(--teal)] font-medium">Ready for Team space</div>
          </button>
        </div>
      </ScrollReveal>

      {/* Filter & View Bar */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-[var(--line)] overflow-x-auto no-scrollbar">
          {tabs.map((t) => {
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`relative pb-3 text-[15px] font-semibold whitespace-nowrap cursor-pointer tabular-nums transition-colors inline-flex items-center gap-1.5 ${
                  active ? 'text-[var(--ink)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {t.id === 'split' && <Layers className="w-4 h-4" />}
                <span>{t.label}</span>
                {typeof t.count === 'number' && (
                  <span className={`text-xs ${active ? 'text-[var(--accent-1)]' : 'text-[var(--muted)]'}`}>
                    ({t.count})
                  </span>
                )}
                {active && (
                  <motion.span
                    layoutId="votes-subtab-underline"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="accent-underline absolute bottom-[-1px] left-0 right-0 h-[2px]"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Search + Filter controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md min-w-0">
            <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, organiser, location, or tag..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-sm text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent-1)]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Format filter"
              value={format}
              onChange={(e) => setFormat(e.target.value as FormatFilter)}
              className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-xs sm:text-sm text-[var(--ink)] cursor-pointer"
            >
              <option value="all">All formats</option>
              <option value="online">Online</option>
              <option value="in-person">In-person</option>
            </select>

            <select
              aria-label="Sort hackathons"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-xs sm:text-sm text-[var(--ink)] cursor-pointer"
            >
              <option value="consensus">Closest to Selected</option>
              <option value="deadline">Soonest deadline</option>
              <option value="votes">Most votes</option>
              <option value="prize">Biggest prize</option>
              <option value="newest">Newest</option>
            </select>

            <button
              type="button"
              onClick={() => setMajorOnly((v) => !v)}
              className={`h-9 px-3 rounded-lg border text-xs sm:text-sm font-medium cursor-pointer transition-colors ${
                majorOnly
                  ? 'border-[var(--accent-1)] text-[var(--accent-1)] bg-[var(--accent-1)]/10'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Major only
            </button>

            <button
              type="button"
              onClick={() => setIncludeArchive((v) => !v)}
              className={`h-9 px-3 rounded-lg border text-xs sm:text-sm font-medium cursor-pointer transition-colors ${
                includeArchive
                  ? 'border-[var(--ink)] text-[var(--ink)] bg-[var(--surface)]'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Include closed
            </button>

            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setFormat('all');
                  setMajorOnly(false);
                  setIncludeArchive(false);
                }}
                className="h-9 px-2.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] inline-flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Sub-scope switchers for Voted / Not voted */}
        {(subTab === 'voted' || subTab === 'split') && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[var(--muted)] font-medium mr-1">Voted column:</span>
            <button
              type="button"
              onClick={() => setVotedScope('mine')}
              className={`px-3 py-1 rounded-md border font-medium cursor-pointer transition-colors ${
                votedScope === 'mine'
                  ? 'border-[var(--accent-1)] text-[var(--ink)] bg-[var(--accent-1)]/12'
                  : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              My votes ({openList.filter((h) => h.hasVoted).length})
            </button>
            <button
              type="button"
              onClick={() => setVotedScope('team')}
              className={`px-3 py-1 rounded-md border font-medium cursor-pointer transition-colors ${
                votedScope === 'team'
                  ? 'border-[var(--accent-1)] text-[var(--ink)] bg-[var(--accent-1)]/12'
                  : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Any crew vote ({openList.filter((h) => h.voteCount > 0 || h.isSelected).length})
            </button>

            {subTab === 'split' && (
              <>
                <span className="text-[var(--muted)] font-medium ml-3 mr-1">Not voted column:</span>
                <button
                  type="button"
                  onClick={() => setUnvotedScope('all')}
                  className={`px-3 py-1 rounded-md border font-medium cursor-pointer transition-colors ${
                    unvotedScope === 'all'
                      ? 'border-[var(--accent-1)] text-[var(--ink)] bg-[var(--accent-1)]/12'
                      : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setUnvotedScope('waiting')}
                  className={`px-3 py-1 rounded-md border font-medium cursor-pointer transition-colors ${
                    unvotedScope === 'waiting'
                      ? 'border-[var(--accent-1)] text-[var(--ink)] bg-[var(--accent-1)]/12'
                      : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  Waiting on you ({stats.waitingOnYou})
                </button>
              </>
            )}
          </div>
        )}

        {subTab === 'unvoted' && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setUnvotedScope('all')}
              className={`px-3 py-1 rounded-md border font-medium cursor-pointer transition-colors ${
                unvotedScope === 'all'
                  ? 'border-[var(--accent-1)] text-[var(--ink)] bg-[var(--accent-1)]/12'
                  : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              All unvoted ({stats.notVoted})
            </button>
            <button
              type="button"
              onClick={() => setUnvotedScope('waiting')}
              className={`px-3 py-1 rounded-md border font-medium cursor-pointer transition-colors ${
                unvotedScope === 'waiting'
                  ? 'border-[var(--accent-1)] text-[var(--ink)] bg-[var(--accent-1)]/12'
                  : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Crew waiting on you ({stats.waitingOnYou})
            </button>
          </div>
        )}
      </div>

      {/* Main Content */}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-40 rounded-xl skeleton-pulse border border-[var(--line)]" />
          ))}
        </div>
      ) : subTab === 'split' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Left column: Voted */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-2.5">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[var(--accent-1)]" />
                <h2 className="font-display text-xl font-bold text-[var(--ink)]">
                  {votedScope === 'mine' ? 'Your votes' : 'Crew voted'}
                </h2>
                <span className="text-xs font-semibold text-[var(--muted)] tabular-nums">({votedList.length})</span>
              </div>
              <div className="flex items-center gap-2.5">
                {missingVotedReviewCount > 0 && (
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => handleBatchAnalyze(votedScope)}
                    className="px-2.5 py-1 rounded-md border border-[var(--accent-1)]/50 bg-[var(--surface)] text-xs font-semibold text-[var(--ink)] hover:bg-[var(--accent-1)]/12 inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 transition-colors"
                  >
                    {batchBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-1)]" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-[var(--accent-1)]" />
                    )}
                    <span>{batchBusy ? 'Analyzing...' : `Analyze (${missingVotedReviewCount})`}</span>
                  </button>
                )}
                {votedList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSubTab('voted')}
                    className="text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] underline cursor-pointer"
                  >
                    Open full page
                  </button>
                )}
              </div>
            </div>

            {votedList.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--line)] bg-[var(--surface)]/60 p-8 text-center space-y-2">
                <Inbox className="w-6 h-6 text-[var(--muted)] mx-auto" />
                <p className="text-sm font-medium text-[var(--ink)]">No voted hackathons yet</p>
                <p className="text-xs text-[var(--muted)]">
                  Vote on cards on the right or launch Quick triage to pick your favorites.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {votedList.slice(0, splitLimit).map((h) => (
                  <VoteCard
                    key={h.id}
                    hackathon={h}
                    members={members}
                    voteThreshold={voteThreshold}
                    maxMembers={maxMembers}
                    nowMs={nowMs}
                    busy={busyId === h.id}
                    review={getReviewFor(h)}
                    reviewLoading={Boolean(reviewBusyIds[h.id])}
                    showAiReview
                    isCompared={compareIds.includes(h.id)}
                    compact
                    onVote={handleVote}
                    onAnalyze={(id, force) => handleAnalyze(id, force, false)}
                    onToggleCompare={toggleCompare}
                    onOpenTeamSpace={onOpenTeamSpace}
                  />
                ))}
                {votedList.length > splitLimit && (
                  <button
                    type="button"
                    onClick={() => setSplitLimit((n) => n + 12)}
                    className="w-full min-h-[40px] rounded-lg border border-[var(--line)] bg-[var(--surface)] text-xs font-medium text-[var(--ink)] hover:border-[var(--accent-1)] cursor-pointer"
                  >
                    Show more ({votedList.length - splitLimit} remaining)
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Right column: Not Voted */}
          <section className="space-y-3">
            <div className="flex items-center justify-between border-b border-[var(--line)] pb-2.5">
              <div className="flex items-center gap-2">
                <CircleDashed className="w-4 h-4 text-[var(--muted)]" />
                <h2 className="font-display text-xl font-bold text-[var(--ink)]">
                  {unvotedScope === 'waiting' ? 'Waiting on your vote' : 'Not voted yet'}
                </h2>
                <span className="text-xs font-semibold text-[var(--muted)] tabular-nums">({unvotedList.length})</span>
              </div>
              {unvotedList.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSubTab('unvoted')}
                  className="text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] underline cursor-pointer"
                >
                  Open full page
                </button>
              )}
            </div>

            {unvotedList.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--teal)]/50 bg-[var(--surface)]/60 p-8 text-center space-y-2">
                <CheckCircle2 className="w-6 h-6 text-[var(--teal)] mx-auto" />
                <p className="text-sm font-medium text-[var(--ink)]">All caught up!</p>
                <p className="text-xs text-[var(--muted)]">
                  {unvotedScope === 'waiting'
                    ? 'You have already weighed in on every hackathon teammates voted for.'
                    : 'No unvoted hackathons match your current filters.'}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {unvotedList.slice(0, splitLimit).map((h) => (
                  <VoteCard
                    key={h.id}
                    hackathon={h}
                    members={members}
                    voteThreshold={voteThreshold}
                    maxMembers={maxMembers}
                    nowMs={nowMs}
                    busy={busyId === h.id}
                    review={getReviewFor(h)}
                    reviewLoading={Boolean(reviewBusyIds[h.id])}
                    showAiReview={h.voteCount > 0 || h.isSelected}
                    isCompared={compareIds.includes(h.id)}
                    compact
                    onVote={handleVote}
                    onAnalyze={(id, force) => handleAnalyze(id, force, false)}
                    onToggleCompare={toggleCompare}
                    onOpenTeamSpace={onOpenTeamSpace}
                  />
                ))}
                {unvotedList.length > splitLimit && (
                  <button
                    type="button"
                    onClick={() => setSplitLimit((n) => n + 12)}
                    className="w-full min-h-[40px] rounded-lg border border-[var(--line)] bg-[var(--surface)] text-xs font-medium text-[var(--ink)] hover:border-[var(--accent-1)] cursor-pointer"
                  >
                    Show more ({unvotedList.length - splitLimit} remaining)
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      ) : subTab === 'triage' ? (
        <div className="max-w-2xl mx-auto space-y-5">
          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span className="tabular-nums">
              {triageQueue.length} unvoted left · {skippedIds.length} skipped this session
            </span>
            <span className="hidden sm:inline">Shortcuts: V vote · S / → skip · ← undo</span>
          </div>

          <AnimatePresence mode="wait">
            {currentTriage ? (
              <motion.div
                key={currentTriage.id}
                initial={{ opacity: 0, x: 24, scale: 0.98 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: -24, scale: 0.98 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="rounded-2xl hc-glass border border-[var(--line)] p-6 sm:p-8 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--ink)]">{currentTriage.organiser}</span>
                      <span>·</span>
                      <span>{currentTriage.format === 'online' ? 'Online' : currentTriage.location || 'In-person'}</span>
                      <span>·</span>
                      <span>{currentTriage.source}</span>
                    </div>
                    {currentTriage.isUrgent && (
                      <span className="text-[var(--urgent)] font-semibold">Closing in &lt;48h</span>
                    )}
                  </div>

                  <div className="space-y-2">
                    <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--ink)]">
                      {currentTriage.name}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--muted)] tabular-nums">
                      <span className="font-medium text-[var(--ink)]">
                        {currentTriage.submissionDeadline ? (
                          <>
                            <LiveCountdown
                              iso={currentTriage.submissionDeadline}
                              fallbackNowMs={nowMs}
                              className="font-mono"
                            />
                            {` · due ${formatDateShort(currentTriage.submissionDeadline)}`}
                          </>
                        ) : (
                          'Deadline TBD'
                        )}
                      </span>
                      {currentTriage.prizeText && (
                        <>
                          <span>·</span>
                          <span className="font-display font-bold text-[var(--ink)]">{currentTriage.prizeText}</span>
                        </>
                      )}
                    </div>
                  </div>

                  {currentTriage.summary && (
                    <p className="text-sm text-[var(--muted)] leading-relaxed">{currentTriage.summary}</p>
                  )}

                  {currentTriage.categories.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {currentTriage.categories.map((cat) => (
                        <span
                          key={cat}
                          className="px-2.5 py-1 rounded-md border border-[var(--line)] bg-[var(--bg)]/60 text-xs text-[var(--ink)]"
                        >
                          {cat}
                        </span>
                      ))}
                    </div>
                  )}

                  <VoteProgressDots
                    hackathon={currentTriage}
                    members={members}
                    voteThreshold={voteThreshold}
                    maxMembers={maxMembers}
                  />

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--line)]">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleUndoSkip}
                        disabled={skippedIds.length === 0}
                        className="min-h-[42px] px-3 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                      >
                        <ChevronLeft className="w-4 h-4" />
                        Back
                      </button>
                      <button
                        type="button"
                        onClick={handleSkipTriage}
                        className="min-h-[42px] px-4 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] hover:border-[var(--ink)] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <SkipForward className="w-4 h-4" />
                        Skip
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {safeExternalHref(currentTriage.officialUrl) && (
                        <a
                          href={safeExternalHref(currentTriage.officialUrl)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[42px] px-3.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] inline-flex items-center gap-1"
                        >
                          Rules
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.03 }}
                        whileTap={{ scale: 0.95 }}
                        disabled={busyId === currentTriage.id}
                        onClick={() => handleVote(currentTriage.id)}
                        className="accent-btn min-h-[42px] px-6 rounded-lg text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <Check className="w-4 h-4" />
                        Vote for this
                      </motion.button>
                    </div>
                  </div>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="triage-done"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                className="rounded-2xl hc-glass border border-[var(--teal)]/50 p-10 text-center space-y-4"
              >
                <CheckCircle2 className="w-9 h-9 text-[var(--teal)] mx-auto" />
                <div className="space-y-1">
                  <h3 className="font-display text-2xl font-bold text-[var(--ink)]">Queue cleared!</h3>
                  <p className="text-sm text-[var(--muted)]">
                    {skippedIds.length > 0
                      ? `You skipped ${skippedIds.length} event${skippedIds.length === 1 ? '' : 's'} during this session.`
                      : 'Every matching open hackathon has your vote.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  {skippedIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSkippedIds([])}
                      className="accent-btn min-h-[40px] px-4 rounded-lg text-sm font-semibold cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <ChevronRight className="w-4 h-4" />
                      Review skipped
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSubTab('voted')}
                    className="min-h-[40px] px-4 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] cursor-pointer"
                  >
                    View my votes
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ) : (
        /* Full single-list view: Voted, Not voted, or Selected */
        (() => {
          const activeList = subTab === 'voted' ? votedList : subTab === 'unvoted' ? unvotedList : selectedList;
          if (activeList.length === 0) {
            return (
              <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-10 text-center space-y-2.5">
                <Inbox className="w-7 h-7 text-[var(--muted)] mx-auto" />
                <h3 className="font-display text-xl font-bold text-[var(--ink)]">
                  {subTab === 'selected'
                    ? 'No Selected hackathons yet'
                    : subTab === 'voted'
                      ? 'No voted hackathons match'
                      : 'No unvoted hackathons match'}
                </h3>
                <p className="text-sm text-[var(--muted)]">
                  {subTab === 'selected'
                    ? `Once an event reaches ${voteThreshold} votes, it appears here with a Team space shortcut.`
                    : 'Adjust your filters or switch tabs to keep exploring.'}
                </p>
              </div>
            );
          }
          return (
            <div className="space-y-3.5">
              {((subTab === 'voted' && missingVotedReviewCount > 0) ||
                (subTab === 'selected' && missingSelectedReviewCount > 0)) && (
                <div className="rounded-xl hc-glass border border-[var(--line)] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs sm:text-sm text-[var(--muted)]">
                    <strong className="text-[var(--ink)]">
                      {subTab === 'selected' ? missingSelectedReviewCount : missingVotedReviewCount}
                    </strong>{' '}
                    {subTab === 'selected' ? 'selected' : 'voted'} hackathon
                    {(subTab === 'selected' ? missingSelectedReviewCount : missingVotedReviewCount) === 1
                      ? ' is'
                      : 's are'}{' '}
                    missing CrewPilot pros &amp; cons.
                  </div>
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => handleBatchAnalyze(subTab === 'selected' ? 'team' : votedScope)}
                    className="accent-btn min-h-[36px] px-3.5 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {batchBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    <span>{batchBusy ? 'Analyzing batch...' : 'Analyze missing (up to 3)'}</span>
                  </button>
                </div>
              )}
              {activeList.slice(0, listLimit).map((h) => (
                <VoteCard
                  key={h.id}
                  hackathon={h}
                  members={members}
                  voteThreshold={voteThreshold}
                  maxMembers={maxMembers}
                  nowMs={nowMs}
                  busy={busyId === h.id}
                  review={getReviewFor(h)}
                  reviewLoading={Boolean(reviewBusyIds[h.id])}
                  showAiReview={subTab === 'voted' || subTab === 'selected' || h.hasVoted || h.voteCount > 0 || h.isSelected}
                  isCompared={compareIds.includes(h.id)}
                  onVote={handleVote}
                  onAnalyze={(id, force) => handleAnalyze(id, force, false)}
                  onToggleCompare={toggleCompare}
                  onOpenTeamSpace={onOpenTeamSpace}
                />
              ))}
              {activeList.length > listLimit && (
                <div className="pt-2 text-center">
                  <button
                    type="button"
                    onClick={() => setListLimit((n) => n + 25)}
                    className="min-h-[42px] px-6 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] hover:border-[var(--accent-1)] cursor-pointer"
                  >
                    Load more ({activeList.length - listLimit} remaining)
                  </button>
                </div>
              )}
            </div>
          );
        })()
      )}

      {/* Crew Voting Participation Strip */}
      {members.length > 0 && (
        <ScrollReveal delay={0.08}>
          <section className="rounded-xl hc-glass border border-[var(--line)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[var(--accent-1)]" />
                <h2 className="font-display text-lg font-bold text-[var(--ink)]">Crew participation</h2>
              </div>
              <span className="text-xs text-[var(--muted)] tabular-nums">
                {members.length} of {maxMembers} seats claimed · {stats.totalOpen} open events
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {crewParticipation.map(({ member, votes, pct }) => (
                <div
                  key={member.id}
                  className="rounded-lg border border-[var(--line)] bg-[var(--bg)]/50 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-full bg-[var(--surface)] border border-[var(--line)] flex items-center justify-center text-xs font-bold text-[var(--ink)] shrink-0">
                        {initials(member.displayName)}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[var(--ink)] truncate">{member.displayName}</div>
                        <div className="text-xs text-[var(--muted)] truncate">{member.role}</div>
                      </div>
                    </div>
                    <span className="font-display font-bold text-sm tabular-nums text-[var(--ink)] shrink-0">
                      {votes}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[var(--line)] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${votes > 0 ? Math.max(6, pct) : 0}%`,
                        background: 'linear-gradient(90deg, var(--accent-1), var(--accent-2))',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </ScrollReveal>
      )}

      {/* Floating Comparison Tray */}
      <AnimatePresence>
        {comparedHackathons.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-40 rounded-xl border border-[var(--line)] bg-[var(--surface)] shadow-xl px-4 py-2.5 flex items-center gap-3 max-w-[92vw]"
          >
            <Scale className="w-4 h-4 text-[var(--accent-1)] shrink-0" />
            <span className="text-xs sm:text-sm font-medium text-[var(--ink)] whitespace-nowrap">
              {comparedHackathons.length}/3 selected to compare
            </span>
            <button
              type="button"
              onClick={() => setCompareOpen(true)}
              disabled={comparedHackathons.length < 2}
              className="accent-btn h-8 px-3.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-45 whitespace-nowrap"
            >
              Compare now
            </button>
            <button
              type="button"
              onClick={() => setCompareIds([])}
              aria-label="Clear comparison"
              className="w-7 h-7 rounded-md text-[var(--muted)] hover:text-[var(--ink)] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Side-by-Side Comparison Modal */}
      <AnimatePresence>
        {compareOpen && comparedHackathons.length >= 2 && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={() => setCompareOpen(false)}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Compare hackathons"
              initial={{ opacity: 0, scale: 0.97, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 8 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-5xl max-h-[86vh] rounded-xl border border-[var(--line)] bg-[var(--surface)] shadow-2xl flex flex-col overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-[var(--line)] flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-bold text-[var(--ink)]">Side-by-side comparison</h2>
                  <p className="text-xs text-[var(--muted)]">
                    Compare deadlines, prizes, crew support, and CrewPilot pros &amp; cons.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCompareOpen(false)}
                  aria-label="Close comparison"
                  className="w-8 h-8 rounded-lg border border-[var(--line)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="overflow-auto p-5">
                <table className="w-full border-collapse text-sm min-w-[640px]">
                  <thead>
                    <tr className="border-b border-[var(--line)]">
                      <th className="text-left py-2.5 pr-4 w-36 text-xs font-semibold text-[var(--muted)]">Metric</th>
                      {comparedHackathons.map((h) => (
                        <th key={h.id} className="text-left py-2.5 px-3 align-top">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-display font-bold text-base text-[var(--ink)] leading-snug">
                                {h.name}
                              </div>
                              <div className="text-xs font-normal text-[var(--muted)]">{h.organiser}</div>
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleCompare(h.id)}
                              className="text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer shrink-0"
                              aria-label={`Remove ${h.name}`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]/70 text-xs">
                    <tr>
                      <td className="py-3 pr-4 font-semibold text-[var(--muted)]">Crew votes</td>
                      {comparedHackathons.map((h) => (
                        <td key={h.id} className="py-3 px-3 font-mono tabular-nums text-[var(--ink)]">
                          {h.voteCount} / {voteThreshold} {h.isSelected ? '· Selected' : ''}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 font-semibold text-[var(--muted)]">Deadline</td>
                      {comparedHackathons.map((h) => (
                        <td key={h.id} className="py-3 px-3 font-mono tabular-nums text-[var(--ink)]">
                          {h.submissionDeadline ? formatDateShort(h.submissionDeadline) : 'TBD'}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 font-semibold text-[var(--muted)]">Prize pool</td>
                      {comparedHackathons.map((h) => (
                        <td key={h.id} className="py-3 px-3 font-semibold text-[var(--ink)] tabular-nums">
                          {h.prizeText || 'Not listed'}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 font-semibold text-[var(--muted)]">Format</td>
                      {comparedHackathons.map((h) => (
                        <td key={h.id} className="py-3 px-3 text-[var(--ink)]">
                          {h.format === 'online' ? 'Online' : h.location || 'In-person'}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 font-semibold text-[var(--muted)]">Participants</td>
                      {comparedHackathons.map((h) => (
                        <td key={h.id} className="py-3 px-3 font-mono tabular-nums text-[var(--ink)]">
                          {h.participantCount && h.participantCount > 0
                            ? h.participantCount.toLocaleString()
                            : 'Unknown'}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 font-semibold text-[var(--muted)] align-top">CrewPilot verdict</td>
                      {comparedHackathons.map((h) => {
                        const r = getReviewFor(h);
                        return (
                          <td key={h.id} className="py-3 px-3 align-top text-[var(--ink)]">
                            {r ? (
                              <div className="space-y-1">
                                <span
                                  className={`font-semibold ${
                                    r.verdict === 'strong'
                                      ? 'text-[var(--teal)]'
                                      : r.verdict === 'risky'
                                        ? 'text-[var(--urgent)]'
                                        : 'text-[var(--accent-1)]'
                                  }`}
                                >
                                  {r.verdict === 'strong'
                                    ? 'Strong pick'
                                    : r.verdict === 'risky'
                                      ? 'Risky bet'
                                      : 'Balanced bet'}
                                </span>
                                <p className="text-[var(--muted)] leading-snug">{r.summary}</p>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={Boolean(reviewBusyIds[h.id])}
                                onClick={() => handleAnalyze(h.id, false, false)}
                                className="underline text-[var(--accent-1)] font-medium cursor-pointer disabled:opacity-50"
                              >
                                {reviewBusyIds[h.id] ? 'Analyzing...' : 'Generate pros & cons'}
                              </button>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 font-semibold text-[var(--teal)] align-top">Why it&apos;s good</td>
                      {comparedHackathons.map((h) => {
                        const r = getReviewFor(h);
                        return (
                          <td key={h.id} className="py-3 px-3 align-top text-[var(--ink)]">
                            {r ? (
                              <ul className="space-y-1 leading-snug">
                                {r.pros.map((p, i) => (
                                  <li key={i}>+ {p}</li>
                                ))}
                              </ul>
                            ) : (
                              <span className="text-[var(--muted)]">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 font-semibold text-[var(--urgent)] align-top">Why it could be bad</td>
                      {comparedHackathons.map((h) => {
                        const r = getReviewFor(h);
                        return (
                          <td key={h.id} className="py-3 px-3 align-top text-[var(--ink)]">
                            {r ? (
                              <ul className="space-y-1 leading-snug">
                                {r.cons.map((c, i) => (
                                  <li key={i}>− {c}</li>
                                ))}
                              </ul>
                            ) : (
                              <span className="text-[var(--muted)]">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 font-semibold text-[var(--muted)] align-top">Best build angle</td>
                      {comparedHackathons.map((h) => {
                        const r = getReviewFor(h);
                        return (
                          <td key={h.id} className="py-3 px-3 align-top text-[var(--muted)] leading-snug">
                            {r?.bestFit || '—'}
                          </td>
                        );
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
