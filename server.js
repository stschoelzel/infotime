const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const Database = require('better-sqlite3');

const os = require('node:os');
const { exec } = require('node:child_process');

const app = express();
const port = Number(process.env.PORT || 3000);
// 0.0.0.0 so other PCs in the LAN can open the read-only /ansicht; everything else stays local-only (see guard below).
const host = process.env.HOST || '0.0.0.0';
const dataDirectory = path.join(__dirname, 'data');
const exportDirectory = process.env.EXPORT_DIR || path.join(__dirname, 'exporte');
fs.mkdirSync(dataDirectory, { recursive: true });
fs.mkdirSync(exportDirectory, { recursive: true });

const db = new Database(process.env.DB_PATH || path.join(dataDirectory, 'spielzeiten.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_name TEXT NOT NULL,
    age INTEGER NOT NULL,
    gender TEXT NOT NULL CHECK (gender IN ('m', 'w', 'd')),
    game TEXT NOT NULL,
    station TEXT,
    status TEXT NOT NULL CHECK (status IN ('active', 'pause', 'waiting', 'completed')),
    date TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    timer_started_at INTEGER,
    remaining_seconds INTEGER NOT NULL DEFAULT 3600,
    pause_started_at INTEGER,
    pause_remaining_seconds INTEGER NOT NULL DEFAULT 1800,
    played_seconds INTEGER NOT NULL DEFAULT 0,
    anonymized INTEGER NOT NULL DEFAULT 0,
    age_group TEXT NOT NULL DEFAULT 'Ü12',
    over_16 INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS sessions_date_status ON sessions(date, status);
  CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    grid_column INTEGER NOT NULL DEFAULT 1,
    grid_row INTEGER NOT NULL DEFAULT 1,
    column_span INTEGER NOT NULL DEFAULT 1,
    row_span INTEGER NOT NULL DEFAULT 1,
    shape TEXT NOT NULL DEFAULT 'normal'
  );
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS played_games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    game TEXT NOT NULL,
    played_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS played_games_unique ON played_games(session_id, date, game);
`);

const defaultRooms = [
  { id: 'playstation', name: 'PlayStation', grid_column: 1, grid_row: 1, column_span: 1, row_span: 2, shape: 'normal' },
  { id: 'pc-1', name: 'PC 1', grid_column: 2, grid_row: 1, column_span: 1, row_span: 1, shape: 'normal' },
  { id: 'pc-2', name: 'PC 2', grid_column: 2, grid_row: 2, column_span: 1, row_span: 1, shape: 'normal' },
  { id: 'pc-3', name: 'PC 3', grid_column: 2, grid_row: 3, column_span: 1, row_span: 1, shape: 'normal' },
  { id: 'vr', name: 'VR-Station', grid_column: 3, grid_row: 2, column_span: 1, row_span: 1, shape: 'normal' },
  { id: 'pc-4', name: 'PC 4', grid_column: 2, grid_row: 4, column_span: 1, row_span: 1, shape: 'normal' },
  { id: 'pc-5', name: 'PC 5', grid_column: 2, grid_row: 5, column_span: 1, row_span: 1, shape: 'normal' },
  { id: 'nintendo', name: 'Nintendo', grid_column: 1, grid_row: 4, column_span: 1, row_span: 2, shape: 'normal' },
  { id: 'projekt-pc', name: 'Projekt-PC', grid_column: 4, grid_row: 4, column_span: 1, row_span: 2, shape: 'normal' },
  { id: 'pc-6', name: 'PC 6', grid_column: 5, grid_row: 1, column_span: 1, row_span: 2, shape: 'normal' },
  { id: 'pc-7', name: 'PC 7', grid_column: 5, grid_row: 3, column_span: 1, row_span: 2, shape: 'normal' }
];

const existingColumns = new Set(db.prepare('PRAGMA table_info(sessions)').all().map((column) => column.name));
if (!existingColumns.has('age_group')) {
  db.exec("ALTER TABLE sessions ADD COLUMN age_group TEXT NOT NULL DEFAULT 'Ü12'");
  db.exec("UPDATE sessions SET age_group = CASE WHEN age < 12 THEN 'U12' ELSE 'Ü12' END");
}
if (!existingColumns.has('over_16')) {
  db.exec('ALTER TABLE sessions ADD COLUMN over_16 INTEGER NOT NULL DEFAULT 0');
  db.exec("UPDATE sessions SET over_16 = CASE WHEN age >= 16 AND age_group = 'Ü12' THEN 1 ELSE 0 END");
}
const seedRooms = db.prepare(`INSERT OR IGNORE INTO rooms (id, name, grid_column, grid_row, column_span, row_span, shape) VALUES (?, ?, ?, ?, ?, ?, ?)`);
for (const room of defaultRooms) seedRooms.run(room.id, room.name, room.grid_column, room.grid_row, room.column_span, room.row_span, room.shape);
db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('default_games', '[]')").run();
db.prepare(`INSERT OR IGNORE INTO played_games (session_id, date, game, played_at)
  SELECT id, date, game, created_at FROM sessions WHERE game != ''`).run();

function getRooms() {
  return db.prepare('SELECT id, name, grid_column AS gridColumn, grid_row AS gridRow, column_span AS columnSpan, row_span AS rowSpan, shape FROM rooms ORDER BY grid_row, grid_column, name').all();
}

function getDefaultGames() {
  return JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'default_games'").get().value);
}

// Other LAN devices may only read the overview. Dashboard, stats and every change stay on this PC.
const remoteAllowed = new Set(['/ansicht', '/ansicht.html', '/ansicht.js', '/api/overview']);
const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
app.use((req, res, next) => {
  if (isLocal(req)) return next();
  if (req.method === 'GET' && remoteAllowed.has(req.path)) return next();
  if (req.method === 'GET' && req.path === '/') return res.redirect('/ansicht');
  res.status(403).json({ error: 'Von anderen Geräten ist nur die Leseansicht /ansicht erreichbar.' });
});

app.use(express.json({ limit: '32kb' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

function lanUrls() {
  return Object.values(os.networkInterfaces()).flat()
    .filter((entry) => entry && entry.family === 'IPv4' && !entry.internal)
    .map((entry) => `http://${entry.address}:${port}/ansicht`);
}

function localDate(timestamp = Date.now()) {
  const date = new Date(timestamp);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function activeElapsed(row, now) {
  if (row.status !== 'active' || !row.timer_started_at) return 0;
  return Math.max(0, Math.floor((now - row.timer_started_at) / 1000));
}

function getPublicSession(row, now = Date.now()) {
  const elapsed = activeElapsed(row, now);
  const remaining = row.status === 'active' ? row.remaining_seconds - elapsed : row.remaining_seconds;
  const pauseRemaining = row.status === 'pause' && row.pause_started_at
    ? Math.max(0, row.pause_remaining_seconds - Math.floor((now - row.pause_started_at) / 1000))
    : row.pause_remaining_seconds;
  const played = row.played_seconds + (row.status === 'active' ? elapsed : 0);
  return {
    id: row.id,
    name: row.player_name,
    age: row.age,
    ageGroup: row.age_group || (row.age < 12 ? 'U12' : 'Ü12'),
    over16: Boolean(row.over_16),
    ageLabel: `${row.age_group || (row.age < 12 ? 'U12' : 'Ü12')}${row.over_16 ? ' · Ü16' : ''}`,
    gender: row.gender,
    game: row.game,
    station: row.station,
    status: row.status,
    remainingSeconds: remaining,
    overtimeSeconds: Math.max(0, -remaining),
    pauseRemainingSeconds: pauseRemaining,
    playedSeconds: played,
    visitedToday: played > 0 || row.status === 'active' || row.status === 'pause',
    anonymized: Boolean(row.anonymized)
  };
}

function settlePauseTimers(now = Date.now()) {
  const expired = db.prepare(`
    SELECT id, pause_remaining_seconds, pause_started_at
    FROM sessions WHERE status = 'pause' AND pause_started_at IS NOT NULL
  `).all();
  const finish = db.prepare(`
    UPDATE sessions
    SET status = 'waiting', pause_started_at = NULL, pause_remaining_seconds = 0
    WHERE id = ?
  `);
  for (const row of expired) {
    const remaining = row.pause_remaining_seconds - Math.floor((now - row.pause_started_at) / 1000);
    if (remaining <= 0) finish.run(row.id);
  }
}

// Timers are timestamps in the DB, so they survive closing the app. Only sessions nobody finished
// before midnight need settling: we assume they stopped when their time ran out (overtime unknown).
function closeStaleSessions(now = Date.now()) {
  const stale = db.prepare("SELECT * FROM sessions WHERE date < ? AND status != 'completed'").all(localDate(now));
  const close = db.prepare("UPDATE sessions SET status = 'completed', played_seconds = ?, timer_started_at = NULL, pause_started_at = NULL WHERE id = ?");
  for (const row of stale) {
    const played = row.played_seconds + Math.min(activeElapsed(row, now), Math.max(0, row.remaining_seconds));
    close.run(played, row.id);
  }
}

function getState() {
  const now = Date.now();
  closeStaleSessions(now);
  settlePauseTimers(now);
  const today = localDate(now);
  const rows = db.prepare('SELECT * FROM sessions WHERE date = ? AND status != ? ORDER BY created_at').all(today, 'completed');
  const sessions = rows.map((row) => getPublicSession(row, now));
  const byStation = new Map();
  for (const session of sessions.filter((item) => item.status === 'active')) {
    const list = byStation.get(session.station) || [];
    list.push(session);
    byStation.set(session.station, list);
  }
  const gamesPlayed = db.prepare('SELECT DISTINCT game FROM played_games WHERE date = ? ORDER BY game COLLATE NOCASE').all(today).map((entry) => entry.game);
  return {
    date: today,
    stations: getRooms().map((room) => ({ ...room, sessions: byStation.get(room.id) || [] })),
    pause: sessions.filter((session) => session.status === 'pause'),
    waiting: sessions.filter((session) => session.status === 'waiting'),
    left: db.prepare('SELECT * FROM sessions WHERE date = ? AND status = ? ORDER BY id DESC').all(today, 'completed').map((row) => getPublicSession(row, now)),
    games: [...new Set([...getDefaultGames(), ...gamesPlayed])],
    defaultGames: getDefaultGames(),
    summary: {
      active: sessions.filter((session) => session.status === 'active').length,
      pause: sessions.filter((session) => session.status === 'pause').length,
      waiting: sessions.filter((session) => session.status === 'waiting').length
    }
  };
}

// Same limits as the form fields (maxlength), so imports or API calls can't sneak in longer values.
const LIMITS = { name: 80, game: 100, room: 50 };
const tooLong = (value, max) => typeof value === 'string' && value.trim().length > max;

function sendError(res, status, message) {
  return res.status(status).json({ error: message });
}

app.get('/api/state', (req, res) => res.json(getState()));

app.get('/api/games', (req, res) => {
  const games = db.prepare('SELECT DISTINCT game FROM played_games WHERE game != ? ORDER BY game COLLATE NOCASE').all('');
  res.json([...new Set([...getDefaultGames(), ...games.map((entry) => entry.game)])]);
});

app.post('/api/sessions', (req, res) => {
  const { name, age, ageGroup, over16, gender, game = '', station, status = 'active' } = req.body || {};
  if (typeof name !== 'string' || !name.trim()) return sendError(res, 400, 'Bitte einen Namen eingeben.');
  if (tooLong(name, LIMITS.name)) return sendError(res, 400, `Der Name darf höchstens ${LIMITS.name} Zeichen haben.`);
  const normalizedAgeGroup = ['U12', 'Ü12'].includes(ageGroup) ? ageGroup : Number.isInteger(Number(age)) && Number(age) >= 6 && Number(age) <= 21 ? Number(age) < 12 ? 'U12' : 'Ü12' : null;
  if (!normalizedAgeGroup) return sendError(res, 400, 'Bitte U12 oder Ü12 auswählen.');
  if (!['m', 'w', 'd'].includes(gender)) return sendError(res, 400, 'Bitte ein Geschlecht auswaehlen.');
  if (typeof game !== 'string') return sendError(res, 400, 'Das Spiel muss Text sein.');
  if (tooLong(game, LIMITS.game)) return sendError(res, 400, `Der Spielname darf höchstens ${LIMITS.game} Zeichen haben.`);
  if (!['active', 'waiting'].includes(status)) return sendError(res, 400, 'Ungültiger Startstatus.');
  if (status === 'active' && !getRooms().some((entry) => entry.id === station)) return sendError(res, 400, 'Diesen Raum gibt es nicht.');

  const now = Date.now();
  const result = db.prepare(`
    INSERT INTO sessions (player_name, age, age_group, over_16, gender, game, station, status, date, created_at, timer_started_at, remaining_seconds)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 3600)
  `).run(name.trim(), Number(age) || (normalizedAgeGroup === 'U12' ? 11 : 12), normalizedAgeGroup, normalizedAgeGroup === 'Ü12' && over16 ? 1 : 0, gender, game.trim(), status === 'active' ? station : null, status, localDate(now), now, status === 'active' ? now : null);
  if (game.trim()) db.prepare('INSERT INTO played_games (session_id, date, game, played_at) VALUES (?, ?, ?, ?)').run(Number(result.lastInsertRowid), localDate(now), game.trim(), now);
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

app.post('/api/sessions/:id/pause', (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM sessions WHERE id = ? AND date = ? AND status = ?').get(id, localDate(), 'active');
  if (!row) return sendError(res, 404, 'Aktive Session nicht gefunden.');
  const now = Date.now();
  const remaining = row.remaining_seconds - activeElapsed(row, now);
  const played = row.played_seconds + activeElapsed(row, now);
  db.prepare(`
    UPDATE sessions SET status = 'pause', remaining_seconds = ?, played_seconds = ?, timer_started_at = NULL,
    pause_started_at = ?, pause_remaining_seconds = 1800 WHERE id = ?
  `).run(remaining, played, now, id);
  res.json({ ok: true });
});

app.post('/api/sessions/:id/assign', (req, res) => {
  const id = Number(req.params.id);
  const { station } = req.body || {};
  if (!getRooms().some((entry) => entry.id === station)) return sendError(res, 400, 'Diesen Raum gibt es nicht.');
  const row = db.prepare('SELECT * FROM sessions WHERE id = ? AND date = ? AND status IN (?, ?)').get(id, localDate(), 'waiting', 'active');
  if (!row) return sendError(res, 404, 'Session nicht gefunden.');
  const now = Date.now();
  if (row.status === 'active') {
    const remaining = row.remaining_seconds - activeElapsed(row, now);
    db.prepare('UPDATE sessions SET station = ?, remaining_seconds = ?, timer_started_at = ? WHERE id = ?').run(station, remaining, now, id);
  } else {
    db.prepare(`UPDATE sessions SET station = ?, status = 'active', timer_started_at = ?, remaining_seconds = CASE WHEN remaining_seconds = 0 THEN 3600 ELSE remaining_seconds END, pause_started_at = NULL, pause_remaining_seconds = 1800 WHERE id = ?`).run(station, now, id);
  }
  res.json({ ok: true });
});

app.post('/api/sessions/:id/adjust', (req, res) => {
  const id = Number(req.params.id);
  const delta = Number(req.body?.minutes);
  if (![5, -5].includes(delta)) return sendError(res, 400, 'Erlaubt sind nur +5 oder -5 Minuten.');
  const row = db.prepare('SELECT * FROM sessions WHERE id = ? AND date = ? AND status = ?').get(id, localDate(), 'active');
  if (!row) return sendError(res, 404, 'Aktive Session nicht gefunden.');
  const now = Date.now();
  const remaining = row.remaining_seconds - activeElapsed(row, now) + delta * 60;
  db.prepare('UPDATE sessions SET remaining_seconds = ?, timer_started_at = ? WHERE id = ?').run(remaining, now, id);
  res.json({ ok: true });
});

app.post('/api/sessions/:id/adjust-pause', (req, res) => {
  const id = Number(req.params.id);
  const delta = Number(req.body?.minutes);
  if (![5, -5].includes(delta)) return sendError(res, 400, 'Erlaubt sind nur +5 oder -5 Minuten.');
  const row = db.prepare('SELECT * FROM sessions WHERE id = ? AND date = ? AND status = ?').get(id, localDate(), 'pause');
  if (!row) return sendError(res, 404, 'Pausen-Session nicht gefunden.');
  const now = Date.now();
  const remaining = Math.max(0, row.pause_remaining_seconds - Math.floor((now - row.pause_started_at) / 1000) + delta * 60);
  db.prepare('UPDATE sessions SET pause_remaining_seconds = ?, pause_started_at = ? WHERE id = ?').run(remaining, now, id);
  res.json({ ok: true });
});

app.patch('/api/sessions/:id', (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM sessions WHERE id = ? AND date = ?').get(id, localDate());
  if (!row) return sendError(res, 404, 'Session nicht gefunden.');
  const { name, ageGroup, over16, gender, game } = req.body || {};
  if (typeof name !== 'string' || !name.trim()) return sendError(res, 400, 'Bitte einen Namen eingeben.');
  if (tooLong(name, LIMITS.name)) return sendError(res, 400, `Der Name darf höchstens ${LIMITS.name} Zeichen haben.`);
  if (!['U12', 'Ü12'].includes(ageGroup)) return sendError(res, 400, 'Bitte U12 oder Ü12 auswählen.');
  if (!['m', 'w', 'd'].includes(gender)) return sendError(res, 400, 'Bitte ein Geschlecht auswählen.');
  if (game !== undefined && typeof game !== 'string') return sendError(res, 400, 'Das Spiel muss Text sein.');
  if (tooLong(game, LIMITS.game)) return sendError(res, 400, `Der Spielname darf höchstens ${LIMITS.game} Zeichen haben.`);
  db.prepare('UPDATE sessions SET player_name = ?, age_group = ?, over_16 = ?, age = ?, gender = ?, game = ? WHERE id = ?')
    .run(name.trim(), ageGroup, ageGroup === 'Ü12' && over16 ? 1 : 0, ageGroup === 'U12' ? 11 : 12, gender, (game || '').trim(), id);
  if ((game || '').trim() && game.trim() !== row.game) db.prepare('INSERT INTO played_games (session_id, date, game, played_at) VALUES (?, ?, ?, ?)').run(id, row.date, game.trim(), Date.now());
  res.json({ ok: true });
});

app.post('/api/sessions/:id/game', (req, res) => {
  const id = Number(req.params.id);
  const { game } = req.body || {};
  if (typeof game !== 'string' || !game.trim()) return sendError(res, 400, 'Bitte ein Spiel auswählen.');
  if (tooLong(game, LIMITS.game)) return sendError(res, 400, `Der Spielname darf höchstens ${LIMITS.game} Zeichen haben.`);
  const row = db.prepare('SELECT id, date, game FROM sessions WHERE id = ? AND date = ? AND status != ?').get(id, localDate(), 'completed');
  if (!row) return sendError(res, 404, 'Session nicht gefunden.');
  db.prepare('UPDATE sessions SET game = ? WHERE id = ?').run(game.trim(), id);
  if (game.trim() !== row.game) db.prepare('INSERT INTO played_games (session_id, date, game, played_at) VALUES (?, ?, ?, ?)').run(id, row.date, game.trim(), Date.now());
  res.json({ ok: true });
});

app.post('/api/rooms', (req, res) => {
  const { name } = req.body || {};
  if (typeof name !== 'string' || !name.trim()) return sendError(res, 400, 'Bitte einen Raumnamen eingeben.');
  if (tooLong(name, LIMITS.room)) return sendError(res, 400, `Der Raumname darf höchstens ${LIMITS.room} Zeichen haben.`);
  const id = `room-${Date.now().toString(36)}`;
  const lastColumn = db.prepare('SELECT MAX(grid_column) AS max_col FROM rooms').get().max_col || 0;
  db.prepare('INSERT INTO rooms (id, name, grid_column, grid_row, column_span, row_span, shape) VALUES (?, ?, ?, 1, 1, 1, ?)')
    .run(id, name.trim(), lastColumn + 1, 'normal');
  res.status(201).json({ id });
});

app.put('/api/rooms/:id', (req, res) => {
  const id = req.params.id;
  const { name, gridColumn, gridRow, columnSpan, rowSpan, shape } = req.body || {};
  if (typeof name !== 'string' || !name.trim()) return sendError(res, 400, 'Bitte einen Raumnamen eingeben.');
  if (tooLong(name, LIMITS.room)) return sendError(res, 400, `Der Raumname darf höchstens ${LIMITS.room} Zeichen haben.`);
  const coords = [gridColumn, gridRow, columnSpan, rowSpan].map(Number);
  // Rows can grow when rooms get pushed down; columns stay within the 5-column board (+ a few spare).
  if (coords.some((value) => !Number.isInteger(value) || value < 1 || value > 30)) return sendError(res, 400, 'Raumposition und Größe müssen zwischen 1 und 30 liegen.');
  if (!['normal', 'circle', 'wide'].includes(shape)) return sendError(res, 400, 'Ungültige Raumform.');
  const result = db.prepare('UPDATE rooms SET name = ?, grid_column = ?, grid_row = ?, column_span = ?, row_span = ?, shape = ? WHERE id = ?')
    .run(name.trim(), ...coords, shape, id);
  if (!result.changes) return sendError(res, 404, 'Raum nicht gefunden.');
  res.json({ ok: true });
});

app.delete('/api/rooms/:id', (req, res) => {
  const inUse = db.prepare('SELECT id FROM sessions WHERE station = ? LIMIT 1').get(req.params.id);
  if (inUse) return sendError(res, 409, 'Dieser Raum wird in Session-Daten verwendet und kann nicht gelöscht werden.');
  const result = db.prepare('DELETE FROM rooms WHERE id = ?').run(req.params.id);
  if (!result.changes) return sendError(res, 404, 'Raum nicht gefunden.');
  res.json({ ok: true });
});

app.post('/api/rooms/reset-layout', (req, res) => {
  const reset = db.prepare('UPDATE rooms SET grid_column = ?, grid_row = ?, column_span = ?, row_span = ?, shape = ? WHERE id = ?');
  db.transaction(() => {
    for (const room of defaultRooms) reset.run(room.grid_column, room.grid_row, room.column_span, room.row_span, room.shape, room.id);
  })();
  res.json({ ok: true });
});

app.delete('/api/games/:name', (req, res) => {
  const name = req.params.name;
  db.prepare("UPDATE settings SET value = ? WHERE key = 'default_games'").run(JSON.stringify(getDefaultGames().filter((game) => game !== name)));
  db.prepare('DELETE FROM played_games WHERE game = ?').run(name);
  res.json({ ok: true });
});

app.delete('/api/sessions/:id', (req, res) => {
  const result = db.prepare('DELETE FROM sessions WHERE id = ? AND date = ?').run(Number(req.params.id), localDate());
  if (!result.changes) return sendError(res, 404, 'Session nicht gefunden.');
  res.json({ ok: true });
});

app.put('/api/default-games', (req, res) => {
  const games = req.body?.games;
  if (!Array.isArray(games) || games.some((game) => typeof game !== 'string')) return sendError(res, 400, 'Die Spiele müssen als Liste von Texten angegeben werden.');
  if (games.some((game) => tooLong(game, LIMITS.game))) return sendError(res, 400, `Spielnamen dürfen höchstens ${LIMITS.game} Zeichen haben.`);
  const normalized = [...new Set(games.map((game) => game.trim()).filter(Boolean))].slice(0, 100);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'default_games'").run(JSON.stringify(normalized));
  res.json({ games: normalized });
});

app.post('/api/sessions/:id/finish', (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM sessions WHERE id = ? AND date = ? AND status != ?').get(id, localDate(), 'completed');
  if (!row) return sendError(res, 404, 'Session nicht gefunden.');
  const now = Date.now();
  const played = row.played_seconds + activeElapsed(row, now);
  db.prepare(`UPDATE sessions SET status = 'completed', played_seconds = ?, timer_started_at = NULL, pause_started_at = NULL WHERE id = ?`).run(played, id);
  res.json({ ok: true });
});

app.post('/api/sessions/:id/wait', (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM sessions WHERE id = ? AND date = ? AND status IN (?, ?, ?)').get(id, localDate(), 'active', 'pause', 'completed');
  if (!row) return sendError(res, 404, 'Session kann nicht in den Warteraum verschoben werden.');
  const now = Date.now();
  const elapsed = activeElapsed(row, now);
  const played = row.played_seconds + elapsed;
  db.prepare(`
    UPDATE sessions SET status = 'waiting', played_seconds = ?, timer_started_at = NULL,
    pause_started_at = NULL, pause_remaining_seconds = 0 WHERE id = ?
  `).run(played, id);
  res.json({ ok: true });
});

function csvEscape(value) {
  const text = String(value ?? '');
  return `"${text.replaceAll('"', '""')}"`;
}

// persist=false: pseudonyms only in the output (used for today's rows in range exports, so names stay usable until Tagesabschluss).
function pseudonymizeDay(date, persist = true) {
  const rows = db.prepare('SELECT * FROM sessions WHERE date = ? ORDER BY id').all(date);
  const updateName = persist ? db.prepare('UPDATE sessions SET player_name = ?, anonymized = 1 WHERE id = ?') : { run() {} };
  const counts = new Map();
  const anonymize = db.transaction(() => {
    for (const row of rows) {
      if (row.anonymized) {
        const match = row.player_name.match(/^(.*?)(\d+)$/);
        const base = match ? match[1] : row.player_name;
        const nextCount = match ? Number(match[2]) + 1 : 1;
        counts.set(base, Math.max(counts.get(base) || 0, nextCount));
        continue;
      }
      const cleanName = row.player_name.trim();
      const base = cleanName.length > 1
        ? `${cleanName[0]}${cleanName.at(-1)}`
        : `${cleanName[0] || 'X'}${cleanName[0] || 'X'}`;
      const count = counts.get(base) || 0;
      const pseudonym = count === 0 ? base : `${base}${count}`;
      counts.set(base, count + 1);
      updateName.run(pseudonym, row.id);
      row.player_name = pseudonym;
      row.anonymized = 1;
    }
  });
  anonymize();
  return rows;
}

function makeCsv(rows) {
  const rooms = getRooms();
  const header = ['Datum', 'Pseudonym', 'Alter', 'Geschlecht', 'Station', 'Spiel', 'Gesamte Spielzeit'];
  const lines = rows.map((row) => {
    const total = row.played_seconds + activeElapsed(row, Date.now());
    const stationName = rooms.find((station) => station.id === row.station)?.name || defaultRooms.find((station) => station.id === row.station)?.name || '—';
    const ageLabel = `${row.age_group || (row.age < 12 ? 'U12' : 'Ü12')}${row.over_16 ? ' · Ü16' : ''}`;
    return [row.date, row.player_name, ageLabel, row.gender, stationName, row.game, `${Math.floor(total / 60)} Min.`]
      .map(csvEscape).join(';');
  });
  return `\uFEFF${[header.map(csvEscape).join(';'), ...lines].join('\r\n')}`;
}

// Every export is also written into the app folder (exporte/), so the data stays on this PC even if the download is lost.
function sendCsv(res, filename, csv) {
  fs.writeFileSync(path.join(exportDirectory, filename), csv);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('X-Saved-To', encodeURIComponent(path.join(exportDirectory, filename)));
  res.send(csv);
}

app.post('/api/day-close', (req, res) => {
  const date = localDate();
  sendCsv(res, `spielzeiten-${date}.csv`, makeCsv(pseudonymizeDay(date)));
});

const isDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

app.get('/api/stats', (req, res) => {
  const { from, to } = req.query;
  if (!isDate(from) || !isDate(to)) return sendError(res, 400, 'Bitte Start- und Enddatum angeben.');
  const now = Date.now();
  closeStaleSessions(now);
  const rows = db.prepare('SELECT * FROM sessions WHERE date BETWEEN ? AND ? ORDER BY date').all(from, to);
  const empty = () => ({ sessions: 0, u12: 0, ue12: 0, ue16: 0, m: 0, w: 0, d: 0, minutes: 0 });
  const total = empty();
  const days = new Map();
  for (const row of rows) {
    const day = days.get(row.date) || empty();
    days.set(row.date, day);
    for (const bucket of [day, total]) {
      bucket.sessions += 1;
      bucket[row.age_group === 'U12' ? 'u12' : 'ue12'] += 1;
      if (row.over_16) bucket.ue16 += 1;
      bucket[row.gender] += 1;
      bucket.minutes += Math.floor((row.played_seconds + activeElapsed(row, now)) / 60);
    }
  }
  const games = db.prepare('SELECT game, COUNT(*) AS count FROM played_games WHERE date BETWEEN ? AND ? GROUP BY game ORDER BY count DESC, game COLLATE NOCASE').all(from, to);
  res.json({ from, to, total, days: [...days].map(([date, day]) => ({ date, ...day })), games });
});

app.post('/api/stats/export', (req, res) => {
  const { from, to } = req.body || {};
  if (!isDate(from) || !isDate(to) || from > to) return sendError(res, 400, 'Bitte einen gültigen Zeitraum angeben.');
  const today = localDate();
  closeStaleSessions();
  const dates = db.prepare('SELECT DISTINCT date FROM sessions WHERE date BETWEEN ? AND ? ORDER BY date').all(from, to).map((row) => row.date);
  // Past days are over: pseudonymize them for good. Today only in the output, names stay usable until Tagesabschluss.
  const rows = dates.flatMap((date) => pseudonymizeDay(date, date < today));
  db.prepare("INSERT INTO settings (key, value) VALUES ('last_export', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(today);
  sendCsv(res, `spielzeiten-${from}_bis_${to}.csv`, makeCsv(rows));
});

// Reminder is due from Friday on, until an export happened on/after the most recent Friday.
app.get('/api/reminder', (req, res) => {
  const today = new Date(`${localDate()}T12:00:00`);
  const friday = new Date(today);
  friday.setDate(today.getDate() - ((today.getDay() + 2) % 7));
  const monday = new Date(friday);
  monday.setDate(friday.getDate() - 4);
  const lastExport = db.prepare("SELECT value FROM settings WHERE key = 'last_export'").get()?.value || '';
  const iso = (date) => localDate(date.getTime());
  res.json({ due: lastExport < iso(friday), lastExport, from: iso(monday), to: localDate(), lanUrls: lanUrls() });
});

// Read-only overview for other PCs: who is where and when each timer runs out.
app.get('/api/overview', (req, res) => {
  const state = getState();
  const now = Date.now();
  const rooms = new Map(state.stations.map((room) => [room.id, room.name]));
  const people = [
    ...state.stations.flatMap((room) => room.sessions).map((person) => ({ name: person.name, status: 'spielt', place: rooms.get(person.station), changesAt: now + person.remainingSeconds * 1000 })),
    ...state.pause.map((person) => ({ name: person.name, status: 'Pause', place: 'Pausenraum', changesAt: now + person.pauseRemainingSeconds * 1000 })),
    ...state.waiting.map((person) => ({ name: person.name, status: 'wartet', place: 'Warteraum', changesAt: null }))
  ].sort((a, b) => (a.changesAt ?? Infinity) - (b.changesAt ?? Infinity));
  res.json({ now, date: state.date, people, summary: state.summary });
});

app.get('/{*path}', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((error, req, res, next) => {
  console.error(error);
  res.status(500).json({ error: 'Interner Fehler.' });
});

const localUrl = `http://localhost:${port}`;
const openBrowser = () => exec(`start "" "${localUrl}"`);

const server = app.listen(port, host, () => {
  console.log(`Spielzeit-Dashboard bereit: ${localUrl}`);
  for (const url of lanUrls()) console.log(`Leseansicht im LAN:       ${url}`);
  console.log(`Exporte werden gespeichert in: ${exportDirectory}`);
  console.log('Dieses Fenster offen lassen. Schließen beendet die App.');
  if (process.argv.includes('--open')) openBrowser();
});
server.on('error', (error) => {
  // Double-clicked start.bat while the app already runs: just open the browser.
  if (error.code === 'EADDRINUSE' && process.argv.includes('--open')) {
    console.log('Läuft bereits, öffne nur den Browser.');
    openBrowser();
    setTimeout(() => process.exit(0), 500);
  } else throw error;
});

function close() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', close);
process.on('SIGTERM', close);