import { db, getConfig, getJsonConfig, setConfig } from './db.ts';
import { mlhAdapter } from './adapters/mlh.ts';
import { devpostAdapter } from './adapters/devpost.ts';
import { devfolioAdapter } from './adapters/devfolio.ts';
import { unstopAdapter } from './adapters/unstop.ts';
import { isSafeHttpUrl } from './adapters/shared.ts';
import type { AdapterEvent, HackathonSourceAdapter, SyncSourceDiagnostic } from './adapters/types.ts';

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

// Ordered adapter list — zero aggregator sites.
// Required: MLH, Devpost. Optional (skipped cleanly if blocked/unavailable): Devfolio, Unstop.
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
      status: (getConfig('last_sync_status', 'idle') as 'ok' | 'partial' | 'failed') || 'ok',
      fetchedCount: 0,
      sources: getJsonConfig<string[]>('last_sync_sources', []),
      diagnostics: getJsonConfig<SyncSourceDiagnostic[]>('sync_diagnostics', []),
      lastGoodSyncAt: getConfig('last_good_sync_at', ''),
      nextSyncAt: getConfig('next_sync_at', ''),
    };
  }

  syncInFlight = true;
  const nowIso = new Date().toISOString();
  const nextSyncAt = new Date(Date.now() + SYNC_INTERVAL_MS).toISOString();
  setConfig('last_sync_at', nowIso);
  setConfig('next_sync_at', nextSyncAt);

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
              // Merge richer fields when duplicate official registration URL appears across sources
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
          // Optional sources skip cleanly without error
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

    setConfig('sync_diagnostics', JSON.stringify(diagnostics));

    const totalFetched = fetchedByCanonical.size;
    if (totalFetched === 0) {
      // Strictly NO automatic demo fallback! Keep last good snapshot if one exists.
      setConfig('last_sync_status', 'failed');
      setConfig(
        'last_sync_summary',
        'Live sync returned no events. Previous snapshot preserved if available; no demo data loaded automatically.'
      );
      return {
        status: 'failed',
        fetchedCount: 0,
        sources: getJsonConfig<string[]>('last_sync_sources', []),
        diagnostics,
        lastGoodSyncAt: getConfig('last_good_sync_at', ''),
        nextSyncAt,
      };
    }

    const seenUrls = Array.from(fetchedByCanonical.keys());
    const upsert = db.prepare(`
      INSERT INTO hackathons (
        canonical_url, official_url, name, organiser, start_date, submission_deadline,
        format, location, prize_text, prize_amount, participant_count, categories, summary, source,
        last_seen_at, missed_syncs, is_closed, closed_at, is_demo
      ) VALUES (
        @canonicalUrl, @officialUrl, @name, @organiser, @startDate, @submissionDeadline,
        @format, @location, @prizeText, @prizeAmount, @participantCount, @categories, @summary, @source,
        @lastSeenAt, 0, @isClosed, @closedAt, 0
      )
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
    `);

    const nowMs = Date.now();
    const tx = db.transaction(() => {
      for (const ev of fetchedByCanonical.values()) {
        const deadlineMs = ev.submissionDeadline ? new Date(ev.submissionDeadline).getTime() : null;
        const isClosed = deadlineMs !== null && !Number.isNaN(deadlineMs) && deadlineMs < nowMs ? 1 : 0;
        upsert.run({
          canonicalUrl: ev.canonicalUrl,
          officialUrl: ev.officialUrl,
          name: ev.name,
          organiser: ev.organiser,
          startDate: ev.startDate,
          submissionDeadline: ev.submissionDeadline,
          format: ev.format,
          location: ev.location,
          prizeText: ev.prizeText,
          prizeAmount: ev.prizeAmount,
          participantCount: ev.participantCount,
          categories: JSON.stringify(ev.categories),
          summary: ev.summary,
          source: ev.source,
          lastSeenAt: nowIso,
          isClosed,
          closedAt: isClosed ? nowIso : null,
        });
      }

      const existingLive = db
        .prepare('SELECT id, canonical_url, submission_deadline, missed_syncs FROM hackathons WHERE is_demo = 0')
        .all() as Array<{ id: number; canonical_url: string; submission_deadline: string | null; missed_syncs: number }>;

      const seenSet = new Set(seenUrls);
      const updateMissed = db.prepare(
        'UPDATE hackathons SET missed_syncs = ?, is_closed = ?, closed_at = COALESCE(closed_at, ?) WHERE id = ?'
      );
      const markDeadlineClosed = db.prepare(
        'UPDATE hackathons SET is_closed = 1, closed_at = COALESCE(closed_at, ?) WHERE id = ?'
      );

      for (const row of existingLive) {
        const dlMs = row.submission_deadline ? new Date(row.submission_deadline).getTime() : null;
        if (dlMs !== null && !Number.isNaN(dlMs) && dlMs < nowMs) {
          markDeadlineClosed.run(nowIso, row.id);
        }
        if (!seenSet.has(row.canonical_url)) {
          const nextMissed = row.missed_syncs + 1;
          updateMissed.run(nextMissed, nextMissed >= 2 ? 1 : 0, nextMissed >= 2 ? nowIso : null, row.id);
        }
      }
    });

    tx();

    const requiredActive = ['MLH', 'Devpost'].filter((s) => activeSources.includes(s));
    const status = requiredActive.length === 2 ? 'ok' : 'partial';
    setConfig('last_good_sync_at', nowIso);
    setConfig('last_sync_sources', JSON.stringify(activeSources));
    setConfig('last_sync_status', status);
    setConfig(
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
