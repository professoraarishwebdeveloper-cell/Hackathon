import * as cheerio from 'cheerio';
import {
  fetchWithTimeout,
  isAllowedByRobots,
  isSafeHttpUrl,
  normalizeCanonicalUrl,
  parseDateRange,
  parseParticipantCount,
  parsePrizeAmount,
  readBoundedText,
} from './shared.ts';
import type { AdapterEvent, HackathonSourceAdapter, SourceFetchResult } from './types.ts';

function parseDevpostJson(data: unknown): AdapterEvent[] {
  const items: unknown[] =
    data && typeof data === 'object' && Array.isArray((data as { hackathons?: unknown[] }).hackathons)
      ? (data as { hackathons: unknown[] }).hackathons
      : Array.isArray(data)
      ? data
      : [];

  const events: AdapterEvent[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const rawUrl = String(obj.url || obj.official_url || obj.link || '').trim();
    const name = String(obj.title || obj.name || '').trim();
    if (!name || !rawUrl || !isSafeHttpUrl(rawUrl)) continue;

    const organiser = String(obj.organization_name || obj.organiser || 'Devpost').trim();
    const rawPrize = String(obj.prize_amount || obj.prize_text || '').replace(/<[^>]*>/g, '').trim();
    const displayedLocation =
      typeof obj.displayed_location === 'object' && obj.displayed_location
        ? String((obj.displayed_location as { location?: string }).location || '')
        : String(obj.location || obj.displayed_location || '');
    const isOnline =
      /online|virtual|digital|worldwide|remote/i.test(displayedLocation) ||
      obj.format === 'online' ||
      !displayedLocation;

    const range =
      typeof obj.submission_period_dates === 'string'
        ? parseDateRange(obj.submission_period_dates)
        : { start: null, end: null };

    const categories = Array.isArray(obj.themes)
      ? obj.themes
          .map((t) => (typeof t === 'string' ? t : (t as { name?: string })?.name || ''))
          .filter(Boolean)
          .slice(0, 6)
      : [];

    events.push({
      officialUrl: rawUrl,
      canonicalUrl: normalizeCanonicalUrl(rawUrl),
      name: name.slice(0, 140),
      organiser: (organiser || 'Devpost').slice(0, 100),
      startDate: range.start,
      submissionDeadline: range.end,
      format: isOnline ? 'online' : 'in-person',
      location: isOnline ? 'Online' : displayedLocation.slice(0, 120),
      prizeText: rawPrize.slice(0, 80),
      prizeAmount: parsePrizeAmount(rawPrize),
      participantCount: parseParticipantCount(obj.registrations_count ?? obj.participant_count ?? obj.participants),
      categories,
      summary: String(obj.tagline || obj.summary || '').replace(/<[^>]*>/g, '').trim().slice(0, 420),
      source: 'Devpost',
    });
  }
  return events;
}

function parseDevpostHtml(html: string): AdapterEvent[] {
  const $ = cheerio.load(html);
  const events: AdapterEvent[] = [];

  $('.hackathon-tile').each((_, el) => {
    const href = $(el).find('a[href]').first().attr('href')?.trim() || '';
    const name = $(el).find('h3, .title').first().text().trim();
    if (!name || !href || !isSafeHttpUrl(href)) return;
    const organiser = $(el).find('.host-label, .host').first().text().trim() || 'Devpost';
    const prizeText = $(el).find('.prize-amount').first().text().trim();
    const locText = $(el).find('.info-with-icon .info').first().text().trim();
    const dateText = $(el).find('.submission-period').first().text().trim();
    const participantsText = $(el).find('.participants strong, .participants').first().text().trim();
    const range = parseDateRange(dateText);
    const tags: string[] = [];
    $(el)
      .find('.theme-label')
      .each((__, t) => {
        const val = $(t).text().trim();
        if (val) tags.push(val);
      });
    const isOnline = /online|virtual/i.test(locText) || !locText;
    events.push({
      officialUrl: href,
      canonicalUrl: normalizeCanonicalUrl(href),
      name: name.slice(0, 140),
      organiser: organiser.slice(0, 100),
      startDate: range.start,
      submissionDeadline: range.end,
      format: isOnline ? 'online' : 'in-person',
      location: isOnline ? 'Online' : locText.slice(0, 120),
      prizeText: prizeText.slice(0, 80),
      prizeAmount: parsePrizeAmount(prizeText),
      participantCount: parseParticipantCount(participantsText),
      categories: tags.slice(0, 6),
      summary: '',
      source: 'Devpost',
    });
  });

  return events;
}

export const devpostAdapter: HackathonSourceAdapter = {
  name: 'Devpost',
  required: true,
  async fetch(): Promise<SourceFetchResult> {
    const checkedAt = new Date().toISOString();
    const overrideUrl = process.env.DEVPOST_FEED_URL?.trim();
    const baseUrl =
      overrideUrl ||
      'https://devpost.com/api/hackathons?status[]=open&status[]=upcoming&order_by=deadline&per_page=40';

    if (!isSafeHttpUrl(baseUrl)) {
      return {
        events: [],
        diag: { source: 'Devpost', url: baseUrl, status: 'error', count: 0, message: 'Invalid Devpost URL.', checkedAt },
      };
    }

    const robots = await isAllowedByRobots(baseUrl);
    if (!robots.allowed) {
      return {
        events: [],
        diag: { source: 'Devpost', url: baseUrl, status: 'skipped_robots', count: 0, message: robots.note, checkedAt },
      };
    }

    try {
      const seen = new Map<string, AdapterEvent>();
      // Fetch up to 3 pages of Devpost public API when not overridden (so pagination shows real breadth)
      const pagesToFetch = overrideUrl ? [baseUrl] : [1, 2, 3].map((p) => `${baseUrl}&page=${p}`);

      for (const pageUrl of pagesToFetch) {
        const res = await fetchWithTimeout(pageUrl, 12000);
        if (!res.ok) {
          if (seen.size > 0) break;
          return {
            events: [],
            diag: {
              source: 'Devpost',
              url: baseUrl,
              status: 'error',
              count: 0,
              message: `HTTP ${res.status} from Devpost.`,
              checkedAt,
            },
          };
        }
        const contentType = res.headers.get('content-type') || '';
        const body = await readBoundedText(res);
        let batch: AdapterEvent[] = [];
        if (contentType.includes('application/json') || body.trim().startsWith('{') || body.trim().startsWith('[')) {
          batch = parseDevpostJson(JSON.parse(body));
        } else {
          batch = parseDevpostHtml(body);
        }
        if (batch.length === 0) break;
        for (const ev of batch) {
          if (!seen.has(ev.canonicalUrl)) seen.set(ev.canonicalUrl, ev);
        }
        if (batch.length < 20) break;
      }

      const events = Array.from(seen.values());
      return {
        events,
        diag: {
          source: 'Devpost',
          url: baseUrl,
          status: events.length > 0 ? 'ok' : 'empty',
          count: events.length,
          message:
            events.length > 0
              ? `Fetched ${events.length} Devpost event${events.length === 1 ? '' : 's'} (${robots.note}).`
              : `Connected (${robots.note}), no parsable Devpost listings found.`,
          checkedAt,
        },
      };
    } catch (err) {
      return {
        events: [],
        diag: {
          source: 'Devpost',
          url: baseUrl,
          status: 'error',
          count: 0,
          message: err instanceof Error ? err.message.slice(0, 160) : 'Network error',
          checkedAt,
        },
      };
    }
  },
};
