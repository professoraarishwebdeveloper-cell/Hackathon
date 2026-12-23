import { dbGet, dbTransaction } from './db.js';

/**
 * Explicitly opt-in Demo Mode dataset.
 * NEVER loaded automatically on startup or sync failure.
 * Triggered strictly by an Admin pressing "Load Demo Data".
 */
export async function loadDemoData(actorId: number, actorName: string): Promise<void> {
  const existing = await dbGet<{ cnt: number }>('SELECT COUNT(*) as cnt FROM hackathons WHERE is_demo = 1');
  if ((existing?.cnt ?? 0) > 0) {
    await dbTransaction(async (tx) => {
      await tx.run(
        "INSERT INTO config (key, value) VALUES ('demo_mode', 'true') ON CONFLICT(key) DO UPDATE SET value = 'true'"
      );
    });
    return;
  }

  const now = Date.now();
  const hours = (h: number) => new Date(now + h * 3600 * 1000).toISOString();
  const days = (d: number) => new Date(now + d * 24 * 3600 * 1000).toISOString();

  await dbTransaction(async (tx) => {
    const insertHackSql = `
      INSERT INTO hackathons (
        canonical_url, official_url, name, organiser, start_date, submission_deadline,
        format, location, prize_text, prize_amount, categories, summary, source,
        last_seen_at, missed_syncs, is_closed, manual_selected, selected_at, is_demo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), 0, ?, ?, ?, 1)
    `;

    const h1 = (
      await tx.run(insertHackSql, [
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
        new Date().toISOString(),
      ])
    ).lastInsertRowid;

    const h2 = (
      await tx.run(insertHackSql, [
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
        null,
      ])
    ).lastInsertRowid;

    await tx.run(insertHackSql, [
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
      null,
    ]);

    await tx.run(insertHackSql, [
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
      null,
    ]);

    await tx.run(insertHackSql, [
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
      null,
    ]);

    await tx.run('INSERT OR IGNORE INTO hackathon_votes (hackathon_id, user_id) VALUES (?, ?)', [h1, actorId]);
    await tx.run('INSERT OR IGNORE INTO hackathon_votes (hackathon_id, user_id) VALUES (?, ?)', [h2, actorId]);

    await tx.run(
      `INSERT INTO team_messages (hackathon_id, user_id, content, reactions, moderation_status, moderation_reason, is_demo)
       VALUES (?, ?, ?, ?, 'approved', 'Demo content', 1)`,
      [h1, actorId, 'Kicked off demo mode! Drop your favorite problem statements in the Ideas Wall.', JSON.stringify({ '🚀': [actorId] })]
    );

    await tx.run(
      `INSERT INTO shared_notes (hackathon_id, user_id, title, content, link_url, pinned, moderation_status, moderation_reason, is_demo)
       VALUES (?, ?, ?, ?, ?, 1, 'approved', 'Demo content', 1)`,
      [h1, actorId, 'Judging Rubric Summary', 'Focus 40% on working live demo, 30% on technical execution, 30% on clarity & originality.', 'https://devpost.com/hackathons']
    );

    await tx.run(
      `INSERT INTO polls (hackathon_id, user_id, question, option_a, option_b, ends_at, is_closed, moderation_status, moderation_reason, is_demo)
       VALUES (?, ?, ?, ?, ?, ?, 0, 'approved', 'Demo content', 1)`,
      [h1, actorId, 'Which frontend chart library for the demo?', 'Recharts', 'Custom SVG', hours(20)]
    );

    await tx.run(
      `INSERT INTO shoutouts (hackathon_id, from_user_id, to_user_id, message, moderation_status, moderation_reason, is_demo)
       VALUES (?, ?, ?, ?, 'approved', 'Demo content', 1)`,
      [h1, actorId, actorId, 'Demo shout-out: crisp wireframes kept the whole sprint moving smoothly.']
    );

    const i1 = (
      await tx.run(
        `INSERT INTO ideas (hackathon_id, user_id, title, body, color, moderation_status, moderation_reason, is_demo)
         VALUES (?, ?, ?, ?, ?, 'approved', 'Demo content', 1)`,
        [h1, actorId, 'Live Lecture Study Companion', 'Turns messy whiteboard photos into interactive quiz cards in under 5 seconds.', 'amber']
      )
    ).lastInsertRowid;

    await tx.run(
      `INSERT INTO ideas (hackathon_id, user_id, title, body, color, moderation_status, moderation_reason, is_demo)
       VALUES (?, ?, ?, ?, ?, 'approved', 'Demo content', 1)`,
      [h1, actorId, 'Transit Delay Rerouter', 'Predicts bus bunching and suggests walking transfers during rush hour.', 'mint']
    );
    await tx.run('INSERT OR IGNORE INTO idea_votes (idea_id, user_id) VALUES (?, ?)', [i1, actorId]);

    const insertCheckSql = `
      INSERT INTO checklist_items (hackathon_id, user_id, label, category, checked, moderation_status, is_demo)
      VALUES (?, ?, ?, ?, ?, 'approved', 1)
    `;
    await tx.run(insertCheckSql, [h1, actorId, 'Public GitHub repo with clear README', 'Submission', 0]);
    await tx.run(insertCheckSql, [h1, actorId, '2-minute recorded demo video', 'Submission', 0]);
    await tx.run(insertCheckSql, [h1, actorId, 'Live deployed link tested on mobile', 'Judging Criteria', 0]);
    await tx.run(insertCheckSql, [h1, actorId, 'Problem statement & impact slide', 'Judging Criteria', 1]);

    const insertTaskSql = `
      INSERT INTO tasks (hackathon_id, title, description, status, assignee_id, created_by, due_date, sort_order, moderation_status, moderation_reason, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'approved', 'Demo content', 1)
    `;
    await tx.run(insertTaskSql, [h1, 'Finalize API contract', 'Align JSON payloads between frontend and backend routes.', 'done', actorId, actorId, hours(12), 0]);
    await tx.run(insertTaskSql, [h1, 'Polish landing screen & demo script', 'Tighten the 3-minute pitch flow and rehearse transitions.', 'in_progress', actorId, actorId, hours(20), 0]);
    await tx.run(insertTaskSql, [h1, 'Record backup demo video', 'Capture a clean 1080p walkthrough just in case live Wi-Fi flakes.', 'todo', actorId, actorId, hours(-3), 0]);

    await tx.run(
      "INSERT INTO config (key, value) VALUES ('demo_mode', 'true') ON CONFLICT(key) DO UPDATE SET value = 'true'"
    );
    await tx.run(
      'INSERT INTO activity_log (user_id, actor_name, hackathon_id, message, is_demo) VALUES (?, ?, ?, ?, 1)',
      [actorId, actorName, h1, 'loaded opt-in Demo Mode sample data']
    );
  });
}

export async function unloadDemoData(actorId: number, actorName: string): Promise<void> {
  await dbTransaction(async (tx) => {
    await tx.run('DELETE FROM team_messages WHERE is_demo = 1');
    await tx.run('DELETE FROM shared_notes WHERE is_demo = 1');
    await tx.run('DELETE FROM polls WHERE is_demo = 1');
    await tx.run('DELETE FROM shoutouts WHERE is_demo = 1');
    await tx.run('DELETE FROM ideas WHERE is_demo = 1');
    await tx.run('DELETE FROM checklist_items WHERE is_demo = 1');
    await tx.run('DELETE FROM tasks WHERE is_demo = 1');
    await tx.run('DELETE FROM activity_log WHERE is_demo = 1');
    await tx.run('DELETE FROM hackathons WHERE is_demo = 1');
    await tx.run(
      "INSERT INTO config (key, value) VALUES ('demo_mode', 'false') ON CONFLICT(key) DO UPDATE SET value = 'false'"
    );
    await tx.run(
      'INSERT INTO activity_log (user_id, actor_name, hackathon_id, message, is_demo) VALUES (?, ?, NULL, ?, 0)',
      [actorId, actorName, 'turned off Demo Mode and removed sample records']
    );
  });
}
