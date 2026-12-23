import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const dataDir = path.resolve(process.env.DATA_DIR?.trim() || path.join(process.cwd(), 'data'));
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'hackcrew.db');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

function loadMasterKey(): Buffer {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  const secretFile = path.join(dataDir, '.secret');
  try {
    if (fs.existsSync(secretFile)) {
      const stored = fs.readFileSync(secretFile, 'utf8').trim();
      if (stored.length >= 32) {
        return crypto.createHash('sha256').update(stored).digest();
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return crypto.createHash('sha256').update(generated).digest();
  } catch {
    return crypto.createHash('sha256').update('hackcrew-ephemeral-' + process.pid).digest();
  }
}

const MASTER_KEY = loadMasterKey();

export function encryptSecret(plain: string): string {
  const trimmed = plain.trim();
  if (!trimmed) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', MASTER_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(encoded: string): string {
  if (!encoded || !encoded.startsWith('v1:')) return '';
  try {
    const parts = encoded.split(':');
    if (parts.length !== 4) return '';
    const iv = Buffer.from(parts[1], 'hex');
    const tag = Buffer.from(parts[2], 'hex');
    const data = Buffer.from(parts[3], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', MASTER_KEY, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      display_name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      skills TEXT NOT NULL DEFAULT '[]',
      availability TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'free' CHECK (status IN ('free', 'busy', 'offline')),
      is_admin INTEGER NOT NULL DEFAULT 0,
      is_stuck INTEGER NOT NULL DEFAULT 0,
      stuck_task_title TEXT NOT NULL DEFAULT '',
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS hackathons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      canonical_url TEXT NOT NULL UNIQUE,
      official_url TEXT NOT NULL,
      name TEXT NOT NULL,
      organiser TEXT NOT NULL,
      start_date TEXT,
      submission_deadline TEXT,
      format TEXT NOT NULL DEFAULT 'online' CHECK (format IN ('online', 'in-person')),
      location TEXT NOT NULL DEFAULT 'Online',
      prize_text TEXT NOT NULL DEFAULT '',
      prize_amount REAL,
      participant_count INTEGER,
      categories TEXT NOT NULL DEFAULT '[]',
      summary TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL,
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      missed_syncs INTEGER NOT NULL DEFAULT 0,
      is_closed INTEGER NOT NULL DEFAULT 0,
      closed_at TEXT,
      manual_selected INTEGER NOT NULL DEFAULT 0,
      selected_at TEXT,
      is_major_override INTEGER,
      is_demo INTEGER NOT NULL DEFAULT 0,
      jitsi_room TEXT,
      jitsi_started_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      jitsi_started_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS hackathon_votes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hackathon_id INTEGER NOT NULL REFERENCES hackathons(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(hackathon_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS hackathon_tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hackathon_id INTEGER NOT NULL REFERENCES hackathons(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tag TEXT NOT NULL,
      moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('approved', 'flagged', 'pending', 'removed')),
      moderation_reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS team_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hackathon_id INTEGER REFERENCES hackathons(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      content TEXT NOT NULL,
      is_stuck INTEGER NOT NULL DEFAULT 0,
      stuck_task_title TEXT NOT NULL DEFAULT '',
      reactions TEXT NOT NULL DEFAULT '{}',
      moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('approved', 'flagged', 'pending', 'removed')),
      moderation_reason TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS shared_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hackathon_id INTEGER REFERENCES hackathons(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      link_url TEXT NOT NULL DEFAULT '',
      pinned INTEGER NOT NULL DEFAULT 0,
      moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('approved', 'flagged', 'pending', 'removed')),
      moderation_reason TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS polls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hackathon_id INTEGER REFERENCES hackathons(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      question TEXT NOT NULL,
      option_a TEXT NOT NULL,
      option_b TEXT NOT NULL,
      ends_at TEXT,
      is_closed INTEGER NOT NULL DEFAULT 0,
      moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('approved', 'flagged', 'pending', 'removed')),
      moderation_reason TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS poll_votes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      poll_id INTEGER NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      choice TEXT NOT NULL CHECK (choice IN ('a', 'b')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(poll_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS shoutouts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hackathon_id INTEGER REFERENCES hackathons(id) ON DELETE CASCADE,
      from_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      message TEXT NOT NULL,
      moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('approved', 'flagged', 'pending', 'removed')),
      moderation_reason TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ideas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hackathon_id INTEGER REFERENCES hackathons(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT 'amber',
      moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('approved', 'flagged', 'pending', 'removed')),
      moderation_reason TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS idea_votes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      idea_id INTEGER NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(idea_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS checklist_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hackathon_id INTEGER REFERENCES hackathons(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      label TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Submission',
      checked INTEGER NOT NULL DEFAULT 0,
      checked_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      moderation_status TEXT NOT NULL DEFAULT 'approved' CHECK (moderation_status IN ('approved', 'flagged', 'pending', 'removed')),
      moderation_reason TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hackathon_id INTEGER REFERENCES hackathons(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done')),
      assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      due_date TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('approved', 'flagged', 'pending', 'removed')),
      moderation_reason TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS task_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      content TEXT NOT NULL,
      moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('approved', 'flagged', 'pending', 'removed')),
      moderation_reason TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hackathon_id INTEGER NOT NULL UNIQUE REFERENCES hackathons(id) ON DELETE CASCADE,
      repo_url TEXT NOT NULL DEFAULT '',
      demo_url TEXT NOT NULL DEFAULT '',
      deck_url TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS timers (
      name TEXT PRIMARY KEY,
      duration_seconds INTEGER NOT NULL,
      remaining_seconds INTEGER NOT NULL,
      is_running INTEGER NOT NULL DEFAULT 0,
      ends_at TEXT,
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS team_names (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hackathon_id INTEGER REFERENCES hackathons(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      accepted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS activity_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      actor_name TEXT NOT NULL,
      hackathon_id INTEGER REFERENCES hackathons(id) ON DELETE SET NULL,
      message TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      link_tab TEXT NOT NULL DEFAULT 'board',
      ref_key TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, ref_key)
    );

    CREATE TABLE IF NOT EXISTS ai_chat_threads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT 'New chat',
      mode TEXT NOT NULL DEFAULT 'general',
      hackathon_id INTEGER REFERENCES hackathons(id) ON DELETE SET NULL,
      preferred_model TEXT NOT NULL DEFAULT '',
      pinned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      thread_id INTEGER REFERENCES ai_chat_threads(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      model_used TEXT NOT NULL DEFAULT '',
      slot_used TEXT NOT NULL DEFAULT '',
      latency_ms INTEGER,
      tokens_used INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_usage_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      kind TEXT NOT NULL CHECK (kind IN ('chat', 'moderation')),
      slot_id TEXT NOT NULL DEFAULT '',
      model_used TEXT NOT NULL DEFAULT '',
      tokens_used INTEGER NOT NULL DEFAULT 0,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ok',
      month_key TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_ai_threads_user ON ai_chat_threads(user_id, pinned, updated_at);
    CREATE INDEX IF NOT EXISTS idx_ai_usage_user_time ON ai_usage_log(user_id, kind, created_at);
    CREATE INDEX IF NOT EXISTS idx_ai_usage_month ON ai_usage_log(month_key);
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at);
  `);

  // Safe additive migration for existing DBs
  const hackCols = db.prepare(`PRAGMA table_info(hackathons)`).all() as Array<{ name: string }>;
  if (!hackCols.some((c) => c.name === 'participant_count')) {
    db.exec('ALTER TABLE hackathons ADD COLUMN participant_count INTEGER');
  }

  const chatCols = db.prepare(`PRAGMA table_info(ai_chat_messages)`).all() as Array<{ name: string }>;
  if (!chatCols.some((c) => c.name === 'thread_id')) {
    db.exec('ALTER TABLE ai_chat_messages ADD COLUMN thread_id INTEGER REFERENCES ai_chat_threads(id) ON DELETE CASCADE');
  }
  if (!chatCols.some((c) => c.name === 'model_used')) {
    db.exec("ALTER TABLE ai_chat_messages ADD COLUMN model_used TEXT NOT NULL DEFAULT ''");
  }
  if (!chatCols.some((c) => c.name === 'slot_used')) {
    db.exec("ALTER TABLE ai_chat_messages ADD COLUMN slot_used TEXT NOT NULL DEFAULT ''");
  }
  if (!chatCols.some((c) => c.name === 'latency_ms')) {
    db.exec('ALTER TABLE ai_chat_messages ADD COLUMN latency_ms INTEGER');
  }
  if (!chatCols.some((c) => c.name === 'tokens_used')) {
    db.exec('ALTER TABLE ai_chat_messages ADD COLUMN tokens_used INTEGER');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_ai_messages_thread ON ai_chat_messages(thread_id, id)');

  const usageCols = db.prepare(`PRAGMA table_info(ai_usage_log)`).all() as Array<{ name: string }>;
  if (!usageCols.some((c) => c.name === 'slot_id')) {
    db.exec("ALTER TABLE ai_usage_log ADD COLUMN slot_id TEXT NOT NULL DEFAULT ''");
  }
  if (!usageCols.some((c) => c.name === 'model_used')) {
    db.exec("ALTER TABLE ai_usage_log ADD COLUMN model_used TEXT NOT NULL DEFAULT ''");
  }
  if (!usageCols.some((c) => c.name === 'tokens_used')) {
    db.exec('ALTER TABLE ai_usage_log ADD COLUMN tokens_used INTEGER NOT NULL DEFAULT 0');
  }
  if (!usageCols.some((c) => c.name === 'latency_ms')) {
    db.exec('ALTER TABLE ai_usage_log ADD COLUMN latency_ms INTEGER NOT NULL DEFAULT 0');
  }
  if (!usageCols.some((c) => c.name === 'status')) {
    db.exec("ALTER TABLE ai_usage_log ADD COLUMN status TEXT NOT NULL DEFAULT 'ok'");
  }

  // Migrate any legacy orphan chat messages into a default thread per user
  const orphanUsers = db
    .prepare('SELECT DISTINCT user_id FROM ai_chat_messages WHERE thread_id IS NULL')
    .all() as Array<{ user_id: number }>;
  for (const row of orphanUsers) {
    const info = db
      .prepare("INSERT INTO ai_chat_threads (user_id, title, mode) VALUES (?, 'Previous chat', 'general')")
      .run(row.user_id);
    db.prepare('UPDATE ai_chat_messages SET thread_id = ? WHERE user_id = ? AND thread_id IS NULL').run(
      Number(info.lastInsertRowid),
      row.user_id
    );
  }

  // Seed default configuration values (idempotent, never loads demo data!)
  const defaults: Record<string, string> = {
    ai_model: '',
    ai_monthly_cap: '2000',
    ai_hourly_limit: '30',
    ai_routing_strategy: 'failover',
    ai_default_chat_model: '',
    ai_moderation_model: '',
    ai_moderation_enabled: 'true',
    ai_allow_user_model_select: 'true',
    ai_auto_fetch_models: 'true',
    ai_temperature: '0.5',
    ai_max_tokens: '1500',
    ai_timeout_seconds: '25',
    ai_system_prompt:
      'You are CrewPilot, the HackCrew workspace assistant helping a 6-person hackathon team brainstorm ideas, compare tech stacks, scope realistic MVPs, review code snippets, and rehearse pitches. Be clear, practical, structured, and concise. Use Markdown formatting when helpful.',
    ai_moderation_guidelines: '',
    ai_primary_enabled: 'true',
    ai_primary_label: 'Primary endpoint',
    ai_primary_base_url: '',
    ai_primary_api_key_enc: '',
    ai_primary_model: '',
    ai_primary_models_cache: '[]',
    ai_primary_models_fetched_at: '',
    ai_primary_models_error: '',
    ai_secondary_enabled: 'true',
    ai_secondary_label: 'Secondary endpoint',
    ai_secondary_base_url: '',
    ai_secondary_api_key_enc: '',
    ai_secondary_model: '',
    ai_secondary_models_cache: '[]',
    ai_secondary_models_fetched_at: '',
    ai_secondary_models_error: '',
    major_organisers: JSON.stringify(['Major League Hacking', 'MLH', 'Google', 'Microsoft', 'AWS', 'ETHGlobal', 'Devpost']),
    prize_threshold: '10000',
    demo_mode: 'false',
    last_sync_at: '',
    last_good_sync_at: '',
    next_sync_at: '',
    last_sync_sources: '[]',
    last_sync_status: 'idle',
    last_sync_summary: 'Waiting for initial live sync.',
    sync_diagnostics: '[]',
    selected_team_name: '',
  };

  const insertCfg = db.prepare('INSERT OR IGNORE INTO config (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(defaults)) {
    insertCfg.run(k, v);
  }

  // Upgrade legacy generic prompt to CrewPilot if untouched
  db.prepare(
    `UPDATE config SET value = REPLACE(value, 'the HackCrew workspace assistant', 'CrewPilot, the HackCrew workspace assistant')
     WHERE key = 'ai_system_prompt' AND value LIKE '%the HackCrew workspace assistant%'`
  ).run();

  const insertTimer = db.prepare(
    'INSERT OR IGNORE INTO timers (name, duration_seconds, remaining_seconds, is_running, ends_at) VALUES (?, ?, ?, 0, NULL)'
  );
  insertTimer.run('focus', 25 * 60, 25 * 60);
  insertTimer.run('pitch', 3 * 60, 3 * 60);
}

export function getConfig(key: string, fallback = ''): string {
  const row = db.prepare('SELECT value FROM config WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

export function setConfig(key: string, value: string): void {
  db.prepare('INSERT INTO config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    value
  );
}

export function getJsonConfig<T>(key: string, fallback: T): T {
  try {
    const raw = getConfig(key, '');
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function logActivity(actorName: string, message: string, userId?: number | null, hackathonId?: number | null, isDemo = 0): void {
  db.prepare(
    'INSERT INTO activity_log (user_id, actor_name, hackathon_id, message, is_demo) VALUES (?, ?, ?, ?, ?)'
  ).run(userId ?? null, actorName, hackathonId ?? null, message, isDemo);
}

export function pushNotification(
  userId: number,
  kind: string,
  title: string,
  body: string,
  linkTab: string,
  refKey?: string
): void {
  if (refKey) {
    db.prepare(
      'INSERT OR IGNORE INTO notifications (user_id, kind, title, body, link_tab, ref_key) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(userId, kind, title, body, linkTab, refKey);
  } else {
    db.prepare(
      'INSERT INTO notifications (user_id, kind, title, body, link_tab, ref_key) VALUES (?, ?, ?, ?, ?, NULL)'
    ).run(userId, kind, title, body, linkTab);
  }
}

export function isMajorHackathon(organiser: string, prizeAmount: number | null, isMajorOverride: number | null): boolean {
  if (isMajorOverride === 1) return true;
  if (isMajorOverride === 0) return false;
  const threshold = Number(getConfig('prize_threshold', '10000')) || 10000;
  if (prizeAmount !== null && prizeAmount >= threshold) return true;
  const list = getJsonConfig<string[]>('major_organisers', ['Major League Hacking', 'MLH']);
  const orgLower = organiser.toLowerCase();
  return list.some((entry) => entry.trim() && orgLower.includes(entry.trim().toLowerCase()));
}
