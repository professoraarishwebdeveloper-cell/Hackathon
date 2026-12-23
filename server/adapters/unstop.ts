import {
  fetchWithTimeout,
  isAllowedByRobots,
  isSafeHttpUrl,
  normalizeCanonicalUrl,
  parseDateIso,
  parseParticipantCount,
  parsePrizeAmount,
  readBoundedText,
} from './shared.ts';
import type { AdapterEvent, HackathonSourceAdapter, SourceFetchResult } from './types.ts';

function parseUnstopJson(data: unknown): AdapterEvent[] {
  const items: unknown[] =
    data && typeof data === 'object' && Array.isArray((data as { data?: { data?: unknown[] } }).data?.data)
      ? (data as { data: { data: unknown[] } }).data.data
      : data && typeof data === 'object' && Array.isArray((data as { data?: unknown[] }).data)
      ? (data as { data: unknown[] }).data
      : Array.isArray(data)
      ? data
      : [];

  const events: AdapterEvent[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const publicUrl = String(obj.public_url || '').trim();
    const rawUrl = String(
      obj.official_url ||
        obj.website_url ||
        obj.seo_url ||
        (publicUrl ? `https://unstop.com/${publicUrl.replace(/^\/+/, '')}` : '')
    ).trim();
    const name = String(obj.title || obj.name || '').trim();
    if (!name || !rawUrl || !isSafeHttpUrl(rawUrl)) continue;

    const org =
      typeof obj.organisation === 'object' && obj.organisation
        ? String((obj.organisation as { name?: string }).name || 'Unstop')
        : String(obj.organiser || 'Unstop');
    const region = String(obj.region || obj.location || '').toLowerCase();
    const isOnline = region.includes('online') || !region;

    const prizes = Array.isArray(obj.prizes) ? obj.prizes : [];
    const totalCash = prizes.reduce((sum: number, p) => {
      const cash = Number((p as { cash?: number })?.cash || 0);
      return Number.isFinite(cash) ? sum + cash : sum;
    }, 0);
    const rawPrize = totalCash > 0 ? `$${totalCash.toLocaleString()}` : String(obj.prize_text || '').trim();

    const cats = Array.isArray(obj.filters)
      ? obj.filters
          .map((f) => String((f as { name?: string })?.name || ''))
          .filter(Boolean)
          .slice(0, 5)
      : [];

    events.push({
      officialUrl: rawUrl,
      canonicalUrl: normalizeCanonicalUrl(rawUrl),
      name: name.slice(0, 140),
      organiser: org.slice(0, 100),
      startDate: parseDateIso(String(obj.start_date || '')),
      submissionDeadline: parseDateIso(String(obj.end_date || obj.regnRequirements?.toString() || '')),
      format: isOnline ? 'online' : 'in-person',
      location: isOnline ? 'Online' : String(obj.address_with_country_logo || 'In-person').slice(0, 120),
      prizeText: rawPrize.slice(0, 80),
      prizeAmount: totalCash > 0 ? Math.round(totalCash) : parsePrizeAmount(rawPrize),
      participantCount: parseParticipantCount(obj.registerCount ?? obj.participant_count ?? obj.team_count),
      categories: cats.length > 0 ? cats : ['Hackathon'],
      summary: String(obj.short_desc || obj.description || '').replace(/<[^>]*>/g, '').trim().slice(0, 400),
      source: 'Unstop',
    });
  }
  return events;
}

/**
 * Optional Unstop adapter: runs only if robots.txt and public access allow it.
 * Skips cleanly without raising errors if blocked or unavailable.
 */
export const unstopAdapter: HackathonSourceAdapter = {
  name: 'Unstop',
  required: false,
  async fetch(): Promise<SourceFetchResult> {
    const checkedAt = new Date().toISOString();
    const url =
      process.env.UNSTOP_FEED_URL?.trim() ||
      'https://unstop.com/api/public/opportunity/search-result?opportunity=hackathons&oppstatus=open&per_page=30';

    if (!isSafeHttpUrl(url)) {
      return {
        events: [],
        diag: { source: 'Unstop', url, status: 'skipped_optional', count: 0, message: 'Skipped (invalid URL).', checkedAt },
      };
    }

    const robots = await isAllowedByRobots(url);
    if (!robots.allowed) {
      return {
        events: [],
        diag: { source: 'Unstop', url, status: 'skipped_robots', count: 0, message: `Skipped cleanly: ${robots.note}`, checkedAt },
      };
    }

    try {
      const res = await fetchWithTimeout(url, 8000);
      if (!res.ok) {
        return {
          events: [],
          diag: {
            source: 'Unstop',
            url,
            status: 'skipped_optional',
            count: 0,
            message: `Skipped cleanly (HTTP ${res.status}).`,
            checkedAt,
          },
        };
      }
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        return {
          events: [],
          diag: {
            source: 'Unstop',
            url,
            status: 'skipped_optional',
            count: 0,
            message: 'Skipped cleanly (no JSON public feed available).',
            checkedAt,
          },
        };
      }
      const json = JSON.parse(await readBoundedText(res));
      const events = parseUnstopJson(json);

      return {
        events,
        diag: {
          source: 'Unstop',
          url,
          status: events.length > 0 ? 'ok' : 'skipped_optional',
          count: events.length,
          message:
            events.length > 0
              ? `Fetched ${events.length} Unstop event${events.length === 1 ? '' : 's'} (${robots.note}).`
              : 'Skipped cleanly (no accessible public listings).',
          checkedAt,
        },
      };
    } catch {
      return {
        events: [],
        diag: {
          source: 'Unstop',
          url,
          status: 'skipped_optional',
          count: 0,
          message: 'Skipped cleanly (public feed unreachable).',
          checkedAt,
        },
      };
    }
  },
};
