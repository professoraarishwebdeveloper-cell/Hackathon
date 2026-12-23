import { useEffect, useState, type FormEvent } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Video,
  VideoOff,
  Copy,
  CalendarPlus,
  Send,
  AlertCircle,
  Pin,
  BarChart2,
  Timer,
  Play,
  Pause,
  RotateCcw,
  Heart,
  Lightbulb,
  CheckSquare,
  Square,
  Shuffle,
  Check,
  Activity,
  Link as LinkIcon,
  ExternalLink,
  ThumbsUp,
} from 'lucide-react';
import { apiFetch, ApiError, formatClock, formatDateShort, formatRelativeTime, initials, safeExternalHref } from '../lib/api';
import type {
  ActivityEntry,
  ChecklistItem,
  Hackathon,
  Idea,
  Member,
  Poll,
  SharedNote,
  Shoutout,
  SubmissionItem,
  TeamMessage,
  TimerState,
} from '../types';

interface TeamSpaceData {
  members: Member[];
  selectedHackathons: Hackathon[];
  activeHackathon: Hackathon | null;
  messages: TeamMessage[];
  notes: SharedNote[];
  polls: Poll[];
  shoutouts: Shoutout[];
  ideas: Idea[];
  checklist: ChecklistItem[];
  timers: { focus: TimerState; pitch: TimerState };
  selectedTeamName: string;
  activity: ActivityEntry[];
  myOpenTasks: Array<{ id: number; title: string; status: string }>;
}

interface TeamSpaceProps {
  initialHackathonId: number | null;
  currentUser: Member;
  onToast: (msg: string, tone?: 'ok' | 'warn' | 'error') => void;
  pollTick: number;
}

const ADJECTIVES = ['Turbo', 'Amber', 'Midnight', 'Pixel', 'Copper', 'Citrus', 'Nimble', 'Solar', 'Velvet', 'Atomic'];
const NOUNS = ['Foundry', 'Circuit', 'Spark', 'Bench', 'Brigade', 'Craft', 'Kernel', 'Guild', 'Pulse', 'Shift'];
const REACTIONS = ['👍', '🔥', '🚀', '❤️', '🎉', '👀'];

function randomTeamName(): string {
  const a = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const n = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  return `${a} ${n}`;
}

function useSyncedSeconds(timer: TimerState | undefined): number {
  const [secs, setSecs] = useState(timer?.remainingSeconds ?? 0);
  useEffect(() => {
    if (!timer) return;
    if (!timer.isRunning || !timer.endsAt) {
      setSecs(timer.remainingSeconds);
      return;
    }
    const offset = new Date(timer.serverNow).getTime() - Date.now();
    const update = () => {
      const left = Math.max(0, Math.ceil((new Date(timer.endsAt!).getTime() - (Date.now() + offset)) / 1000));
      setSecs(left);
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [timer?.isRunning, timer?.endsAt, timer?.remainingSeconds, timer?.serverNow]);
  return secs;
}

export function TeamSpace({ initialHackathonId, currentUser, onToast, pollTick }: TeamSpaceProps) {
  const [data, setData] = useState<TeamSpaceData | null>(null);
  const [submissions, setSubmissions] = useState<SubmissionItem[]>([]);
  const [selectedHackId, setSelectedHackId] = useState<number | null>(initialHackathonId);
  const [section, setSection] = useState<'feed' | 'brainstorm' | 'timers' | 'submissions'>('feed');
  const [jitsiExpanded, setJitsiExpanded] = useState(false);

  // Forms
  const [msgText, setMsgText] = useState('');
  const [stuckOpen, setStuckOpen] = useState(false);
  const [stuckTask, setStuckTask] = useState('');
  const [stuckNote, setStuckNote] = useState('');

  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [noteLink, setNoteLink] = useState('');

  const [pollQ, setPollQ] = useState('');
  const [pollA, setPollA] = useState('');
  const [pollB, setPollB] = useState('');

  const [shoutTo, setShoutTo] = useState('');
  const [shoutMsg, setShoutMsg] = useState('');

  const [ideaTitle, setIdeaTitle] = useState('');
  const [ideaBody, setIdeaBody] = useState('');
  const [ideaColor, setIdeaColor] = useState<'amber' | 'coral' | 'mint' | 'sky'>('amber');

  const [checkLabel, setCheckLabel] = useState('');
  const [checkCat, setCheckCat] = useState<'Submission' | 'Judging Criteria'>('Submission');

  const [candidateName, setCandidateName] = useState(randomTeamName);

  // Submission tracker draft edits keyed by hackathonId
  const [subDrafts, setSubDrafts] = useState<
    Record<number, { repoUrl: string; demoUrl: string; deckUrl: string; notes: string }>
  >({});

  useEffect(() => {
    if (initialHackathonId) setSelectedHackId(initialHackathonId);
  }, [initialHackathonId]);

  async function loadAll() {
    try {
      const qs = selectedHackId ? `?hackathonId=${selectedHackId}` : '';
      const [ts, subs] = await Promise.all([
        apiFetch<TeamSpaceData>(`/api/team-space${qs}`),
        apiFetch<{ submissions: SubmissionItem[] }>('/api/submissions'),
      ]);
      setData(ts);
      setSubmissions(subs.submissions);
      setSubDrafts((prev) => {
        const next = { ...prev };
        for (const s of subs.submissions) {
          if (!next[s.hackathonId]) {
            next[s.hackathonId] = {
              repoUrl: s.repoUrl,
              demoUrl: s.demoUrl,
              deckUrl: s.deckUrl,
              notes: s.notes,
            };
          }
        }
        return next;
      });
      if (!shoutTo && ts.members.length > 0) {
        const other = ts.members.find((m) => m.id !== currentUser.id) || ts.members[0];
        setShoutTo(String(other.id));
      }
      if (!stuckTask && ts.myOpenTasks.length > 0) {
        setStuckTask(ts.myOpenTasks[0].title);
      }
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not load Team Space.', 'error');
    }
  }

  useEffect(() => {
    loadAll();
  }, [selectedHackId, pollTick]);

  const focusSecs = useSyncedSeconds(data?.timers.focus);
  const pitchSecs = useSyncedSeconds(data?.timers.pitch);
  const activeHack = data?.activeHackathon ?? null;
  const onlineCount = data?.members.filter((m) => m.isOnline).length ?? 0;

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      onToast(`${label} copied.`, 'ok');
    } catch {
      onToast(`Unable to copy ${label.toLowerCase()}.`, 'warn');
    }
  }

  async function postMessage(e: FormEvent) {
    e.preventDefault();
    if (!msgText.trim()) return;
    try {
      const res = await apiFetch<{ status: string; moderation: { reason: string } }>('/api/team-space/messages', {
        method: 'POST',
        body: JSON.stringify({ content: msgText.trim(), hackathonId: activeHack?.id ?? null }),
      });
      setMsgText('');
      if (res.status === 'approved') {
        onToast('Message posted.', 'ok');
      } else {
        onToast(`Saved as ${res.status} for Admin review (${res.moderation.reason}).`, 'warn');
      }
      await loadAll();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Message blocked.', 'error');
    }
  }

  async function reactTo(msgId: number, emoji: string) {
    try {
      await apiFetch(`/api/team-space/messages/${msgId}/react`, {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      });
      await loadAll();
    } catch {
      // ignore transient error
    }
  }

  async function postStuck(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch<{ status: string; moderation: { reason: string } }>('/api/team-space/stuck', {
        method: 'POST',
        body: JSON.stringify({
          taskTitle: stuckTask.trim() || 'Current sprint task',
          note: stuckNote.trim(),
          hackathonId: activeHack?.id ?? null,
        }),
      });
      setStuckOpen(false);
      setStuckNote('');
      onToast(
        res.status === 'approved'
          ? 'Teammates notified that you need help.'
          : `Stuck alert saved as ${res.status} for Admin review.`,
        res.status === 'approved' ? 'ok' : 'warn'
      );
      await loadAll();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not post alert.', 'error');
    }
  }

  async function postNote(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch<{ status: string; moderation: { reason: string } }>('/api/team-space/notes', {
        method: 'POST',
        body: JSON.stringify({
          title: noteTitle.trim(),
          content: noteBody.trim(),
          linkUrl: noteLink.trim(),
          pinned: true,
          hackathonId: activeHack?.id ?? null,
        }),
      });
      setNoteTitle('');
      setNoteBody('');
      setNoteLink('');
      onToast(
        res.status === 'approved' ? 'Shared note saved.' : `Note saved as ${res.status} for Admin review.`,
        res.status === 'approved' ? 'ok' : 'warn'
      );
      await loadAll();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Note blocked.', 'error');
    }
  }

  async function createPoll(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch<{ status: string }>('/api/team-space/polls', {
        method: 'POST',
        body: JSON.stringify({
          question: pollQ.trim(),
          optionA: pollA.trim(),
          optionB: pollB.trim(),
          durationMinutes: 60,
          hackathonId: activeHack?.id ?? null,
        }),
      });
      setPollQ('');
      setPollA('');
      setPollB('');
      onToast(res.status === 'approved' ? 'Poll started!' : `Poll saved as ${res.status} for Admin review.`, res.status === 'approved' ? 'ok' : 'warn');
      await loadAll();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Poll blocked.', 'error');
    }
  }

  async function votePoll(pollId: number, choice: 'a' | 'b') {
    try {
      await apiFetch(`/api/team-space/polls/${pollId}/vote`, {
        method: 'POST',
        body: JSON.stringify({ choice }),
      });
      await loadAll();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not vote.', 'error');
    }
  }

  async function postShoutout(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch<{ status: string }>('/api/team-space/shoutouts', {
        method: 'POST',
        body: JSON.stringify({
          toUserId: Number(shoutTo),
          message: shoutMsg.trim(),
          hackathonId: activeHack?.id ?? null,
        }),
      });
      setShoutMsg('');
      onToast(res.status === 'approved' ? 'Shout-out sent!' : `Saved as ${res.status} for Admin review.`, res.status === 'approved' ? 'ok' : 'warn');
      await loadAll();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Shout-out blocked.', 'error');
    }
  }

  async function postIdea(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch<{ status: string }>('/api/team-space/ideas', {
        method: 'POST',
        body: JSON.stringify({
          title: ideaTitle.trim(),
          body: ideaBody.trim(),
          color: ideaColor,
          hackathonId: activeHack?.id ?? null,
        }),
      });
      setIdeaTitle('');
      setIdeaBody('');
      onToast(res.status === 'approved' ? 'Idea pinned!' : `Idea saved as ${res.status} for Admin review.`, res.status === 'approved' ? 'ok' : 'warn');
      await loadAll();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Idea blocked.', 'error');
    }
  }

  async function toggleIdeaVote(ideaId: number) {
    try {
      await apiFetch(`/api/team-space/ideas/${ideaId}/vote`, { method: 'POST' });
      await loadAll();
    } catch {
      // ignore
    }
  }

  async function addChecklist(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch<{ status: string }>('/api/team-space/checklist', {
        method: 'POST',
        body: JSON.stringify({
          label: checkLabel.trim(),
          category: checkCat,
          hackathonId: activeHack?.id ?? null,
        }),
      });
      setCheckLabel('');
      onToast(res.status === 'approved' ? 'Checklist item added.' : `Saved as ${res.status} for Admin review.`, res.status === 'approved' ? 'ok' : 'warn');
      await loadAll();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Item blocked.', 'error');
    }
  }

  async function toggleCheck(id: number) {
    try {
      await apiFetch(`/api/team-space/checklist/${id}/toggle`, { method: 'PATCH' });
      await loadAll();
    } catch {
      // ignore
    }
  }

  async function controlTimer(name: 'focus' | 'pitch', action: 'start' | 'pause' | 'reset') {
    try {
      await apiFetch(`/api/team-space/timers/${name}`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      await loadAll();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Timer update failed.', 'error');
    }
  }

  async function startJitsi() {
    if (!activeHack) {
      onToast('Select a hackathon first to start a call.', 'warn');
      return;
    }
    try {
      await apiFetch('/api/team-space/jitsi/start', {
        method: 'POST',
        body: JSON.stringify({ hackathonId: activeHack.id }),
      });
      setJitsiExpanded(true);
      await loadAll();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not start call.', 'error');
    }
  }

  async function endJitsi() {
    if (!activeHack) return;
    try {
      await apiFetch('/api/team-space/jitsi/end', {
        method: 'POST',
        body: JSON.stringify({ hackathonId: activeHack.id }),
      });
      setJitsiExpanded(false);
      await loadAll();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not end call.', 'error');
    }
  }

  async function acceptTeamName() {
    try {
      await apiFetch('/api/team-space/team-name', {
        method: 'POST',
        body: JSON.stringify({ name: candidateName }),
      });
      onToast(`Team name locked in: ${candidateName}`, 'ok');
      await loadAll();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not save team name.', 'error');
    }
  }

  async function saveSubmission(hackathonId: number) {
    const draft = subDrafts[hackathonId];
    if (!draft) return;
    try {
      await apiFetch(`/api/submissions/${hackathonId}`, {
        method: 'PUT',
        body: JSON.stringify(draft),
      });
      onToast('Submission links saved.', 'ok');
      await loadAll();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Invalid submission URL or note.', 'error');
    }
  }

  if (!data) {
    return (
      <div className="space-y-4">
        <div className="h-28 rounded-xl bg-[var(--surface)] border border-[var(--border)] skeleton-pulse" />
        <div className="h-72 rounded-xl bg-[var(--surface)] border border-[var(--border)] skeleton-pulse" />
      </div>
    );
  }

  const inviteText = `Join HackCrew for ${activeHack ? activeHack.name : 'our next hackathon'}! Open: ${window.location.origin}`;
  const ideaColors: Record<string, string> = {
    amber: 'bg-[#FEF3C7] dark:bg-[#3B3014] border-[#F59E0B]/40',
    coral: 'bg-[#FFE4E6] dark:bg-[#3E1C22] border-[#FB7185]/40',
    mint: 'bg-[#D1FAE5] dark:bg-[#133529] border-[#34D399]/40',
    sky: 'bg-[#E0F2FE] dark:bg-[#122E3D] border-[#38BDF8]/40',
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Team Home Banner: Online presence + Selected Hackathon + Video Call */}
      <section className="rounded-2xl p-5 sm:p-6 hc-glass border border-[var(--border)] space-y-5 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -left-16 w-64 h-64 rounded-full opacity-[0.12] blur-3xl"
          style={{ background: 'radial-gradient(circle, var(--accent-1), transparent 70%)' }}
        />
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 relative z-10">
          <div className="space-y-1">
            <div className="text-xs font-medium text-[var(--ink-muted)] flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[var(--selected)] font-semibold">
                <span className="relative flex h-2 w-2">
                  {onlineCount > 0 && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--online)] opacity-75" />
                  )}
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-[var(--online)]" />
                </span>
                {onlineCount} online now
              </span>
              {data.selectedTeamName && (
                <>
                  <span>·</span>
                  <span className="font-semibold text-[var(--ink)]">Team {data.selectedTeamName}</span>
                </>
              )}
            </div>
            <h1 className="font-display text-3xl font-extrabold tracking-tight">
              {activeHack ? activeHack.name : 'Team Space'}
            </h1>
            {activeHack && (
              <p className="text-sm text-[var(--ink-muted)] tabular-nums">
                {activeHack.organiser} · Due {formatDateShort(activeHack.submissionDeadline)}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {data.selectedHackathons.length > 1 && (
              <select
                value={activeHack?.id || ''}
                onChange={(e) => setSelectedHackId(Number(e.target.value))}
                className="min-h-[40px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
              >
                {data.selectedHackathons.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            )}

            {activeHack?.jitsiRoom ? (
              <>
                <button
                  type="button"
                  onClick={() => setJitsiExpanded((v) => !v)}
                  className="min-h-[40px] px-4 rounded-lg bg-[var(--selected)] text-white dark:text-[var(--bg)] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Video className="w-4 h-4" />
                  {jitsiExpanded ? 'Hide call' : 'Join call'}
                </button>
                <button
                  type="button"
                  onClick={endJitsi}
                  className="min-h-[40px] px-3 rounded-lg border border-[var(--urgent)]/40 text-[var(--urgent)] text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <VideoOff className="w-4 h-4" />
                  End
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={!activeHack}
                onClick={startJitsi}
                className="min-h-[40px] px-4 rounded-lg accent-gradient text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Video className="w-4 h-4" />
                Start call
              </button>
            )}

            <button
              type="button"
              onClick={() => setStuckOpen((v) => !v)}
              className="min-h-[40px] px-4 rounded-lg bg-[var(--urgent-soft)] text-[var(--urgent)] text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <AlertCircle className="w-4 h-4" />
              I&apos;m stuck
            </button>
          </div>
        </div>

        {/* Presence row + quick copy/calendar actions */}
        <div className="pt-4 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2.5">
            {data.members.map((m) => (
              <div
                key={m.id}
                className="inline-flex items-center gap-2 pr-3 py-1 pl-1 rounded-full bg-[var(--surface-subtle)] border border-[var(--border)] text-xs"
              >
                <span className="relative w-6 h-6 rounded-full bg-[var(--surface)] border border-[var(--border)] font-display font-bold flex items-center justify-center text-[10px]">
                  {initials(m.displayName)}
                  <span
                    className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[var(--surface-subtle)]"
                    style={{
                      backgroundColor: m.isStuck
                        ? 'var(--urgent)'
                        : m.isOnline
                        ? 'var(--online)'
                        : m.status === 'busy'
                        ? 'var(--busy)'
                        : 'var(--offline)',
                    }}
                  />
                </span>
                <span className="font-semibold">{m.displayName}</span>
                {m.isStuck && <span className="text-[var(--urgent)] font-semibold">stuck</span>}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeHack?.officialUrl && (
              <button
                type="button"
                onClick={() => copyText(activeHack.officialUrl, 'Sign-up link')}
                className="min-h-[34px] px-3 rounded-lg border border-[var(--border)] text-xs font-medium inline-flex items-center gap-1.5 hover:border-[var(--border-strong)] cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy sign-up link
              </button>
            )}
            <button
              type="button"
              onClick={() => copyText(inviteText, 'Team invite')}
              className="min-h-[34px] px-3 rounded-lg border border-[var(--border)] text-xs font-medium inline-flex items-center gap-1.5 hover:border-[var(--border-strong)] cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy invite
            </button>
            {activeHack?.submissionDeadline && (
              <a
                href={`/api/hackathons/${activeHack.id}/calendar.ics`}
                className="min-h-[34px] px-3 rounded-lg border border-[var(--border)] text-xs font-medium inline-flex items-center gap-1.5 hover:border-[var(--border-strong)]"
              >
                <CalendarPlus className="w-3.5 h-3.5" />
                .ics deadline
              </a>
            )}
          </div>
        </div>

        {/* Embedded Jitsi Video Call */}
        <AnimatePresence>
          {activeHack?.jitsiRoom && jitsiExpanded && (
            <motion.div
              initial={{ opacity: 0, height: 0, scale: 0.98 }}
              animate={{ opacity: 1, height: 'auto', scale: 1 }}
              exit={{ opacity: 0, height: 0, scale: 0.98 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="rounded-xl overflow-hidden border border-[var(--teal)]/70 bg-black shadow-[0_0_28px_rgba(91,184,174,0.28)]"
            >
              <iframe
                title="HackCrew Jitsi Video Call"
                src={`https://meet.jit.si/${encodeURIComponent(activeHack.jitsiRoom)}`}
                allow="camera; microphone; fullscreen; display-capture; autoplay"
                className="w-full h-[420px] border-0"
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Inline "I'm stuck" composer */}
        {stuckOpen && (
          <form onSubmit={postStuck} className="p-4 rounded-xl bg-[var(--urgent-soft)]/70 border border-[var(--urgent)]/30 space-y-3">
            <div className="font-display font-bold text-sm text-[var(--urgent)]">Let the crew know you need a hand</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={stuckTask}
                onChange={(e) => setStuckTask(e.target.value)}
                placeholder="Which task are you stuck on?"
                className="min-h-[40px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-sm"
              />
              <input
                type="text"
                value={stuckNote}
                onChange={(e) => setStuckNote(e.target.value)}
                placeholder="Quick context (optional)..."
                className="min-h-[40px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-sm"
              />
            </div>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setStuckOpen(false)}
                className="min-h-[36px] px-3 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[36px] px-4 rounded-lg bg-[var(--urgent)] text-white text-xs font-semibold cursor-pointer"
              >
                Post help alert
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Animated Sliding Section Tabs */}
      <div className="relative flex flex-wrap gap-1 p-1 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] w-fit shadow-sm">
        {[
          { id: 'feed', label: 'Feed & Notes' },
          { id: 'brainstorm', label: 'Ideas, Polls & Shout-outs' },
          { id: 'timers', label: 'Timers, Checklist & Name' },
          { id: 'submissions', label: 'Submission Tracker' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSection(t.id as typeof section)}
            className={`relative z-10 min-h-[38px] px-4 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
              section === t.id ? 'text-[var(--ink)]' : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {section === t.id && (
              <motion.span
                layoutId="team-space-tab-pill"
                transition={{ type: 'spring', stiffness: 440, damping: 32 }}
                className="absolute inset-0 rounded-lg bg-[var(--surface)] shadow-sm border border-[var(--border)] -z-10"
              />
            )}
            {t.label}
          </button>
        ))}
      </div>

      {/* SECTION 1: Team Feed + Shared Notes + Activity */}
      <AnimatePresence mode="wait" initial={false}>
      {section === 'feed' && (
        <motion.div
          key="ts-feed"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2 }}
          className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
        >
          {/* Feed */}
          <section className="lg:col-span-7 rounded-2xl hc-glass border border-[var(--border)] p-5 space-y-4">
            <h2 className="font-display text-xl font-bold">Team Feed</h2>
            <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
              {data.messages.length === 0 ? (
                <p className="text-sm text-[var(--ink-faint)] py-8 text-center">
                  No approved messages yet. Start the conversation below.
                </p>
              ) : (
                data.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`p-3.5 rounded-lg border text-sm space-y-2 ${
                      m.isStuck
                        ? 'bg-[var(--urgent-soft)]/50 border-[var(--urgent)]/40'
                        : 'bg-[var(--surface-subtle)]/50 border-[var(--border)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[var(--ink)]">{m.authorName}</span>
                        <span className="text-[var(--ink-faint)]">{m.authorRole}</span>
                        {m.hackathonName && (
                          <span className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-solid)] font-medium">
                            {m.hackathonName}
                          </span>
                        )}
                      </div>
                      <span className="text-[var(--ink-faint)]">{formatRelativeTime(m.createdAt)}</span>
                    </div>
                    <p className="text-[var(--ink)] leading-relaxed">{m.content}</p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {REACTIONS.map((emoji) => {
                        const list = m.reactions[emoji] || [];
                        const active = list.includes(currentUser.id);
                        return (
                          <motion.button
                            key={emoji}
                            type="button"
                            whileHover={{ scale: 1.08 }}
                            whileTap={{ scale: 0.85 }}
                            onClick={() => reactTo(m.id, emoji)}
                            className={`px-2 py-0.5 rounded-full text-xs border transition-colors cursor-pointer tabular-nums ${
                              active
                                ? 'bg-[var(--accent-soft)] border-[var(--accent-solid)] text-[var(--ink)] font-semibold'
                                : 'bg-[var(--surface)]/80 border-[var(--border)] text-[var(--ink-muted)] hover:border-[var(--border-strong)]'
                            }`}
                          >
                            {emoji} {list.length > 0 ? list.length : ''}
                          </motion.button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={postMessage} className="flex gap-2 pt-2 border-t border-[var(--border)]">
              <input
                type="text"
                value={msgText}
                maxLength={1500}
                onChange={(e) => setMsgText(e.target.value)}
                placeholder="Share an update, link, or question (AI moderated)..."
                className="flex-1 min-h-[42px] px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
              />
              <button
                type="submit"
                disabled={!msgText.trim()}
                className="min-h-[42px] px-4 rounded-lg accent-gradient text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                Send
              </button>
            </form>
          </section>

          {/* Notes + Activity */}
          <div className="lg:col-span-5 space-y-6">
            <section className="rounded-2xl hc-glass border border-[var(--border)] p-5 space-y-4">
              <h2 className="font-display text-xl font-bold flex items-center gap-2">
                <Pin className="w-4 h-4 text-[var(--teal)]" />
                Shared Notes & Pinned Links
              </h2>
              <form onSubmit={postNote} className="space-y-2.5">
                <input
                  type="text"
                  required
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Note title"
                  className="w-full min-h-[38px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
                />
                <textarea
                  rows={2}
                  required
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  placeholder="Notes or requirements..."
                  className="w-full p-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm resize-none"
                />
                <input
                  type="url"
                  value={noteLink}
                  onChange={(e) => setNoteLink(e.target.value)}
                  placeholder="Optional pinned link (https://...)"
                  className="w-full min-h-[38px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
                />
                <button
                  type="submit"
                  className="min-h-[38px] px-4 rounded-lg bg-[var(--ink)] text-[var(--bg)] text-xs font-semibold cursor-pointer"
                >
                  Add note
                </button>
              </form>
              <div className="space-y-2.5 pt-2 border-t border-[var(--border)]">
                {data.notes.length === 0 ? (
                  <p className="text-xs text-[var(--ink-faint)]">No notes yet.</p>
                ) : (
                  data.notes.map((n) => {
                    const href = safeExternalHref(n.linkUrl);
                    return (
                      <div key={n.id} className="p-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)] space-y-1 text-sm">
                        <div className="font-semibold flex items-center justify-between gap-2">
                          <span>{n.title}</span>
                          {n.pinned && <Pin className="w-3.5 h-3.5 text-[var(--accent-solid)]" />}
                        </div>
                        <p className="text-xs text-[var(--ink-muted)] leading-relaxed">{n.content}</p>
                        {href && (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--teal)] hover:underline"
                          >
                            <LinkIcon className="w-3 h-3" />
                            Open link
                          </a>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            <section className="rounded-2xl hc-glass border border-[var(--border)] p-5 space-y-3">
              <h2 className="font-display text-lg font-bold flex items-center gap-2">
                <Activity className="w-4 h-4 text-[var(--accent-solid)]" />
                Activity Feed
              </h2>
              <div className="space-y-2 max-h-[220px] overflow-y-auto text-xs">
                {data.activity.map((a) => (
                  <div key={a.id} className="flex items-start justify-between gap-2 text-[var(--ink-muted)]">
                    <span>
                      <strong className="text-[var(--ink)]">{a.actorName}</strong> {a.message}
                    </span>
                    <span className="text-[var(--ink-faint)] shrink-0">{formatRelativeTime(a.createdAt)}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </motion.div>
      )}

      {/* SECTION 2: Ideas Wall + Quick Polls + Shout-outs */}
      {section === 'brainstorm' && (
        <motion.div
          key="ts-brainstorm"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2 }}
          className="space-y-6"
        >
          {/* Ideas Wall */}
          <section className="rounded-2xl hc-glass border border-[var(--border)] p-5 space-y-4">
            <h2 className="font-display text-xl font-bold flex items-center gap-2">
              <Lightbulb className="w-5 h-5 text-[var(--accent-solid)]" />
              Ideas Wall
            </h2>
            <form onSubmit={postIdea} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
              <input
                type="text"
                required
                value={ideaTitle}
                onChange={(e) => setIdeaTitle(e.target.value)}
                placeholder="Idea title..."
                className="md:col-span-3 min-h-[40px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
              />
              <input
                type="text"
                value={ideaBody}
                onChange={(e) => setIdeaBody(e.target.value)}
                placeholder="Short pitch (what makes it stand out?)"
                className="md:col-span-5 min-h-[40px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
              />
              <select
                value={ideaColor}
                onChange={(e) => setIdeaColor(e.target.value as typeof ideaColor)}
                className="md:col-span-2 min-h-[40px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
              >
                <option value="amber">Amber note</option>
                <option value="coral">Coral note</option>
                <option value="mint">Mint note</option>
                <option value="sky">Sky note</option>
              </select>
              <button
                type="submit"
                className="md:col-span-2 min-h-[40px] rounded-lg accent-gradient text-sm font-semibold cursor-pointer"
              >
                Pin idea
              </button>
            </form>

            {data.ideas.length === 0 ? (
              <p className="text-sm text-[var(--ink-faint)] py-4">No ideas pinned yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {data.ideas.map((idea) => (
                  <motion.div
                    whileHover={{ y: -4, rotate: -0.6 }}
                    transition={{ type: 'spring', stiffness: 360, damping: 24 }}
                    key={idea.id}
                    className={`rounded-2xl p-4 border shadow-sm flex flex-col justify-between gap-3 ${ideaColors[idea.color] || ideaColors.amber}`}
                  >
                    <div className="space-y-1">
                      <div className="font-display font-extrabold text-base leading-snug">{idea.title}</div>
                      {idea.body && <p className="text-xs text-[var(--ink-muted)] leading-relaxed">{idea.body}</p>}
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-black/10 dark:border-white/10 text-xs">
                      <span className="font-medium text-[var(--ink-muted)]">{idea.authorName}</span>
                      <motion.button
                        whileTap={{ scale: 0.88 }}
                        type="button"
                        onClick={() => toggleIdeaVote(idea.id)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold cursor-pointer tabular-nums ${
                          idea.hasVoted
                            ? 'bg-[var(--ink)] text-[var(--bg)]'
                            : 'bg-white/75 dark:bg-black/30 text-[var(--ink)]'
                        }`}
                      >
                        <ThumbsUp className="w-3 h-3" />
                        {idea.voteCount}
                      </motion.button>
                    </div>
                  </motion.div>
                ))}
              </div>
            )}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Quick Polls */}
            <section className="rounded-2xl hc-glass border border-[var(--border)] p-5 space-y-4">
              <h2 className="font-display text-xl font-bold flex items-center gap-2">
                <BarChart2 className="w-5 h-5 text-[var(--teal)]" />
                Quick Polls
              </h2>
              <form onSubmit={createPoll} className="space-y-2.5">
                <input
                  type="text"
                  required
                  value={pollQ}
                  onChange={(e) => setPollQ(e.target.value)}
                  placeholder="Question (e.g. React or Vue?)"
                  className="w-full min-h-[38px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
                />
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    value={pollA}
                    onChange={(e) => setPollA(e.target.value)}
                    placeholder="Option A"
                    className="min-h-[38px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
                  />
                  <input
                    type="text"
                    required
                    value={pollB}
                    onChange={(e) => setPollB(e.target.value)}
                    placeholder="Option B"
                    className="min-h-[38px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
                  />
                </div>
                <button type="submit" className="min-h-[38px] px-4 rounded-lg bg-[var(--ink)] text-[var(--bg)] text-xs font-semibold cursor-pointer">
                  Launch 60m poll
                </button>
              </form>
              <div className="space-y-3 pt-2 border-t border-[var(--border)]">
                {data.polls.length === 0 ? (
                  <p className="text-xs text-[var(--ink-faint)]">No polls yet.</p>
                ) : (
                  data.polls.map((p) => {
                    const pctA = p.totalVotes > 0 ? Math.round((p.votesA / p.totalVotes) * 100) : 0;
                    const pctB = p.totalVotes > 0 ? Math.round((p.votesB / p.totalVotes) * 100) : 0;
                    return (
                      <div key={p.id} className="p-3.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)] space-y-2">
                        <div className="flex items-center justify-between gap-2 text-sm font-semibold">
                          <span>{p.question}</span>
                          <span className="text-xs text-[var(--ink-faint)] tabular-nums">
                            {p.isClosed ? 'Closed' : `${p.totalVotes}/6 votes`}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={p.isClosed}
                            onClick={() => votePoll(p.id, 'a')}
                            className={`text-left p-2.5 rounded-md border text-xs cursor-pointer transition-colors ${
                              p.myVote === 'a'
                                ? 'border-[var(--accent-solid)] bg-[var(--accent-soft)] font-semibold'
                                : 'border-[var(--border)] bg-[var(--surface)]'
                            }`}
                          >
                            <div className="flex justify-between">
                              <span>{p.optionA}</span>
                              <span className="tabular-nums">{pctA}%</span>
                            </div>
                          </button>
                          <button
                            type="button"
                            disabled={p.isClosed}
                            onClick={() => votePoll(p.id, 'b')}
                            className={`text-left p-2.5 rounded-md border text-xs cursor-pointer transition-colors ${
                              p.myVote === 'b'
                                ? 'border-[var(--teal)] bg-[var(--teal-soft)] font-semibold'
                                : 'border-[var(--border)] bg-[var(--surface)]'
                            }`}
                          >
                            <div className="flex justify-between">
                              <span>{p.optionB}</span>
                              <span className="tabular-nums">{pctB}%</span>
                            </div>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Shout-outs */}
            <section className="rounded-2xl hc-glass border border-[var(--border)] p-5 space-y-4">
              <h2 className="font-display text-xl font-bold flex items-center gap-2">
                <Heart className="w-5 h-5 text-[var(--accent-solid)]" />
                Shout-outs
              </h2>
              <form onSubmit={postShoutout} className="space-y-2.5">
                <select
                  value={shoutTo}
                  onChange={(e) => setShoutTo(e.target.value)}
                  className="w-full min-h-[38px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
                >
                  {data.members.map((m) => (
                    <option key={m.id} value={m.id}>
                      Thank {m.displayName} ({m.role})
                    </option>
                  ))}
                </select>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={shoutMsg}
                    onChange={(e) => setShoutMsg(e.target.value)}
                    placeholder="What did they crush?"
                    className="flex-1 min-h-[38px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
                  />
                  <button type="submit" className="min-h-[38px] px-4 rounded-lg accent-gradient text-xs font-semibold cursor-pointer">
                    Send
                  </button>
                </div>
              </form>
              <div className="space-y-2.5 pt-2 border-t border-[var(--border)]">
                {data.shoutouts.length === 0 ? (
                  <p className="text-xs text-[var(--ink-faint)]">No shout-outs yet — celebrate a win!</p>
                ) : (
                  data.shoutouts.map((s) => (
                    <div key={s.id} className="p-3 rounded-lg bg-[var(--accent-soft)]/50 border border-[var(--accent-solid)]/20 text-sm">
                      <div className="text-xs text-[var(--ink-muted)]">
                        <strong className="text-[var(--ink)]">{s.fromName}</strong> thanked{' '}
                        <strong className="text-[var(--ink)]">{s.toName}</strong>
                      </div>
                      <p className="mt-0.5 text-[var(--ink)]">{s.message}</p>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </motion.div>
      )}

      {/* SECTION 3: Timers + Checklist + Team Name Generator */}
      {section === 'timers' && (
        <motion.div
          key="ts-timers"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2 }}
          className="grid grid-cols-1 lg:grid-cols-12 gap-6"
        >
          {/* Timers */}
          <div className="lg:col-span-6 space-y-5">
            <section className="rounded-2xl hc-glass border border-[var(--border)] p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl font-bold flex items-center gap-2">
                  <Timer className="w-5 h-5 text-[var(--teal)]" />
                  Shared Focus Timer
                </h2>
                <span className="text-xs text-[var(--ink-faint)]">Pomodoro · synced for all 6</span>
              </div>
              <div className="font-display text-6xl font-extrabold tabular-nums tracking-tight text-center py-4">
                {formatClock(focusSecs)}
              </div>
              <div className="flex items-center justify-center gap-2.5">
                {data.timers.focus.isRunning ? (
                  <button
                    type="button"
                    onClick={() => controlTimer('focus', 'pause')}
                    className="min-h-[42px] px-5 rounded-lg bg-[var(--ink)] text-[var(--bg)] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Pause className="w-4 h-4" />
                    Pause
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => controlTimer('focus', 'start')}
                    className="min-h-[42px] px-5 rounded-lg accent-gradient text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    Start
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => controlTimer('focus', 'reset')}
                  className="min-h-[42px] px-4 rounded-lg border border-[var(--border-strong)] text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  Reset
                </button>
              </div>
            </section>

            <section
              className={`rounded-2xl border p-6 space-y-4 transition-all ${
                pitchSecs > 0 && pitchSecs <= 30
                  ? 'bg-[var(--urgent-soft)] border-[var(--urgent)] shadow-[0_0_24px_rgba(242,116,116,0.28)]'
                  : 'hc-glass border-[var(--border)]'
              }`}
            >
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl font-bold">3-Minute Pitch Timer</h2>
                {pitchSecs > 0 && pitchSecs <= 30 && (
                  <span className="text-xs font-bold text-[var(--urgent)]">30s warning — wrap up!</span>
                )}
              </div>
              <div
                className={`font-display text-6xl font-extrabold tabular-nums tracking-tight text-center py-4 ${
                  pitchSecs > 0 && pitchSecs <= 30 ? 'text-[var(--urgent)]' : ''
                }`}
              >
                {formatClock(pitchSecs)}
              </div>
              <div className="flex items-center justify-center gap-2.5">
                {data.timers.pitch.isRunning ? (
                  <button
                    type="button"
                    onClick={() => controlTimer('pitch', 'pause')}
                    className="min-h-[42px] px-5 rounded-lg bg-[var(--ink)] text-[var(--bg)] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Pause className="w-4 h-4" />
                    Pause
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => controlTimer('pitch', 'start')}
                    className="min-h-[42px] px-5 rounded-lg accent-gradient text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    Start rehearsal
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => controlTimer('pitch', 'reset')}
                  className="min-h-[42px] px-4 rounded-lg border border-[var(--border-strong)] text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  Reset
                </button>
              </div>
            </section>
          </div>

          {/* Checklist + Team Name Generator */}
          <div className="lg:col-span-6 space-y-5">
            <section className="rounded-2xl hc-glass border border-[var(--border)] p-6 space-y-4">
              <h2 className="font-display text-xl font-bold">Team Name Generator</h2>
              {data.selectedTeamName && (
                <div className="text-xs text-[var(--selected)] font-semibold">
                  Current crew name: {data.selectedTeamName}
                </div>
              )}
              <div className="p-5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)] text-center font-display text-3xl font-extrabold tracking-tight">
                {candidateName}
              </div>
              <div className="flex gap-2.5 justify-center">
                <button
                  type="button"
                  onClick={() => setCandidateName(randomTeamName())}
                  className="min-h-[40px] px-4 rounded-lg border border-[var(--border-strong)] text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Shuffle className="w-4 h-4" />
                  Reroll
                </button>
                <button
                  type="button"
                  onClick={acceptTeamName}
                  className="min-h-[40px] px-5 rounded-lg accent-gradient text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  Accept name
                </button>
              </div>
            </section>

            <section className="rounded-2xl hc-glass border border-[var(--border)] p-6 space-y-4">
              <h2 className="font-display text-xl font-bold">Hackathon Checklist</h2>
              <form onSubmit={addChecklist} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  required
                  value={checkLabel}
                  onChange={(e) => setCheckLabel(e.target.value)}
                  placeholder="Add requirement or judging criterion..."
                  className="flex-1 min-h-[38px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
                />
                <select
                  value={checkCat}
                  onChange={(e) => setCheckCat(e.target.value as typeof checkCat)}
                  className="min-h-[38px] px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-xs"
                >
                  <option value="Submission">Submission</option>
                  <option value="Judging Criteria">Judging</option>
                </select>
                <button type="submit" className="min-h-[38px] px-4 rounded-lg bg-[var(--ink)] text-[var(--bg)] text-xs font-semibold cursor-pointer">
                  Add
                </button>
              </form>
              <div className="space-y-2">
                {data.checklist.length === 0 ? (
                  <p className="text-xs text-[var(--ink-faint)]">No checklist items yet.</p>
                ) : (
                  data.checklist.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleCheck(item.id)}
                      className="w-full p-2.5 rounded-lg hover:bg-[var(--surface-subtle)] flex items-center gap-3 text-left text-sm cursor-pointer transition-colors"
                    >
                      {item.checked ? (
                        <CheckSquare className="w-4 h-4 text-[var(--selected)] shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-[var(--ink-faint)] shrink-0" />
                      )}
                      <span className={item.checked ? 'line-through text-[var(--ink-faint)] flex-1' : 'flex-1'}>
                        {item.label}
                      </span>
                      <span className="text-[11px] text-[var(--ink-faint)] shrink-0">{item.category}</span>
                    </button>
                  ))
                )}
              </div>
            </section>
          </div>
        </motion.div>
      )}

      {/* SECTION 4: Submission Tracker (Stretch) */}
      {section === 'submissions' && (
        <motion.section
          key="ts-submissions"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2 }}
          className="space-y-4"
        >
          <div>
            <h2 className="font-display text-2xl font-bold">Submission Tracker</h2>
            <p className="text-sm text-[var(--ink-muted)] mt-0.5">
              Keep repo, live demo, and pitch deck links ready next to each hackathon deadline.
            </p>
          </div>
          {submissions.length === 0 ? (
            <div className="rounded-2xl p-8 hc-glass border border-dashed border-[var(--border-strong)] text-center text-sm text-[var(--ink-muted)]">
              Vote on or select a hackathon from the Board to track its submission links here.
            </div>
          ) : (
            <div className="space-y-4">
              {submissions.map((sub) => {
                const draft = subDrafts[sub.hackathonId] || {
                  repoUrl: sub.repoUrl,
                  demoUrl: sub.demoUrl,
                  deckUrl: sub.deckUrl,
                  notes: sub.notes,
                };
                const setField = (k: keyof typeof draft, v: string) =>
                  setSubDrafts((prev) => ({
                    ...prev,
                    [sub.hackathonId]: { ...draft, [k]: v },
                  }));
                return (
                  <div
                    key={sub.hackathonId}
                    className="rounded-2xl p-5 hc-glass border border-[var(--border)] space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-display font-bold text-xl">{sub.name}</h3>
                        <p className="text-xs text-[var(--ink-muted)] tabular-nums">
                          {sub.organiser} · Deadline: {formatDateShort(sub.submissionDeadline)}
                        </p>
                      </div>
                      {sub.isSelected && (
                        <span className="text-xs font-semibold px-2.5 py-1 rounded bg-[var(--selected-soft)] text-[var(--selected)]">
                          Selected
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-medium flex items-center justify-between">
                          <span>GitHub / Repo URL</span>
                          {safeExternalHref(draft.repoUrl) && (
                            <a href={draft.repoUrl} target="_blank" rel="noopener noreferrer" className="text-[var(--teal)]">
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </label>
                        <input
                          type="url"
                          value={draft.repoUrl}
                          onChange={(e) => setField('repoUrl', e.target.value)}
                          placeholder="https://github.com/..."
                          className="w-full min-h-[38px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium flex items-center justify-between">
                          <span>Live Demo / Video URL</span>
                          {safeExternalHref(draft.demoUrl) && (
                            <a href={draft.demoUrl} target="_blank" rel="noopener noreferrer" className="text-[var(--teal)]">
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </label>
                        <input
                          type="url"
                          value={draft.demoUrl}
                          onChange={(e) => setField('demoUrl', e.target.value)}
                          placeholder="https://..."
                          className="w-full min-h-[38px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium flex items-center justify-between">
                          <span>Pitch Deck URL</span>
                          {safeExternalHref(draft.deckUrl) && (
                            <a href={draft.deckUrl} target="_blank" rel="noopener noreferrer" className="text-[var(--teal)]">
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </label>
                        <input
                          type="url"
                          value={draft.deckUrl}
                          onChange={(e) => setField('deckUrl', e.target.value)}
                          placeholder="https://..."
                          className="w-full min-h-[38px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
                        />
                      </div>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <input
                        type="text"
                        value={draft.notes}
                        onChange={(e) => setField('notes', e.target.value)}
                        placeholder="Submission checklist notes or demo login hints..."
                        className="flex-1 min-h-[38px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => saveSubmission(sub.hackathonId)}
                        className="min-h-[38px] px-5 rounded-lg accent-gradient text-sm font-semibold cursor-pointer shrink-0"
                      >
                        Save links
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </motion.section>
      )}
      </AnimatePresence>
    </div>
  );
}
