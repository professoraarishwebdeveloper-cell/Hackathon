import * as cheerio from 'cheerio';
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

function parseDevfolioJson(data: unknown): AdapterEvent[] {
  const items: unknown[] =
    data && typeof data === 'object' && Array.isArray((data as { hits?: { hits?: unknown[] } }).hits?.hits)
      ? (data as { hits: { hits: Array<{ _source?: unknown }> } }).hits.hits.map((h) => h._source)
      : Array.isArray(data)
      ? data
      : data && typeof data === 'object' && Array.isArray((data as { hackathons?: unknown[] }).hackathons)
      ? (data as { hackathons: unknown[] }).hackathons
      : [];

  const events: AdapterEvent[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const slug = String(obj.slug || '').trim();
    const rawUrl = String(obj.url || obj.apply_url || (slug ? `https://${slug}.devfolio.co` : '')).trim();
    const name = String(obj.name || obj.title || '').trim();
    if (!name || !rawUrl || !isSafeHttpUrl(rawUrl)) continue;

    const isOnline = Boolean(obj.is_online) || /online|virtual/i.test(String(obj.location || ''));
    const rawPrize = String(obj.prize_pool || obj.prize_text || '').trim();
    const cats = Array.isArray(obj.themes)
      ? obj.themes
          .map((t) => (typeof t === 'string' ? t : (t as { name?: string })?.name || ''))
          .filter(Boolean)
          .slice(0, 6)
      : [];

    events.push({
      officialUrl: rawUrl,
      canonicalUrl: normalizeCanonicalUrl(rawUrl),
      name: name.slice(0, 140),
      organiser: String(obj.organiser || obj.host || 'Devfolio').trim().slice(0, 100),
      startDate: parseDateIso(String(obj.starts_at || obj.start_date || '')),
      submissionDeadline: parseDateIso(String(obj.ends_at || obj.submission_deadline || '')),
      format: isOnline ? 'online' : 'in-person',
      location: isOnline ? 'Online' : String(obj.location || obj.city || 'In-person').slice(0, 120),
      prizeText: rawPrize.slice(0, 80),
      prizeAmount: parsePrizeAmount(rawPrize),
      participantCount: parseParticipantCount(obj.participants_count ?? obj.participant_count ?? obj.registrations),
      categories: cats,
      summary: String(obj.tagline || obj.desc || '').trim().slice(0, 400),
      source: 'Devfolio',
    });
  }
  return events;
}

function parseDevfolioHtml(html: string): AdapterEvent[] {
  const $ = cheerio.load(html);
  const events: AdapterEvent[] = [];

  $('script#__NEXT_DATA__').each((_, el) => {
    try {
      const json = JSON.parse($(el).text());
      const open =
        json?.props?.pageProps?.dehydratedState?.queries?.[0]?.state?.data?.open_hackathons ||
        json?.props?.pageProps?.hackathons ||
        [];
      if (Array.isArray(open)) {
        events.push(...parseDevfolioJson(open));
      }
    } catch {
      // ignore if markup changed
    }
  });

  return events;
}

/**
 * Optional Devfolio adapter: runs only if robots.txt and public access allow it.
 * Skips cleanly without raising errors if blocked or unavailable.
 */
export const devfolioAdapter: HackathonSourceAdapter = {
  name: 'Devfolio',
  required: false,
  async fetch(): Promise<SourceFetchResult> {
    const checkedAt = new Date().toISOString();
    const url = process.env.DEVFOLIO_FEED_URL?.trim() || 'https://devfolio.co/hackathons';

    if (!isSafeHttpUrl(url)) {
      return {
        events: [],
        diag: { source: 'Devfolio', url, status: 'skipped_optional', count: 0, message: 'Skipped (invalid URL).', checkedAt },
      };
    }

    const robots = await isAllowedByRobots(url);
    if (!robots.allowed) {
      return {
        events: [],
        diag: { source: 'Devfolio', url, status: 'skipped_robots', count: 0, message: `Skipped cleanly: ${robots.note}`, checkedAt },
      };
    }

    try {
      const res = await fetchWithTimeout(url, 8000);
      if (!res.ok) {
        return {
          events: [],
          diag: {
            source: 'Devfolio',
            url,
            status: 'skipped_optional',
            count: 0,
            message: `Skipped cleanly (HTTP ${res.status}).`,
            checkedAt,
          },
        };
      }
      const contentType = res.headers.get('content-type') || '';
      const body = await readBoundedText(res);
      const events =
        contentType.includes('application/json') || body.trim().startsWith('{') || body.trim().startsWith('[')
          ? parseDevfolioJson(JSON.parse(body))
          : parseDevfolioHtml(body);

      return {
        events,
        diag: {
          source: 'Devfolio',
          url,
          status: events.length > 0 ? 'ok' : 'skipped_optional',
          count: events.length,
          message:
            events.length > 0
              ? `Fetched ${events.length} Devfolio event${events.length === 1 ? '' : 's'} (${robots.note}).`
              : 'Skipped cleanly (no accessible public feed entries).',
          checkedAt,
        },
      };
    } catch {
      return {
        events: [],
        diag: {
          source: 'Devfolio',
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
