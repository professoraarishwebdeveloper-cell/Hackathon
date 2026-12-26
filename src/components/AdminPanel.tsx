import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ShieldCheck,
  Check,
  Trash2,
  RefreshCw,
  KeyRound,
  Database,
  Award,
  AlertTriangle,
} from 'lucide-react';
import { apiFetch, ApiError, formatRelativeTime } from '../lib/api';
import { ScrollReveal } from './MotionEffects';
import { AdminAiConsole } from './AdminAiConsole';
import type { AdminOverview } from '../types';

interface AdminPanelProps {
  onGlobalRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'warn' | 'error') => void;
}

export function AdminPanel({ onGlobalRefresh, onToast }: AdminPanelProps) {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);

  const [majorList, setMajorList] = useState('');
  const [prizeThreshold, setPrizeThreshold] = useState('10000');
  const [savingCfg, setSavingCfg] = useState(false);

  const [resetPasswords, setResetPasswords] = useState<Record<number, string>>({});

  async function loadOverview() {
    setLoading(true);
    try {
      const res = await apiFetch<AdminOverview>('/api/admin/overview');
      setData(res);
      setMajorList(Array.isArray(res.config.majorOrganisers) ? res.config.majorOrganisers.join(', ') : '');
      setPrizeThreshold(String(res.config.prizeThreshold));
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Unable to load Admin panel.', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOverview();
  }, []);

  async function handleModAction(type: string, id: number, action: 'approve' | 'remove') {
    try {
      await apiFetch(`/api/admin/moderation/${type}/${id}`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      onToast(action === 'approve' ? 'Item approved and visible to team.' : 'Item removed.', 'ok');
      await loadOverview();
      await onGlobalRefresh();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Action failed.', 'error');
    }
  }

  async function handleSelectToggle(hackathonId: number, nextSelected: boolean) {
    try {
      await apiFetch(`/api/admin/hackathons/${hackathonId}/select`, {
        method: 'POST',
        body: JSON.stringify({ selected: nextSelected }),
      });
      onToast(nextSelected ? 'Hackathon manually selected.' : 'Manual selection removed.', 'ok');
      await loadOverview();
      await onGlobalRefresh();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Failed to update selection.', 'error');
    }
  }

  async function handleSaveConfig() {
    setSavingCfg(true);
    try {
      await apiFetch('/api/admin/config', {
        method: 'PATCH',
        body: JSON.stringify({
          majorOrganisers: majorList
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          prizeThreshold: Number(prizeThreshold) || 0,
        }),
      });
      onToast('Admin settings saved.', 'ok');
      await loadOverview();
      await onGlobalRefresh();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not save settings.', 'error');
    } finally {
      setSavingCfg(false);
    }
  }

  async function handleRunSync() {
    setSyncing(true);
    try {
      const res = await apiFetch<{ fetchedCount: number; sources: string[] }>('/api/admin/sync', {
        method: 'POST',
      });
      await loadOverview();
      await onGlobalRefresh();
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

  async function handleDemoToggle(enable: boolean) {
    setDemoBusy(true);
    try {
      await apiFetch('/api/admin/demo', {
        method: 'POST',
        body: JSON.stringify({ enabled: enable }),
      });
      onToast(enable ? 'Demo Mode loaded.' : 'Demo Mode turned off and sample records removed.', 'ok');
      await loadOverview();
      await onGlobalRefresh();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Demo Mode toggle failed.', 'error');
    } finally {
      setDemoBusy(false);
    }
  }

  async function handleResetPassword(userId: number) {
    const newPassword = (resetPasswords[userId] || '').trim();
    if (newPassword.length < 6) {
      onToast('Enter at least 6 characters for the new password.', 'warn');
      return;
    }
    try {
      await apiFetch(`/api/admin/users/${userId}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword }),
      });
      setResetPasswords((prev) => ({ ...prev, [userId]: '' }));
      onToast('Password reset successfully.', 'ok');
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Reset failed.', 'error');
    }
  }

  if (loading || !data) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-xl bg-[var(--surface)] border border-[var(--border)] skeleton-pulse" />
        <div className="h-64 rounded-xl bg-[var(--surface)] border border-[var(--border)] skeleton-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight flex items-center gap-2">
            <ShieldCheck className="w-7 h-7 text-[var(--accent-solid)]" />
            Admin Panel
          </h1>
          <p className="text-sm text-[var(--ink-muted)] mt-1">
            Moderation queue, live sync adapters, Major rules, AI model & monthly cap, and member password resets.
          </p>
        </div>
        <motion.button
          type="button"
          whileHover={{ scale: 1.03, y: -1 }}
          whileTap={{ scale: 0.96 }}
          onClick={handleRunSync}
          disabled={syncing}
          className="min-h-[42px] px-5 rounded-lg accent-gradient font-semibold text-sm inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
          {syncing ? 'Syncing...' : 'Run sync now'}
        </motion.button>
      </div>

      {/* 1. Moderation Review Queue */}
      <ScrollReveal>
      <section className="rounded-2xl hc-glass border border-[var(--border)] p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-[var(--warn)]" />
            Moderation Review Queue ({data.queue.length})
          </h2>
          <span className="text-xs text-[var(--ink-faint)]">Flagged and pending items stay hidden until approved</span>
        </div>

        {data.queue.length === 0 ? (
          <p className="text-sm text-[var(--ink-muted)] py-4">Queue is clear — no items waiting for review.</p>
        ) : (
          <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-lg">
            {data.queue.map((item) => (
              <div key={`${item.type}-${item.id}`} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs flex flex-wrap items-center gap-2">
                    <span className="font-semibold capitalize px-2 py-0.5 rounded bg-[var(--warn-soft)] text-[var(--warn)]">
                      {item.status} · {item.type.replace('_', ' ')}
                    </span>
                    <span className="font-medium text-[var(--ink)]">{item.authorName}</span>
                    <span className="text-[var(--ink-faint)]">{formatRelativeTime(item.createdAt)}</span>
                  </div>
                  <p className="text-sm text-[var(--ink)] break-words">{item.preview}</p>
                  <p className="text-xs text-[var(--ink-muted)]">Reason: {item.reason}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleModAction(item.type, item.id, 'approve')}
                    className="min-h-[36px] px-3 rounded-lg bg-[var(--selected-soft)] text-[var(--selected)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => handleModAction(item.type, item.id, 'remove')}
                    className="min-h-[36px] px-3 rounded-lg bg-[var(--urgent-soft)] text-[var(--urgent)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      </ScrollReveal>

      {/* 2. Full AI Endpoints & Model Console */}
      <ScrollReveal delay={0.05}>
        <AdminAiConsole
          initialSettings={data.aiSettings}
          initialUsage={data.aiUsage}
          onUpdated={loadOverview}
          onToast={onToast}
        />
      </ScrollReveal>

      {/* 3. Major Event Criteria */}
      <ScrollReveal delay={0.07}>
        <section className="rounded-2xl hc-glass border border-[var(--border)] p-6 space-y-4">
          <h2 className="font-display text-xl font-bold flex items-center gap-2">
            <Award className="w-5 h-5 text-[var(--accent-solid)]" />
            Major Event Criteria
          </h2>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-sm font-medium">Major organisers (comma separated)</label>
              <textarea
                rows={3}
                value={majorList}
                onChange={(e) => setMajorList(e.target.value)}
                className="w-full p-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm resize-none"
              />
            </div>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Prize threshold (USD equivalent)</label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={prizeThreshold}
                  onChange={(e) => setPrizeThreshold(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm tabular-nums"
                />
              </div>
              <button
                type="button"
                onClick={handleSaveConfig}
                disabled={savingCfg}
                className="min-h-[40px] px-5 rounded-lg border border-[var(--border-strong)] text-sm font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer disabled:opacity-60"
              >
                {savingCfg ? 'Saving...' : 'Update criteria'}
              </button>
            </div>
          </div>
        </section>
      </ScrollReveal>

      {/* 3. Live Sync Adapter Diagnostics + Demo Mode Switch */}
      <ScrollReveal delay={0.08}>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-2xl hc-glass border border-[var(--border)] p-6 space-y-4">
          <h2 className="font-display text-xl font-bold flex items-center gap-2">
            <motion.span
              animate={{ rotate: 360 }}
              transition={{ duration: 14, repeat: Infinity, ease: 'linear' }}
              className="inline-flex"
            >
              <RefreshCw className="w-5 h-5 text-[var(--teal)]" />
            </motion.span>
            Source Sync Diagnostics
          </h2>
          <p className="text-xs text-[var(--ink-muted)]">
            {data.config.lastSyncSummary || 'Sync runs on startup and every 4 hours.'}
          </p>
          <div className="space-y-2.5">
            {!Array.isArray(data.config.syncDiagnostics) || data.config.syncDiagnostics.length === 0 ? (
              <p className="text-xs text-[var(--ink-faint)]">No sync runs recorded yet.</p>
            ) : (
              data.config.syncDiagnostics.map((d) => (
                <div key={d.source} className="p-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)] text-xs space-y-1">
                  <div className="flex items-center justify-between font-semibold">
                    <span>{d.source}</span>
                    <span
                      className={
                        d.status === 'ok'
                          ? 'text-[var(--selected)]'
                          : d.status === 'skipped_optional' || d.status === 'skipped_robots'
                          ? 'text-[var(--ink-muted)]'
                          : 'text-[var(--urgent)]'
                      }
                    >
                      {d.status === 'ok'
                        ? `${d.count} events`
                        : d.status === 'skipped_optional'
                        ? 'Skipped (optional)'
                        : d.status === 'skipped_robots'
                        ? 'Skipped (robots.txt)'
                        : d.status}
                    </span>
                  </div>
                  <p className="text-[var(--ink-muted)]">{d.message}</p>
                </div>
              ))
            )}
          </div>

          {data.config.feedSources?.length > 0 && (
            <div className="pt-2 border-t border-[var(--border)] space-y-2">
              <div className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-wider">
                Configured Live Feed Sources
              </div>
              <div className="space-y-1.5">
                {data.config.feedSources.map((fs) => (
                  <div key={fs.name} className="text-[11px] flex flex-wrap items-center justify-between gap-2 text-[var(--ink-muted)]">
                    <span>
                      <strong className="text-[var(--ink)]">{fs.name}</strong> ({fs.required ? 'required' : 'optional'}) ·{' '}
                      <code className="text-[10px]">{fs.envVar}</code>
                    </span>
                    <span className={fs.configuredOverride ? 'text-[var(--selected)] font-medium' : 'text-[var(--ink-faint)]'}>
                      {fs.configuredOverride ? 'Custom override active' : fs.format}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="rounded-2xl hc-glass border border-[var(--border)] p-6 space-y-4">
          <h2 className="font-display text-xl font-bold flex items-center gap-2">
            <Database className="w-5 h-5 text-[var(--accent-solid)]" />
            Demo Mode (Opt-In Only)
          </h2>
          <p className="text-sm text-[var(--ink-muted)] leading-relaxed">
            Demo Mode is <strong>off by default</strong> and never loads automatically when live sync is empty. Use this
            switch only if you intentionally want to load sample hackathons, tasks, messages, and polls.
          </p>
          <div className="pt-1 flex items-center gap-3">
            {data.config.demoMode ? (
              <button
                type="button"
                disabled={demoBusy}
                onClick={() => handleDemoToggle(false)}
                className="min-h-[42px] px-5 rounded-lg bg-[var(--urgent)] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                {demoBusy ? 'Removing...' : 'Unload Demo Data'}
              </button>
            ) : (
              <button
                type="button"
                disabled={demoBusy}
                onClick={() => handleDemoToggle(true)}
                className="min-h-[42px] px-5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] text-sm font-semibold hover:border-[var(--ink)] cursor-pointer disabled:opacity-60"
              >
                {demoBusy ? 'Loading...' : 'Load Demo Data'}
              </button>
            )}
            <span className="text-xs font-medium text-[var(--ink-faint)]">
              Current state: {data.config.demoMode ? 'Active' : 'Off (Live only)'}
            </span>
          </div>
        </section>
      </div>
      </ScrollReveal>

      {/* 4. Manual Hackathon Selection */}
      {data.hackathons.length > 0 && (
        <ScrollReveal delay={0.1}>
        <section className="rounded-2xl hc-glass border border-[var(--border)] p-6 space-y-4">
          <h2 className="font-display text-xl font-bold">Manual Hackathon Selection</h2>
          <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-lg max-h-[320px] overflow-y-auto">
            {data.hackathons.map((h) => (
              <div key={h.id} className="px-4 py-3 flex items-center justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <div className="font-semibold truncate">{h.name}</div>
                  <div className="text-xs text-[var(--ink-muted)] tabular-nums">
                    {h.organiser} · {h.voteCount} votes {h.isClosed ? '· Archived' : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleSelectToggle(h.id, !h.manualSelected)}
                  className={`min-h-[34px] px-3.5 rounded-lg text-xs font-semibold cursor-pointer shrink-0 ${
                    h.manualSelected
                      ? 'bg-[var(--selected-soft)] text-[var(--selected)]'
                      : 'border border-[var(--border-strong)] hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  {h.manualSelected ? 'Selected (click to undo)' : 'Select'}
                </button>
              </div>
            ))}
          </div>
        </section>
        </ScrollReveal>
      )}

      {/* 5. Member Password Resets */}
      <ScrollReveal delay={0.12}>
      <section className="rounded-2xl hc-glass border border-[var(--border)] p-6 space-y-4">
        <h2 className="font-display text-xl font-bold flex items-center gap-2">
          <KeyRound className="w-5 h-5 text-[var(--ink-muted)]" />
          Reset Member Password
        </h2>
        <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-lg">
          {data.members.map((m) => (
            <div key={m.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-sm">{m.displayName}</div>
                <div className="text-xs text-[var(--ink-muted)]">{m.role}</div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  placeholder="New password (6+ chars)"
                  value={resetPasswords[m.id] || ''}
                  onChange={(e) => setResetPasswords((prev) => ({ ...prev, [m.id]: e.target.value }))}
                  className="min-h-[36px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-xs w-48"
                />
                <button
                  type="button"
                  onClick={() => handleResetPassword(m.id)}
                  className="min-h-[36px] px-3.5 rounded-lg border border-[var(--border-strong)] text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer whitespace-nowrap"
                >
                  Reset
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
      </ScrollReveal>
    </div>
  );
}
