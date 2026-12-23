import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import {
  AlertCircle,
  BookOpen,
  BookmarkPlus,
  Bot,
  Check,
  CheckSquare,
  Copy,
  Download,
  Menu,
  MessageSquare,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, ApiError, formatRelativeTime } from '../lib/api';
import { MarkdownMessage } from './MarkdownMessage';
import type { ChatMessage, ChatMode, ChatThread, DiscoveredModel, Hackathon } from '../types';

interface ChatPayload {
  threads: ChatThread[];
  activeThreadId: number | null;
  messages: ChatMessage[];
  model: string;
  configured: boolean;
  activeSlots: number;
  routingStrategy: string;
  allowUserModelSelect: boolean;
  availableModels: DiscoveredModel[];
  defaultTemperature: number;
  hourlyUsed: number;
  hourlyLimit: number;
  monthlyUsed: number;
  monthlyCap: number;
}

interface ResearchChatProps {
  hackathons: Hackathon[];
  isAdmin?: boolean;
  onGoToAdmin?: () => void;
  onWorkspaceChanged?: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'warn' | 'error') => void;
}

const MODES: Array<{ id: ChatMode; label: string; hint: string }> = [
  { id: 'general', label: 'General', hint: 'All-around research helper' },
  { id: 'brainstorm', label: 'Brainstorm', hint: 'Bold 36-hour build ideas' },
  { id: 'stack', label: 'Tech Stack', hint: 'Compare frameworks & APIs' },
  { id: 'mvp', label: 'MVP Scope', hint: 'Split work across 6 people' },
  { id: 'pitch', label: 'Pitch Coach', hint: 'Hooks, scripts & judge Q&A' },
  { id: 'code', label: 'Code Help', hint: 'Snippets & debugging' },
];

const STARTER_PROMPTS: Record<ChatMode, string[]> = {
  general: [
    'Suggest 3 high-impact 36-hour hackathon ideas we can actually finish',
    'Help us decide between a web app, browser extension, or CLI demo',
    'Give us a clean weekend schedule for a 6-person team',
  ],
  brainstorm: [
    'Pitch 4 surprising ideas mixing real-time maps and public datasets',
    'Give us 3 hackathon ideas judges can test live on their phone in 15 seconds',
    'Brainstorm developer tools that eliminate a painful setup step',
  ],
  stack: [
    'Compare Postgres vs SQLite vs Firestore for a fast hackathon demo',
    'Recommend the quickest full-stack deployment setup for a 6-person team',
    'What realtime sync option breaks least during a live stage demo?',
  ],
  mvp: [
    'Turn an ambitious collaborative app into a tight Must-Have vs Cut list',
    'Split a 36-hour build cleanly across 2 frontend, 2 backend, 1 design, 1 pitch',
    'Give us a freeze checklist for the final 3 hours before submission',
  ],
  pitch: [
    'Write a 3-minute hackathon pitch outline with second-by-second pacing',
    'Give us 5 punchy opening hooks for our live demo',
    'List the 6 toughest judge questions we should rehearse answers for',
  ],
  code: [
    'Show a clean TypeScript retry helper with exponential backoff and timeout',
    'Give a concise Express SSE streaming route pattern with client abort handling',
    'Review the best way to validate API payloads without bulky boilerplate',
  ],
};

const ORACLE_PROPHECIES = [
  'The demo that ships at 3:47 AM beats the perfect architecture still compiling at dawn. Cut one feature and double the polish.',
  'Judges remember the first 12 seconds of your pitch and the moment something moves live on screen. Show, never narrate.',
  'A quiet bug sleeps near your auth redirect. Check it once now and sleep easier before judging.',
  'Your strongest track prize is hiding in plain sight — re-read the rubric line you skimmed ten minutes ago.',
  'Beware the second refactor after midnight. Lock the theme, rehearse the hook twice.',
];

const PROMPT_TEMPLATES: Array<{ title: string; mode: ChatMode; prompt: string }> = [
  {
    title: 'Team Name Generator',
    mode: 'brainstorm',
    prompt: 'Suggest 10 memorable, punchy team names for our hackathon project based on what we are building.',
  },
  {
    title: 'Devpost README Draft',
    mode: 'pitch',
    prompt: 'Draft a crisp hackathon submission README with sections: Inspiration, What it does, How we built it, Challenges, and What is next.',
  },
  {
    title: '6-Person Work Split',
    mode: 'mvp',
    prompt: 'Break our MVP into 6 parallel tracks (Frontend, Backend, Integrations, Design, QA, Pitch) with clear hourly milestones.',
  },
  {
    title: '3-Min Demo Script',
    mode: 'pitch',
    prompt: 'Write a 3-minute live demo script with exact time stamps, opening hook, live action beats, and closing punchline.',
  },
  {
    title: 'Edge Case Checklist',
    mode: 'code',
    prompt: 'List the top 8 failure modes and demo-day edge cases we should guard against before stepping on stage.',
  },
  {
    title: 'Prize Rubric Check',
    mode: 'general',
    prompt: 'Critique our hackathon idea against typical judging criteria: Innovation, Technical Depth, Impact, Design, and Demo Polish.',
  },
];

export function ResearchChat({
  hackathons,
  isAdmin = false,
  onGoToAdmin,
  onWorkspaceChanged,
  onToast,
}: ResearchChatProps) {
  const [data, setData] = useState<ChatPayload | null>(null);
  const [activeThreadId, setActiveThreadId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<ChatMode>('general');
  const [selectedModel, setSelectedModel] = useState('');
  const [selectedHackId, setSelectedHackId] = useState<number | ''>('');
  const [temperature, setTemperature] = useState<number>(0.5);
  const [showControls, setShowControls] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);

  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [oracleMessages, setOracleMessages] = useState<Array<{ id: string; text: string }>>([]);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const oracleIdxRef = useRef(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const activeThread = useMemo(
    () => data?.threads.find((t) => t.id === activeThreadId) || null,
    [data?.threads, activeThreadId]
  );

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = data?.threads || [];
    if (!q) return list;
    return list.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.lastMessage || '').toLowerCase().includes(q) ||
        (t.hackathonName || '').toLowerCase().includes(q)
    );
  }, [data?.threads, searchQuery]);

  async function loadChat(threadId?: number | null) {
    try {
      const qs = threadId ? `?threadId=${threadId}` : '';
      const res = await apiFetch<ChatPayload>(`/api/chat${qs}`);
      setData(res);
      setActiveThreadId(res.activeThreadId);
      setTemperature((prev) => (prev === 0.5 && res.defaultTemperature ? res.defaultTemperature : prev));
      const thr = res.threads.find((t) => t.id === res.activeThreadId);
      if (thr) {
        setMode(thr.mode);
        setSelectedModel(thr.preferredModel || '');
        setSelectedHackId(thr.hackathonId ?? '');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load chat workspace.');
    }
  }

  useEffect(() => {
    loadChat();
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [data?.messages.length, oracleMessages.length, sending]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [prompt]);

  useEffect(() => {
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        handleNewThread();
      } else if (e.key === 'Escape') {
        setShowTemplates(false);
        setSidebarOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  async function handleNewThread() {
    try {
      const res = await apiFetch<{ threadId: number; threads: ChatThread[]; messages: ChatMessage[] }>(
        '/api/chat/threads',
        {
          method: 'POST',
          body: JSON.stringify({
            title: 'New chat',
            mode,
            hackathonId: selectedHackId || null,
            preferredModel: selectedModel,
          }),
        }
      );
      setData((prev) => (prev ? { ...prev, threads: res.threads, messages: res.messages } : prev));
      setActiveThreadId(res.threadId);
      setOracleMessages([]);
      setError('');
      setSidebarOpen(false);
      textareaRef.current?.focus();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not create thread.', 'error');
    }
  }

  async function handleSelectThread(threadId: number) {
    setSidebarOpen(false);
    setOracleMessages([]);
    setError('');
    await loadChat(threadId);
  }

  async function handleTogglePin(t: ChatThread) {
    try {
      const res = await apiFetch<{ threads: ChatThread[] }>(`/api/chat/threads/${t.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ pinned: !t.pinned }),
      });
      setData((prev) => (prev ? { ...prev, threads: res.threads } : prev));
    } catch {
      onToast('Could not update pin.', 'error');
    }
  }

  async function handleCommitRename(threadId: number) {
    const clean = renameValue.trim();
    setRenamingId(null);
    if (!clean) return;
    try {
      const res = await apiFetch<{ threads: ChatThread[] }>(`/api/chat/threads/${threadId}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: clean }),
      });
      setData((prev) => (prev ? { ...prev, threads: res.threads } : prev));
    } catch {
      onToast('Could not rename chat.', 'error');
    }
  }

  async function handleDeleteThread(threadId: number) {
    try {
      const res = await apiFetch<{
        threads: ChatThread[];
        activeThreadId: number | null;
        messages: ChatMessage[];
      }>(`/api/chat/threads/${threadId}`, { method: 'DELETE' });
      setData((prev) => (prev ? { ...prev, threads: res.threads, messages: res.messages } : prev));
      setActiveThreadId(res.activeThreadId);
      onToast('Chat deleted.', 'ok');
    } catch {
      onToast('Could not delete chat.', 'error');
    }
  }

  async function handleClearAll() {
    try {
      await apiFetch('/api/chat', { method: 'DELETE' });
      setData((prev) => (prev ? { ...prev, threads: [], messages: [] } : prev));
      setActiveThreadId(null);
      setOracleMessages([]);
      onToast('All chat threads cleared.', 'ok');
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not clear history.', 'error');
    }
  }

  async function syncThreadMeta(patch: { mode?: ChatMode; hackathonId?: number | null; preferredModel?: string }) {
    if (!activeThreadId) return;
    try {
      const res = await apiFetch<{ threads: ChatThread[] }>(`/api/chat/threads/${activeThreadId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setData((prev) => (prev ? { ...prev, threads: res.threads } : prev));
    } catch {
      // non-fatal
    }
  }

  async function sendQuestion(text: string) {
    const clean = text.trim();
    if (!clean || sending) return;

    if (clean.toLowerCase() === '/oracle') {
      const prophecy = ORACLE_PROPHECIES[oracleIdxRef.current % ORACLE_PROPHECIES.length];
      oracleIdxRef.current += 1;
      setOracleMessages((prev) => [...prev, { id: `oracle-${Date.now()}`, text: prophecy }]);
      setPrompt('');
      setError('');
      confetti({
        particleCount: 38,
        spread: 60,
        origin: { y: 0.72 },
        colors: ['#F0805A', '#5BB8AE', '#F59E0B', '#F3F1EE'],
      });
      onToast('The Crew Oracle has spoken.', 'ok');
      return;
    }

    setError('');
    setSending(true);
    setPrompt('');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let targetThreadId = activeThreadId;
      if (!targetThreadId) {
        const created = await apiFetch<{ threadId: number; threads: ChatThread[]; messages: ChatMessage[] }>(
          '/api/chat/threads',
          {
            method: 'POST',
            body: JSON.stringify({
              title: 'New chat',
              mode,
              hackathonId: selectedHackId || null,
              preferredModel: selectedModel,
            }),
          }
        );
        targetThreadId = created.threadId;
        setActiveThreadId(targetThreadId);
        setData((prev) => (prev ? { ...prev, threads: created.threads } : prev));
      }

      const res = await apiFetch<{
        threadId: number;
        threads: ChatThread[];
        messages: ChatMessage[];
        hourlyUsed: number;
        hourlyLimit: number;
        monthlyUsed: number;
        monthlyCap: number;
      }>(`/api/chat/threads/${targetThreadId}/messages`, {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          prompt: clean,
          mode,
          modelSelection: selectedModel,
          hackathonId: selectedHackId || null,
          temperature,
        }),
      });

      setActiveThreadId(res.threadId);
      setData((prev) =>
        prev
          ? {
              ...prev,
              threads: res.threads,
              messages: res.messages,
              hourlyUsed: res.hourlyUsed,
              hourlyLimit: res.hourlyLimit,
              monthlyUsed: res.monthlyUsed,
              monthlyCap: res.monthlyCap,
            }
          : prev
      );
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setPrompt(clean);
        onToast('Request cancelled.', 'warn');
      } else {
        setPrompt(clean);
        setError(err instanceof ApiError ? err.message : 'Failed to reach AI endpoint.');
      }
    } finally {
      abortRef.current = null;
      setSending(false);
    }
  }

  async function handleRegenerate() {
    if (!activeThreadId || sending) return;
    setError('');
    setSending(true);
    try {
      const res = await apiFetch<{
        threadId: number;
        threads: ChatThread[];
        messages: ChatMessage[];
        hourlyUsed: number;
        hourlyLimit: number;
        monthlyUsed: number;
        monthlyCap: number;
      }>(`/api/chat/threads/${activeThreadId}/regenerate`, {
        method: 'POST',
        body: JSON.stringify({ mode, modelSelection: selectedModel }),
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              threads: res.threads,
              messages: res.messages,
              hourlyUsed: res.hourlyUsed,
              hourlyLimit: res.hourlyLimit,
              monthlyUsed: res.monthlyUsed,
              monthlyCap: res.monthlyCap,
            }
          : prev
      );
      onToast('Response regenerated.', 'ok');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not regenerate response.');
    } finally {
      setSending(false);
    }
  }

  function handleStop() {
    abortRef.current?.abort();
  }

  function handleComposerKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendQuestion(prompt);
    }
  }

  async function handleCopyMessage(msg: ChatMessage) {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      onToast('Copy failed.', 'error');
    }
  }

  async function handleSaveToNote(msg: ChatMessage) {
    try {
      const firstLine = msg.content.split('\n')[0].replace(/^[#*\s-]+/, '').trim();
      const res = await apiFetch<{ status: string }>('/api/chat/save-to-note', {
        method: 'POST',
        body: JSON.stringify({
          title: (firstLine || activeThread?.title || 'CrewPilot Insight').slice(0, 80),
          content: msg.content.slice(0, 1950),
          hackathonId: selectedHackId || null,
        }),
      });
      await onWorkspaceChanged?.();
      onToast(
        res.status === 'approved'
          ? 'Saved to Team Space → Shared Notes!'
          : 'Saved to moderation queue for Admin approval.',
        res.status === 'approved' ? 'ok' : 'warn'
      );
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not save note.', 'error');
    }
  }

  async function handleSaveToTask(msg: ChatMessage) {
    try {
      const firstLine = msg.content.split('\n')[0].replace(/^[#*\s-]+/, '').trim();
      const res = await apiFetch<{ status: string }>('/api/chat/save-to-task', {
        method: 'POST',
        body: JSON.stringify({
          title: (firstLine || 'Follow up on chat insight').slice(0, 110),
          description: msg.content.slice(0, 1150),
          hackathonId: selectedHackId || null,
        }),
      });
      await onWorkspaceChanged?.();
      onToast(
        res.status === 'approved'
          ? 'Added to Kanban Tasks (To Do)!'
          : 'Task saved as pending for Admin review.',
        res.status === 'approved' ? 'ok' : 'warn'
      );
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not create task.', 'error');
    }
  }

  function handleExportMarkdown() {
    if (!data?.messages.length) return;
    const title = activeThread?.title || 'HackCrew Chat';
    const lines = [
      `# ${title}`,
      '',
      ...data.messages.map(
        (m) => `### ${m.role === 'user' ? 'You' : `Assistant${m.modelUsed ? ` (${m.modelUsed})` : ''}`}\n\n${m.content}\n`
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'chat'}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const capReached = Boolean(data && data.monthlyCap > 0 && data.monthlyUsed >= data.monthlyCap);
  const hourlyReached = Boolean(data && data.hourlyUsed >= data.hourlyLimit);
  const canPickModel = Boolean(data?.allowUserModelSelect && (data.availableModels?.length || 0) > 0);
  const lastAssistantIdx = useMemo(() => {
    const msgs = data?.messages || [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === 'assistant') return i;
    }
    return -1;
  }, [data?.messages]);

  const sortedHackathons = useMemo(() => {
    const sel = hackathons.filter((h) => h.isSelected && !h.isClosed);
    const rest = hackathons.filter((h) => !(h.isSelected && !h.isClosed)).slice(0, 20);
    return [...sel, ...rest];
  }, [hackathons]);

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="p-3 border-b border-[var(--border)] space-y-2.5">
        <button
          type="button"
          onClick={handleNewThread}
          className="w-full min-h-[38px] px-3.5 rounded-xl accent-btn text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          New chat
        </button>
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-faint)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search threads..."
            className="w-full min-h-[34px] pl-8 pr-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs text-[var(--ink)] placeholder:text-[var(--ink-faint)] outline-none focus:border-[var(--accent-1)]"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {filteredThreads.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-[var(--ink-faint)]">
            {searchQuery ? 'No matching chats.' : 'Start your first thread above.'}
          </div>
        ) : (
          filteredThreads.map((t) => {
            const active = t.id === activeThreadId;
            return (
              <div
                key={t.id}
                className={`group rounded-xl px-2.5 py-2 transition-colors border ${
                  active
                    ? 'bg-[var(--surface-subtle)] border-[var(--border-strong)]/40'
                    : 'border-transparent hover:bg-[var(--surface-subtle)]/60'
                }`}
              >
                {renamingId === t.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleCommitRename(t.id);
                    }}
                    className="flex items-center gap-1"
                  >
                    <input
                      autoFocus
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onBlur={() => handleCommitRename(t.id)}
                      className="flex-1 px-2 py-1 rounded bg-[var(--bg)] border border-[var(--accent-1)] text-xs outline-none"
                    />
                  </form>
                ) : (
                  <div className="flex items-start gap-2">
                    <button
                      type="button"
                      onClick={() => handleSelectThread(t.id)}
                      className="flex-1 text-left min-w-0 cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5">
                        {Boolean(t.pinned) && <Pin className="w-3 h-3 text-[var(--accent-1)] shrink-0" />}
                        <span className="text-xs font-semibold truncate text-[var(--ink)]">{t.title}</span>
                      </div>
                      <div className="text-[11px] text-[var(--ink-faint)] flex items-center gap-1.5 mt-0.5 truncate">
                        <span className="capitalize">{t.mode}</span>
                        <span>·</span>
                        <span>{t.messageCount} msg</span>
                        <span>·</span>
                        <span>{formatRelativeTime(t.updatedAt)}</span>
                      </div>
                    </button>
                    <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        title="Pin thread"
                        onClick={() => handleTogglePin(t)}
                        className="p-1 rounded hover:bg-[var(--bg)] text-[var(--ink-faint)] hover:text-[var(--accent-1)] cursor-pointer"
                      >
                        <Pin className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        title="Delete thread"
                        onClick={() => handleDeleteThread(t.id)}
                        className="p-1 rounded hover:bg-[var(--bg)] text-[var(--ink-faint)] hover:text-[var(--urgent)] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {data && data.threads.length > 0 && (
        <div className="p-2.5 border-t border-[var(--border)] flex items-center justify-between text-[11px] text-[var(--ink-faint)]">
          <span>{data.threads.length} thread{data.threads.length === 1 ? '' : 's'}</span>
          <button
            type="button"
            onClick={handleClearAll}
            className="hover:text-[var(--urgent)] cursor-pointer transition-colors"
          >
            Clear all
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="h-[calc(100vh-148px)] min-h-[560px] flex rounded-2xl border border-[var(--border)] hc-glass overflow-hidden relative">
      {/* Subtle ambient accent glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 right-8 w-72 h-72 rounded-full opacity-[0.11] blur-3xl"
        style={{ background: 'radial-gradient(circle, var(--teal), transparent 70%)' }}
      />

      {/* Desktop Thread Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface-subtle)]/35 relative z-10">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      <AnimatePresence>
        {sidebarOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSidebarOpen(false)}
              className="fixed inset-0 bg-black/50 z-40 lg:hidden"
            />
            <motion.aside
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              className="fixed top-0 left-0 bottom-0 w-72 bg-[var(--surface)] border-r border-[var(--border)] z-50 lg:hidden flex flex-col"
            >
              <div className="px-3 py-2.5 border-b border-[var(--border)] flex items-center justify-between">
                <span className="font-display font-bold text-sm flex items-center gap-1.5">
                  <MessageSquare className="w-4 h-4 text-[var(--teal)]" />
                  Chat History
                </span>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-[var(--surface-subtle)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-hidden">{sidebarContent}</div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Main Chat Pane */}
      <div className="flex-1 flex flex-col min-w-0 relative z-10">
        {/* Top Bar */}
        <header className="px-4 py-3 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 bg-[var(--surface)]/55">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden min-h-[34px] min-w-[34px] rounded-lg border border-[var(--border)] flex items-center justify-center cursor-pointer hover:bg-[var(--surface-subtle)]"
              aria-label="Open chat threads"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Bot className="w-4 h-4 text-[var(--teal)] shrink-0" />
                <button
                  type="button"
                  onClick={() => {
                    if (activeThread) {
                      setRenamingId(activeThread.id);
                      setRenameValue(activeThread.title);
                      setSidebarOpen(true);
                    }
                  }}
                  className="font-display text-base font-bold truncate hover:underline text-left cursor-pointer"
                >
                  {activeThread?.title || 'CrewPilot'}
                </button>
              </div>
              <p className="text-[11px] text-[var(--ink-muted)] tabular-nums truncate">
                {data?.activeSlots
                  ? `${data.activeSlots} endpoint${data.activeSlots === 1 ? '' : 's'} · ${data.routingStrategy}`
                  : 'Endpoints not configured'}{' '}
                · {data?.hourlyUsed ?? 0}/{data?.hourlyLimit ?? 30}/hr · {data?.monthlyUsed ?? 0}/
                {data?.monthlyCap ?? 0}/mo
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {canPickModel && (
              <select
                value={selectedModel}
                onChange={(e) => {
                  setSelectedModel(e.target.value);
                  syncThreadMeta({ preferredModel: e.target.value });
                }}
                className="min-h-[34px] max-w-[200px] px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs font-medium text-[var(--ink)] outline-none focus:border-[var(--accent-1)]"
                aria-label="Choose model"
              >
                <option value="">Auto ({data?.model || 'default'})</option>
                {data?.availableModels.map((m) => (
                  <option key={`${m.slotId}::${m.id}`} value={`${m.slotId}::${m.id}`}>
                    {m.id} ({m.slotLabel})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setShowControls((s) => !s)}
              className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                showControls
                  ? 'border-[var(--accent-1)] bg-[var(--accent-soft)] text-[var(--accent-1)]'
                  : 'border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
              title="Context & temperature controls"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Tune</span>
            </button>

            {data && data.messages.length > 0 && (
              <button
                type="button"
                onClick={handleExportMarkdown}
                className="min-h-[34px] px-2.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] inline-flex items-center gap-1 cursor-pointer"
                title="Export chat as Markdown"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Export</span>
              </button>
            )}

            {isAdmin && onGoToAdmin && (
              <button
                type="button"
                onClick={onGoToAdmin}
                className="min-h-[34px] px-2.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] inline-flex items-center gap-1 cursor-pointer"
                title="Configure AI Console"
              >
                <Settings className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </header>

        {/* Expandable Context & Tuning Bar */}
        <AnimatePresence>
          {showControls && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden border-b border-[var(--border)] bg-[var(--surface-subtle)]/55"
            >
              <div className="px-4 py-3 flex flex-wrap items-center gap-4 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-[var(--ink-muted)] font-medium">Hackathon context:</span>
                  <select
                    value={selectedHackId}
                    onChange={(e) => {
                      const val = e.target.value ? Number(e.target.value) : '';
                      setSelectedHackId(val);
                      syncThreadMeta({ hackathonId: val === '' ? null : val });
                    }}
                    className="min-h-[32px] max-w-[230px] px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs outline-none focus:border-[var(--accent-1)]"
                  >
                    <option value="">None (general chat)</option>
                    {sortedHackathons.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.isSelected ? '★ ' : ''}
                        {h.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[var(--ink-muted)] font-medium">Creativity:</span>
                  <input
                    type="range"
                    min={0}
                    max={1.2}
                    step={0.1}
                    value={temperature}
                    onChange={(e) => setTemperature(Number(e.target.value))}
                    className="w-24 accent-[var(--accent-1)] cursor-pointer"
                  />
                  <span className="font-mono w-7 text-right text-[var(--ink)]">{temperature.toFixed(1)}</span>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Unconfigured / Cap Warnings */}
        {data && !data.configured && (
          <div className="mx-4 mt-3 p-3 rounded-xl bg-[var(--warn-soft)] text-[var(--warn)] text-xs flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                No AI endpoints are active yet. Configure your two API keys and endpoint URLs in the{' '}
                <strong>Admin Console</strong> (or via server environment variables) to auto-fetch models and chat.
              </span>
            </div>
            {isAdmin && onGoToAdmin && (
              <button
                type="button"
                onClick={onGoToAdmin}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] font-semibold text-[var(--ink)] cursor-pointer"
              >
                Open Console
              </button>
            )}
          </div>
        )}

        {capReached && (
          <div className="mx-4 mt-3 p-3 rounded-xl bg-[var(--urgent-soft)] text-[var(--urgent)] text-xs font-medium">
            Monthly team cap ({data?.monthlyCap} calls) reached. Ask an Admin to raise it in the AI Console.
          </div>
        )}

        {/* Messages Area */}
        <div className="flex-1 overflow-y-auto px-4 py-5 space-y-5">
          {(!data || data.messages.length === 0) && oracleMessages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-8 space-y-5">
              <motion.div
                animate={{ y: [0, -5, 0] }}
                transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut' }}
                className="w-12 h-12 rounded-2xl bg-[var(--teal-soft)] text-[var(--teal)] flex items-center justify-center shadow-md"
              >
                <Sparkles className="w-6 h-6" />
              </motion.div>
              <div className="space-y-1.5 max-w-md">
                <h2 className="font-display text-2xl font-bold tracking-tight">
                  {MODES.find((m) => m.id === mode)?.label} workspace
                </h2>
                <p className="text-sm text-[var(--ink-muted)]">
                  Multi-thread chat with Markdown, copyable code, hackathon context, and one-click saving to Notes or
                  Kanban tasks.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 max-w-2xl w-full">
                {STARTER_PROMPTS[mode].map((sp, i) => (
                  <motion.button
                    key={sp}
                    type="button"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.06, duration: 0.28 }}
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.98 }}
                    disabled={sending || capReached || hourlyReached}
                    onClick={() => sendQuestion(sp)}
                    className="text-left text-xs leading-relaxed px-3.5 py-3 rounded-xl border border-[var(--border)] bg-[var(--surface)]/75 hover:border-[var(--accent-1)] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {sp}
                  </motion.button>
                ))}
              </div>
            </div>
          ) : (
            <AnimatePresence initial={false}>
              {data?.messages.map((m, idx) => (
                <motion.div
                  key={m.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div className={`max-w-[88%] md:max-w-[78%] space-y-1.5 ${m.role === 'user' ? 'items-end' : 'items-start'} flex flex-col`}>
                    <div
                      className={`rounded-2xl px-4 py-3 shadow-sm ${
                        m.role === 'user'
                          ? 'accent-btn text-sm whitespace-pre-wrap leading-relaxed'
                          : 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)] w-full'
                      }`}
                    >
                      {m.role === 'user' ? m.content : <MarkdownMessage content={m.content} />}
                    </div>

                    {/* Metadata & quick actions */}
                    <div className="flex flex-wrap items-center gap-2 px-1 text-[11px] text-[var(--ink-faint)]">
                      {m.role === 'assistant' && (
                        <>
                          {(m.slotUsed || m.modelUsed) && (
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--surface-subtle)] border border-[var(--border)]">
                              {m.slotUsed ? `${m.slotUsed} · ` : ''}
                              {m.modelUsed || 'default'}
                            </span>
                          )}
                          {m.latencyMs ? <span>{(m.latencyMs / 1000).toFixed(1)}s</span> : null}
                          {m.tokensUsed ? <span>{m.tokensUsed.toLocaleString()} tok</span> : null}
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCopyMessage(m)}
                        className="inline-flex items-center gap-1 hover:text-[var(--ink)] cursor-pointer transition-colors"
                      >
                        {copiedId === m.id ? <Check className="w-3 h-3 text-[var(--teal)]" /> : <Copy className="w-3 h-3" />}
                        {copiedId === m.id ? 'Copied' : 'Copy'}
                      </button>
                      {m.role === 'user' && (
                        <button
                          type="button"
                          onClick={() => {
                            setPrompt(m.content);
                            textareaRef.current?.focus();
                          }}
                          className="inline-flex items-center gap-1 hover:text-[var(--accent-1)] cursor-pointer transition-colors"
                        >
                          <Pencil className="w-3 h-3" />
                          Edit &amp; resend
                        </button>
                      )}
                      {m.role === 'assistant' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSaveToNote(m)}
                            className="inline-flex items-center gap-1 hover:text-[var(--teal)] cursor-pointer transition-colors"
                          >
                            <BookmarkPlus className="w-3 h-3" />
                            Save note
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveToTask(m)}
                            className="inline-flex items-center gap-1 hover:text-[var(--accent-1)] cursor-pointer transition-colors"
                          >
                            <CheckSquare className="w-3 h-3" />
                            Make task
                          </button>
                          {idx === lastAssistantIdx && !sending && (
                            <button
                              type="button"
                              onClick={handleRegenerate}
                              className="inline-flex items-center gap-1 hover:text-[var(--ink)] cursor-pointer transition-colors"
                            >
                              <RefreshCw className="w-3 h-3" />
                              Regenerate
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </motion.div>
              ))}

              {oracleMessages.map((om) => (
                <motion.div
                  key={om.id}
                  initial={{ opacity: 0, y: 12, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  className="flex justify-start"
                >
                  <div className="max-w-[85%] rounded-2xl px-4 py-3.5 text-sm leading-relaxed border border-amber-500/50 bg-amber-500/10 text-[var(--ink)] shadow-md space-y-1.5 hc-gold-shimmer">
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-amber-500">
                      <Sparkles className="w-3.5 h-3.5" />
                      Crew Oracle Prophecy
                    </div>
                    <p className="italic">{om.text}</p>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          )}

          {sending && (
            <div className="flex justify-start">
              <div className="rounded-2xl px-4 py-3 bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--ink-muted)] inline-flex items-center gap-2.5">
                <span>Thinking</span>
                <span className="inline-flex items-center gap-1">
                  {[0, 1, 2].map((d) => (
                    <motion.span
                      key={d}
                      className="w-1.5 h-1.5 rounded-full bg-[var(--teal)]"
                      animate={{ y: [0, -4, 0], opacity: [0.4, 1, 0.4] }}
                      transition={{ duration: 0.9, repeat: Infinity, delay: d * 0.16 }}
                    />
                  ))}
                </span>
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Error */}
        {error && (
          <div className="mx-4 mb-2 px-3.5 py-2.5 rounded-xl bg-[var(--urgent-soft)] text-[var(--urgent)] text-xs flex items-center justify-between gap-2">
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} className="cursor-pointer opacity-70 hover:opacity-100">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Composer + Mode Chips + Prompt Library */}
        <div className="border-t border-[var(--border)] bg-[var(--surface)]/75 p-3 space-y-2.5 relative">
          <AnimatePresence>
            {showTemplates && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                className="absolute bottom-full left-3 right-3 mb-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xl p-3 z-20"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-[var(--teal)]" />
                    CrewPilot Prompt Templates
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowTemplates(false)}
                    className="p-1 rounded hover:bg-[var(--surface-subtle)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                  {PROMPT_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.title}
                      type="button"
                      onClick={() => {
                        setMode(tpl.mode);
                        setPrompt(tpl.prompt);
                        setShowTemplates(false);
                        textareaRef.current?.focus();
                      }}
                      className="text-left p-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent-1)] transition-colors cursor-pointer space-y-0.5"
                    >
                      <div className="text-xs font-semibold text-[var(--ink)]">{tpl.title}</div>
                      <div className="text-[11px] text-[var(--ink-faint)] line-clamp-2">{tpl.prompt}</div>
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  title={m.hint}
                  onClick={() => {
                    setMode(m.id);
                    syncThreadMeta({ mode: m.id });
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer transition-colors border ${
                    mode === m.id
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-1)]/50 text-[var(--accent-1)]'
                      : 'bg-[var(--bg)] border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowTemplates((s) => !s)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 inline-flex items-center gap-1 border cursor-pointer transition-colors ${
                showTemplates
                  ? 'border-[var(--teal)] bg-[var(--teal-soft)] text-[var(--teal)]'
                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
              title="Insert reusable hackathon prompt"
            >
              <BookOpen className="w-3 h-3" />
              Templates
            </button>
          </div>

          <div className="flex items-end gap-2">
            <textarea
              ref={textareaRef}
              rows={1}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={handleComposerKeyDown}
              disabled={sending || capReached || hourlyReached}
              placeholder={
                capReached
                  ? 'Monthly team cap reached'
                  : hourlyReached
                  ? `Hourly limit reached (${data?.hourlyLimit}/hr)`
                  : 'Ask CrewPilot anything... (Shift+Enter newline, Ctrl+K new chat)'
              }
              className="flex-1 min-h-[44px] max-h-[180px] resize-none px-3.5 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] text-sm text-[var(--ink)] placeholder:text-[var(--ink-faint)] outline-none focus:border-[var(--accent-1)] disabled:opacity-60 transition-colors"
            />
            {sending ? (
              <button
                type="button"
                onClick={handleStop}
                className="min-h-[44px] px-4 rounded-xl bg-[var(--urgent-soft)] text-[var(--urgent)] border border-[var(--urgent)]/40 text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Stop
              </button>
            ) : (
              <motion.button
                type="button"
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.96 }}
                onClick={() => sendQuestion(prompt)}
                disabled={!prompt.trim() || capReached || hourlyReached}
                className="min-h-[44px] px-4 rounded-xl accent-btn text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 shrink-0"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Send</span>
              </motion.button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
