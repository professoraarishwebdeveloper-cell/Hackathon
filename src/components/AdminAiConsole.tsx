import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  Bot,
  CheckCircle2,
  Cpu,
  Download,
  History,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  SlidersHorizontal,
  Wifi,
  AlertCircle,
  Trash2,
  Zap,
} from 'lucide-react';
import { apiFetch, ApiError, formatRelativeTime } from '../lib/api';
import type { AdminAiSettings, AiUsageStats, RoutingStrategy, SlotPublicConfig } from '../types';

interface AdminAiConsoleProps {
  initialSettings: AdminAiSettings;
  initialUsage: AiUsageStats;
  onUpdated: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'warn' | 'error') => void;
}

interface SlotFormState {
  enabled: boolean;
  label: string;
  baseUrl: string;
  apiKey: string;
  clearApiKey: boolean;
  defaultModel: string;
}

interface TestResult {
  ok: boolean;
  latencyMs: number;
  modelsCount: number;
  modelUsed: string;
  replyPreview?: string;
  error?: string;
}

function toSlotForm(s: SlotPublicConfig): SlotFormState {
  return {
    enabled: s.enabled,
    label: s.label,
    baseUrl: s.urlSource === 'admin' ? s.baseUrl : '',
    apiKey: '',
    clearApiKey: false,
    defaultModel: s.defaultModel,
  };
}

export function AdminAiConsole({ initialSettings, initialUsage, onUpdated, onToast }: AdminAiConsoleProps) {
  const [settings, setSettings] = useState<AdminAiSettings>(initialSettings);
  const [usage, setUsage] = useState<AiUsageStats>(initialUsage);

  const [primary, setPrimary] = useState<SlotFormState>(() => toSlotForm(initialSettings.primary));
  const [secondary, setSecondary] = useState<SlotFormState>(() => toSlotForm(initialSettings.secondary));

  const [routingStrategy, setRoutingStrategy] = useState<RoutingStrategy>(initialSettings.routingStrategy);
  const [defaultChatModel, setDefaultChatModel] = useState(initialSettings.defaultChatModel);
  const [moderationModel, setModerationModel] = useState(initialSettings.moderationModel);
  const [moderationEnabled, setModerationEnabled] = useState(initialSettings.moderationEnabled);
  const [allowUserModelSelect, setAllowUserModelSelect] = useState(initialSettings.allowUserModelSelect);
  const [autoFetchModels, setAutoFetchModels] = useState(initialSettings.autoFetchModels);
  const [temperature, setTemperature] = useState(String(initialSettings.temperature));
  const [maxTokens, setMaxTokens] = useState(String(initialSettings.maxTokens));
  const [timeoutSeconds, setTimeoutSeconds] = useState(String(initialSettings.timeoutSeconds));
  const [hourlyLimit, setHourlyLimit] = useState(String(initialSettings.hourlyLimit));
  const [monthlyCap, setMonthlyCap] = useState(String(initialSettings.monthlyCap));
  const [systemPrompt, setSystemPrompt] = useState(initialSettings.systemPrompt);
  const [moderationGuidelines, setModerationGuidelines] = useState(initialSettings.moderationGuidelines);

  const [saving, setSaving] = useState(false);
  const [fetchingSlot, setFetchingSlot] = useState<'primary' | 'secondary' | 'all' | null>(null);
  const [testingSlot, setTestingSlot] = useState<'primary' | 'secondary' | null>(null);
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({});
  const [recentLogs, setRecentLogs] = useState<
    Array<{
      id: number;
      kind: string;
      slotId: string;
      modelUsed: string;
      tokensUsed: number;
      latencyMs: number;
      status: string;
      createdAt: string;
    }>
  >([]);

  async function loadRecentLogs() {
    try {
      const res = await apiFetch<{
        logs: Array<{
          id: number;
          kind: string;
          slotId: string;
          modelUsed: string;
          tokensUsed: number;
          latencyMs: number;
          status: string;
          createdAt: string;
        }>;
      }>('/api/admin/ai/logs');
      setRecentLogs(res.logs);
    } catch {
      // non-fatal
    }
  }

  useEffect(() => {
    loadRecentLogs();
  }, []);

  useEffect(() => {
    setSettings(initialSettings);
    setUsage(initialUsage);
    setPrimary(toSlotForm(initialSettings.primary));
    setSecondary(toSlotForm(initialSettings.secondary));
    setRoutingStrategy(initialSettings.routingStrategy);
    setDefaultChatModel(initialSettings.defaultChatModel);
    setModerationModel(initialSettings.moderationModel);
    setModerationEnabled(initialSettings.moderationEnabled);
    setAllowUserModelSelect(initialSettings.allowUserModelSelect);
    setAutoFetchModels(initialSettings.autoFetchModels);
    setTemperature(String(initialSettings.temperature));
    setMaxTokens(String(initialSettings.maxTokens));
    setTimeoutSeconds(String(initialSettings.timeoutSeconds));
    setHourlyLimit(String(initialSettings.hourlyLimit));
    setMonthlyCap(String(initialSettings.monthlyCap));
    setSystemPrompt(initialSettings.systemPrompt);
    setModerationGuidelines(initialSettings.moderationGuidelines);
  }, [initialSettings, initialUsage]);

  function applyServerSettings(next: AdminAiSettings, nextUsage?: AiUsageStats) {
    setSettings(next);
    if (nextUsage) setUsage(nextUsage);
    setPrimary(toSlotForm(next.primary));
    setSecondary(toSlotForm(next.secondary));
    setDefaultChatModel(next.defaultChatModel);
    setModerationModel(next.moderationModel);
  }

  async function handleSave(autoFetchNow = true) {
    setSaving(true);
    try {
      const res = await apiFetch<{
        settings: AdminAiSettings;
        usage: AiUsageStats;
        fetchResults: Array<{ slotId: string; ok: boolean; models: string[]; error?: string }>;
      }>('/api/admin/ai/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          primary: {
            enabled: primary.enabled,
            label: primary.label,
            baseUrl: primary.baseUrl,
            apiKey: primary.apiKey || undefined,
            clearApiKey: primary.clearApiKey,
            defaultModel: primary.defaultModel,
          },
          secondary: {
            enabled: secondary.enabled,
            label: secondary.label,
            baseUrl: secondary.baseUrl,
            apiKey: secondary.apiKey || undefined,
            clearApiKey: secondary.clearApiKey,
            defaultModel: secondary.defaultModel,
          },
          routingStrategy,
          defaultChatModel,
          moderationModel,
          moderationEnabled,
          allowUserModelSelect,
          autoFetchModels,
          temperature: Number(temperature),
          maxTokens: Number(maxTokens),
          timeoutSeconds: Number(timeoutSeconds),
          hourlyLimit: Number(hourlyLimit),
          monthlyCap: Number(monthlyCap),
          systemPrompt,
          moderationGuidelines,
          autoFetchNow,
        }),
      });
      applyServerSettings(res.settings, res.usage);
      const totalFetched = (res.fetchResults || []).reduce((acc, r) => acc + (r?.ok ? r.models.length : 0), 0);
      onToast(
        res.fetchResults?.length
          ? `AI Console saved · ${totalFetched} model${totalFetched === 1 ? '' : 's'} synced.`
          : 'AI Console settings saved.',
        'ok'
      );
      await onUpdated();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not save AI settings.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleFetchModels(slot: 'primary' | 'secondary' | 'all') {
    setFetchingSlot(slot);
    try {
      const res = await apiFetch<{
        results: Array<{ slotId: string; ok: boolean; models: string[]; error?: string }>;
        settings: AdminAiSettings;
        usage: AiUsageStats;
      }>('/api/admin/ai/fetch-models', {
        method: 'POST',
        body: JSON.stringify({ slot }),
      });
      applyServerSettings(res.settings, res.usage);
      const okCount = res.results.filter((r) => r.ok).reduce((a, b) => a + b.models.length, 0);
      const hadError = res.results.some((r) => !r.ok);
      onToast(
        hadError
          ? `Model fetch completed with warnings (${okCount} models found).`
          : `Fetched ${okCount} available model${okCount === 1 ? '' : 's'}.`,
        hadError ? 'warn' : 'ok'
      );
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Model fetch failed.', 'error');
    } finally {
      setFetchingSlot(null);
    }
  }

  async function handleTest(slot: 'primary' | 'secondary') {
    setTestingSlot(slot);
    try {
      const res = await apiFetch<TestResult & { settings: AdminAiSettings }>('/api/admin/ai/test', {
        method: 'POST',
        body: JSON.stringify({ slot }),
      });
      setTestResults((prev) => ({ ...prev, [slot]: res }));
      applyServerSettings(res.settings);
      onToast(
        res.ok
          ? `${slot === 'primary' ? 'Primary' : 'Secondary'} responded in ${res.latencyMs}ms!`
          : `Connection test failed: ${res.error}`,
        res.ok ? 'ok' : 'error'
      );
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Connection test failed.', 'error');
    } finally {
      setTestingSlot(null);
    }
  }

  function renderSlotCard(
    slotId: 'primary' | 'secondary',
    pub: SlotPublicConfig,
    form: SlotFormState,
    setForm: (patch: Partial<SlotFormState>) => void
  ) {
    const tr = testResults[slotId];
    return (
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)]/45 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[var(--teal)]" />
            <h3 className="font-display text-base font-bold">
              {slotId === 'primary' ? 'Slot 1 · Primary' : 'Slot 2 · Secondary Failover'}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                pub.ready
                  ? 'bg-[var(--selected-soft)] text-[var(--selected)]'
                  : 'bg-[var(--warn-soft)] text-[var(--warn)]'
              }`}
            >
              {pub.ready ? 'Ready' : pub.enabled ? 'Needs key/URL' : 'Disabled'}
            </span>
            <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => setForm({ enabled: e.target.checked })}
                className="accent-[var(--accent-1)] cursor-pointer"
              />
              Enabled
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--ink-muted)]">Display label</label>
            <input
              type="text"
              value={form.label}
              onChange={(e) => setForm({ label: e.target.value })}
              placeholder={slotId === 'primary' ? 'Primary endpoint' : 'Secondary endpoint'}
              className="w-full min-h-[38px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--ink-muted)]">
              Endpoint address{' '}
              <span className="text-[10px] opacity-75">
                ({pub.urlSource === 'admin' ? 'saved here' : pub.urlSource === 'env' ? 'from env' : 'not set'})
              </span>
            </label>
            <input
              type="url"
              value={form.baseUrl}
              onChange={(e) => setForm({ baseUrl: e.target.value })}
              placeholder={pub.urlSource === 'env' ? pub.baseUrl : 'https://your-host.example/v1'}
              className="w-full min-h-[38px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs font-mono"
            />
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-[var(--ink-muted)] inline-flex items-center gap-1">
              <KeyRound className="w-3 h-3" />
              API key{' '}
              <span className="text-[10px] opacity-75">
                (write-only ·{' '}
                {pub.keyConfigured ? `configured ${pub.keyHint} via ${pub.keySource}` : 'not set'})
              </span>
            </label>
            {pub.keySource === 'admin' && (
              <button
                type="button"
                onClick={() => setForm({ clearApiKey: !form.clearApiKey, apiKey: '' })}
                className="text-[10px] text-[var(--urgent)] inline-flex items-center gap-1 hover:underline cursor-pointer"
              >
                <Trash2 className="w-2.5 h-2.5" />
                {form.clearApiKey ? 'Will clear on save' : 'Clear saved key'}
              </button>
            )}
          </div>
          <input
            type="password"
            autoComplete="new-password"
            value={form.apiKey}
            onChange={(e) => setForm({ apiKey: e.target.value, clearApiKey: false })}
            placeholder={
              pub.keyConfigured ? `Leave blank to keep ${pub.keyHint}` : 'Paste API key (stored encrypted on server)'
            }
            className="w-full min-h-[38px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs font-mono"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--ink-muted)]">
            Default model for this endpoint
          </label>
          <div className="flex gap-2">
            {pub.models.length > 0 ? (
              <select
                value={form.defaultModel}
                onChange={(e) => setForm({ defaultModel: e.target.value })}
                className="flex-1 min-h-[38px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs font-mono"
              >
                <option value="">Auto (first available)</option>
                {pub.models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={form.defaultModel}
                onChange={(e) => setForm({ defaultModel: e.target.value })}
                placeholder="Save & fetch models to auto-populate, or type ID"
                className="flex-1 min-h-[38px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs font-mono"
              />
            )}
          </div>
        </div>

        {/* Discovered models preview */}
        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
            <span>
              Discovered models: <strong className="text-[var(--ink)]">{pub.models.length}</strong>
              {pub.modelsFetchedAt ? ` · synced ${formatRelativeTime(pub.modelsFetchedAt)}` : ''}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={fetchingSlot !== null}
                onClick={() => handleFetchModels(slotId)}
                className="px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] hover:border-[var(--teal)] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${fetchingSlot === slotId ? 'animate-spin' : ''}`} />
                Fetch models
              </button>
              <button
                type="button"
                disabled={testingSlot !== null}
                onClick={() => handleTest(slotId)}
                className="px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent-1)] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Wifi className={`w-3 h-3 ${testingSlot === slotId ? 'animate-pulse' : ''}`} />
                Test
              </button>
            </div>
          </div>

          {pub.modelsError && (
            <div className="p-2 rounded-lg bg-[var(--warn-soft)] text-[var(--warn)] text-[11px] flex items-start gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{pub.modelsError}</span>
            </div>
          )}

          {pub.models.length > 0 && (
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 rounded-lg bg-[var(--bg)] border border-[var(--border)]">
              {pub.models.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setForm({ defaultModel: m })}
                  className={`px-2 py-0.5 rounded font-mono text-[10px] border cursor-pointer transition-colors ${
                    form.defaultModel === m
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-1)] text-[var(--accent-1)] font-semibold'
                      : 'border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          )}

          {tr && (
            <div
              className={`p-2.5 rounded-lg text-[11px] flex items-start gap-2 ${
                tr.ok
                  ? 'bg-[var(--selected-soft)] text-[var(--selected)]'
                  : 'bg-[var(--urgent-soft)] text-[var(--urgent)]'
              }`}
            >
              {tr.ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" /> : <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
              <div className="min-w-0">
                {tr.ok ? (
                  <>
                    <strong>Connected</strong> · {tr.latencyMs}ms · {tr.modelsCount} models · {tr.modelUsed}
                    {tr.replyPreview ? ` · Reply: "${tr.replyPreview}"` : ''}
                  </>
                ) : (
                  <span>Failed ({tr.latencyMs}ms): {tr.error}</span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  const pct = usage.monthlyCap > 0 ? Math.min(100, Math.round((usage.monthlyUsed / usage.monthlyCap) * 100)) : 0;

  return (
    <section className="rounded-2xl hc-glass border border-[var(--border)] p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold flex items-center gap-2">
            <Bot className="w-6 h-6 text-[var(--teal)]" />
            CrewPilot Endpoints &amp; Model Console
          </h2>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5">
            Configure both API keys and addresses, automatically fetch available models, control routing, prompts, and
            team limits. Saved keys are encrypted on the server and never sent back to the browser.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const exported = {
                routingStrategy,
                defaultChatModel,
                moderationModel,
                moderationEnabled,
                allowUserModelSelect,
                autoFetchModels,
                temperature: Number(temperature),
                maxTokens: Number(maxTokens),
                timeoutSeconds: Number(timeoutSeconds),
                hourlyLimit: Number(hourlyLimit),
                monthlyCap: Number(monthlyCap),
                primaryLabel: settings.primary.label,
                secondaryLabel: settings.secondary.label,
              };
              const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = 'crewpilot-config.json';
              document.body.appendChild(a);
              a.click();
              a.remove();
              URL.revokeObjectURL(url);
            }}
            className="min-h-[38px] px-3 rounded-xl border border-[var(--border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-subtle)] cursor-pointer"
            title="Export non-secret config JSON"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>
          <button
            type="button"
            onClick={async () => {
              try {
                const res = await apiFetch<{ settings: AdminAiSettings }>('/api/admin/ai/clear-cache', {
                  method: 'POST',
                });
                applyServerSettings(res.settings);
                onToast('Model caches cleared.', 'ok');
              } catch {
                onToast('Could not clear model cache.', 'error');
              }
            }}
            className="min-h-[38px] px-3 rounded-xl border border-[var(--border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-subtle)] cursor-pointer"
            title="Clear cached model lists"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear cache
          </button>
          <button
            type="button"
            disabled={fetchingSlot !== null}
            onClick={() => handleFetchModels('all')}
            className="min-h-[38px] px-3.5 rounded-xl border border-[var(--border-strong)]/60 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-subtle)] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${fetchingSlot === 'all' ? 'animate-spin' : ''}`} />
            Refresh all models
          </button>
          <motion.button
            type="button"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.96 }}
            disabled={saving}
            onClick={() => handleSave(true)}
            className="min-h-[38px] px-4 rounded-xl accent-btn text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving & fetching...' : 'Save & Fetch Models'}
          </motion.button>
        </div>
      </div>

      {/* Live Usage Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/40 p-3.5 space-y-1.5">
          <div className="text-[11px] text-[var(--ink-muted)] font-medium">Monthly calls</div>
          <div className="font-display text-xl font-bold tabular-nums">
            {usage.monthlyUsed} <span className="text-xs font-normal text-[var(--ink-faint)]">/ {usage.monthlyCap || '∞'}</span>
          </div>
          <div className="h-1.5 rounded-full bg-[var(--bg)] overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${pct}%`, background: 'linear-gradient(90deg, var(--teal), var(--accent-1))' }}
            />
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/40 p-3.5 space-y-1">
          <div className="text-[11px] text-[var(--ink-muted)] font-medium">Chat / Moderation</div>
          <div className="font-display text-xl font-bold tabular-nums">
            {usage.chatCount} <span className="text-xs font-normal text-[var(--ink-faint)]">/ {usage.moderationCount}</span>
          </div>
          <div className="text-[10px] text-[var(--ink-faint)]">This UTC month</div>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/40 p-3.5 space-y-1">
          <div className="text-[11px] text-[var(--ink-muted)] font-medium">Tokens recorded</div>
          <div className="font-display text-xl font-bold tabular-nums">{usage.totalTokens.toLocaleString()}</div>
          <div className="text-[10px] text-[var(--ink-faint)]">Reported by endpoints</div>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/40 p-3.5 space-y-1">
          <div className="text-[11px] text-[var(--ink-muted)] font-medium flex items-center gap-1">
            <Activity className="w-3 h-3 text-[var(--teal)]" />
            Avg latency
          </div>
          <div className="font-display text-xl font-bold tabular-nums">
            {usage.avgLatencyMs ? `${(usage.avgLatencyMs / 1000).toFixed(2)}s` : '—'}
          </div>
          <div className="text-[10px] text-[var(--ink-faint)] truncate">
            {usage.bySlot.length > 0
              ? usage.bySlot.map((s) => `${s.slotId}: ${s.count}`).join(' · ')
              : 'No calls yet'}
          </div>
        </div>
      </div>

      {/* Endpoint Slot Cards */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {renderSlotCard('primary', settings.primary, primary, (p) => setPrimary((prev) => ({ ...prev, ...p })))}
        {renderSlotCard('secondary', settings.secondary, secondary, (p) => setSecondary((prev) => ({ ...prev, ...p })))}
      </div>

      {/* Routing, Models & Generation Tuning */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)]/35 p-5 space-y-4">
        <h3 className="font-display text-base font-bold flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-[var(--accent-1)]" />
          Routing, Active Models & Limits
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--ink-muted)]">Routing strategy</label>
            <select
              value={routingStrategy}
              onChange={(e) => setRoutingStrategy(e.target.value as RoutingStrategy)}
              className="w-full min-h-[38px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs"
            >
              <option value="failover">Failover (Primary → Secondary)</option>
              <option value="round_robin">Round-robin (balance both)</option>
              <option value="primary">Primary only</option>
              <option value="secondary">Secondary only</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--ink-muted)]">Default chat model</label>
            <select
              value={defaultChatModel}
              onChange={(e) => setDefaultChatModel(e.target.value)}
              className="w-full min-h-[38px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs font-mono"
            >
              <option value="">Auto (use slot default)</option>
              {settings.availableModels.map((m) => (
                <option key={`chat-${m.slotId}::${m.id}`} value={`${m.slotId}::${m.id}`}>
                  {m.id} ({m.slotLabel})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--ink-muted)]">Moderation model</label>
            <select
              value={moderationModel}
              onChange={(e) => setModerationModel(e.target.value)}
              className="w-full min-h-[38px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs font-mono"
            >
              <option value="">Auto (same routing)</option>
              {settings.availableModels.map((m) => (
                <option key={`mod-${m.slotId}::${m.id}`} value={`${m.slotId}::${m.id}`}>
                  {m.id} ({m.slotLabel})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--ink-muted)]">
              Temperature ({Number(temperature).toFixed(1)})
            </label>
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.05}
              value={temperature}
              onChange={(e) => setTemperature(e.target.value)}
              className="w-full accent-[var(--accent-1)] cursor-pointer mt-2"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--ink-muted)]">Max tokens</label>
            <input
              type="number"
              min={128}
              max={8192}
              value={maxTokens}
              onChange={(e) => setMaxTokens(e.target.value)}
              className="w-full min-h-[38px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--ink-muted)]">Timeout (sec)</label>
            <input
              type="number"
              min={5}
              max={120}
              value={timeoutSeconds}
              onChange={(e) => setTimeoutSeconds(e.target.value)}
              className="w-full min-h-[38px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--ink-muted)]">Hourly / member</label>
            <input
              type="number"
              min={1}
              max={500}
              value={hourlyLimit}
              onChange={(e) => setHourlyLimit(e.target.value)}
              className="w-full min-h-[38px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-[var(--ink-muted)]">Monthly team cap</label>
            <input
              type="number"
              min={0}
              value={monthlyCap}
              onChange={(e) => setMonthlyCap(e.target.value)}
              className="w-full min-h-[38px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-5 pt-1 text-xs">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={moderationEnabled}
              onChange={(e) => setModerationEnabled(e.target.checked)}
              className="accent-[var(--accent-1)] cursor-pointer"
            />
            <Shield className="w-3.5 h-3.5 text-[var(--teal)]" />
            Automated pre-save moderation
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={allowUserModelSelect}
              onChange={(e) => setAllowUserModelSelect(e.target.checked)}
              className="accent-[var(--accent-1)] cursor-pointer"
            />
            Allow teammates to switch models in chat
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoFetchModels}
              onChange={(e) => setAutoFetchModels(e.target.checked)}
              className="accent-[var(--accent-1)] cursor-pointer"
            />
            Auto-fetch models on save & startup
          </label>
        </div>
      </div>

      {/* Quick Presets */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-[var(--ink-muted)] font-semibold inline-flex items-center gap-1">
          <Zap className="w-3.5 h-3.5 text-[var(--accent-1)]" />
          Presets:
        </span>
        {[
          { name: 'Balanced', temp: '0.5', tokens: '1500', timeout: '25' },
          { name: 'Fast & Low Cost', temp: '0.3', tokens: '800', timeout: '15' },
          { name: 'Deep Brainstorm', temp: '0.9', tokens: '2500', timeout: '45' },
          { name: 'Strict Coding', temp: '0.1', tokens: '3000', timeout: '45' },
        ].map((p) => (
          <button
            key={p.name}
            type="button"
            onClick={() => {
              setTemperature(p.temp);
              setMaxTokens(p.tokens);
              setTimeoutSeconds(p.timeout);
              onToast(`Applied "${p.name}" preset — click Save to persist.`, 'ok');
            }}
            className="px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent-1)] cursor-pointer transition-colors"
          >
            {p.name}
          </button>
        ))}
      </div>

      {/* System Prompt & Moderation Rules */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-[var(--ink-muted)]">
              CrewPilot system prompt (shared across chat modes)
            </label>
            <button
              type="button"
              onClick={() =>
                setSystemPrompt(
                  'You are CrewPilot, the HackCrew workspace assistant helping a 6-person hackathon team brainstorm ideas, compare tech stacks, scope realistic MVPs, review code snippets, and rehearse pitches. Be clear, practical, structured, and concise. Use Markdown formatting when helpful.'
                )
              }
              className="text-[11px] text-[var(--teal)] inline-flex items-center gap-1 hover:underline cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset default
            </button>
          </div>
          <textarea
            rows={4}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            className="w-full p-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-xs leading-relaxed resize-y"
          />
        </div>
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-[var(--ink-muted)]">
            Extra moderation guidelines (optional)
          </label>
          <textarea
            rows={4}
            value={moderationGuidelines}
            onChange={(e) => setModerationGuidelines(e.target.value)}
            placeholder="e.g. Allow playful trash-talk, flag external shortened links for review..."
            className="w-full p-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-xs leading-relaxed resize-y"
          />
        </div>
      </div>

      {/* Recent Activity Log (metadata only, never prompts or keys) */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)]/35 p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ink-muted)] flex items-center gap-1.5">
            <History className="w-3.5 h-3.5 text-[var(--teal)]" />
            Recent CrewPilot Call Log (Metadata Only)
          </h3>
          <button
            type="button"
            onClick={loadRecentLogs}
            className="text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)] inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            Refresh
          </button>
        </div>
        {recentLogs.length === 0 ? (
          <p className="text-xs text-[var(--ink-faint)]">No CrewPilot calls recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] text-left border-collapse">
              <thead className="text-[var(--ink-faint)] border-b border-[var(--border)]">
                <tr>
                  <th className="py-1.5 pr-3 font-medium">When</th>
                  <th className="py-1.5 pr-3 font-medium">Type</th>
                  <th className="py-1.5 pr-3 font-medium">Slot</th>
                  <th className="py-1.5 pr-3 font-medium">Model</th>
                  <th className="py-1.5 pr-3 font-medium">Tokens</th>
                  <th className="py-1.5 font-medium">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]/60">
                {recentLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-1.5 pr-3 text-[var(--ink-muted)]">{formatRelativeTime(log.createdAt)}</td>
                    <td className="py-1.5 pr-3 capitalize">{log.kind}</td>
                    <td className="py-1.5 pr-3">{log.slotId || '—'}</td>
                    <td className="py-1.5 pr-3 font-mono">{log.modelUsed || 'default'}</td>
                    <td className="py-1.5 pr-3 tabular-nums">{log.tokensUsed || '—'}</td>
                    <td className="py-1.5 tabular-nums">{log.latencyMs ? `${(log.latencyMs / 1000).toFixed(2)}s` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
