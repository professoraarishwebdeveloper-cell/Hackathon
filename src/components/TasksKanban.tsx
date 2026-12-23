import { useState, type FormEvent } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import confetti from 'canvas-confetti';
import {
  Plus,
  Trash2,
  MessageSquare,
  Calendar,
  User,
  AlertTriangle,
  GripVertical,
  ArrowRight,
  X,
} from 'lucide-react';
import { apiFetch, ApiError, formatDateShort } from '../lib/api';
import type { Hackathon, Member, TaskItem } from '../types';

interface TasksKanbanProps {
  tasks: TaskItem[];
  members: Member[];
  selectedHackathons: Hackathon[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'warn' | 'error') => void;
}

const COLUMNS: Array<{
  key: 'todo' | 'in_progress' | 'done';
  label: string;
  barStyle: string;
  badgeClass: string;
}> = [
  {
    key: 'todo',
    label: 'To Do',
    barStyle: 'linear-gradient(90deg, var(--accent-a), var(--accent-b))',
    badgeClass: 'bg-[var(--accent-soft)] text-[var(--accent-solid)]',
  },
  {
    key: 'in_progress',
    label: 'In Progress',
    barStyle: 'linear-gradient(90deg, var(--teal), var(--teal-bright))',
    badgeClass: 'bg-[var(--teal-soft)] text-[var(--teal)]',
  },
  {
    key: 'done',
    label: 'Done',
    barStyle: 'linear-gradient(90deg, var(--selected), var(--teal-bright))',
    badgeClass: 'bg-[var(--selected-soft)] text-[var(--selected)]',
  },
];

export function TasksKanban({ tasks, members, selectedHackathons, onRefresh, onToast }: TasksKanbanProps) {
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [hackathonId, setHackathonId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [hoverCol, setHoverCol] = useState<string | null>(null);
  const [activeTask, setActiveTask] = useState<TaskItem | null>(null);
  const [commentText, setCommentText] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);

  const doneCount = tasks.filter((t) => t.status === 'done').length;
  const pct = tasks.length > 0 ? Math.round((doneCount / tasks.length) * 100) : 0;

  async function handleCreateTask(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ status: string; moderation: { reason: string } }>('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          assigneeId: assigneeId ? Number(assigneeId) : null,
          dueDate: dueDate || null,
          hackathonId: hackathonId ? Number(hackathonId) : null,
        }),
      });
      if (res.status === 'approved') {
        onToast('Task added to To Do.', 'ok');
      } else {
        onToast(`Task saved as ${res.status} for Admin review (${res.moderation.reason}).`, 'warn');
      }
      setTitle('');
      setDescription('');
      setAssigneeId('');
      setDueDate('');
      setHackathonId('');
      setShowForm(false);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not create task.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function moveTask(taskId: number, status: 'todo' | 'in_progress' | 'done') {
    const existing = tasks.find((t) => t.id === taskId);
    try {
      await apiFetch(`/api/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      if (status === 'done' && existing?.status !== 'done') {
        confetti({
          particleCount: 60,
          spread: 70,
          origin: { y: 0.65 },
          colors: ['#5BB8AE', '#F0805A', '#F59E0B', '#F3F1EE'],
        });
        onToast(`Task complete: "${existing?.title || 'Task'}" — nice shipping!`, 'ok');
      }
      await onRefresh();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not move task.', 'error');
    }
  }

  async function deleteTask(taskId: number) {
    try {
      await apiFetch(`/api/tasks/${taskId}`, { method: 'DELETE' });
      if (activeTask?.id === taskId) setActiveTask(null);
      onToast('Task deleted.', 'ok');
      await onRefresh();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not delete task.', 'error');
    }
  }

  async function submitComment(e: FormEvent) {
    e.preventDefault();
    if (!activeTask || !commentText.trim()) return;
    setCommentBusy(true);
    try {
      const res = await apiFetch<{ status: string; moderation: { reason: string } }>(
        `/api/tasks/${activeTask.id}/comments`,
        { method: 'POST', body: JSON.stringify({ content: commentText.trim() }) }
      );
      setCommentText('');
      onToast(
        res.status === 'approved' ? 'Comment posted.' : `Comment saved as ${res.status} for Admin review.`,
        res.status === 'approved' ? 'ok' : 'warn'
      );
      await onRefresh();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Comment rejected.', 'error');
    } finally {
      setCommentBusy(false);
    }
  }

  const currentModalTask = activeTask ? tasks.find((t) => t.id === activeTask.id) || activeTask : null;

  return (
    <div className="space-y-6 pb-8">
      {/* Header + Animated Progress bar */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2 flex-1">
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight">Tasks & Kanban</h1>
          <p className="text-sm font-medium text-[var(--ink-muted)] tabular-nums">
            <strong className="text-[var(--ink)]">{doneCount}</strong> of {tasks.length} tasks done ({pct}%) · Drag
            cards between columns to snap them into place.
          </p>
          <div className="max-w-md h-2.5 rounded-full bg-[var(--surface-subtle)] border border-[var(--border)] overflow-hidden">
            <motion.div
              animate={{ width: `${pct}%` }}
              transition={{ type: 'spring', stiffness: 200, damping: 24 }}
              className="h-full rounded-full"
              style={{ background: 'linear-gradient(90deg, var(--accent-a), var(--selected))' }}
            />
          </div>
        </div>
        <motion.button
          whileTap={{ scale: 0.95 }}
          whileHover={{ y: -1 }}
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="min-h-[44px] px-5 rounded-xl accent-gradient font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          New task
        </motion.button>
      </div>

      {/* Add Task Form */}
      <AnimatePresence>
        {showForm && (
          <motion.form
            initial={{ opacity: 0, height: 0, y: -6 }}
            animate={{ opacity: 1, height: 'auto', y: 0 }}
            exit={{ opacity: 0, height: 0, y: -6 }}
            onSubmit={handleCreateTask}
            className="rounded-2xl p-5 hc-glass border border-[var(--border-strong)] space-y-4 overflow-hidden"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-extrabold">Add a new task</h2>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="text-sm font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                Cancel
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <input
                type="text"
                required
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Task title (e.g. Build pitch slide deck)"
                className="min-h-[42px] px-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] text-sm md:col-span-2"
              />
              <textarea
                rows={2}
                maxLength={1000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional description or acceptance notes..."
                className="p-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] text-sm md:col-span-2 resize-none"
              />
              <select
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                className="min-h-[42px] px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
              >
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.displayName} ({m.role})
                  </option>
                ))}
              </select>
              <input
                type="datetime-local"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="min-h-[42px] px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
              />
              {selectedHackathons.length > 0 && (
                <select
                  value={hackathonId}
                  onChange={(e) => setHackathonId(e.target.value)}
                  className="min-h-[42px] px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] text-sm md:col-span-2"
                >
                  <option value="">General team task</option>
                  {selectedHackathons.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[42px] px-5 rounded-xl accent-gradient font-bold text-sm cursor-pointer disabled:opacity-60"
              >
                {submitting ? 'Checking & saving...' : 'Save task'}
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* 3 Colour-Coded Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        {COLUMNS.map((col) => {
          const items = tasks.filter((t) => t.status === col.key);
          const isOver = hoverCol === col.key;
          return (
            <section
              key={col.key}
              onDragOver={(e) => {
                e.preventDefault();
                setHoverCol(col.key);
              }}
              onDragLeave={() => setHoverCol(null)}
              onDrop={(e) => {
                e.preventDefault();
                const id = Number(e.dataTransfer.getData('text/plain') || draggingId);
                setHoverCol(null);
                setDraggingId(null);
                if (id) moveTask(id, col.key);
              }}
              className={`rounded-2xl overflow-hidden border min-h-[300px] transition-all ${
                isOver
                  ? 'bg-[var(--accent-soft)]/60 border-[var(--accent-1)] border-dashed scale-[1.015] shadow-[0_0_28px_rgba(240,128,90,0.25)]'
                  : 'hc-glass border-[var(--border)]'
              }`}
            >
              <div className="h-1.5 w-full" style={{ background: col.barStyle }} />
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between px-1">
                  <h2 className="font-display font-extrabold text-lg">{col.label}</h2>
                  <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold tabular-nums ${col.badgeClass}`}>
                    {items.length}
                  </span>
                </div>

                {items.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-7 text-center text-xs font-medium text-[var(--ink-faint)]">
                    Drop a task here
                  </div>
                ) : (
                  <motion.div layout className="space-y-3">
                    <AnimatePresence>
                      {items.map((task) => {
                        const nextCol =
                          col.key === 'todo' ? 'in_progress' : col.key === 'in_progress' ? 'done' : null;
                        return (
                          <motion.article
                            layout
                            key={task.id}
                            initial={{ opacity: 0, scale: 0.94 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.92 }}
                            transition={{ type: 'spring', stiffness: 380, damping: 28 }}
                            whileHover={{ y: -2 }}
                            draggable
                            onDragStart={(e) => {
                              const dragEvt = e as unknown as React.DragEvent<HTMLElement>;
                              dragEvt.dataTransfer?.setData('text/plain', String(task.id));
                              setDraggingId(task.id);
                            }}
                            onDragEnd={() => {
                              setDraggingId(null);
                              setHoverCol(null);
                            }}
                            className={`rounded-xl p-4 bg-[var(--surface)]/90 backdrop-blur border shadow-sm transition-all cursor-grab active:cursor-grabbing hover:shadow-md ${
                              task.isOverdue
                                ? 'border-[var(--urgent)] shadow-[0_0_16px_rgba(242,116,116,0.18)]'
                                : col.key === 'done'
                                ? 'border-[var(--selected)]/40'
                                : 'border-[var(--border)] hover:border-[var(--accent-1)]/50'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => setActiveTask(task)}
                                className="text-left font-display font-extrabold text-base leading-snug hover:text-[var(--accent-solid)] transition-colors cursor-pointer"
                              >
                                {task.title}
                              </button>
                              <GripVertical className="w-4 h-4 text-[var(--ink-faint)] shrink-0 mt-0.5" />
                            </div>

                            {task.description && (
                              <p className="text-xs text-[var(--ink-muted)] mt-1.5 line-clamp-2">{task.description}</p>
                            )}

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mt-3 text-xs font-medium text-[var(--ink-muted)]">
                              {task.assigneeName && (
                                <span className="inline-flex items-center gap-1">
                                  <User className="w-3 h-3 text-[var(--teal)]" />
                                  {task.assigneeName}
                                </span>
                              )}
                              {task.dueDate && (
                                <span
                                  className={`inline-flex items-center gap-1 tabular-nums ${
                                    task.isOverdue ? 'text-[var(--urgent)] font-bold' : ''
                                  }`}
                                >
                                  {task.isOverdue ? (
                                    <AlertTriangle className="w-3 h-3" />
                                  ) : (
                                    <Calendar className="w-3 h-3" />
                                  )}
                                  {task.isOverdue ? 'Overdue · ' : ''}
                                  {formatDateShort(task.dueDate)}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => setActiveTask(task)}
                                className="inline-flex items-center gap-1 hover:text-[var(--ink)] cursor-pointer tabular-nums"
                              >
                                <MessageSquare className="w-3 h-3" />
                                {task.comments.length}
                              </button>
                            </div>

                            <div className="flex items-center justify-between pt-3 mt-3 border-t border-[var(--border)]">
                              <button
                                type="button"
                                onClick={() => deleteTask(task.id)}
                                className="text-xs font-medium text-[var(--ink-faint)] hover:text-[var(--urgent)] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Delete
                              </button>
                              {nextCol && (
                                <button
                                  type="button"
                                  onClick={() => moveTask(task.id, nextCol)}
                                  className="text-xs font-bold text-[var(--teal)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                                >
                                  {nextCol === 'in_progress' ? 'Start' : 'Mark done'}
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </motion.article>
                        );
                      })}
                    </AnimatePresence>
                  </motion.div>
                )}
              </div>
            </section>
          );
        })}
      </div>

      {/* Animated Task Details Modal */}
      <AnimatePresence>
        {currentModalTask && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setActiveTask(null)}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={{ type: 'spring', stiffness: 380, damping: 28 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-2xl hc-glass border border-[var(--border-strong)] shadow-2xl p-6 space-y-4 max-h-[85vh] overflow-y-auto"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-xs font-bold text-[var(--accent-solid)]">
                    {currentModalTask.status === 'todo'
                      ? 'To Do'
                      : currentModalTask.status === 'in_progress'
                      ? 'In Progress'
                      : 'Done'}
                  </span>
                  <h3 className="font-display text-2xl font-extrabold mt-0.5">{currentModalTask.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTask(null)}
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl hover:bg-[var(--surface-subtle)] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              {currentModalTask.description && (
                <p className="text-sm text-[var(--ink-muted)] leading-relaxed">{currentModalTask.description}</p>
              )}
              <div className="space-y-2.5 pt-3 border-t border-[var(--border)]">
                <h4 className="font-display font-bold text-sm">Comments ({currentModalTask.comments.length})</h4>
                {currentModalTask.comments.length === 0 ? (
                  <p className="text-xs text-[var(--ink-faint)]">No comments yet.</p>
                ) : (
                  <div className="space-y-2">
                    {currentModalTask.comments.map((c) => (
                      <div key={c.id} className="p-3 rounded-xl bg-[var(--surface-subtle)] text-sm">
                        <div className="text-xs font-bold text-[var(--ink)]">{c.authorName}</div>
                        <p className="text-[var(--ink-muted)] mt-0.5">{c.content}</p>
                      </div>
                    ))}
                  </div>
                )}
                <form onSubmit={submitComment} className="flex gap-2 pt-2">
                  <input
                    type="text"
                    value={commentText}
                    maxLength={600}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder="Write a comment (moderated)..."
                    className="flex-1 min-h-[42px] px-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
                  />
                  <button
                    type="submit"
                    disabled={commentBusy || !commentText.trim()}
                    className="min-h-[42px] px-4 rounded-xl accent-gradient text-sm font-bold cursor-pointer disabled:opacity-50"
                  >
                    {commentBusy ? '...' : 'Post'}
                  </button>
                </form>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
