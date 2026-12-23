import { useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { LogOut, ShieldCheck, Check, X, AlertCircle, Sparkles } from 'lucide-react';
import { apiFetch, ApiError, formatRelativeTime, initials } from '../lib/api';
import { ScrollReveal, SpotlightCard, TiltGlassCard } from './MotionEffects';
import type { Member, MemberStatus } from '../types';

interface ProfileViewProps {
  user: Member;
  members: Member[];
  onUserUpdated: (user: Member) => void;
  onRefreshTeam: () => Promise<void>;
  onGoToAdmin: () => void;
  onLogout: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'warn' | 'error') => void;
}

export function ProfileView({
  user,
  members,
  onUserUpdated,
  onRefreshTeam,
  onGoToAdmin,
  onLogout,
  onToast,
}: ProfileViewProps) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [role, setRole] = useState(user.role);
  const [availability, setAvailability] = useState(user.availability);
  const [status, setStatus] = useState<MemberStatus>(user.status);
  const [skillsText, setSkillsText] = useState(user.skills.join(', '));
  const [saving, setSaving] = useState(false);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const skills = skillsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await apiFetch<{ user: Member }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ displayName, role, availability, status, skills }),
      });
      onUserUpdated(res.user);
      await onRefreshTeam();
      onToast('Profile saved.', 'ok');
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not save profile.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function clearStuck() {
    try {
      const res = await apiFetch<{ user: Member }>('/api/profile/clear-stuck', { method: 'POST' });
      onUserUpdated(res.user);
      await onRefreshTeam();
      onToast('Help flag cleared.', 'ok');
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Failed to clear help flag.', 'error');
    }
  }

  return (
    <div className="space-y-8 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">Profile & Crew</h1>
          <p className="text-sm text-[var(--ink-muted)] mt-1">
            Update your role, skills, availability, and live status visible to your 6-person crew.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          {user.isAdmin && (
            <button
              type="button"
              onClick={onGoToAdmin}
              className="min-h-[40px] px-4 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-sm font-semibold inline-flex items-center gap-2 hover:border-[var(--ink)] cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-[var(--accent-solid)]" />
              Admin panel
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="min-h-[40px] px-4 rounded-lg border border-[var(--border)] text-sm font-medium text-[var(--ink-muted)] hover:text-[var(--urgent)] hover:border-[var(--urgent)]/40 inline-flex items-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sign out
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Edit Profile Column: 3D Holographic Crew Badge + Glass Form */}
        <div className="lg:col-span-5 space-y-4 h-fit">
          <TiltGlassCard
            maxTilt={7}
            className="rounded-2xl hc-glass border border-[var(--border-strong)] p-5"
          >
            <div className="flex items-center justify-between gap-3 mb-4">
              <span className="text-[11px] font-bold uppercase tracking-widest text-[var(--accent-1)] inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                HackCrew Pass
              </span>
              <span className="text-[11px] font-mono text-[var(--muted)] tabular-nums">
                #{String(user.id).padStart(2, '0')} / 06
              </span>
            </div>
            <div className="flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-2xl accent-gradient font-display font-bold text-xl flex items-center justify-center shrink-0 shadow-md">
                {initials(user.displayName)}
              </div>
              <div className="min-w-0">
                <div className="font-display font-bold text-2xl truncate text-[var(--ink)]">{user.displayName}</div>
                <div className="text-xs text-[var(--ink-muted)] flex items-center gap-1.5">
                  <span>
                    {user.isAdmin ? 'Admin · ' : ''}
                    {user.role}
                  </span>
                </div>
              </div>
            </div>
            {user.skills.length > 0 && (
              <div className="mt-4 pt-3 border-t border-[var(--line)] flex flex-wrap gap-1.5">
                {user.skills.slice(0, 5).map((sk) => (
                  <span
                    key={sk}
                    className="px-2 py-0.5 rounded-md bg-[var(--bg)]/70 border border-[var(--line)] text-[11px] text-[var(--ink-muted)]"
                  >
                    {sk}
                  </span>
                ))}
              </div>
            )}
          </TiltGlassCard>

          <form
            onSubmit={handleSave}
            className="rounded-2xl hc-glass border border-[var(--border)] p-6 space-y-4"
          >

          {user.isStuck && (
            <div className="p-3 rounded-lg bg-[var(--urgent-soft)] text-[var(--urgent)] text-xs flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                Marked as stuck on “{user.stuckTaskTitle}”
              </span>
              <button
                type="button"
                onClick={clearStuck}
                className="underline font-semibold cursor-pointer shrink-0 inline-flex items-center gap-1"
              >
                <X className="w-3 h-3" />
                Clear
              </button>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-sm font-medium">Display name</label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={32}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full min-h-[42px] px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-sm font-medium">Role</label>
              <span className="text-xs text-[var(--ink-faint)] tabular-nums">{role.length}/40</span>
            </div>
            <input
              type="text"
              required
              maxLength={40}
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="w-full min-h-[42px] px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium">Status</label>
            <div className="grid grid-cols-3 gap-2">
              {(['free', 'busy', 'offline'] as MemberStatus[]).map((s) => (
                <motion.button
                  key={s}
                  type="button"
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.94 }}
                  onClick={() => setStatus(s)}
                  className={`min-h-[40px] rounded-lg border text-sm font-medium capitalize flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                    status === s
                      ? 'border-[var(--accent-1)] bg-[var(--surface-subtle)] font-semibold'
                      : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{
                      backgroundColor:
                        s === 'free' ? 'var(--online)' : s === 'busy' ? 'var(--busy)' : 'var(--offline)',
                    }}
                  />
                  {s}
                </motion.button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium">Skills (comma separated)</label>
            <input
              type="text"
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              placeholder="React, Python, Figma, Pitching"
              className="w-full min-h-[42px] px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium">Availability</label>
            <input
              type="text"
              maxLength={120}
              value={availability}
              onChange={(e) => setAvailability(e.target.value)}
              placeholder="Free Sat–Sun afternoon, UTC-5"
              className="w-full min-h-[42px] px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-sm"
            />
          </div>

          <motion.button
            type="submit"
            whileHover={{ scale: 1.01, y: -1 }}
            whileTap={{ scale: 0.97 }}
            disabled={saving}
            className="w-full min-h-[44px] rounded-lg accent-gradient font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <Check className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save profile'}
          </motion.button>
        </form>
        </div>

        {/* Team Roster */}
        <section className="lg:col-span-7 space-y-4">
          <h2 className="font-display text-xl font-bold tracking-tight tabular-nums">
            Team Roster ({members.length} / 6)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {members.map((m, idx) => {
              const dotColor =
                m.status === 'free' ? 'var(--online)' : m.status === 'busy' ? 'var(--busy)' : 'var(--offline)';
              return (
                <ScrollReveal key={m.id} delay={idx * 0.04}>
                  <SpotlightCard className="rounded-2xl p-5 hc-glass border border-[var(--border)] transition-transform duration-200 hover:-translate-y-1 h-full">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative w-10 h-10 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)] font-display font-bold flex items-center justify-center shrink-0">
                            {initials(m.displayName)}
                            <span className="absolute -bottom-0.5 -right-0.5 flex h-3 w-3" title={m.status}>
                              {(m.isOnline || m.status === 'free') && (
                                <span
                                  className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-60"
                                  style={{ backgroundColor: dotColor }}
                                />
                              )}
                              <span
                                className="relative inline-flex w-3 h-3 rounded-full border-2 border-[var(--surface)]"
                                style={{ backgroundColor: dotColor }}
                              />
                            </span>
                          </div>
                          <div className="min-w-0">
                            <div className="font-display font-bold text-base truncate flex items-center gap-1.5">
                              {m.displayName}
                              {m.isAdmin && (
                                <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-solid)]">
                                  Admin
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-[var(--ink-muted)] truncate">{m.role}</div>
                          </div>
                        </div>
                        <span className="text-xs font-medium capitalize text-[var(--ink-faint)] shrink-0">
                          {m.isOnline ? 'Online' : m.status}
                        </span>
                      </div>

                      {m.isStuck && (
                        <div className="text-xs font-medium px-2.5 py-1.5 rounded-md bg-[var(--urgent-soft)] text-[var(--urgent)]">
                          Needs help: {m.stuckTaskTitle}
                        </div>
                      )}

                      {m.skills.length > 0 && (
                        <div className="text-xs text-[var(--ink-muted)]">{m.skills.join(' · ')}</div>
                      )}

                      <div className="text-xs text-[var(--ink-faint)] flex items-center justify-between pt-2 border-t border-[var(--border)]">
                        <span className="truncate">{m.availability || 'No availability set'}</span>
                        <span className="shrink-0 ml-2">{formatRelativeTime(m.lastSeenAt)}</span>
                      </div>
                    </div>
                  </SpotlightCard>
                </ScrollReveal>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
