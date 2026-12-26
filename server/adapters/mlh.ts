import * as cheerio from 'cheerio';
import {
  fetchWithTimeout,
  isAllowedByRobots,
  isSafeHttpUrl,
  normalizeCanonicalUrl,
  parseDateIso,
  parseDateRange,
  parseParticipantCount,
  parsePrizeAmount,
  readBoundedText,
} from './shared.js';
import type { AdapterEvent, HackathonSourceAdapter, SourceFetchResult } from './types.js';

function parseMlhMarkdown(md: string): AdapterEvent[] {
  const events: AdapterEvent[] = [];
  const seen = new Set<string>();
  let inPastSection = false;

  for (const rawLine of md.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (/^##\s+Past\s+Events/i.test(line)) {
      inPastSection = true;
      continue;
    }
    if (/^##\s+Upcoming\s+Events/i.test(line)) {
      inPastSection = false;
      continue;
    }
    if (inPastSection) continue;
    if (!line.startsWith('|') || line.startsWith('| ---') || line.startsWith('| Event |')) continue;

    const cells = line
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((c) => c.trim());
    if (cells.length < 4) continue;

    const linkMatch = cells[0].match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
    if (!linkMatch) continue;
    const name = linkMatch[1].trim();
    const rawUrl = linkMatch[2].trim().replace(/\.md$/i, '');
    if (!name || !rawUrl || !isSafeHttpUrl(rawUrl)) continue;

    const canonical = normalizeCanonicalUrl(rawUrl);
    if (seen.has(canonical)) continue;
    seen.add(canonical);

    const dateText = cells[1].replace(/\s*[–—]\s*/g, ' - ').trim();
    const parsedRange = parseDateRange(dateText);
    const location = cells[2].trim();
    const formatRaw = cells[3].trim();
    const isOnline = /online|virtual|digital|remote/i.test(`${location} ${formatRaw}`);

    events.push({
      officialUrl: rawUrl,
      canonicalUrl: canonical,
      name: name.slice(0, 140),
      organiser: 'Major League Hacking',
      startDate: parsedRange.start,
      submissionDeadline: parsedRange.end,
      format: isOnline ? 'online' : 'in-person',
      location: isOnline ? 'Online' : (location || 'TBD').slice(0, 120),
      prizeText: '',
      prizeAmount: null,
      participantCount: null,
      categories: isOnline ? ['MLH Season', 'Online'] : ['MLH Season', 'In-person'],
      summary: `Official MLH season hackathon${formatRaw ? ` · ${formatRaw}` : ''}.`,
      source: 'MLH',
    });
  }
  return events;
}

function parseMlhJson(data: unknown): AdapterEvent[] {
  const items: unknown[] = Array.isArray(data)
    ? data
    : data && typeof data === 'object'
    ? (Array.isArray((data as { events?: unknown[] }).events)
        ? (data as { events: unknown[] }).events
        : Array.isArray((data as { hackathons?: unknown[] }).hackathons)
        ? (data as { hackathons: unknown[] }).hackathons
        : [])
    : [];

  const events: AdapterEvent[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const rawUrl = String(obj.url || obj.official_url || obj.registration_url || obj.link || '').trim();
    const name = String(obj.name || obj.title || '').trim();
    if (!name || !rawUrl || !isSafeHttpUrl(rawUrl)) continue;

    const locText = String(obj.location || '');
    const isOnline = /online|virtual|digital/i.test(locText) || obj.format === 'online' || obj.is_online === true;
    const rawPrize = String(obj.prize_text || obj.prize || '').trim();

    events.push({
      officialUrl: rawUrl,
      canonicalUrl: normalizeCanonicalUrl(rawUrl),
      name: name.slice(0, 140),
      organiser: String(obj.organiser || obj.organizer || 'Major League Hacking').trim().slice(0, 100),
      startDate: parseDateIso(String(obj.start_date || obj.startDate || '')),
      submissionDeadline: parseDateIso(String(obj.submission_deadline || obj.end_date || obj.endDate || '')),
      format: isOnline ? 'online' : 'in-person',
      location: isOnline ? 'Online' : (locText || 'In-person').slice(0, 120),
      prizeText: rawPrize.slice(0, 80),
      prizeAmount: parsePrizeAmount(rawPrize),
      participantCount: parseParticipantCount(obj.registrations_count ?? obj.participant_count ?? obj.participants),
      categories: Array.isArray(obj.categories)
        ? obj.categories.map((c) => String(c)).filter(Boolean).slice(0, 6)
        : ['MLH Season'],
      summary: String(obj.summary || obj.description || 'Official MLH season hackathon.').trim().slice(0, 400),
      source: 'MLH',
    });
  }
  return events;
}

function parseMlhHtml(html: string): AdapterEvent[] {
  const $ = cheerio.load(html);
  const events: AdapterEvent[] = [];

  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const json = JSON.parse($(el).text());
      const arr = Array.isArray(json) ? json : [json];
      for (const item of arr) {
        if (item && (item['@type'] === 'Event' || item['@type'] === 'Hackathon') && item.name && item.url) {
          if (!isSafeHttpUrl(item.url)) continue;
          const locName =
            typeof item.location === 'string'
              ? item.location
              : item.location?.name || item.location?.address?.addressLocality || '';
          const online =
            /online|virtual|digital/i.test(locName) ||
            String(item.eventAttendanceMode || '').includes('Online');
          events.push({
            officialUrl: item.url,
            canonicalUrl: normalizeCanonicalUrl(item.url),
            name: String(item.name).trim().slice(0, 140),
            organiser: String(item.organizer?.name || 'Major League Hacking').trim().slice(0, 100),
            startDate: parseDateIso(item.startDate),
            submissionDeadline: parseDateIso(item.endDate || item.startDate),
            format: online ? 'online' : 'in-person',
            location: online ? 'Online' : (locName || 'In-person').slice(0, 120),
            prizeText: '',
            prizeAmount: null,
            participantCount: parseParticipantCount(item.maximumAttendeeCapacity ?? item.attendeeCount),
            categories: ['MLH Season'],
            summary: String(item.description || '').trim().slice(0, 400),
            source: 'MLH',
          });
        }
      }
    } catch {
      // ignore invalid JSON-LD
    }
  });

  $('.event, .event-wrapper').each((_, el) => {
    const linkEl = $(el).find('a.event-link, a[href]').first();
    const href = linkEl.attr('href')?.trim() || '';
    const name = $(el).find('.event-name, h3, h4').first().text().trim();
    if (!name || !href || !isSafeHttpUrl(href)) return;

    const canonical = normalizeCanonicalUrl(href);
    if (events.some((e) => e.canonicalUrl === canonical)) return;

    const startMeta = $(el).find('meta[itemprop="startDate"]').attr('content');
    const endMeta = $(el).find('meta[itemprop="endDate"]').attr('content');
    const dateText = $(el).find('.event-date').text().trim();
    const parsedRange = parseDateRange(dateText);
    const locText = $(el).find('.event-location').text().replace(/\s+/g, ' ').trim();
    const hybridNote = $(el).find('.event-hybrid-notes').text().replace(/\s+/g, ' ').trim();
    const isOnline = /digital|online|virtual/i.test(`${locText} ${hybridNote}`);

    events.push({
      officialUrl: href,
      canonicalUrl: canonical,
      name: name.slice(0, 140),
      organiser: 'Major League Hacking',
      startDate: parseDateIso(startMeta) || parsedRange.start,
      submissionDeadline: parseDateIso(endMeta) || parsedRange.end,
      format: isOnline ? 'online' : 'in-person',
      location: isOnline ? 'Online' : (locText || 'TBD').slice(0, 120),
      prizeText: '',
      prizeAmount: null,
      participantCount: null,
      categories: isOnline ? ['MLH Season', 'Online'] : ['MLH Season', 'In-person'],
      summary: hybridNote ? `${hybridNote} · Official MLH season event.` : 'Official MLH season hackathon.',
      source: 'MLH',
    });
  });

  return events;
}

export const mlhAdapter: HackathonSourceAdapter = {
  name: 'MLH',
  required: true,
  async fetch(): Promise<SourceFetchResult> {
    const checkedAt = new Date().toISOString();
    const overrideUrl = process.env.MLH_FEED_URL?.trim();
    const year = new Date().getUTCFullYear();
    const urls = overrideUrl
      ? [overrideUrl]
      : [
          `https://www.mlh.com/seasons/${year}/events.md`,
          `https://www.mlh.com/seasons/${year + 1}/events.md`,
        ];
    const displayUrl = urls[0];

    for (const u of urls) {
      if (!isSafeHttpUrl(u)) {
        return {
          events: [],
          diag: { source: 'MLH', url: u, status: 'error', count: 0, message: 'Invalid MLH feed URL.', checkedAt },
        };
      }
    }

    const robots = await isAllowedByRobots(displayUrl);
    if (!robots.allowed) {
      return {
        events: [],
        diag: { source: 'MLH', url: displayUrl, status: 'skipped_robots', count: 0, message: robots.note, checkedAt },
      };
    }

    try {
      const seen = new Map<string, AdapterEvent>();
      let lastStatus = 0;

      for (const targetUrl of urls) {
        try {
          const res = await fetchWithTimeout(targetUrl, 12000);
          lastStatus = res.status;
          if (!res.ok) continue;

          const contentType = res.headers.get('content-type') || '';
          const body = await readBoundedText(res);
          const trimmed = body.trim();
          const batch =
            contentType.includes('application/json') || trimmed.startsWith('[') || trimmed.startsWith('{')
              ? parseMlhJson(JSON.parse(body))
              : contentType.includes('text/markdown') ||
                targetUrl.endsWith('.md') ||
                (trimmed.startsWith('#') && trimmed.includes('| Event |'))
              ? parseMlhMarkdown(body)
              : parseMlhHtml(body);

          for (const ev of batch) {
            if (!seen.has(ev.canonicalUrl)) seen.set(ev.canonicalUrl, ev);
          }
        } catch {
          // Continue to next season page when not overridden
          if (overrideUrl) throw new Error('MLH feed request failed.');
        }
      }

      const events = Array.from(seen.values());
      if (events.length === 0 && lastStatus >= 400) {
        return {
          events: [],
          diag: {
            source: 'MLH',
            url: displayUrl,
            status: 'error',
            count: 0,
            message: `HTTP ${lastStatus} from MLH.`,
            checkedAt,
          },
        };
      }

      return {
        events,
        diag: {
          source: 'MLH',
          url: displayUrl,
          status: events.length > 0 ? 'ok' : 'empty',
          count: events.length,
          message:
            events.length > 0
              ? `Fetched ${events.length} MLH event${events.length === 1 ? '' : 's'} (${robots.note}).`
              : `Connected (${robots.note}), no parsable MLH events found.`,
          checkedAt,
        },
      };
    } catch (err) {
      return {
        events: [],
        diag: {
          source: 'MLH',
          url: displayUrl,
          status: 'error',
          count: 0,
          message: err instanceof Error ? err.message.slice(0, 160) : 'Network error',
          checkedAt,
        },
      };
    }
  },
};
