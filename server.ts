import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import {
  db,
  initSchema,
  getConfig,
  setConfig,
  getJsonConfig,
  hashToken,
  logActivity,
  pushNotification,
  isMajorHackathon,
} from './server/db.ts';
import {
  clearModelCaches,
  fetchAllModels,
  fetchModelsForSlot,
  getAdminAiSettings,
  getAiStatus,
  getAiUsageStats,
  getHourlyChatCount,
  getMonthlyUsageCount,
  getRecentAiLogs,
  maybeAutoFetchModelsOnStartup,
  moderateText,
  runResearchChat,
  saveAdminAiSettings,
  testSlotConnection,
  type ChatMode,
  type SlotId,
} from './server/ai.ts';
import {
  getFeedSourcesInfo,
  isSafeHttpUrl,
  runHackathonSync,
  startSyncScheduler,
  type SyncSourceDiagnostic,
} from './server/sync.ts';
import { loadDemoData, unloadDemoData } from './server/demoData.ts';

initSchema();

const app = express();
const PORT = Number(process.env.PORT || 3000);
const SESSION_COOKIE = 'hackcrew_session';
const SESSION_DAYS = 14;
const MAX_TEAM_SIZE = 6;
const VOTE_SELECT_THRESHOLD = 4;

// Signing secret read from env with safe in-memory fallback (never logged or returned)
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// Lightweight in-memory rate limiter for auth routes (no PII or secrets logged)
const authBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimitAuth(req: Request, res: Response, next: NextFunction): void {
  const key = req.ip || 'unknown';
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const maxAttempts = 25;
  const existing = authBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    authBuckets.set(key, { count: 1, resetAt: now + windowMs });
    if (authBuckets.size > 5000) {
      for (const [k, v] of authBuckets.entries()) {
        if (v.resetAt <= now) authBuckets.delete(k);
      }
    }
    next();
    return;
  }
  if (existing.count >= maxAttempts) {
    const waitSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(waitSeconds));
    res.status(429).json({ error: 'Too many attempts. Please wait a few minutes and try again.' });
    return;
  }
  existing.count += 1;
  next();
}

// Public health endpoint for container/hosting readiness checks
app.get('/api/health', (_req: Request, res: Response) => {
  try {
    db.prepare('SELECT 1').get();
    res.json({
      ok: true,
      db: 'ok',
      syncStatus: getConfig('last_sync_status', 'idle'),
      uptimeSeconds: Math.round(process.uptime()),
    });
  } catch {
    res.status(503).json({ ok: false, db: 'error' });
  }
});

interface UserRow {
  id: number;
  display_name: string;
  password_hash: string;
  role: string;
  skills: string;
  availability: string;
  status: 'free' | 'busy' | 'offline';
  is_admin: number;
  is_stuck: number;
  stuck_task_title: string;
  last_seen_at: string;
  created_at: string;
}

interface AuthedRequest extends Request {
  user?: UserRow;
  sessionTokenHash?: string;
}

function sanitizeUser(u: UserRow) {
  let skills: string[] = [];
  try {
    skills = JSON.parse(u.skills || '[]');
  } catch {
    skills = [];
  }
  const seenMs = new Date(u.last_seen_at.includes('T') ? u.last_seen_at : u.last_seen_at.replace(' ', 'T') + 'Z').getTime();
  const isOnline = Number.isFinite(seenMs) && Date.now() - seenMs <= 2 * 60 * 1000 && u.status !== 'offline';
  return {
    id: u.id,
    displayName: u.display_name,
    role: u.role,
    skills,
    availability: u.availability,
    status: u.status,
    isAdmin: u.is_admin === 1,
    isStuck: u.is_stuck === 1,
    stuckTaskTitle: u.stuck_task_title,
    lastSeenAt: u.last_seen_at,
    isOnline,
    createdAt: u.created_at,
  };
}

function isHttpsRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  return req.secure || proto === 'https';
}

function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  const https = isHttpsRequest(req);
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'HttpOnly',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function createSessionToken(userId: number): string {
  const raw = crypto.randomBytes(32).toString('hex');
  const hmac = crypto.createHmac('sha256', SESSION_SECRET).update(raw).digest('hex');
  const combined = `${raw}.${hmac}`;
  const tokenHash = hashToken(combined);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(tokenHash, userId, expiresAt);
  return combined;
}

function loadSessionUser(req: AuthedRequest): UserRow | null {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token || typeof token !== 'string') return null;
  const tokenHash = hashToken(token);
  const session = db
    .prepare(
      `SELECT s.user_id, s.expires_at, u.* FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as (UserRow & { expires_at: string }) | undefined;

  if (!session) return null;
  if (new Date(session.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  req.sessionTokenHash = tokenHash;
  return session;
}

function checkCsrf(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  const hasCustomHeader = req.headers['x-requested-with'] === 'hackcrew';
  const origin = req.headers.origin;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  let originMatches = false;
  if (origin && host) {
    try {
      originMatches = new URL(origin).host === host;
    } catch {
      originMatches = false;
    }
  }
  if (!hasCustomHeader && !originMatches) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const user = loadSessionUser(req);
  if (!user) {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return;
  }
  req.user = user;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.is_admin !== 1) {
    res.status(403).json({ error: 'Admin access required.' });
    return;
  }
  next();
}

function cleanExternalUrl(raw: unknown): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (!isSafeHttpUrl(val)) return '';
  return val;
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'hackcrew'
  );
}

function formatIcsDate(iso: string): string {
  return new Date(iso)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

function escapeIcs(str: string): string {
  return str
    .replace(/\r/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

function getTimerState(name: string) {
  const row = db.prepare('SELECT * FROM timers WHERE name = ?').get(name) as {
    name: string;
    duration_seconds: number;
    remaining_seconds: number;
    is_running: number;
    ends_at: string | null;
    updated_at: string;
  };
  let remaining = row.remaining_seconds;
  let isRunning = row.is_running === 1;
  if (isRunning && row.ends_at) {
    const left = Math.ceil((new Date(row.ends_at).getTime() - Date.now()) / 1000);
    if (left <= 0) {
      remaining = 0;
      isRunning = false;
      db.prepare('UPDATE timers SET is_running = 0, remaining_seconds = 0, ends_at = NULL WHERE name = ?').run(name);
    } else {
      remaining = left;
    }
  }
  return {
    name: row.name,
    durationSeconds: row.duration_seconds,
    remainingSeconds: remaining,
    isRunning,
    endsAt: isRunning ? row.ends_at : null,
    serverNow: new Date().toISOString(),
  };
}

function generateDeadlineNotifications(userId: number): void {
  const nowMs = Date.now();
  const rows = db
    .prepare(
      `SELECT h.id, h.name, h.submission_deadline, h.manual_selected,
              (SELECT COUNT(*) FROM hackathon_votes v WHERE v.hackathon_id = h.id) as vote_count
       FROM hackathons h
       WHERE h.is_closed = 0 AND h.submission_deadline IS NOT NULL`
    )
    .all() as Array<{
    id: number;
    name: string;
    submission_deadline: string;
    manual_selected: number;
    vote_count: number;
  }>;

  for (const h of rows) {
    const isSelected = h.manual_selected === 1 || h.vote_count >= VOTE_SELECT_THRESHOLD;
    if (!isSelected) continue;
    const dlMs = new Date(h.submission_deadline).getTime();
    if (Number.isNaN(dlMs)) continue;
    const hoursLeft = (dlMs - nowMs) / (1000 * 60 * 60);
    if (hoursLeft > 0 && hoursLeft <= 48) {
      const bucket = hoursLeft <= 24 ? '24h' : '48h';
      pushNotification(
        userId,
        'deadline',
        `${h.name} closes in under ${bucket === '24h' ? '24' : '48'} hours`,
        `Submission deadline is ${new Date(h.submission_deadline).toLocaleString()}.`,
        'board',
        `dl-${h.id}-${bucket}`
      );
    }
  }
}

function serializeHackathons(currentUserId: number) {
  const rows = db.prepare('SELECT * FROM hackathons ORDER BY id DESC').all() as Array<{
    id: number;
    canonical_url: string;
    official_url: string;
    name: string;
    organiser: string;
    start_date: string | null;
    submission_deadline: string | null;
    format: 'online' | 'in-person';
    location: string;
    prize_text: string;
    prize_amount: number | null;
    participant_count: number | null;
    categories: string;
    summary: string;
    source: string;
    last_seen_at: string;
    missed_syncs: number;
    is_closed: number;
    closed_at: string | null;
    manual_selected: number;
    selected_at: string | null;
    is_major_override: number | null;
    is_demo: number;
    jitsi_room: string | null;
    jitsi_started_by: number | null;
    jitsi_started_at: string | null;
    created_at: string;
  }>;

  const votes = db
    .prepare(
      `SELECT v.hackathon_id, u.id as user_id, u.display_name, u.role
       FROM hackathon_votes v
       JOIN users u ON u.id = v.user_id`
    )
    .all() as Array<{ hackathon_id: number; user_id: number; display_name: string; role: string }>;

  const votesByHack = new Map<number, Array<{ id: number; displayName: string; role: string }>>();
  for (const v of votes) {
    const arr = votesByHack.get(v.hackathon_id) || [];
    arr.push({ id: v.user_id, displayName: v.display_name, role: v.role });
    votesByHack.set(v.hackathon_id, arr);
  }

  const userTags = db
    .prepare(`SELECT hackathon_id, tag FROM hackathon_tags WHERE moderation_status = 'approved'`)
    .all() as Array<{ hackathon_id: number; tag: string }>;

  const tagsByHack = new Map<number, string[]>();
  for (const t of userTags) {
    const arr = tagsByHack.get(t.hackathon_id) || [];
    arr.push(t.tag);
    tagsByHack.set(t.hackathon_id, arr);
  }

  const usersById = new Map<number, string>();
  const allUsers = db.prepare('SELECT id, display_name FROM users').all() as Array<{ id: number; display_name: string }>;
  for (const u of allUsers) usersById.set(u.id, u.display_name);

  const nowMs = Date.now();
  return rows.map((h) => {
    let baseCats: string[] = [];
    try {
      baseCats = JSON.parse(h.categories || '[]');
    } catch {
      baseCats = [];
    }
    const extraTags = tagsByHack.get(h.id) || [];
    const categories = Array.from(new Set([...baseCats, ...extraTags]));
    const voters = votesByHack.get(h.id) || [];
    const hasVoted = voters.some((v) => v.id === currentUserId);
    const isSelected = h.manual_selected === 1 || voters.length >= VOTE_SELECT_THRESHOLD;
    const isMajor = isMajorHackathon(h.organiser, h.prize_amount, h.is_major_override);
    const dlMs = h.submission_deadline ? new Date(h.submission_deadline).getTime() : null;
    const deadlinePassed = dlMs !== null && !Number.isNaN(dlMs) && dlMs < nowMs;
    const isClosed = h.is_closed === 1 || deadlinePassed;
    const isUrgent = !isClosed && dlMs !== null && !Number.isNaN(dlMs) && dlMs - nowMs <= 48 * 3600 * 1000 && dlMs > nowMs;

    return {
      id: h.id,
      officialUrl: h.official_url,
      name: h.name,
      organiser: h.organiser,
      startDate: h.start_date,
      submissionDeadline: h.submission_deadline,
      format: h.format,
      location: h.location,
      prizeText: h.prize_text,
      prizeAmount: h.prize_amount,
      participantCount: h.participant_count ?? null,
      categories,
      summary: h.summary,
      source: h.source,
      lastSeenAt: h.last_seen_at,
      isClosed,
      closedAt: h.closed_at || (deadlinePassed ? h.submission_deadline : null),
      isSelected,
      manualSelected: h.manual_selected === 1,
      selectedAt: h.selected_at,
      isMajor,
      isUrgent,
      isDemo: h.is_demo === 1,
      voteCount: voters.length,
      hasVoted,
      voters,
      jitsiRoom: h.jitsi_room,
      jitsiStartedBy: h.jitsi_started_by ? usersById.get(h.jitsi_started_by) || 'Teammate' : null,
      jitsiStartedAt: h.jitsi_started_at,
      createdAt: h.created_at,
    };
  });
}

// ---------- Middleware ----------
app.use('/api', checkCsrf);

// ---------- Auth Routes ----------
app.get('/api/auth/status', (req: AuthedRequest, res: Response) => {
  const users = db.prepare('SELECT id, display_name, role FROM users ORDER BY id ASC').all() as Array<{
    id: number;
    display_name: string;
    role: string;
  }>;
  const user = loadSessionUser(req);
  res.json({
    memberCount: users.length,
    maxMembers: MAX_TEAM_SIZE,
    isFull: users.length >= MAX_TEAM_SIZE,
    members: users.map((u) => ({ id: u.id, displayName: u.display_name, role: u.role })),
    user: user ? sanitizeUser(user) : null,
    lastSyncAt: getConfig('last_good_sync_at', '') || getConfig('last_sync_at', '') || null,
    nextSyncAt: getConfig('next_sync_at', '') || null,
  });
});

app.post('/api/auth/signup', rateLimitAuth, (req: Request, res: Response) => {
  const displayName = String(req.body?.displayName || '').trim();
  const password = String(req.body?.password || '');
  const role = String(req.body?.role || '').trim();

  if (displayName.length < 2 || displayName.length > 32) {
    res.status(400).json({ error: 'Display name must be between 2 and 32 characters.' });
    return;
  }
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }
  if (!role || role.length > 40) {
    res.status(400).json({ error: 'Role is required (max 40 characters).' });
    return;
  }

  const passwordHash = bcrypt.hashSync(password, 10);

  try {
    const createAccount = db.transaction(() => {
      const countRow = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
      if (countRow.cnt >= MAX_TEAM_SIZE) {
        const members = db.prepare('SELECT display_name FROM users ORDER BY id ASC').all() as Array<{
          display_name: string;
        }>;
        throw Object.assign(new Error('TEAM_FULL'), {
          code: 'TEAM_FULL',
          members: members.map((m) => m.display_name),
        });
      }

      const existing = db.prepare('SELECT id FROM users WHERE display_name = ? COLLATE NOCASE').get(displayName);
      if (existing) {
        throw Object.assign(new Error('NAME_TAKEN'), { code: 'NAME_TAKEN' });
      }

      const isAdmin = countRow.cnt === 0 ? 1 : 0;
      const result = db
        .prepare(
          `INSERT INTO users (display_name, password_hash, role, is_admin, status, last_seen_at) VALUES (?, ?, ?, ?, ?, datetime('now'))`
        )
        .run(displayName, passwordHash, role, isAdmin, 'free');

      return { id: Number(result.lastInsertRowid), isAdmin };
    });

    const created = createAccount.immediate();
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(created.id) as UserRow;
    const token = createSessionToken(user.id);
    setSessionCookie(req, res, token);
    logActivity(user.display_name, `joined HackCrew as ${user.role}`, user.id);

    res.status(201).json({ user: sanitizeUser(user) });
  } catch (err: unknown) {
    const e = err as { code?: string; members?: string[] };
    if (e.code === 'TEAM_FULL') {
      res.status(403).json({ error: 'Team is full', members: e.members || [] });
      return;
    }
    if (e.code === 'NAME_TAKEN') {
      res.status(409).json({ error: 'That display name is already taken.' });
      return;
    }
    console.error('[Signup error]', err);
    res.status(500).json({ error: 'Unable to create account.' });
  }
});

app.post('/api/auth/login', rateLimitAuth, (req: Request, res: Response) => {
  const displayName = String(req.body?.displayName || '').trim();
  const password = String(req.body?.password || '');

  if (!displayName || !password) {
    res.status(400).json({ error: 'Enter your display name and password.' });
    return;
  }

  const user = db
    .prepare('SELECT * FROM users WHERE display_name = ? COLLATE NOCASE')
    .get(displayName) as UserRow | undefined;

  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    res.status(401).json({ error: 'Incorrect display name or password.' });
    return;
  }

  db.prepare(`UPDATE users SET last_seen_at = datetime('now'), status = CASE WHEN status = 'offline' THEN 'free' ELSE status END WHERE id = ?`).run(
    user.id
  );
  const refreshed = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as UserRow;
  const token = createSessionToken(user.id);
  setSessionCookie(req, res, token);
  res.json({ user: sanitizeUser(refreshed) });
});

app.post('/api/auth/logout', (req: AuthedRequest, res: Response) => {
  const user = loadSessionUser(req);
  if (req.sessionTokenHash) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.sessionTokenHash);
  }
  if (user) {
    db.prepare(`UPDATE users SET status = 'offline' WHERE id = ?`).run(user.id);
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({ user: sanitizeUser(req.user!) });
});

// ---------- Heartbeat, Profile & Team ----------
app.post('/api/heartbeat', requireAuth, (req: AuthedRequest, res: Response) => {
  db.prepare(`UPDATE users SET last_seen_at = datetime('now') WHERE id = ?`).run(req.user!.id);
  generateDeadlineNotifications(req.user!.id);
  const unread = db
    .prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0')
    .get(req.user!.id) as { cnt: number };
  res.json({ ok: true, unreadNotifications: unread.cnt });
});

app.patch('/api/profile', requireAuth, (req: AuthedRequest, res: Response) => {
  const displayName = String(req.body?.displayName ?? req.user!.display_name).trim();
  const role = String(req.body?.role ?? req.user!.role).trim();
  const availability = String(req.body?.availability ?? req.user!.availability).trim().slice(0, 120);
  const status = String(req.body?.status ?? req.user!.status);
  const skillsRaw = Array.isArray(req.body?.skills) ? req.body.skills : null;

  if (displayName.length < 2 || displayName.length > 32) {
    res.status(400).json({ error: 'Display name must be between 2 and 32 characters.' });
    return;
  }
  if (!role || role.length > 40) {
    res.status(400).json({ error: 'Role is required (max 40 characters).' });
    return;
  }
  if (!['free', 'busy', 'offline'].includes(status)) {
    res.status(400).json({ error: 'Status must be free, busy, or offline.' });
    return;
  }

  let skillsJson = req.user!.skills;
  if (skillsRaw) {
    const cleaned = Array.from(
      new Set(
        skillsRaw
          .map((s: unknown) => String(s).trim().slice(0, 24))
          .filter(Boolean)
      )
    ).slice(0, 12);
    skillsJson = JSON.stringify(cleaned);
  }

  try {
    db.prepare(
      `UPDATE users SET display_name = ?, role = ?, skills = ?, availability = ?, status = ? WHERE id = ?`
    ).run(displayName, role, skillsJson, availability, status, req.user!.id);
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as UserRow;
    res.json({ user: sanitizeUser(updated) });
  } catch {
    res.status(409).json({ error: 'Display name is already used by another teammate.' });
  }
});

app.post('/api/profile/clear-stuck', requireAuth, (req: AuthedRequest, res: Response) => {
  db.prepare(`UPDATE users SET is_stuck = 0, stuck_task_title = '' WHERE id = ?`).run(req.user!.id);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as UserRow;
  res.json({ user: sanitizeUser(updated) });
});

app.get('/api/team', requireAuth, (req: AuthedRequest, res: Response) => {
  const users = db.prepare('SELECT * FROM users ORDER BY is_admin DESC, id ASC').all() as UserRow[];
  res.json({
    members: users.map(sanitizeUser),
    maxMembers: MAX_TEAM_SIZE,
  });
});

// ---------- Hackathons & Voting ----------
app.get('/api/hackathons', requireAuth, (req: AuthedRequest, res: Response) => {
  const hackathons = serializeHackathons(req.user!.id);
  const meta = {
    demoMode: getConfig('demo_mode', 'false') === 'true',
    lastSyncAt: getConfig('last_sync_at', ''),
    lastGoodSyncAt: getConfig('last_good_sync_at', ''),
    nextSyncAt: getConfig('next_sync_at', ''),
    lastSyncSources: getJsonConfig<string[]>('last_sync_sources', []),
    lastSyncStatus: getConfig('last_sync_status', 'idle'),
    lastSyncSummary: getConfig('last_sync_summary', ''),
    prizeThreshold: Number(getConfig('prize_threshold', '10000')) || 10000,
    voteThreshold: VOTE_SELECT_THRESHOLD,
    maxMembers: MAX_TEAM_SIZE,
  };
  res.json({ hackathons, meta });
});

app.post('/api/hackathons/:id/vote', requireAuth, (req: AuthedRequest, res: Response) => {
  const hackId = Number(req.params.id);
  const hack = db.prepare('SELECT * FROM hackathons WHERE id = ?').get(hackId) as
    | { id: number; name: string; is_closed: number; manual_selected: number; selected_at: string | null; is_demo: number }
    | undefined;

  if (!hack) {
    res.status(404).json({ error: 'Hackathon not found.' });
    return;
  }
  if (hack.is_closed === 1) {
    res.status(400).json({ error: 'Voting is closed for archived hackathons.' });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM hackathon_votes WHERE hackathon_id = ? AND user_id = ?')
    .get(hackId, req.user!.id);

  let becameSelected = false;
  let voted = false;

  const tx = db.transaction(() => {
    const prevCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM hackathon_votes WHERE hackathon_id = ?').get(hackId) as { cnt: number }
    ).cnt;
    const wasSelected = hack.manual_selected === 1 || prevCount >= VOTE_SELECT_THRESHOLD;

    if (existing) {
      db.prepare('DELETE FROM hackathon_votes WHERE hackathon_id = ? AND user_id = ?').run(hackId, req.user!.id);
      voted = false;
      logActivity(req.user!.display_name, `removed their vote for '${hack.name}'`, req.user!.id, hackId, hack.is_demo);
    } else {
      db.prepare('INSERT INTO hackathon_votes (hackathon_id, user_id) VALUES (?, ?)').run(hackId, req.user!.id);
      voted = true;
      logActivity(req.user!.display_name, `voted for '${hack.name}'`, req.user!.id, hackId, hack.is_demo);
    }

    const newCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM hackathon_votes WHERE hackathon_id = ?').get(hackId) as { cnt: number }
    ).cnt;

    if (!wasSelected && newCount >= VOTE_SELECT_THRESHOLD) {
      becameSelected = true;
      db.prepare(`UPDATE hackathons SET selected_at = datetime('now') WHERE id = ?`).run(hackId);
      logActivity('HackCrew', `'${hack.name}' reached ${VOTE_SELECT_THRESHOLD} votes and is now Selected!`, req.user!.id, hackId, hack.is_demo);
    }
  });
  tx();

  const updated = serializeHackathons(req.user!.id).find((h) => h.id === hackId);
  res.json({ hackathon: updated, voted, becameSelected });
});

app.post('/api/hackathons/:id/tags', requireAuth, async (req: AuthedRequest, res: Response) => {
  const hackId = Number(req.params.id);
  const tag = String(req.body?.tag || '').trim().slice(0, 28);
  const hack = db.prepare('SELECT id, name FROM hackathons WHERE id = ?').get(hackId) as { id: number; name: string } | undefined;
  if (!hack) {
    res.status(404).json({ error: 'Hackathon not found.' });
    return;
  }
  if (tag.length < 2) {
    res.status(400).json({ error: 'Tag must be at least 2 characters.' });
    return;
  }

  const mod = await moderateText(tag, 'hackathon category tag', req.user!.id);
  if (mod.decision === 'block') {
    res.status(422).json({ error: mod.reason, moderation: mod });
    return;
  }
  const status = mod.decision === 'allow' ? 'approved' : mod.decision;
  db.prepare(
    'INSERT INTO hackathon_tags (hackathon_id, user_id, tag, moderation_status, moderation_reason) VALUES (?, ?, ?, ?, ?)'
  ).run(hackId, req.user!.id, tag, status, mod.reason);

  if (status === 'approved') {
    logActivity(req.user!.display_name, `tagged '${hack.name}' with ${tag}`, req.user!.id, hackId);
  }
  res.status(201).json({ moderation: mod, status });
});

app.get('/api/hackathons/:id/calendar.ics', requireAuth, (req: AuthedRequest, res: Response) => {
  const hackId = Number(req.params.id);
  const h = db.prepare('SELECT * FROM hackathons WHERE id = ?').get(hackId) as
    | { id: number; name: string; organiser: string; submission_deadline: string | null; official_url: string; location: string; summary: string }
    | undefined;
  if (!h || !h.submission_deadline) {
    res.status(404).json({ error: 'Hackathon deadline not found.' });
    return;
  }

  const endIso = h.submission_deadline;
  const startMs = new Date(endIso).getTime() - 60 * 60 * 1000;
  const safeOfficialUrl = isSafeHttpUrl(h.official_url) ? h.official_url.replace(/[\r\n]/g, '') : '';
  const icsLines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//HackCrew//Deadline Export//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:hackcrew-${h.id}@hackcrew.local`,
    `DTSTAMP:${formatIcsDate(new Date().toISOString())}`,
    `DTSTART:${formatIcsDate(new Date(startMs).toISOString())}`,
    `DTEND:${formatIcsDate(endIso)}`,
    `SUMMARY:${escapeIcs(`${h.name} — Submission Deadline`)}`,
    `LOCATION:${escapeIcs(h.location || 'Online')}`,
    `DESCRIPTION:${escapeIcs(`${h.organiser}\n${h.summary || ''}${safeOfficialUrl ? `\nOfficial page: ${safeOfficialUrl}` : ''}`)}`,
    ...(safeOfficialUrl ? [`URL:${safeOfficialUrl}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  const ics = icsLines.join('\r\n');

  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${slugify(h.name)}-deadline.ics"`);
  res.send(ics);
});

// ---------- AI Research Chat (Multi-thread) ----------
const VALID_CHAT_MODES: ChatMode[] = ['general', 'brainstorm', 'stack', 'mvp', 'pitch', 'code'];

function normalizeChatMode(raw: unknown): ChatMode {
  return VALID_CHAT_MODES.includes(raw as ChatMode) ? (raw as ChatMode) : 'general';
}

function listUserThreads(userId: number) {
  return db
    .prepare(
      `SELECT
         t.id,
         t.title,
         t.mode,
         t.hackathon_id as hackathonId,
         h.name as hackathonName,
         t.preferred_model as preferredModel,
         t.pinned,
         t.created_at as createdAt,
         t.updated_at as updatedAt,
         (SELECT COUNT(*) FROM ai_chat_messages m WHERE m.thread_id = t.id) as messageCount,
         (SELECT m.content FROM ai_chat_messages m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) as lastMessage
       FROM ai_chat_threads t
       LEFT JOIN hackathons h ON h.id = t.hackathon_id
       WHERE t.user_id = ?
       ORDER BY t.pinned DESC, datetime(t.updated_at) DESC, t.id DESC`
    )
    .all(userId);
}

function getThreadMessages(userId: number, threadId: number) {
  return db
    .prepare(
      `SELECT id, thread_id as threadId, role, content, model_used as modelUsed, slot_used as slotUsed,
              latency_ms as latencyMs, tokens_used as tokensUsed, created_at as createdAt
       FROM ai_chat_messages
       WHERE user_id = ? AND thread_id = ?
       ORDER BY id ASC`
    )
    .all(userId, threadId);
}

function buildHackathonContext(hackathonId: number | null): string {
  if (!hackathonId) return '';
  const h = db
    .prepare('SELECT name, organiser, format, location, prize_text, submission_deadline, categories, summary FROM hackathons WHERE id = ?')
    .get(hackathonId) as
    | {
        name: string;
        organiser: string;
        format: string;
        location: string;
        prize_text: string;
        submission_deadline: string | null;
        categories: string;
        summary: string;
      }
    | undefined;
  if (!h) return '';
  return [
    `Name: ${h.name}`,
    `Organiser: ${h.organiser}`,
    `Format: ${h.format} (${h.location || 'TBD'})`,
    h.prize_text ? `Prize: ${h.prize_text}` : '',
    h.submission_deadline ? `Deadline: ${h.submission_deadline}` : '',
    h.categories && h.categories !== '[]' ? `Categories: ${h.categories}` : '',
    h.summary ? `Summary: ${h.summary}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function makeThreadTitle(prompt: string): string {
  const clean = prompt.replace(/\s+/g, ' ').trim();
  if (clean.length <= 46) return clean || 'New chat';
  return clean.slice(0, 44).trimEnd() + '…';
}

app.get('/api/chat', requireAuth, (req: AuthedRequest, res: Response) => {
  const threads = listUserThreads(req.user!.id) as Array<{ id: number }>;
  const reqThreadId = Number(req.query.threadId || 0);
  const activeThreadId =
    threads.find((t) => t.id === reqThreadId)?.id || threads[0]?.id || null;
  const messages = activeThreadId ? getThreadMessages(req.user!.id, activeThreadId) : [];
  const aiStatus = getAiStatus();
  res.json({
    threads,
    activeThreadId,
    messages,
    model: aiStatus.modelLabel,
    configured: aiStatus.configured,
    activeSlots: aiStatus.activeSlots,
    routingStrategy: aiStatus.routingStrategy,
    allowUserModelSelect: aiStatus.allowUserModelSelect,
    availableModels: aiStatus.availableModels,
    defaultTemperature: aiStatus.defaultTemperature,
    hourlyUsed: getHourlyChatCount(req.user!.id),
    hourlyLimit: aiStatus.hourlyLimit,
    monthlyUsed: getMonthlyUsageCount(),
    monthlyCap: aiStatus.monthlyCap,
  });
});

app.post('/api/chat/threads', requireAuth, (req: AuthedRequest, res: Response) => {
  const title = String(req.body?.title || 'New chat').trim().slice(0, 80) || 'New chat';
  const mode = normalizeChatMode(req.body?.mode);
  const rawHackId = Number(req.body?.hackathonId || 0);
  const hackathonId =
    rawHackId > 0 && db.prepare('SELECT id FROM hackathons WHERE id = ?').get(rawHackId) ? rawHackId : null;
  const preferredModel = String(req.body?.preferredModel || '').trim().slice(0, 140);

  const info = db
    .prepare(
      `INSERT INTO ai_chat_threads (user_id, title, mode, hackathon_id, preferred_model)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(req.user!.id, title, mode, hackathonId, preferredModel);
  const threadId = Number(info.lastInsertRowid);

  res.status(201).json({
    threadId,
    threads: listUserThreads(req.user!.id),
    messages: [],
  });
});

app.patch('/api/chat/threads/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const threadId = Number(req.params.id);
  if (!Number.isInteger(threadId) || threadId <= 0) {
    res.status(400).json({ error: 'Invalid thread ID.' });
    return;
  }
  const existing = db
    .prepare('SELECT id FROM ai_chat_threads WHERE id = ? AND user_id = ?')
    .get(threadId, req.user!.id);
  if (!existing) {
    res.status(404).json({ error: 'Chat thread not found.' });
    return;
  }

  if (typeof req.body?.title === 'string' && req.body.title.trim()) {
    db.prepare('UPDATE ai_chat_threads SET title = ? WHERE id = ? AND user_id = ?').run(
      req.body.title.trim().slice(0, 80),
      threadId,
      req.user!.id
    );
  }
  if (typeof req.body?.mode === 'string') {
    db.prepare('UPDATE ai_chat_threads SET mode = ? WHERE id = ? AND user_id = ?').run(
      normalizeChatMode(req.body.mode),
      threadId,
      req.user!.id
    );
  }
  if (req.body?.hackathonId !== undefined) {
    const hId = Number(req.body.hackathonId || 0);
    const validH = hId > 0 && db.prepare('SELECT id FROM hackathons WHERE id = ?').get(hId) ? hId : null;
    db.prepare('UPDATE ai_chat_threads SET hackathon_id = ? WHERE id = ? AND user_id = ?').run(
      validH,
      threadId,
      req.user!.id
    );
  }
  if (typeof req.body?.preferredModel === 'string') {
    db.prepare('UPDATE ai_chat_threads SET preferred_model = ? WHERE id = ? AND user_id = ?').run(
      req.body.preferredModel.trim().slice(0, 140),
      threadId,
      req.user!.id
    );
  }
  if (typeof req.body?.pinned === 'boolean') {
    db.prepare('UPDATE ai_chat_threads SET pinned = ? WHERE id = ? AND user_id = ?').run(
      req.body.pinned ? 1 : 0,
      threadId,
      req.user!.id
    );
  }

  res.json({ ok: true, threads: listUserThreads(req.user!.id) });
});

app.delete('/api/chat/threads/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const threadId = Number(req.params.id);
  db.prepare('DELETE FROM ai_chat_threads WHERE id = ? AND user_id = ?').run(threadId, req.user!.id);
  const threads = listUserThreads(req.user!.id) as Array<{ id: number }>;
  const nextActiveId = threads[0]?.id || null;
  res.json({
    ok: true,
    threads,
    activeThreadId: nextActiveId,
    messages: nextActiveId ? getThreadMessages(req.user!.id, nextActiveId) : [],
  });
});

async function handleSendThreadMessage(req: AuthedRequest, res: Response, threadId: number, prompt: string) {
  const thread = db
    .prepare('SELECT id, title, mode, hackathon_id, preferred_model FROM ai_chat_threads WHERE id = ? AND user_id = ?')
    .get(threadId, req.user!.id) as
    | { id: number; title: string; mode: string; hackathon_id: number | null; preferred_model: string }
    | undefined;

  if (!thread) {
    res.status(404).json({ error: 'Chat thread not found.' });
    return;
  }

  const mode = normalizeChatMode(req.body?.mode ?? thread.mode);
  const modelSelection = String(req.body?.modelSelection ?? thread.preferred_model ?? '').trim();
  const hackathonId =
    req.body?.hackathonId !== undefined
      ? Number(req.body.hackathonId || 0) || null
      : thread.hackathon_id;
  const temperature =
    req.body?.temperature !== undefined && Number.isFinite(Number(req.body.temperature))
      ? Number(req.body.temperature)
      : undefined;

  const history = db
    .prepare('SELECT role, content FROM ai_chat_messages WHERE user_id = ? AND thread_id = ? ORDER BY id ASC LIMIT 24')
    .all(req.user!.id, threadId) as Array<{ role: 'user' | 'assistant'; content: string }>;

  const result = await runResearchChat(req.user!.id, prompt, history, {
    mode,
    modelSelection,
    temperature,
    hackathonContext: buildHackathonContext(hackathonId),
  });

  if (result.error || !result.reply) {
    res.status(result.status || 500).json({ error: result.error || 'AI request failed.' });
    return;
  }

  const saveTx = db.transaction(() => {
    db.prepare(`INSERT INTO ai_chat_messages (user_id, thread_id, role, content) VALUES (?, ?, 'user', ?)`).run(
      req.user!.id,
      threadId,
      prompt
    );
    db.prepare(
      `INSERT INTO ai_chat_messages (user_id, thread_id, role, content, model_used, slot_used, latency_ms, tokens_used)
       VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?)`
    ).run(
      req.user!.id,
      threadId,
      result.reply!,
      result.modelUsed || '',
      result.slotLabel || result.slotId || '',
      result.latencyMs ?? null,
      result.tokensUsed ?? null
    );
    const shouldRename = history.length === 0 && (thread.title === 'New chat' || !thread.title.trim());
    db.prepare(
      `UPDATE ai_chat_threads
       SET title = ?, mode = ?, preferred_model = ?, hackathon_id = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(shouldRename ? makeThreadTitle(prompt) : thread.title, mode, modelSelection, hackathonId, threadId);
  });
  saveTx();

  const aiStatus = getAiStatus();
  res.json({
    threadId,
    threads: listUserThreads(req.user!.id),
    messages: getThreadMessages(req.user!.id, threadId),
    hourlyUsed: getHourlyChatCount(req.user!.id),
    hourlyLimit: aiStatus.hourlyLimit,
    monthlyUsed: getMonthlyUsageCount(),
    monthlyCap: aiStatus.monthlyCap,
  });
}

app.post('/api/chat/threads/:id/messages', requireAuth, async (req: AuthedRequest, res: Response) => {
  const threadId = Number(req.params.id);
  if (!Number.isInteger(threadId) || threadId <= 0) {
    res.status(400).json({ error: 'Invalid thread ID.' });
    return;
  }
  const prompt = String(req.body?.prompt || '').trim();
  if (!prompt) {
    res.status(400).json({ error: 'Enter a message.' });
    return;
  }
  if (prompt.length > 12000) {
    res.status(400).json({ error: 'Message is too long (max 12,000 characters).' });
    return;
  }
  await handleSendThreadMessage(req, res, threadId, prompt);
});

app.post('/api/chat/threads/:id/regenerate', requireAuth, async (req: AuthedRequest, res: Response) => {
  const threadId = Number(req.params.id);
  const thread = db
    .prepare('SELECT id, mode, hackathon_id, preferred_model FROM ai_chat_threads WHERE id = ? AND user_id = ?')
    .get(threadId, req.user!.id) as
    | { id: number; mode: string; hackathon_id: number | null; preferred_model: string }
    | undefined;
  if (!thread) {
    res.status(404).json({ error: 'Chat thread not found.' });
    return;
  }

  const allMsgs = db
    .prepare('SELECT id, role, content FROM ai_chat_messages WHERE user_id = ? AND thread_id = ? ORDER BY id ASC')
    .all(req.user!.id, threadId) as Array<{ id: number; role: 'user' | 'assistant'; content: string }>;

  let lastUserIdx = -1;
  for (let i = allMsgs.length - 1; i >= 0; i--) {
    if (allMsgs[i].role === 'user') {
      lastUserIdx = i;
      break;
    }
  }
  if (lastUserIdx === -1) {
    res.status(400).json({ error: 'Nothing to regenerate yet.' });
    return;
  }

  const prompt = allMsgs[lastUserIdx].content;
  const priorHistory = allMsgs.slice(0, lastUserIdx).map((m) => ({ role: m.role, content: m.content }));
  const modelSelection = String(req.body?.modelSelection ?? thread.preferred_model ?? '').trim();
  const mode = normalizeChatMode(req.body?.mode ?? thread.mode);

  const result = await runResearchChat(req.user!.id, prompt, priorHistory, {
    mode,
    modelSelection,
    hackathonContext: buildHackathonContext(thread.hackathon_id),
  });
  if (result.error || !result.reply) {
    res.status(result.status || 500).json({ error: result.error || 'Regeneration failed.' });
    return;
  }

  const tx = db.transaction(() => {
    db.prepare('DELETE FROM ai_chat_messages WHERE user_id = ? AND thread_id = ? AND id > ?').run(
      req.user!.id,
      threadId,
      allMsgs[lastUserIdx].id
    );
    db.prepare(
      `INSERT INTO ai_chat_messages (user_id, thread_id, role, content, model_used, slot_used, latency_ms, tokens_used)
       VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?)`
    ).run(
      req.user!.id,
      threadId,
      result.reply!,
      result.modelUsed || '',
      result.slotLabel || result.slotId || '',
      result.latencyMs ?? null,
      result.tokensUsed ?? null
    );
    db.prepare("UPDATE ai_chat_threads SET updated_at = datetime('now') WHERE id = ?").run(threadId);
  });
  tx();

  const aiStatus = getAiStatus();
  res.json({
    threadId,
    threads: listUserThreads(req.user!.id),
    messages: getThreadMessages(req.user!.id, threadId),
    hourlyUsed: getHourlyChatCount(req.user!.id),
    hourlyLimit: aiStatus.hourlyLimit,
    monthlyUsed: getMonthlyUsageCount(),
    monthlyCap: aiStatus.monthlyCap,
  });
});

app.post('/api/chat', requireAuth, async (req: AuthedRequest, res: Response) => {
  const prompt = String(req.body?.prompt || '').trim();
  if (!prompt) {
    res.status(400).json({ error: 'Enter a research question.' });
    return;
  }
  const latest = db
    .prepare('SELECT id FROM ai_chat_threads WHERE user_id = ? ORDER BY datetime(updated_at) DESC, id DESC LIMIT 1')
    .get(req.user!.id) as { id: number } | undefined;
  let threadId = latest?.id;
  if (!threadId) {
    const info = db
      .prepare("INSERT INTO ai_chat_threads (user_id, title, mode) VALUES (?, ?, 'general')")
      .run(req.user!.id, makeThreadTitle(prompt));
    threadId = Number(info.lastInsertRowid);
  }
  await handleSendThreadMessage(req, res, threadId, prompt);
});

app.post('/api/chat/save-to-note', requireAuth, async (req: AuthedRequest, res: Response) => {
  const title = String(req.body?.title || 'CrewPilot Insight').trim().slice(0, 100) || 'CrewPilot Insight';
  const content = String(req.body?.content || '').trim().slice(0, 2000);
  const rawHackId = Number(req.body?.hackathonId || 0);
  const hackathonId =
    rawHackId > 0 && db.prepare('SELECT id FROM hackathons WHERE id = ?').get(rawHackId) ? rawHackId : null;
  if (!content) {
    res.status(400).json({ error: 'Nothing to save.' });
    return;
  }
  const mod = await moderateText(`${title}\n${content}`, 'shared note', req.user!.id);
  if (mod.decision === 'block') {
    res.status(400).json({ error: `Note blocked: ${mod.reason}` });
    return;
  }
  const modStatus = mod.decision === 'allow' ? 'approved' : mod.decision === 'flag' ? 'flagged' : 'pending';
  db.prepare(
    `INSERT INTO shared_notes (hackathon_id, user_id, title, content, link_url, moderation_status, moderation_reason)
     VALUES (?, ?, ?, ?, '', ?, ?)`
  ).run(hackathonId, req.user!.id, title, content, modStatus, mod.reason);
  if (modStatus === 'approved') {
    logActivity(req.user!.display_name, `saved chat insight "${title}" to Shared Notes`, req.user!.id, hackathonId);
  }
  res.status(201).json({ ok: true, status: modStatus });
});

app.post('/api/chat/save-to-task', requireAuth, async (req: AuthedRequest, res: Response) => {
  const title = String(req.body?.title || 'Follow up on chat idea').trim().slice(0, 120) || 'Follow up on chat idea';
  const description = String(req.body?.description || '').trim().slice(0, 1200);
  const rawHackId = Number(req.body?.hackathonId || 0);
  const hackathonId =
    rawHackId > 0 && db.prepare('SELECT id FROM hackathons WHERE id = ?').get(rawHackId) ? rawHackId : null;

  const mod = await moderateText(`${title}\n${description}`, 'task', req.user!.id);
  if (mod.decision === 'block') {
    res.status(400).json({ error: `Task blocked: ${mod.reason}` });
    return;
  }
  const modStatus = mod.decision === 'allow' ? 'approved' : mod.decision === 'flag' ? 'flagged' : 'pending';
  const maxOrder = db.prepare(`SELECT COALESCE(MAX(sort_order), 0) as m FROM tasks WHERE status = 'todo'`).get() as {
    m: number;
  };
  db.prepare(
    `INSERT INTO tasks (hackathon_id, title, description, status, created_by, sort_order, moderation_status, moderation_reason)
     VALUES (?, ?, ?, 'todo', ?, ?, ?, ?)`
  ).run(hackathonId, title, description, req.user!.id, maxOrder.m + 1, modStatus, mod.reason);
  if (modStatus === 'approved') {
    logActivity(req.user!.display_name, `created task "${title}" from chat`, req.user!.id, hackathonId);
  }
  res.status(201).json({ ok: true, status: modStatus });
});

app.delete('/api/chat', requireAuth, (req: AuthedRequest, res: Response) => {
  db.prepare('DELETE FROM ai_chat_messages WHERE user_id = ?').run(req.user!.id);
  db.prepare('DELETE FROM ai_chat_threads WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});

// ---------- Team Space ----------
app.get('/api/team-space', requireAuth, (req: AuthedRequest, res: Response) => {
  const members = (db.prepare('SELECT * FROM users ORDER BY is_admin DESC, id ASC').all() as UserRow[]).map(sanitizeUser);
  const hackathons = serializeHackathons(req.user!.id);
  const selectedHackathons = hackathons.filter((h) => h.isSelected && !h.isClosed);
  const activeHackIdParam = Number(req.query.hackathonId || 0);
  const activeHackathon =
    selectedHackathons.find((h) => h.id === activeHackIdParam) ||
    selectedHackathons[0] ||
    hackathons.find((h) => h.id === activeHackIdParam) ||
    null;

  const filterHackId = activeHackathon?.id ?? null;

  // Auto-close expired polls
  db.prepare(
    `UPDATE polls SET is_closed = 1 WHERE is_closed = 0 AND ends_at IS NOT NULL AND datetime(ends_at) <= datetime('now')`
  ).run();

  const messages = (
    db
      .prepare(
        `SELECT m.*, u.display_name, u.role FROM team_messages m
         JOIN users u ON u.id = m.user_id
         WHERE m.moderation_status = 'approved'
         ORDER BY m.id DESC LIMIT 80`
      )
      .all() as Array<{
      id: number;
      hackathon_id: number | null;
      user_id: number;
      display_name: string;
      role: string;
      content: string;
      is_stuck: number;
      stuck_task_title: string;
      reactions: string;
      created_at: string;
    }>
  )
    .reverse()
    .map((m) => {
      let reactions: Record<string, number[]> = {};
      try {
        reactions = JSON.parse(m.reactions || '{}');
      } catch {
        reactions = {};
      }
      const hackName = m.hackathon_id ? hackathons.find((h) => h.id === m.hackathon_id)?.name || null : null;
      return {
        id: m.id,
        hackathonId: m.hackathon_id,
        hackathonName: hackName,
        userId: m.user_id,
        authorName: m.display_name,
        authorRole: m.role,
        content: m.content,
        isStuck: m.is_stuck === 1,
        stuckTaskTitle: m.stuck_task_title,
        reactions,
        createdAt: m.created_at,
      };
    });

  const notes = (
    db
      .prepare(
        `SELECT n.*, u.display_name FROM shared_notes n
         JOIN users u ON u.id = n.user_id
         WHERE n.moderation_status = 'approved'
         ORDER BY n.pinned DESC, n.id DESC LIMIT 40`
      )
      .all() as Array<{
      id: number;
      hackathon_id: number | null;
      title: string;
      content: string;
      link_url: string;
      pinned: number;
      display_name: string;
      created_at: string;
    }>
  ).map((n) => ({
    id: n.id,
    hackathonId: n.hackathon_id,
    title: n.title,
    content: n.content,
    linkUrl: n.link_url,
    pinned: n.pinned === 1,
    authorName: n.display_name,
    createdAt: n.created_at,
  }));

  const pollRows = db
    .prepare(
      `SELECT p.*, u.display_name FROM polls p
       JOIN users u ON u.id = p.user_id
       WHERE p.moderation_status = 'approved'
       ORDER BY p.is_closed ASC, p.id DESC LIMIT 20`
    )
    .all() as Array<{
    id: number;
    hackathon_id: number | null;
    question: string;
    option_a: string;
    option_b: string;
    ends_at: string | null;
    is_closed: number;
    display_name: string;
    created_at: string;
  }>;

  const pollVotes = db.prepare('SELECT poll_id, user_id, choice FROM poll_votes').all() as Array<{
    poll_id: number;
    user_id: number;
    choice: 'a' | 'b';
  }>;

  const polls = pollRows.map((p) => {
    const pv = pollVotes.filter((v) => v.poll_id === p.id);
    const votesA = pv.filter((v) => v.choice === 'a').length;
    const votesB = pv.filter((v) => v.choice === 'b').length;
    const myVote = pv.find((v) => v.user_id === req.user!.id)?.choice || null;
    const total = votesA + votesB;
    return {
      id: p.id,
      hackathonId: p.hackathon_id,
      question: p.question,
      optionA: p.option_a,
      optionB: p.option_b,
      votesA,
      votesB,
      totalVotes: total,
      myVote,
      endsAt: p.ends_at,
      isClosed: p.is_closed === 1 || total >= MAX_TEAM_SIZE,
      authorName: p.display_name,
      createdAt: p.created_at,
    };
  });

  const shoutouts = (
    db
      .prepare(
        `SELECT s.*, uf.display_name as from_name, ut.display_name as to_name FROM shoutouts s
         JOIN users uf ON uf.id = s.from_user_id
         JOIN users ut ON ut.id = s.to_user_id
         WHERE s.moderation_status = 'approved'
         ORDER BY s.id DESC LIMIT 30`
      )
      .all() as Array<{
      id: number;
      from_name: string;
      to_name: string;
      message: string;
      created_at: string;
    }>
  ).map((s) => ({
    id: s.id,
    fromName: s.from_name,
    toName: s.to_name,
    message: s.message,
    createdAt: s.created_at,
  }));

  const ideaRows = db
    .prepare(
      `SELECT i.*, u.display_name FROM ideas i
       JOIN users u ON u.id = i.user_id
       WHERE i.moderation_status = 'approved'
       ORDER BY i.id DESC LIMIT 40`
    )
    .all() as Array<{
    id: number;
    hackathon_id: number | null;
    title: string;
    body: string;
    color: string;
    display_name: string;
    created_at: string;
  }>;

  const allIdeaVotes = db.prepare('SELECT idea_id, user_id FROM idea_votes').all() as Array<{
    idea_id: number;
    user_id: number;
  }>;

  const ideas = ideaRows.map((idea) => {
    const iv = allIdeaVotes.filter((v) => v.idea_id === idea.id);
    return {
      id: idea.id,
      hackathonId: idea.hackathon_id,
      title: idea.title,
      body: idea.body,
      color: idea.color,
      authorName: idea.display_name,
      voteCount: iv.length,
      hasVoted: iv.some((v) => v.user_id === req.user!.id),
      createdAt: idea.created_at,
    };
  });

  const checklist = (
    filterHackId
      ? db
          .prepare(
            `SELECT * FROM checklist_items WHERE moderation_status = 'approved' AND (hackathon_id = ? OR hackathon_id IS NULL) ORDER BY id ASC`
          )
          .all(filterHackId)
      : db
          .prepare(`SELECT * FROM checklist_items WHERE moderation_status = 'approved' ORDER BY id ASC`)
          .all()
  ) as Array<{
    id: number;
    hackathon_id: number | null;
    label: string;
    category: string;
    checked: number;
    created_at: string;
  }>;

  const activity = (
    db.prepare('SELECT id, actor_name as actorName, message, created_at as createdAt FROM activity_log ORDER BY id DESC LIMIT 30').all()
  );

  const userTasks = db
    .prepare(`SELECT id, title, status FROM tasks WHERE assignee_id = ? AND status != 'done' AND moderation_status = 'approved' ORDER BY id DESC`)
    .all(req.user!.id) as Array<{ id: number; title: string; status: string }>;

  res.json({
    members,
    selectedHackathons,
    activeHackathon,
    messages,
    notes,
    polls,
    shoutouts,
    ideas,
    checklist: checklist.map((c) => ({
      id: c.id,
      hackathonId: c.hackathon_id,
      label: c.label,
      category: c.category,
      checked: c.checked === 1,
      createdAt: c.created_at,
    })),
    timers: {
      focus: getTimerState('focus'),
      pitch: getTimerState('pitch'),
    },
    selectedTeamName: getConfig('selected_team_name', ''),
    activity,
    myOpenTasks: userTasks,
  });
});

app.post('/api/team-space/messages', requireAuth, async (req: AuthedRequest, res: Response) => {
  const content = String(req.body?.content || '').trim();
  const hackathonId = req.body?.hackathonId ? Number(req.body.hackathonId) : null;
  if (!content || content.length > 1500) {
    res.status(400).json({ error: 'Message must be between 1 and 1500 characters.' });
    return;
  }

  const mod = await moderateText(content, 'team chat message', req.user!.id);
  if (mod.decision === 'block') {
    res.status(422).json({ error: mod.reason, moderation: mod });
    return;
  }
  const status = mod.decision === 'allow' ? 'approved' : mod.decision;
  db.prepare(
    'INSERT INTO team_messages (hackathon_id, user_id, content, moderation_status, moderation_reason) VALUES (?, ?, ?, ?, ?)'
  ).run(hackathonId, req.user!.id, content, status, mod.reason);

  res.status(201).json({ status, moderation: mod });
});

app.post('/api/team-space/messages/:id/react', requireAuth, (req: AuthedRequest, res: Response) => {
  const msgId = Number(req.params.id);
  const emoji = String(req.body?.emoji || '').trim().slice(0, 8);
  const allowed = ['👍', '🔥', '🚀', '❤️', '🎉', '👀'];
  if (!allowed.includes(emoji)) {
    res.status(400).json({ error: 'Unsupported reaction.' });
    return;
  }
  const row = db.prepare('SELECT reactions FROM team_messages WHERE id = ?').get(msgId) as { reactions: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  let reactions: Record<string, number[]> = {};
  try {
    reactions = JSON.parse(row.reactions || '{}');
  } catch {
    reactions = {};
  }
  const list = Array.isArray(reactions[emoji]) ? reactions[emoji] : [];
  if (list.includes(req.user!.id)) {
    reactions[emoji] = list.filter((id) => id !== req.user!.id);
    if (reactions[emoji].length === 0) delete reactions[emoji];
  } else {
    reactions[emoji] = [...list, req.user!.id];
  }
  db.prepare('UPDATE team_messages SET reactions = ? WHERE id = ?').run(JSON.stringify(reactions), msgId);
  res.json({ reactions });
});

app.post('/api/team-space/stuck', requireAuth, async (req: AuthedRequest, res: Response) => {
  const taskTitle = String(req.body?.taskTitle || 'Current sprint task').trim().slice(0, 120);
  const note = String(req.body?.note || '').trim().slice(0, 500);
  const hackathonId = req.body?.hackathonId ? Number(req.body.hackathonId) : null;

  const msgText = note
    ? `I'm stuck on "${taskTitle}" — ${note}`
    : `I'm stuck on "${taskTitle}" and could use a second pair of eyes!`;

  const mod = await moderateText(msgText, 'stuck help message', req.user!.id);
  if (mod.decision === 'block') {
    res.status(422).json({ error: mod.reason, moderation: mod });
    return;
  }
  const status = mod.decision === 'allow' ? 'approved' : mod.decision;
  db.prepare('UPDATE users SET is_stuck = 1, stuck_task_title = ? WHERE id = ?').run(taskTitle, req.user!.id);
  db.prepare(
    'INSERT INTO team_messages (hackathon_id, user_id, content, is_stuck, stuck_task_title, moderation_status, moderation_reason) VALUES (?, ?, ?, 1, ?, ?, ?)'
  ).run(hackathonId, req.user!.id, msgText, taskTitle, status, mod.reason);

  if (status === 'approved') {
    logActivity(req.user!.display_name, `flagged needing help on '${taskTitle}'`, req.user!.id, hackathonId);
  }
  res.status(201).json({ status, moderation: mod });
});

app.post('/api/team-space/notes', requireAuth, async (req: AuthedRequest, res: Response) => {
  const title = String(req.body?.title || '').trim().slice(0, 120);
  const content = String(req.body?.content || '').trim().slice(0, 2000);
  const linkUrl = cleanExternalUrl(req.body?.linkUrl);
  const pinned = Boolean(req.body?.pinned);
  const hackathonId = req.body?.hackathonId ? Number(req.body.hackathonId) : null;

  if (!title || !content) {
    res.status(400).json({ error: 'Title and note content are required.' });
    return;
  }
  if (req.body?.linkUrl && !linkUrl) {
    res.status(400).json({ error: 'Link must start with http:// or https://.' });
    return;
  }

  const mod = await moderateText(`${title}\n${content}`, 'shared team note', req.user!.id);
  if (mod.decision === 'block') {
    res.status(422).json({ error: mod.reason, moderation: mod });
    return;
  }
  const status = mod.decision === 'allow' ? 'approved' : mod.decision;
  db.prepare(
    'INSERT INTO shared_notes (hackathon_id, user_id, title, content, link_url, pinned, moderation_status, moderation_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(hackathonId, req.user!.id, title, content, linkUrl, pinned ? 1 : 0, status, mod.reason);

  if (status === 'approved') {
    logActivity(req.user!.display_name, `added note '${title}'`, req.user!.id, hackathonId);
  }
  res.status(201).json({ status, moderation: mod });
});

app.patch('/api/team-space/notes/:id/pin', requireAuth, (req: AuthedRequest, res: Response) => {
  const id = Number(req.params.id);
  const note = db.prepare('SELECT pinned FROM shared_notes WHERE id = ?').get(id) as { pinned: number } | undefined;
  if (!note) {
    res.status(404).json({ error: 'Note not found.' });
    return;
  }
  db.prepare('UPDATE shared_notes SET pinned = ? WHERE id = ?').run(note.pinned === 1 ? 0 : 1, id);
  res.json({ pinned: note.pinned !== 1 });
});

app.post('/api/team-space/polls', requireAuth, async (req: AuthedRequest, res: Response) => {
  const question = String(req.body?.question || '').trim().slice(0, 140);
  const optionA = String(req.body?.optionA || '').trim().slice(0, 60);
  const optionB = String(req.body?.optionB || '').trim().slice(0, 60);
  const durationMinutes = Math.min(1440, Math.max(1, Number(req.body?.durationMinutes || 60)));
  const hackathonId = req.body?.hackathonId ? Number(req.body.hackathonId) : null;

  if (!question || !optionA || !optionB) {
    res.status(400).json({ error: 'Question and both options are required.' });
    return;
  }

  const mod = await moderateText(`Poll: ${question}\nOption A: ${optionA}\nOption B: ${optionB}`, 'quick poll', req.user!.id);
  if (mod.decision === 'block') {
    res.status(422).json({ error: mod.reason, moderation: mod });
    return;
  }
  const status = mod.decision === 'allow' ? 'approved' : mod.decision;
  const endsAt = new Date(Date.now() + durationMinutes * 60 * 1000).toISOString();
  db.prepare(
    'INSERT INTO polls (hackathon_id, user_id, question, option_a, option_b, ends_at, moderation_status, moderation_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(hackathonId, req.user!.id, question, optionA, optionB, endsAt, status, mod.reason);

  if (status === 'approved') {
    logActivity(req.user!.display_name, `started poll '${question}'`, req.user!.id, hackathonId);
  }
  res.status(201).json({ status, moderation: mod });
});

app.post('/api/team-space/polls/:id/vote', requireAuth, (req: AuthedRequest, res: Response) => {
  const pollId = Number(req.params.id);
  const choice = String(req.body?.choice || '');
  if (choice !== 'a' && choice !== 'b') {
    res.status(400).json({ error: 'Invalid poll option.' });
    return;
  }
  const poll = db.prepare(`SELECT id, is_closed, ends_at FROM polls WHERE id = ? AND moderation_status = 'approved'`).get(pollId) as
    | { id: number; is_closed: number; ends_at: string | null }
    | undefined;
  if (!poll) {
    res.status(404).json({ error: 'Poll not found.' });
    return;
  }
  if (poll.is_closed === 1 || (poll.ends_at && new Date(poll.ends_at).getTime() <= Date.now())) {
    res.status(400).json({ error: 'This poll is closed.' });
    return;
  }
  db.prepare(
    'INSERT INTO poll_votes (poll_id, user_id, choice) VALUES (?, ?, ?) ON CONFLICT(poll_id, user_id) DO UPDATE SET choice = excluded.choice'
  ).run(pollId, req.user!.id, choice);

  const total = (db.prepare('SELECT COUNT(*) as cnt FROM poll_votes WHERE poll_id = ?').get(pollId) as { cnt: number }).cnt;
  if (total >= MAX_TEAM_SIZE) {
    db.prepare('UPDATE polls SET is_closed = 1 WHERE id = ?').run(pollId);
  }
  res.json({ ok: true, totalVotes: total });
});

app.post('/api/team-space/shoutouts', requireAuth, async (req: AuthedRequest, res: Response) => {
  const toUserId = Number(req.body?.toUserId);
  const message = String(req.body?.message || '').trim().slice(0, 280);
  const hackathonId = req.body?.hackathonId ? Number(req.body.hackathonId) : null;
  const target = db.prepare('SELECT id, display_name FROM users WHERE id = ?').get(toUserId) as
    | { id: number; display_name: string }
    | undefined;
  if (!target || !message) {
    res.status(400).json({ error: 'Choose a teammate and write a shout-out.' });
    return;
  }
  const mod = await moderateText(message, 'team shout-out', req.user!.id);
  if (mod.decision === 'block') {
    res.status(422).json({ error: mod.reason, moderation: mod });
    return;
  }
  const status = mod.decision === 'allow' ? 'approved' : mod.decision;
  db.prepare(
    'INSERT INTO shoutouts (hackathon_id, from_user_id, to_user_id, message, moderation_status, moderation_reason) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(hackathonId, req.user!.id, toUserId, message, status, mod.reason);

  if (status === 'approved') {
    logActivity(req.user!.display_name, `sent a shout-out to ${target.display_name}`, req.user!.id, hackathonId);
  }
  res.status(201).json({ status, moderation: mod });
});

app.post('/api/team-space/ideas', requireAuth, async (req: AuthedRequest, res: Response) => {
  const title = String(req.body?.title || '').trim().slice(0, 90);
  const body = String(req.body?.body || '').trim().slice(0, 320);
  const color = ['amber', 'coral', 'mint', 'sky'].includes(req.body?.color) ? req.body.color : 'amber';
  const hackathonId = req.body?.hackathonId ? Number(req.body.hackathonId) : null;
  if (!title) {
    res.status(400).json({ error: 'Idea title is required.' });
    return;
  }
  const mod = await moderateText(`${title}\n${body}`, 'hackathon idea note', req.user!.id);
  if (mod.decision === 'block') {
    res.status(422).json({ error: mod.reason, moderation: mod });
    return;
  }
  const status = mod.decision === 'allow' ? 'approved' : mod.decision;
  db.prepare(
    'INSERT INTO ideas (hackathon_id, user_id, title, body, color, moderation_status, moderation_reason) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(hackathonId, req.user!.id, title, body, color, status, mod.reason);

  if (status === 'approved') {
    logActivity(req.user!.display_name, `pinned idea '${title}'`, req.user!.id, hackathonId);
  }
  res.status(201).json({ status, moderation: mod });
});

app.post('/api/team-space/ideas/:id/vote', requireAuth, (req: AuthedRequest, res: Response) => {
  const ideaId = Number(req.params.id);
  const existing = db
    .prepare('SELECT 1 FROM idea_votes WHERE idea_id = ? AND user_id = ?')
    .get(ideaId, req.user!.id);
  if (existing) {
    db.prepare('DELETE FROM idea_votes WHERE idea_id = ? AND user_id = ?').run(ideaId, req.user!.id);
    res.json({ voted: false });
  } else {
    db.prepare('INSERT INTO idea_votes (idea_id, user_id) VALUES (?, ?)').run(ideaId, req.user!.id);
    res.json({ voted: true });
  }
});

app.post('/api/team-space/checklist', requireAuth, async (req: AuthedRequest, res: Response) => {
  const label = String(req.body?.label || '').trim().slice(0, 140);
  const category = req.body?.category === 'Judging Criteria' ? 'Judging Criteria' : 'Submission';
  const hackathonId = req.body?.hackathonId ? Number(req.body.hackathonId) : null;
  if (!label) {
    res.status(400).json({ error: 'Checklist item text is required.' });
    return;
  }
  const mod = await moderateText(label, 'hackathon checklist item', req.user!.id);
  if (mod.decision === 'block') {
    res.status(422).json({ error: mod.reason, moderation: mod });
    return;
  }
  const status = mod.decision === 'allow' ? 'approved' : mod.decision;
  db.prepare(
    'INSERT INTO checklist_items (hackathon_id, user_id, label, category, checked, moderation_status, moderation_reason) VALUES (?, ?, ?, ?, 0, ?, ?)'
  ).run(hackathonId, req.user!.id, label, category, status, mod.reason);
  res.status(201).json({ status, moderation: mod });
});

app.patch('/api/team-space/checklist/:id/toggle', requireAuth, (req: AuthedRequest, res: Response) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT checked, label, hackathon_id FROM checklist_items WHERE id = ?').get(id) as
    | { checked: number; label: string; hackathon_id: number | null }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Checklist item not found.' });
    return;
  }
  const next = row.checked === 1 ? 0 : 1;
  db.prepare('UPDATE checklist_items SET checked = ?, checked_by = ? WHERE id = ?').run(next, req.user!.id, id);
  if (next === 1) {
    logActivity(req.user!.display_name, `checked off '${row.label}'`, req.user!.id, row.hackathon_id);
  }
  res.json({ checked: next === 1 });
});

app.post('/api/team-space/jitsi/start', requireAuth, (req: AuthedRequest, res: Response) => {
  const hackathonId = Number(req.body?.hackathonId);
  const hack = db.prepare('SELECT id, name, jitsi_room FROM hackathons WHERE id = ?').get(hackathonId) as
    | { id: number; name: string; jitsi_room: string | null }
    | undefined;
  if (!hack) {
    res.status(404).json({ error: 'Hackathon not found.' });
    return;
  }
  if (hack.jitsi_room) {
    res.json({ room: hack.jitsi_room, alreadyActive: true });
    return;
  }
  const token = crypto.randomBytes(6).toString('hex');
  const room = `hackcrew-${slugify(hack.name)}-${token}`;
  db.prepare(`UPDATE hackathons SET jitsi_room = ?, jitsi_started_by = ?, jitsi_started_at = datetime('now') WHERE id = ?`).run(
    room,
    req.user!.id,
    hack.id
  );
  logActivity(req.user!.display_name, `started a video call for '${hack.name}'`, req.user!.id, hack.id);
  res.json({ room });
});

app.post('/api/team-space/jitsi/end', requireAuth, (req: AuthedRequest, res: Response) => {
  const hackathonId = Number(req.body?.hackathonId);
  db.prepare('UPDATE hackathons SET jitsi_room = NULL, jitsi_started_by = NULL, jitsi_started_at = NULL WHERE id = ?').run(
    hackathonId
  );
  logActivity(req.user!.display_name, 'ended the team video call', req.user!.id, hackathonId);
  res.json({ ok: true });
});

app.post('/api/team-space/timers/:name', requireAuth, (req: AuthedRequest, res: Response) => {
  const name = req.params.name;
  if (name !== 'focus' && name !== 'pitch') {
    res.status(404).json({ error: 'Unknown timer.' });
    return;
  }
  const action = String(req.body?.action || '');
  const current = getTimerState(name);

  if (action === 'start') {
    const remaining = current.remainingSeconds > 0 ? current.remainingSeconds : current.durationSeconds;
    const endsAt = new Date(Date.now() + remaining * 1000).toISOString();
    db.prepare(
      `UPDATE timers SET is_running = 1, remaining_seconds = ?, ends_at = ?, updated_by = ?, updated_at = datetime('now') WHERE name = ?`
    ).run(remaining, endsAt, req.user!.id, name);
  } else if (action === 'pause') {
    db.prepare(
      `UPDATE timers SET is_running = 0, remaining_seconds = ?, ends_at = NULL, updated_by = ?, updated_at = datetime('now') WHERE name = ?`
    ).run(current.remainingSeconds, req.user!.id, name);
  } else if (action === 'reset') {
    db.prepare(
      `UPDATE timers SET is_running = 0, remaining_seconds = duration_seconds, ends_at = NULL, updated_by = ?, updated_at = datetime('now') WHERE name = ?`
    ).run(req.user!.id, name);
  } else if (action === 'set_duration' && name === 'focus') {
    const mins = Math.min(90, Math.max(5, Number(req.body?.minutes || 25)));
    const secs = Math.round(mins * 60);
    db.prepare(
      `UPDATE timers SET duration_seconds = ?, remaining_seconds = ?, is_running = 0, ends_at = NULL, updated_by = ?, updated_at = datetime('now') WHERE name = ?`
    ).run(secs, secs, req.user!.id, name);
  } else {
    res.status(400).json({ error: 'Invalid timer action.' });
    return;
  }

  res.json({ timer: getTimerState(name) });
});

app.post('/api/team-space/team-name', requireAuth, (req: AuthedRequest, res: Response) => {
  const name = String(req.body?.name || '').trim().slice(0, 60);
  if (!name) {
    res.status(400).json({ error: 'Team name is required.' });
    return;
  }
  setConfig('selected_team_name', name);
  logActivity(req.user!.display_name, `locked in the team name '${name}'`, req.user!.id);
  res.json({ selectedTeamName: name });
});

// ---------- Tasks & Kanban ----------
app.get('/api/tasks', requireAuth, (req: AuthedRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT t.*, ua.display_name as assignee_name, uc.display_name as creator_name
       FROM tasks t
       LEFT JOIN users ua ON ua.id = t.assignee_id
       JOIN users uc ON uc.id = t.created_by
       WHERE t.moderation_status = 'approved'
       ORDER BY t.sort_order ASC, t.id DESC`
    )
    .all() as Array<{
    id: number;
    hackathon_id: number | null;
    title: string;
    description: string;
    status: 'todo' | 'in_progress' | 'done';
    assignee_id: number | null;
    assignee_name: string | null;
    created_by: number;
    creator_name: string;
    due_date: string | null;
    sort_order: number;
    created_at: string;
    updated_at: string;
  }>;

  const comments = db
    .prepare(
      `SELECT c.id, c.task_id, c.content, c.created_at, u.display_name
       FROM task_comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.moderation_status = 'approved'
       ORDER BY c.id ASC`
    )
    .all() as Array<{ id: number; task_id: number; content: string; created_at: string; display_name: string }>;

  const nowMs = Date.now();
  const tasks = rows.map((t) => {
    const dueMs = t.due_date ? new Date(t.due_date).getTime() : null;
    const isOverdue = t.status !== 'done' && dueMs !== null && !Number.isNaN(dueMs) && dueMs < nowMs;
    return {
      id: t.id,
      hackathonId: t.hackathon_id,
      title: t.title,
      description: t.description,
      status: t.status,
      assigneeId: t.assignee_id,
      assigneeName: t.assignee_name,
      creatorName: t.creator_name,
      dueDate: t.due_date,
      sortOrder: t.sort_order,
      isOverdue,
      comments: comments
        .filter((c) => c.task_id === t.id)
        .map((c) => ({ id: c.id, authorName: c.display_name, content: c.content, createdAt: c.created_at })),
      createdAt: t.created_at,
      updatedAt: t.updated_at,
    };
  });

  res.json({ tasks });
});

app.post('/api/tasks', requireAuth, async (req: AuthedRequest, res: Response) => {
  const title = String(req.body?.title || '').trim().slice(0, 120);
  const description = String(req.body?.description || '').trim().slice(0, 1000);
  const assigneeId = req.body?.assigneeId ? Number(req.body.assigneeId) : null;
  const dueDate = req.body?.dueDate ? String(req.body.dueDate).trim() : null;
  const hackathonId = req.body?.hackathonId ? Number(req.body.hackathonId) : null;

  if (!title) {
    res.status(400).json({ error: 'Task title is required.' });
    return;
  }

  const mod = await moderateText(`${title}\n${description}`, 'kanban task', req.user!.id);
  if (mod.decision === 'block') {
    res.status(422).json({ error: mod.reason, moderation: mod });
    return;
  }

  const status = mod.decision === 'allow' ? 'approved' : mod.decision;
  const info = db
    .prepare(
      `INSERT INTO tasks (hackathon_id, title, description, status, assignee_id, created_by, due_date, moderation_status, moderation_reason)
       VALUES (?, ?, ?, 'todo', ?, ?, ?, ?, ?)`
    )
    .run(hackathonId, title, description, assigneeId, req.user!.id, dueDate || null, status, mod.reason);

  if (status === 'approved') {
    logActivity(req.user!.display_name, `created task '${title}'`, req.user!.id, hackathonId);
    if (assigneeId && assigneeId !== req.user!.id) {
      pushNotification(
        assigneeId,
        'assignment',
        `New task assigned: ${title}`,
        `${req.user!.display_name} assigned this task to you.`,
        'tasks',
        `task-assign-${info.lastInsertRowid}-${assigneeId}`
      );
    }
  }
  res.status(201).json({ id: Number(info.lastInsertRowid), status, moderation: mod });
});

app.patch('/api/tasks/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as
    | { id: number; title: string; description: string; status: string; assignee_id: number | null; due_date: string | null; hackathon_id: number | null }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }

  const nextStatus =
    req.body?.status && ['todo', 'in_progress', 'done'].includes(req.body.status)
      ? req.body.status
      : existing.status;
  const nextOrder = Number.isFinite(Number(req.body?.sortOrder)) ? Number(req.body.sortOrder) : 0;
  const nextAssignee =
    req.body?.assigneeId !== undefined ? (req.body.assigneeId ? Number(req.body.assigneeId) : null) : existing.assignee_id;
  const nextDue = req.body?.dueDate !== undefined ? (req.body.dueDate ? String(req.body.dueDate) : null) : existing.due_date;

  let nextTitle = existing.title;
  let nextDesc = existing.description;
  if (req.body?.title !== undefined || req.body?.description !== undefined) {
    nextTitle = String(req.body?.title ?? existing.title).trim().slice(0, 120);
    nextDesc = String(req.body?.description ?? existing.description).trim().slice(0, 1000);
    if (!nextTitle) {
      res.status(400).json({ error: 'Task title cannot be empty.' });
      return;
    }
    const mod = await moderateText(`${nextTitle}\n${nextDesc}`, 'kanban task edit', req.user!.id);
    if (mod.decision === 'block') {
      res.status(422).json({ error: mod.reason, moderation: mod });
      return;
    }
    if (mod.decision !== 'allow') {
      db.prepare('UPDATE tasks SET moderation_status = ?, moderation_reason = ? WHERE id = ?').run(
        mod.decision,
        mod.reason,
        id
      );
      res.json({ status: mod.decision, moderation: mod });
      return;
    }
  }

  db.prepare(
    `UPDATE tasks SET title = ?, description = ?, status = ?, assignee_id = ?, due_date = ?, sort_order = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(nextTitle, nextDesc, nextStatus, nextAssignee, nextDue, nextOrder, id);

  if (nextStatus !== existing.status) {
    const label = nextStatus === 'todo' ? 'To Do' : nextStatus === 'in_progress' ? 'In Progress' : 'Done';
    logActivity(req.user!.display_name, `moved '${nextTitle}' to ${label}`, req.user!.id, existing.hackathon_id);
  }
  if (nextAssignee && nextAssignee !== existing.assignee_id && nextAssignee !== req.user!.id) {
    pushNotification(
      nextAssignee,
      'assignment',
      `Task assigned: ${nextTitle}`,
      `${req.user!.display_name} assigned this task to you.`,
      'tasks',
      `task-reassign-${id}-${nextAssignee}-${Date.now()}`
    );
  }

  res.json({ ok: true });
});

app.delete('/api/tasks/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
  res.json({ ok: true });
});

app.post('/api/tasks/:id/comments', requireAuth, async (req: AuthedRequest, res: Response) => {
  const taskId = Number(req.params.id);
  const content = String(req.body?.content || '').trim().slice(0, 600);
  if (!content) {
    res.status(400).json({ error: 'Comment cannot be empty.' });
    return;
  }
  const task = db.prepare('SELECT id, title FROM tasks WHERE id = ?').get(taskId) as { id: number; title: string } | undefined;
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  const mod = await moderateText(content, 'task comment', req.user!.id);
  if (mod.decision === 'block') {
    res.status(422).json({ error: mod.reason, moderation: mod });
    return;
  }
  const status = mod.decision === 'allow' ? 'approved' : mod.decision;
  db.prepare(
    'INSERT INTO task_comments (task_id, user_id, content, moderation_status, moderation_reason) VALUES (?, ?, ?, ?, ?)'
  ).run(taskId, req.user!.id, content, status, mod.reason);
  res.status(201).json({ status, moderation: mod });
});

// ---------- Submission Tracker (Stretch) ----------
app.get('/api/submissions', requireAuth, (req: AuthedRequest, res: Response) => {
  const hackathons = serializeHackathons(req.user!.id);
  const rows = db.prepare('SELECT * FROM submissions').all() as Array<{
    hackathon_id: number;
    repo_url: string;
    demo_url: string;
    deck_url: string;
    notes: string;
    updated_at: string;
  }>;

  const byHack = new Map(rows.map((r) => [r.hackathon_id, r]));
  const items = hackathons
    .filter((h) => h.isSelected || byHack.has(h.id) || h.voteCount > 0)
    .map((h) => {
      const sub = byHack.get(h.id);
      return {
        hackathonId: h.id,
        name: h.name,
        organiser: h.organiser,
        submissionDeadline: h.submissionDeadline,
        isSelected: h.isSelected,
        isClosed: h.isClosed,
        repoUrl: sub?.repo_url || '',
        demoUrl: sub?.demo_url || '',
        deckUrl: sub?.deck_url || '',
        notes: sub?.notes || '',
        updatedAt: sub?.updated_at || null,
      };
    });

  res.json({ submissions: items });
});

app.put('/api/submissions/:hackathonId', requireAuth, async (req: AuthedRequest, res: Response) => {
  const hackId = Number(req.params.hackathonId);
  const repoRaw = String(req.body?.repoUrl || '').trim();
  const demoRaw = String(req.body?.demoUrl || '').trim();
  const deckRaw = String(req.body?.deckUrl || '').trim();
  const notes = String(req.body?.notes || '').trim().slice(0, 600);

  if (repoRaw && !isSafeHttpUrl(repoRaw)) {
    res.status(400).json({ error: 'Repo link must start with http:// or https://.' });
    return;
  }
  if (demoRaw && !isSafeHttpUrl(demoRaw)) {
    res.status(400).json({ error: 'Demo link must start with http:// or https://.' });
    return;
  }
  if (deckRaw && !isSafeHttpUrl(deckRaw)) {
    res.status(400).json({ error: 'Deck link must start with http:// or https://.' });
    return;
  }
  if (notes) {
    const mod = await moderateText(notes, 'submission tracker note', req.user!.id);
    if (mod.decision === 'block') {
      res.status(422).json({ error: mod.reason, moderation: mod });
      return;
    }
  }

  db.prepare(
    `INSERT INTO submissions (hackathon_id, repo_url, demo_url, deck_url, notes, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(hackathon_id) DO UPDATE SET
       repo_url = excluded.repo_url,
       demo_url = excluded.demo_url,
       deck_url = excluded.deck_url,
       notes = excluded.notes,
       updated_by = excluded.updated_by,
       updated_at = datetime('now')`
  ).run(hackId, repoRaw, demoRaw, deckRaw, notes, req.user!.id);

  logActivity(req.user!.display_name, 'updated submission links', req.user!.id, hackId);
  res.json({ ok: true });
});

// ---------- Notifications (Stretch) ----------
app.get('/api/notifications', requireAuth, (req: AuthedRequest, res: Response) => {
  generateDeadlineNotifications(req.user!.id);
  const notifications = db
    .prepare(
      `SELECT id, kind, title, body, link_tab as linkTab, is_read as isRead, created_at as createdAt
       FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 30`
    )
    .all(req.user!.id) as Array<{
    id: number;
    kind: string;
    title: string;
    body: string;
    linkTab: string;
    isRead: number;
    createdAt: string;
  }>;
  res.json({
    notifications: notifications.map((n) => ({ ...n, isRead: n.isRead === 1 })),
    unreadCount: notifications.filter((n) => n.isRead === 0).length,
  });
});

app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res: Response) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});

app.post('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res: Response) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user!.id);
  res.json({ ok: true });
});

// ---------- Admin Panel ----------
function collectModerationQueue() {
  const queue: Array<{
    type: string;
    id: number;
    authorName: string;
    preview: string;
    status: string;
    reason: string;
    createdAt: string;
  }> = [];

  const pull = (sql: string, type: string) => {
    const rows = db.prepare(sql).all() as Array<{
      id: number;
      author_name: string;
      preview: string;
      moderation_status: string;
      moderation_reason: string;
      created_at: string;
    }>;
    for (const r of rows) {
      queue.push({
        type,
        id: r.id,
        authorName: r.author_name,
        preview: r.preview,
        status: r.moderation_status,
        reason: r.moderation_reason,
        createdAt: r.created_at,
      });
    }
  };

  pull(
    `SELECT m.id, u.display_name as author_name, m.content as preview, m.moderation_status, m.moderation_reason, m.created_at
     FROM team_messages m JOIN users u ON u.id = m.user_id WHERE m.moderation_status IN ('flagged', 'pending')`,
    'message'
  );
  pull(
    `SELECT t.id, u.display_name as author_name, t.title || ' — ' || t.description as preview, t.moderation_status, t.moderation_reason, t.created_at
     FROM tasks t JOIN users u ON u.id = t.created_by WHERE t.moderation_status IN ('flagged', 'pending')`,
    'task'
  );
  pull(
    `SELECT c.id, u.display_name as author_name, c.content as preview, c.moderation_status, c.moderation_reason, c.created_at
     FROM task_comments c JOIN users u ON u.id = c.user_id WHERE c.moderation_status IN ('flagged', 'pending')`,
    'task_comment'
  );
  pull(
    `SELECT n.id, u.display_name as author_name, n.title || ' — ' || n.content as preview, n.moderation_status, n.moderation_reason, n.created_at
     FROM shared_notes n JOIN users u ON u.id = n.user_id WHERE n.moderation_status IN ('flagged', 'pending')`,
    'note'
  );
  pull(
    `SELECT i.id, u.display_name as author_name, i.title || ' — ' || i.body as preview, i.moderation_status, i.moderation_reason, i.created_at
     FROM ideas i JOIN users u ON u.id = i.user_id WHERE i.moderation_status IN ('flagged', 'pending')`,
    'idea'
  );
  pull(
    `SELECT s.id, u.display_name as author_name, s.message as preview, s.moderation_status, s.moderation_reason, s.created_at
     FROM shoutouts s JOIN users u ON u.id = s.from_user_id WHERE s.moderation_status IN ('flagged', 'pending')`,
    'shoutout'
  );
  pull(
    `SELECT p.id, u.display_name as author_name, p.question || ' [' || p.option_a || ' / ' || p.option_b || ']' as preview, p.moderation_status, p.moderation_reason, p.created_at
     FROM polls p JOIN users u ON u.id = p.user_id WHERE p.moderation_status IN ('flagged', 'pending')`,
    'poll'
  );
  pull(
    `SELECT ht.id, u.display_name as author_name, ht.tag as preview, ht.moderation_status, ht.moderation_reason, ht.created_at
     FROM hackathon_tags ht JOIN users u ON u.id = ht.user_id WHERE ht.moderation_status IN ('flagged', 'pending')`,
    'tag'
  );
  pull(
    `SELECT ci.id, COALESCE(u.display_name, 'Member') as author_name, ci.label as preview, ci.moderation_status, ci.moderation_reason, ci.created_at
     FROM checklist_items ci LEFT JOIN users u ON u.id = ci.user_id WHERE ci.moderation_status IN ('flagged', 'pending')`,
    'checklist'
  );

  return queue.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

app.get('/api/admin/overview', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
  const members = (db.prepare('SELECT * FROM users ORDER BY id ASC').all() as UserRow[]).map(sanitizeUser);
  const hackathons = serializeHackathons(req.user!.id);
  const aiStatus = getAiStatus();
  res.json({
    queue: collectModerationQueue(),
    config: {
      aiConfigured: aiStatus.configured,
      primaryConfigured: aiStatus.primaryConfigured,
      secondaryConfigured: aiStatus.secondaryConfigured,
      activeSlots: aiStatus.activeSlots,
      aiModel: aiStatus.modelOverride,
      aiModelLabel: aiStatus.modelLabel,
      aiMonthlyCap: aiStatus.monthlyCap,
      aiMonthlyUsed: getMonthlyUsageCount(),
      majorOrganisers: getJsonConfig<string[]>('major_organisers', []),
      prizeThreshold: Number(getConfig('prize_threshold', '10000')) || 10000,
      demoMode: getConfig('demo_mode', 'false') === 'true',
      lastSyncAt: getConfig('last_sync_at', ''),
      lastGoodSyncAt: getConfig('last_good_sync_at', ''),
      nextSyncAt: getConfig('next_sync_at', ''),
      lastSyncStatus: getConfig('last_sync_status', 'idle'),
      lastSyncSummary: getConfig('last_sync_summary', ''),
      syncDiagnostics: getJsonConfig<SyncSourceDiagnostic[]>('sync_diagnostics', []),
      feedSources: getFeedSourcesInfo(),
    },
    aiSettings: getAdminAiSettings(),
    aiUsage: getAiUsageStats(),
    members,
    hackathons,
  });
});

// ---------- Admin AI Console (Endpoints, Auto Model Fetch, Routing, Limits) ----------
app.get('/api/admin/ai/settings', requireAuth, requireAdmin, (_req: AuthedRequest, res: Response) => {
  res.json({
    settings: getAdminAiSettings(),
    usage: getAiUsageStats(),
  });
});

app.patch('/api/admin/ai/settings', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
  const result = saveAdminAiSettings(req.body || {});
  if (result.error) {
    res.status(400).json({ error: result.error });
    return;
  }

  let fetchResults: unknown[] = [];
  const shouldAutoFetch =
    req.body?.autoFetchNow === true ||
    (getConfig('ai_auto_fetch_models', 'true') !== 'false' && result.changedSlots.length > 0);
  if (shouldAutoFetch) {
    const targets = result.changedSlots.length > 0 ? result.changedSlots : (['primary', 'secondary'] as SlotId[]);
    fetchResults = await Promise.all(targets.map((s) => fetchModelsForSlot(s)));
  }

  logActivity(req.user!.display_name, 'updated AI console settings', req.user!.id);
  res.json({
    ok: true,
    settings: getAdminAiSettings(),
    usage: getAiUsageStats(),
    fetchResults,
  });
});

app.post('/api/admin/ai/fetch-models', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
  const slot = req.body?.slot;
  let results: unknown[] = [];
  if (slot === 'primary' || slot === 'secondary') {
    results = [await fetchModelsForSlot(slot)];
  } else {
    results = await fetchAllModels();
  }
  res.json({
    ok: true,
    results,
    settings: getAdminAiSettings(),
    usage: getAiUsageStats(),
  });
});

app.post('/api/admin/ai/test', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
  const slot: SlotId = req.body?.slot === 'secondary' ? 'secondary' : 'primary';
  const result = await testSlotConnection(slot);
  res.json({
    slot,
    ...result,
    settings: getAdminAiSettings(),
  });
});

app.get('/api/admin/ai/logs', requireAuth, requireAdmin, (_req: AuthedRequest, res: Response) => {
  res.json({ logs: getRecentAiLogs(15) });
});

app.post('/api/admin/ai/clear-cache', requireAuth, requireAdmin, (_req: AuthedRequest, res: Response) => {
  clearModelCaches();
  res.json({ ok: true, settings: getAdminAiSettings() });
});

app.post('/api/admin/moderation/:type/:id', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
  const { type } = req.params;
  const id = Number(req.params.id);
  const action = req.body?.action === 'approve' ? 'approve' : 'remove';

  const tableMap: Record<string, string> = {
    message: 'team_messages',
    task: 'tasks',
    task_comment: 'task_comments',
    note: 'shared_notes',
    idea: 'ideas',
    shoutout: 'shoutouts',
    poll: 'polls',
    tag: 'hackathon_tags',
    checklist: 'checklist_items',
  };
  const table = tableMap[type];
  if (!table) {
    res.status(400).json({ error: 'Unknown content type.' });
    return;
  }

  if (action === 'approve') {
    db.prepare(`UPDATE ${table} SET moderation_status = 'approved', moderation_reason = 'Approved by Admin' WHERE id = ?`).run(id);
    logActivity(req.user!.display_name, `approved a flagged ${type.replace('_', ' ')}`, req.user!.id);
  } else {
    db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
    logActivity(req.user!.display_name, `removed a flagged ${type.replace('_', ' ')}`, req.user!.id);
  }
  res.json({ ok: true, queue: collectModerationQueue() });
});

app.post('/api/admin/hackathons/:id/select', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
  const id = Number(req.params.id);
  const selected = Boolean(req.body?.selected);
  const h = db.prepare('SELECT id, name FROM hackathons WHERE id = ?').get(id) as { id: number; name: string } | undefined;
  if (!h) {
    res.status(404).json({ error: 'Hackathon not found.' });
    return;
  }
  db.prepare(`UPDATE hackathons SET manual_selected = ?, selected_at = CASE WHEN ? = 1 THEN datetime('now') ELSE selected_at END WHERE id = ?`).run(
    selected ? 1 : 0,
    selected ? 1 : 0,
    id
  );
  logActivity(req.user!.display_name, `${selected ? 'selected' : 'deselected'} '${h.name}'`, req.user!.id, id);
  res.json({ ok: true, selected });
});

app.patch('/api/admin/config', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
  if (typeof req.body?.aiModel === 'string') {
    const m = req.body.aiModel.trim();
    if (m === '') {
      setConfig('ai_model', '');
    } else if (/^[a-z0-9.\-/:_]+$/i.test(m) && m.length <= 80) {
      setConfig('ai_model', m);
    }
  }
  if (req.body?.aiMonthlyCap !== undefined) {
    const cap = Math.max(0, Math.min(1000000, Math.round(Number(req.body.aiMonthlyCap) || 0)));
    setConfig('ai_monthly_cap', String(cap));
  }
  if (Array.isArray(req.body?.majorOrganisers)) {
    const cleaned = req.body.majorOrganisers
      .map((s: unknown) => String(s).trim().slice(0, 60))
      .filter(Boolean)
      .slice(0, 50);
    setConfig('major_organisers', JSON.stringify(cleaned));
  }
  if (req.body?.prizeThreshold !== undefined) {
    const t = Math.max(0, Math.min(10000000, Math.round(Number(req.body.prizeThreshold) || 0)));
    setConfig('prize_threshold', String(t));
  }
  logActivity(req.user!.display_name, 'updated workspace settings', req.user!.id);
  res.json({ ok: true });
});

app.post('/api/admin/sync', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
  const result = await runHackathonSync();
  logActivity(
    req.user!.display_name,
    result.fetchedCount > 0
      ? `ran live sync (${result.fetchedCount} events from ${result.sources.join(', ')})`
      : 'ran live sync (no new events returned)',
    req.user!.id
  );
  res.json(result);
});

app.post('/api/admin/demo', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
  const enable = Boolean(req.body?.enabled);
  if (enable) {
    loadDemoData(req.user!.id, req.user!.display_name);
  } else {
    unloadDemoData(req.user!.id, req.user!.display_name);
  }
  res.json({ ok: true, demoMode: enable });
});

app.post('/api/admin/users/:id/reset-password', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
  const userId = Number(req.params.id);
  const newPassword = String(req.body?.newPassword || '');
  if (newPassword.length < 6 || newPassword.length > 128) {
    res.status(400).json({ error: 'New password must be at least 6 characters.' });
    return;
  }
  const target = db.prepare('SELECT id, display_name FROM users WHERE id = ?').get(userId) as
    | { id: number; display_name: string }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'Member not found.' });
    return;
  }
  const hash = bcrypt.hashSync(newPassword, 10);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, userId);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  logActivity(req.user!.display_name, `reset password for ${target.display_name}`, req.user!.id);
  res.json({ ok: true });
});

// Unknown API routes -> 404 JSON
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API route not found.' });
});

// ---------- Frontend Serving (Vite in dev, dist in prod) ----------
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production' || fs.existsSync(path.resolve(process.cwd(), 'dist/index.html'));
  const useViteDev = process.env.NODE_ENV !== 'production';

  if (useViteDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HackCrew listening on http://localhost:${PORT}`);
    startSyncScheduler();
    maybeAutoFetchModelsOnStartup();
  });
}

startServer().catch((err) => {
  console.error('Failed to start HackCrew server:', err);
  process.exit(1);
});
