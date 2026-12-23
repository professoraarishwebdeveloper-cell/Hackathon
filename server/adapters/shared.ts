import dns from 'dns/promises';
import net from 'net';

export const SYNC_USER_AGENT = 'HackCrewBot/1.0 (+public hackathon discovery)';
export const MAX_FETCH_BODY_BYTES = 2_500_000;
const MAX_REDIRECT_HOPS = 3;

function stripIpv6Brackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function parseMappedIpv4(lowerIpv6: string): string | null {
  if (!lowerIpv6.startsWith('::ffff:')) return null;
  const tail = lowerIpv6.slice(7);
  if (net.isIP(tail) === 4) return tail;
  const hexPair = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexPair) {
    const hi = parseInt(hexPair[1], 16);
    const lo = parseInt(hexPair[2], 16);
    return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
  }
  return null;
}

function isBlockedIpAddress(rawAddress: string): boolean {
  const lower = stripIpv6Brackets(rawAddress.trim().toLowerCase());
  if (!lower) return true;

  const ipType = net.isIP(lower);
  if (ipType === 4) {
    return isBlockedIpv4(lower);
  }
  if (ipType === 6) {
    const mapped = parseMappedIpv4(lower);
    if (mapped) return isBlockedIpv4(mapped);
    if (
      lower === '::' ||
      lower === '::1' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fe9') ||
      lower.startsWith('fea') ||
      lower.startsWith('feb') ||
      lower.startsWith('ff')
    ) {
      return true;
    }
    return false;
  }
  return false;
}

function isBlockedHostname(hostname: string): boolean {
  const lower = stripIpv6Brackets(hostname.trim().toLowerCase()).replace(/\.+$/, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }
  // Reject integer, hex, or octal shorthand IP representations (e.g. 2130706433 or 0x7f000001)
  if (/^\d+$/.test(lower) || /^0x[0-9a-f]+$/i.test(lower)) {
    return true;
  }
  if (net.isIP(lower)) {
    return isBlockedIpAddress(lower);
  }
  return false;
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (isBlockedHostname(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

async function assertSafeOutboundUrl(rawUrl: string): Promise<URL> {
  if (!isSafeHttpUrl(rawUrl)) {
    throw new Error('Blocked unsafe outbound URL.');
  }
  const parsed = new URL(rawUrl);
  const host = stripIpv6Brackets(parsed.hostname);
  if (net.isIP(host)) {
    if (isBlockedIpAddress(host)) {
      throw new Error('Blocked private IP address.');
    }
    return parsed;
  }
  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (records.length === 0) {
      throw new Error('Host did not resolve.');
    }
    for (const rec of records) {
      if (isBlockedIpAddress(rec.address)) {
        throw new Error('Blocked host resolving to a private network address.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Blocked')) throw err;
    throw new Error(`DNS lookup failed for ${host}`);
  }
  return parsed;
}

export async function readBoundedText(res: Response, maxBytes = MAX_FETCH_BODY_BYTES): Promise<string> {
  const contentLength = Number(res.headers.get('content-length') || '0');
  if (contentLength > maxBytes) {
    throw new Error(`Response too large (${contentLength} bytes).`);
  }
  if (!res.body) {
    const text = await res.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new Error('Response body exceeded safety limit.');
    }
    return text;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error('Response body exceeded safety limit.');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function normalizeCanonicalUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim());
    u.hash = '';
    const dropParams = [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_term',
      'utm_content',
      'ref',
      'source',
      'ref_feature',
      'ref_content',
    ];
    for (const p of dropParams) {
      u.searchParams.delete(p);
    }
    let clean = u.toString().toLowerCase();
    if (clean.endsWith('/')) clean = clean.slice(0, -1);
    return clean;
  } catch {
    return rawUrl.trim().toLowerCase().replace(/\/+$/, '');
  }
}

export function parsePrizeAmount(prizeText: string): number | null {
  if (!prizeText) return null;
  const cleaned = prizeText.replace(/<[^>]*>/g, '').trim();
  const match = cleaned.match(/[\$€£]?\s?([\d,]+(?:\.\d{1,2})?)\s*([kKmM])?/);
  if (!match) return null;
  const num = Number(match[1].replace(/,/g, ''));
  if (!Number.isFinite(num) || num <= 0) return null;
  const suffix = (match[2] || '').toLowerCase();
  if (suffix === 'm') return Math.round(num * 1_000_000);
  if (suffix === 'k') return Math.round(num * 1_000);
  if (/[\$€£]|usd|eur|gbp|prize|cash/i.test(cleaned) || num >= 250) {
    return Math.round(num);
  }
  return null;
}

export function parseParticipantCount(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return Math.round(raw);
  }
  if (typeof raw === 'string') {
    const match = raw.replace(/,/g, '').match(/(\d+)/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n >= 0) return Math.round(n);
    }
  }
  return null;
}

export function parseDateIso(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  if (!Number.isNaN(d.getTime())) {
    return d.toISOString();
  }
  const rangeParts = trimmed.split(/\s*[-–—]\s*/);
  const candidate = rangeParts[rangeParts.length - 1];
  const d2 = new Date(candidate);
  if (!Number.isNaN(d2.getTime())) {
    return d2.toISOString();
  }
  return null;
}

export function parseDateRange(raw: string | undefined | null): { start: string | null; end: string | null } {
  if (!raw) return { start: null, end: null };
  const cleaned = raw.trim();
  const parts = cleaned.split(/\s*[-–—]\s*/);
  if (parts.length === 1) {
    const dt = parseDateIso(parts[0]);
    return { start: dt, end: dt };
  }
  const endPart = parts[parts.length - 1].trim();
  const yearMatch = endPart.match(/\b(20\d{2})\b/);
  let startPart = parts[0].trim();
  if (yearMatch && !/\b20\d{2}\b/.test(startPart)) {
    startPart = `${startPart}, ${yearMatch[1]}`;
  }
  let normalizedEnd = endPart;
  const monthMatch = startPart.match(/^([A-Za-z]+)\s+\d+/);
  if (monthMatch && /^\d{1,2}(?:,\s*\d{4})?$/.test(endPart)) {
    normalizedEnd = `${monthMatch[1]} ${endPart}`;
  }
  return {
    start: parseDateIso(startPart),
    end: parseDateIso(normalizedEnd),
  };
}

export async function fetchWithTimeout(url: string, timeoutMs = 10000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let currentUrl = url;

  try {
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
      const safeUrl = await assertSafeOutboundUrl(currentUrl);
      const res = await fetch(safeUrl.toString(), {
        signal: controller.signal,
        headers: {
          'User-Agent': SYNC_USER_AGENT,
          Accept: 'application/json,text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        },
        redirect: 'manual',
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location || hop === MAX_REDIRECT_HOPS) {
          throw new Error('Too many or invalid redirects from feed source.');
        }
        currentUrl = new URL(location, safeUrl).toString();
        continue;
      }

      return res;
    }
    throw new Error('Too many redirects from feed source.');
  } finally {
    clearTimeout(timer);
  }
}

export async function isAllowedByRobots(targetUrl: string): Promise<{ allowed: boolean; note: string }> {
  try {
    const u = new URL(targetUrl);
    const robotsUrl = `${u.protocol}//${u.host}/robots.txt`;
    if (!isSafeHttpUrl(robotsUrl)) {
      return { allowed: false, note: 'URL host is not permitted.' };
    }
    const res = await fetchWithTimeout(robotsUrl, 6000);
    if (!res.ok) {
      if (res.status === 404) return { allowed: true, note: 'No robots.txt found' };
      return { allowed: false, note: `robots.txt returned HTTP ${res.status}; skipped respectfully.` };
    }
    const txt = await readBoundedText(res, 250_000);
    const lines = txt.split(/\r?\n/);
    let inWildcard = false;
    const disallows: string[] = [];
    const allows: string[] = [];

    for (const rawLine of lines) {
      const line = rawLine.split('#')[0].trim();
      if (!line) continue;
      const idx = line.indexOf(':');
      if (idx === -1) continue;
      const key = line.slice(0, idx).trim().toLowerCase();
      const val = line.slice(idx + 1).trim();

      if (key === 'user-agent') {
        inWildcard = val === '*';
      } else if (inWildcard && key === 'disallow' && val) {
        disallows.push(val);
      } else if (inWildcard && key === 'allow' && val) {
        allows.push(val);
      }
    }

    const reqPath = u.pathname + (u.search || '');
    let matchedAllowLen = -1;
    let matchedDisallowLen = -1;

    for (const rule of allows) {
      if (reqPath.startsWith(rule) && rule.length > matchedAllowLen) {
        matchedAllowLen = rule.length;
      }
    }
    for (const rule of disallows) {
      if (rule === '/' || reqPath.startsWith(rule)) {
        if (rule.length > matchedDisallowLen) matchedDisallowLen = rule.length;
      }
    }

    if (matchedDisallowLen > matchedAllowLen) {
      return { allowed: false, note: `Disallowed by ${u.host}/robots.txt` };
    }
    return { allowed: true, note: 'Allowed by robots.txt' };
  } catch (err) {
    return {
      allowed: true,
      note: `robots.txt unreachable (${err instanceof Error ? err.message : 'network'})`,
    };
  }
}
