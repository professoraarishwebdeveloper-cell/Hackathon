import { dbTransaction, getConfig, getJsonConfig, setConfig } from './db.js';
import { mlhAdapter } from './adapters/mlh.js';
import { devpostAdapter } from './adapters/devpost.js';
import { devfolioAdapter } from './adapters/devfolio.js';
import { unstopAdapter } from './adapters/unstop.js';
import { isSafeHttpUrl } from './adapters/shared.js';
import type { AdapterEvent, HackathonSourceAdapter, SyncSourceDiagnostic } from './adapters/types.js';

export { isSafeHttpUrl };
export type { SyncSourceDiagnostic };

export interface FeedSourceInfo {
  name: string;
  required: boolean;
  envVar: string;
  defaultUrl: string;
  format: string;
  configuredOverride: boolean;
}

export function getFeedSourcesInfo(): FeedSourceInfo[] {
  const year = new Date().getUTCFullYear();
  return [
    {
      name: 'MLH',
      required: true,
      envVar: 'MLH_FEED_URL',
      defaultUrl: `https://www.mlh.com/seasons/${year}/events.md (+ ${year + 1})`,
      format: 'Public Markdown / JSON / HTML',
      configuredOverride: Boolean(process.env.MLH_FEED_URL?.trim()),
    },
    {
      name: 'Devpost',
      required: true,
      envVar: 'DEVPOST_FEED_URL',
      defaultUrl: 'https://devpost.com/api/hackathons?status[]=open&status[]=upcoming',
      format: 'Public JSON API / HTML',
      configuredOverride: Boolean(process.env.DEVPOST_FEED_URL?.trim()),
    },
    {
      name: 'Devfolio',
      required: false,
      envVar: 'DEVFOLIO_FEED_URL',
      defaultUrl: 'https://devfolio.co/hackathons',
      format: 'Public JSON / Page Data',
      configuredOverride: Boolean(process.env.DEVFOLIO_FEED_URL?.trim()),
    },
    {
      name: 'Unstop',
      required: false,
      envVar: 'UNSTOP_FEED_URL',
      defaultUrl: 'https://unstop.com/api/public/opportunity/search-result?opportunity=hackathons',
      format: 'Public JSON API',
      configuredOverride: Boolean(process.env.UNSTOP_FEED_URL?.trim()),
    },
  ];
}

const ADAPTERS: HackathonSourceAdapter[] = [
  mlhAdapter,
  devpostAdapter,
  devfolioAdapter,
  unstopAdapter,
];

let syncInFlight = false;
export const SYNC_INTERVAL_MS = 4 * 60 * 60 * 1000;

export async function runHackathonSync(): Promise<{
  status: 'ok' | 'partial' | 'failed';
  fetchedCount: number;
  sources: string[];
  diagnostics: SyncSourceDiagnostic[];
  lastGoodSyncAt: string;
  nextSyncAt: string;
}> {
  if (syncInFlight) {
    return {
      status: ((await getConfig('last_sync_status', 'idle')) as 'ok' | 'partial' | 'failed') || 'ok',
      fetchedCount: 0,
      sources: await getJsonConfig<string[]>('last_sync_sources', []),
      diagnostics: await getJsonConfig<SyncSourceDiagnostic[]>('sync_diagnostics', []),
      lastGoodSyncAt: await getConfig('last_good_sync_at', ''),
      nextSyncAt: await getConfig('next_sync_at', ''),
    };
  }

  syncInFlight = true;
  const nowIso = new Date().toISOString();
  const nextSyncAt = new Date(Date.now() + SYNC_INTERVAL_MS).toISOString();
  await setConfig('last_sync_at', nowIso);
  await setConfig('next_sync_at', nextSyncAt);

  try {
    const diagnostics: SyncSourceDiagnostic[] = [];
    const fetchedByCanonical = new Map<string, AdapterEvent>();
    const activeSources: string[] = [];

    for (const adapter of ADAPTERS) {
      try {
        const res = await adapter.fetch();
        diagnostics.push(res.diag);

        if (res.events.length > 0) {
          activeSources.push(adapter.name);
          for (const ev of res.events) {
            if (!fetchedByCanonical.has(ev.canonicalUrl)) {
              fetchedByCanonical.set(ev.canonicalUrl, ev);
            } else {
              const existing = fetchedByCanonical.get(ev.canonicalUrl)!;
              if (!existing.prizeText && ev.prizeText) {
                existing.prizeText = ev.prizeText;
                existing.prizeAmount = ev.prizeAmount;
              }
              if (existing.participantCount === null && ev.participantCount !== null) {
                existing.participantCount = ev.participantCount;
              } else if (
                existing.participantCount !== null &&
                ev.participantCount !== null &&
                ev.participantCount > existing.participantCount
              ) {
                existing.participantCount = ev.participantCount;
              }
              if (existing.categories.length < 3 && ev.categories.length > 0) {
                existing.categories = Array.from(new Set([...existing.categories, ...ev.categories])).slice(0, 6);
              }
              if (!existing.summary && ev.summary) {
                existing.summary = ev.summary;
              }
            }
          }
        }
      } catch (err) {
        if (adapter.required) {
          diagnostics.push({
            source: adapter.name,
            url: '',
            status: 'error',
            count: 0,
            message: err instanceof Error ? err.message.slice(0, 160) : 'Unexpected adapter error',
            checkedAt: new Date().toISOString(),
          });
        } else {
          diagnostics.push({
            source: adapter.name,
            url: '',
            status: 'skipped_optional',
            count: 0,
            message: 'Skipped cleanly.',
            checkedAt: new Date().toISOString(),
          });
        }
      }
    }

    await setConfig('sync_diagnostics', JSON.stringify(diagnostics));

    const totalFetched = fetchedByCanonical.size;
    if (totalFetched === 0) {
      await setConfig('last_sync_status', 'failed');
      await setConfig(
        'last_sync_summary',
        'Live sync returned no events. Previous snapshot preserved if available; no demo data loaded automatically.'
      );
      return {
        status: 'failed',
        fetchedCount: 0,
        sources: await getJsonConfig<string[]>('last_sync_sources', []),
        diagnostics,
        lastGoodSyncAt: await getConfig('last_good_sync_at', ''),
        nextSyncAt,
      };
    }

    const seenUrls = Array.from(fetchedByCanonical.keys());
    const upsertSql = `
      INSERT INTO hackathons (
        canonical_url, official_url, name, organiser, start_date, submission_deadline,
        format, location, prize_text, prize_amount, participant_count, categories, summary, source,
        last_seen_at, missed_syncs, is_closed, closed_at, is_demo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 0)
      ON CONFLICT(canonical_url) DO UPDATE SET
        name = excluded.name,
        organiser = excluded.organiser,
        start_date = COALESCE(excluded.start_date, hackathons.start_date),
        submission_deadline = COALESCE(excluded.submission_deadline, hackathons.submission_deadline),
        format = excluded.format,
        location = excluded.location,
        prize_text = CASE WHEN excluded.prize_text != '' THEN excluded.prize_text ELSE hackathons.prize_text END,
        prize_amount = COALESCE(excluded.prize_amount, hackathons.prize_amount),
        participant_count = COALESCE(excluded.participant_count, hackathons.participant_count),
        categories = CASE WHEN excluded.categories != '[]' THEN excluded.categories ELSE hackathons.categories END,
        summary = CASE WHEN excluded.summary != '' THEN excluded.summary ELSE hackathons.summary END,
        last_seen_at = excluded.last_seen_at,
        missed_syncs = 0,
        is_closed = CASE WHEN excluded.is_closed = 1 THEN 1 ELSE 0 END,
        closed_at = CASE WHEN excluded.is_closed = 1 THEN COALESCE(hackathons.closed_at, excluded.closed_at) ELSE NULL END,
        is_demo = 0
    `;

    const nowMs = Date.now();
    await dbTransaction(async (tx) => {
      for (const ev of fetchedByCanonical.values()) {
        const deadlineMs = ev.submissionDeadline ? new Date(ev.submissionDeadline).getTime() : null;
        const isClosed = deadlineMs !== null && !Number.isNaN(deadlineMs) && deadlineMs < nowMs ? 1 : 0;
        await tx.run(upsertSql, [
          ev.canonicalUrl,
          ev.officialUrl,
          ev.name,
          ev.organiser,
          ev.startDate,
          ev.submissionDeadline,
          ev.format,
          ev.location,
          ev.prizeText,
          ev.prizeAmount,
          ev.participantCount,
          JSON.stringify(ev.categories),
          ev.summary,
          ev.source,
          nowIso,
          isClosed,
          isClosed ? nowIso : null,
        ]);
      }

      const existingLive = await tx.all<{
        id: number;
        canonical_url: string;
        submission_deadline: string | null;
        missed_syncs: number;
      }>('SELECT id, canonical_url, submission_deadline, missed_syncs FROM hackathons WHERE is_demo = 0');

      const seenSet = new Set(seenUrls);
      for (const row of existingLive) {
        const dlMs = row.submission_deadline ? new Date(row.submission_deadline).getTime() : null;
        if (dlMs !== null && !Number.isNaN(dlMs) && dlMs < nowMs) {
          await tx.run('UPDATE hackathons SET is_closed = 1, closed_at = COALESCE(closed_at, ?) WHERE id = ?', [
            nowIso,
            row.id,
          ]);
        }
        if (!seenSet.has(row.canonical_url)) {
          const nextMissed = row.missed_syncs + 1;
          await tx.run(
            'UPDATE hackathons SET missed_syncs = ?, is_closed = ?, closed_at = COALESCE(closed_at, ?) WHERE id = ?',
            [nextMissed, nextMissed >= 2 ? 1 : 0, nextMissed >= 2 ? nowIso : null, row.id]
          );
        }
      }
    });

    const requiredActive = ['MLH', 'Devpost'].filter((s) => activeSources.includes(s));
    const status = requiredActive.length === 2 ? 'ok' : 'partial';
    await setConfig('last_good_sync_at', nowIso);
    await setConfig('last_sync_sources', JSON.stringify(activeSources));
    await setConfig('last_sync_status', status);
    await setConfig(
      'last_sync_summary',
      `Synced ${totalFetched} event${totalFetched === 1 ? '' : 's'} from ${activeSources.join(', ')}.`
    );

    return {
      status,
      fetchedCount: totalFetched,
      sources: activeSources,
      diagnostics,
      lastGoodSyncAt: nowIso,
      nextSyncAt,
    };
  } finally {
    syncInFlight = false;
  }
}

export function startSyncScheduler(): void {
  setTimeout(() => {
    runHackathonSync().catch((err) => {
      console.error('[Sync startup error]', err instanceof Error ? err.message : err);
    });
  }, 500);

  setInterval(() => {
    runHackathonSync().catch((err) => {
      console.error('[Sync interval error]', err instanceof Error ? err.message : err);
    });
  }, SYNC_INTERVAL_MS);
}
