import { db, logActivity, setConfig } from './db.ts';

/**
 * Explicitly opt-in Demo Mode dataset.
 * NEVER loaded automatically on startup or sync failure.
 * Triggered strictly by an Admin pressing "Load Demo Data".
 */
export function loadDemoData(actorId: number, actorName: string): void {
  const existing = db.prepare('SELECT COUNT(*) as cnt FROM hackathons WHERE is_demo = 1').get() as { cnt: number };
  if (existing.cnt > 0) {
    setConfig('demo_mode', 'true');
    return;
  }

  const now = Date.now();
  const hours = (h: number) => new Date(now + h * 3600 * 1000).toISOString();
  const days = (d: number) => new Date(now + d * 24 * 3600 * 1000).toISOString();

  const tx = db.transaction(() => {
    const insertHack = db.prepare(`
      INSERT INTO hackathons (
        canonical_url, official_url, name, organiser, start_date, submission_deadline,
        format, location, prize_text, prize_amount, categories, summary, source,
        last_seen_at, missed_syncs, is_closed, manual_selected, selected_at, is_demo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), 0, ?, ?, ?, 1)
    `);

    const h1 = insertHack.run(
      'https://demo.hackcrew.local/events/aurora-ai-sprint',
      'https://devpost.com/hackathons',
      'Aurora AI Build Sprint (Demo)',
      'Major League Hacking',
      hours(-6),
      hours(34),
      'online',
      'Online',
      '$25,000 in prizes',
      25000,
      JSON.stringify(['AI', 'Web', 'Open Ended']),
      'Sample flagship sprint focused on practical AI copilots, browser apps, and rapid shipped demos.',
      'Demo Dataset',
      0,
      1,
      new Date().toISOString()
    ).lastInsertRowid as number;

    const h2 = insertHack.run(
      'https://demo.hackcrew.local/events/coastal-climate-hack',
      'https://mlh.io/seasons',
      'Coastal Climate Hack (Demo)',
      'MLH Partner Network',
      days(4),
      days(11),
      'in-person',
      'San Francisco, CA',
      '$15,000 cash + hardware kits',
      15000,
      JSON.stringify(['Climate', 'Hardware', 'Data']),
      'Weekend buildathon tackling urban heat maps, smart grid tools, and ocean sensor dashboards.',
      'Demo Dataset',
      0,
      0,
      null
    ).lastInsertRowid as number;

    insertHack.run(
      'https://demo.hackcrew.local/events/pixel-jam-2026',
      'https://devpost.com/hackathons',
      'Indie Web & Pixel Jam (Demo)',
      'Studio Collective',
      days(10),
      days(18),
      'online',
      'Online',
      '$4,500 pool',
      4500,
      JSON.stringify(['Web', 'Design', 'Gaming']),
      'Design-forward online jam celebrating playful canvas toys, creative coding, and accessible UI.',
      'Demo Dataset',
      0,
      0,
      null
    );

    insertHack.run(
      'https://demo.hackcrew.local/events/health-signals-weekend',
      'https://devpost.com/hackathons',
      'Open Health Signals (Demo)',
      'Civic Health Lab',
      days(14),
      days(26),
      'online',
      'Online',
      '$12,000 grants',
      12000,
      JSON.stringify(['Health', 'AI', 'Mobile']),
      'Build privacy-first tools that make personal health logs easier to read and share.',
      'Demo Dataset',
      0,
      0,
      null
    );

    insertHack.run(
      'https://demo.hackcrew.local/events/autumn-campus-hack',
      'https://mlh.io/seasons',
      'Autumn Campus Hack (Demo)',
      'Major League Hacking',
      days(-22),
      days(-18),
      'in-person',
      'Austin, TX',
      '$8,000 in swag & prizes',
      8000,
      JSON.stringify(['Education', 'Web']),
      'Closed sample event showing how the read-only Archive view renders past competitions.',
      'Demo Dataset',
      1,
      0,
      null
    );

    // Seed sample votes for the acting admin
    db.prepare('INSERT OR IGNORE INTO hackathon_votes (hackathon_id, user_id) VALUES (?, ?)').run(h1, actorId);
    db.prepare('INSERT OR IGNORE INTO hackathon_votes (hackathon_id, user_id) VALUES (?, ?)').run(h2, actorId);

    // Sample team messages
    const insertMsg = db.prepare(`
      INSERT INTO team_messages (hackathon_id, user_id, content, reactions, moderation_status, moderation_reason, is_demo)
      VALUES (?, ?, ?, ?, 'approved', 'Demo content', 1)
    `);
    insertMsg.run(h1, actorId, 'Kicked off demo mode! Drop your favorite problem statements in the Ideas Wall.', JSON.stringify({ '🚀': [actorId] }));

    // Sample shared note
    db.prepare(`
      INSERT INTO shared_notes (hackathon_id, user_id, title, content, link_url, pinned, moderation_status, moderation_reason, is_demo)
      VALUES (?, ?, ?, ?, ?, 1, 'approved', 'Demo content', 1)
    `).run(h1, actorId, 'Judging Rubric Summary', 'Focus 40% on working live demo, 30% on technical execution, 30% on clarity & originality.', 'https://devpost.com/hackathons');

    // Sample quick poll
    db.prepare(`
      INSERT INTO polls (hackathon_id, user_id, question, option_a, option_b, ends_at, is_closed, moderation_status, moderation_reason, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, 0, 'approved', 'Demo content', 1)
    `).run(h1, actorId, 'Which frontend chart library for the demo?', 'Recharts', 'Custom SVG', hours(20));

    // Sample shout-out
    db.prepare(`
      INSERT INTO shoutouts (hackathon_id, from_user_id, to_user_id, message, moderation_status, moderation_reason, is_demo)
      VALUES (?, ?, ?, ?, 'approved', 'Demo content', 1)
    `).run(h1, actorId, actorId, 'Demo shout-out: crisp wireframes kept the whole sprint moving smoothly.');

    // Sample ideas
    const insertIdea = db.prepare(`
      INSERT INTO ideas (hackathon_id, user_id, title, body, color, moderation_status, moderation_reason, is_demo)
      VALUES (?, ?, ?, ?, ?, 'approved', 'Demo content', 1)
    `);
    const i1 = insertIdea.run(h1, actorId, 'Live Lecture Study Companion', 'Turns messy whiteboard photos into interactive quiz cards in under 5 seconds.', 'amber').lastInsertRowid as number;
    insertIdea.run(h1, actorId, 'Transit Delay Rerouter', 'Predicts bus bunching and suggests walking transfers during rush hour.', 'mint');
    db.prepare('INSERT OR IGNORE INTO idea_votes (idea_id, user_id) VALUES (?, ?)').run(i1, actorId);

    // Sample checklist
    const insertCheck = db.prepare(`
      INSERT INTO checklist_items (hackathon_id, user_id, label, category, checked, moderation_status, is_demo)
      VALUES (?, ?, ?, ?, ?, 'approved', 1)
    `);
    insertCheck.run(h1, actorId, 'Public GitHub repo with clear README', 'Submission', 0);
    insertCheck.run(h1, actorId, '2-minute recorded demo video', 'Submission', 0);
    insertCheck.run(h1, actorId, 'Live deployed link tested on mobile', 'Judging Criteria', 0);
    insertCheck.run(h1, actorId, 'Problem statement & impact slide', 'Judging Criteria', 1);

    // Sample Kanban tasks
    const insertTask = db.prepare(`
      INSERT INTO tasks (hackathon_id, title, description, status, assignee_id, created_by, due_date, sort_order, moderation_status, moderation_reason, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'approved', 'Demo content', 1)
    `);
    insertTask.run(h1, 'Finalize API contract', 'Align JSON payloads between frontend and backend routes.', 'done', actorId, actorId, hours(12), 0);
    insertTask.run(h1, 'Polish landing screen & demo script', 'Tighten the 3-minute pitch flow and rehearse transitions.', 'in_progress', actorId, actorId, hours(20), 0);
    insertTask.run(h1, 'Record backup demo video', 'Capture a clean 1080p walkthrough just in case live Wi-Fi flakes.', 'todo', actorId, actorId, hours(-3), 0);

    setConfig('demo_mode', 'true');
    logActivity(actorName, 'loaded opt-in Demo Mode sample data', actorId, h1, 1);
  });

  tx();
}

export function unloadDemoData(actorId: number, actorName: string): void {
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM team_messages WHERE is_demo = 1').run();
    db.prepare('DELETE FROM shared_notes WHERE is_demo = 1').run();
    db.prepare('DELETE FROM polls WHERE is_demo = 1').run();
    db.prepare('DELETE FROM shoutouts WHERE is_demo = 1').run();
    db.prepare('DELETE FROM ideas WHERE is_demo = 1').run();
    db.prepare('DELETE FROM checklist_items WHERE is_demo = 1').run();
    db.prepare('DELETE FROM tasks WHERE is_demo = 1').run();
    db.prepare('DELETE FROM activity_log WHERE is_demo = 1').run();
    db.prepare('DELETE FROM hackathons WHERE is_demo = 1').run();
    setConfig('demo_mode', 'false');
    logActivity(actorName, 'turned off Demo Mode and removed sample records', actorId, null, 0);
  });
  tx();
}
