const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { mkdtemp, rm } = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const test = require('node:test');

async function getFreePort() {
  const server = net.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

test('sessions move through pause and waiting, then anonymize into CSV', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'spielzeit-test-'));
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DB_PATH: path.join(directory, 'test.sqlite'), EXPORT_DIR: path.join(directory, 'exporte') },
    stdio: 'ignore'
  });
  t.after(async () => {
    child.kill('SIGTERM');
    await once(child, 'exit').catch(() => {});
    await rm(directory, { recursive: true, force: true });
  });

  let ready = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/api/state`);
      if (response.ok) { ready = true; break; }
    } catch { /* server is still starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(ready, true, 'server should start');

  let response = await fetch(`${baseUrl}/api/state`);
  let state = await response.json();
  assert.equal(state.stations.length, 11);

  response = await fetch(`${baseUrl}/api/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Stephan', age: 14, gender: 'm', game: 'Mario Kart', station: 'playstation' })
  });
  assert.equal(response.status, 201);
  const { id } = await response.json();
  state = await (await fetch(`${baseUrl}/api/state`)).json();
  const firstRoom = state.stations.find((room) => room.id === 'playstation');
  assert.equal(firstRoom.sessions.length, 1);
  assert.ok(firstRoom.sessions[0].remainingSeconds <= 3600 && firstRoom.sessions[0].remainingSeconds > 3590);

  response = await fetch(`${baseUrl}/api/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Noah', ageGroup: 'U12', gender: 'd', game: '', station: null, status: 'waiting' })
  });
  assert.equal(response.status, 201);
  state = await (await fetch(`${baseUrl}/api/state`)).json();
  assert.equal(state.waiting.length, 1);
  assert.equal(state.waiting[0].remainingSeconds, 3600, 'waiting users keep their one-hour playtime paused');

  response = await fetch(`${baseUrl}/api/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Mila', ageGroup: 'U12', gender: 'w', game: '', station: 'playstation' })
  });
  assert.equal(response.status, 201, 'multiple users may share a station and game is optional');
  const secondId = (await response.json()).id;
  state = await (await fetch(`${baseUrl}/api/state`)).json();
  assert.equal(state.stations.find((room) => room.id === 'playstation').sessions.length, 2);

  response = await fetch(`${baseUrl}/api/sessions/${id}/assign`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ station: 'pc-1' })
  });
  assert.equal(response.status, 200);
  state = await (await fetch(`${baseUrl}/api/state`)).json();
  const moved = state.stations.find((room) => room.id === 'pc-1').sessions[0];
  assert.ok(moved.remainingSeconds <= 3600 && moved.remainingSeconds > 3580, 'moving does not reset session time');

  response = await fetch(`${baseUrl}/api/sessions/${id}/game`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game: 'Rocket League' })
  });
  assert.equal(response.status, 200);
  response = await fetch(`${baseUrl}/api/default-games`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ games: ['Minecraft', 'Rocket League'] })
  });
  assert.equal(response.status, 200);
  state = await (await fetch(`${baseUrl}/api/state`)).json();
  assert.ok(state.games.includes('Mario Kart'), 'previously played games remain visible after changing games');
  assert.ok(state.games.includes('Minecraft'), 'editor defaults are available as game bubbles');

  response = await fetch(`${baseUrl}/api/rooms/vr`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'VR-Ecke', gridColumn: 3, gridRow: 2, columnSpan: 1, rowSpan: 1, shape: 'normal' })
  });
  assert.equal(response.status, 200, 'VR room can use the regular room shape');

  response = await fetch(`${baseUrl}/api/rooms`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Neue Station' })
  });
  assert.equal(response.status, 201);
  const createdRoom = (await response.json()).id;
  response = await fetch(`${baseUrl}/api/state`);
  state = await response.json();
  assert.ok(state.stations.some((room) => room.id === createdRoom));

  response = await fetch(`${baseUrl}/api/sessions/${secondId}/finish`, { method: 'POST' });
  assert.equal(response.status, 200);

  response = await fetch(`${baseUrl}/api/sessions/${id}/pause`, { method: 'POST' });
  assert.equal(response.status, 200);
  state = await (await fetch(`${baseUrl}/api/state`)).json();
  assert.equal(state.pause.length, 1);
  assert.ok(state.pause[0].pauseRemainingSeconds <= 1800 && state.pause[0].pauseRemainingSeconds > 1790);
  response = await fetch(`${baseUrl}/api/sessions/${id}/adjust-pause`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ minutes: 5 })
  });
  assert.equal(response.status, 200);
  state = await (await fetch(`${baseUrl}/api/state`)).json();
  assert.ok(state.pause[0].pauseRemainingSeconds > 2090);

  response = await fetch(`${baseUrl}/api/sessions/${id}/wait`, { method: 'POST' });
  assert.equal(response.status, 200);
  response = await fetch(`${baseUrl}/api/sessions/${id}/assign`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ station: 'pc-1' })
  });
  assert.equal(response.status, 200);
  response = await fetch(`${baseUrl}/api/sessions/${id}/finish`, { method: 'POST' });
  assert.equal(response.status, 200);

  response = await fetch(`${baseUrl}/api/day-close`, { method: 'POST' });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/csv/);
  const csv = await response.text();
  assert.match(csv, /Pseudonym/);
  assert.match(csv, /"Sn";"Ü12";"m";"PC 1";"Rocket League"/);
  assert.doesNotMatch(csv, /Stephan/);

  response = await fetch(`${baseUrl}/api/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Stephan', age: 15, gender: 'm', game: 'Minecraft', station: 'pc-2' })
  });
  assert.equal(response.status, 201);
  const secondSession = await response.json();
  response = await fetch(`${baseUrl}/api/sessions/${secondSession.id}/finish`, { method: 'POST' });
  assert.equal(response.status, 200);

  response = await fetch(`${baseUrl}/api/day-close`, { method: 'POST' });
  const repeatedCsv = await response.text();
  assert.match(repeatedCsv, /"Sn1";"Ü12";"m";"PC 2";"Minecraft"/);
  assert.doesNotMatch(repeatedCsv, /Stephan/);

  state = await (await fetch(`${baseUrl}/api/state`)).json();
  assert.ok(state.left.some((person) => person.id === secondSession.id), 'finished sessions show up as left today');
  response = await fetch(`${baseUrl}/api/sessions/${secondSession.id}/wait`, { method: 'POST' });
  assert.equal(response.status, 200, 'people who left can come back to the waiting room');
  response = await fetch(`${baseUrl}/api/sessions/${secondSession.id}`, { method: 'DELETE' });
  assert.equal(response.status, 200);
  state = await (await fetch(`${baseUrl}/api/state`)).json();
  assert.ok(!state.waiting.some((person) => person.id === secondSession.id), 'deleted sessions are gone');

  response = await fetch(`${baseUrl}/api/games/${encodeURIComponent('Minecraft')}`, { method: 'DELETE' });
  assert.equal(response.status, 200);
  state = await (await fetch(`${baseUrl}/api/state`)).json();
  assert.ok(!state.games.includes('Minecraft'), 'deleted games disappear from defaults and played list');

  await fetch(`${baseUrl}/api/rooms/pc-1`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'PC 1', gridColumn: 4, gridRow: 1, columnSpan: 2, rowSpan: 1, shape: 'circle' })
  });
  response = await fetch(`${baseUrl}/api/rooms/reset-layout`, { method: 'POST' });
  assert.equal(response.status, 200);
  state = await (await fetch(`${baseUrl}/api/state`)).json();
  const pc1 = state.stations.find((room) => room.id === 'pc-1');
  assert.deepEqual([pc1.gridColumn, pc1.gridRow, pc1.columnSpan, pc1.shape], [2, 1, 1, 'normal'], 'reset restores default layout');

  const { readdir } = require('node:fs/promises');
  assert.ok((await readdir(path.join(directory, 'exporte'))).some((file) => file.startsWith('spielzeiten-')), 'day close writes CSV into export folder');

  response = await fetch(`${baseUrl}/api/sessions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Johanna', ageGroup: 'Ü12', over16: true, gender: 'w', game: 'Tetris', station: 'pc-3' })
  });
  assert.equal(response.status, 201);
  const overview = await (await fetch(`${baseUrl}/api/overview`)).json();
  const johanna = overview.people.find((person) => person.name === 'Johanna');
  assert.equal(johanna.status, 'spielt');
  assert.ok(johanna.changesAt > overview.now + 3500 * 1000, 'overview tells when play time ends');

  const today = state.date;
  const stats = await (await fetch(`${baseUrl}/api/stats?from=${today}&to=${today}`)).json();
  assert.equal(stats.days.length, 1);
  assert.ok(stats.total.sessions >= 3 && stats.total.ue16 >= 1 && stats.total.w >= 1);
  assert.ok(stats.games.some((game) => game.game === 'Tetris'));

  response = await fetch(`${baseUrl}/api/stats/export`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: today, to: today })
  });
  assert.equal(response.status, 200);
  const rangeCsv = await response.text();
  assert.match(rangeCsv, /"Ja";"Ü12 · Ü16";"w"/, 'range export pseudonymizes');
  state = await (await fetch(`${baseUrl}/api/state`)).json();
  assert.ok(state.stations.some((room) => room.sessions.some((person) => person.name === 'Johanna')), "today's names stay until Tagesabschluss");
  const reminder = await (await fetch(`${baseUrl}/api/reminder`)).json();
  assert.equal(reminder.due, false, 'export clears the weekly reminder');
});

async function startServer(directory, port) {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DB_PATH: path.join(directory, 'test.sqlite'), EXPORT_DIR: path.join(directory, 'exporte') },
    stdio: 'ignore'
  });
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try { if ((await fetch(`http://127.0.0.1:${port}/api/state`)).ok) return child; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('server did not start');
}

async function stopServer(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill('SIGTERM');
  await once(child, 'exit').catch(() => {});
}

test('play time keeps running while the app is closed, and overnight sessions get settled', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'spielzeit-restart-'));
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  let child = await startServer(directory, port);
  // One hook, in order: a running server keeps the DB file locked on Windows and the test process alive.
  t.after(async () => { await stopServer(child); await rm(directory, { recursive: true, force: true }); });
  const response = await fetch(`${baseUrl}/api/sessions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Kim', ageGroup: 'U12', gender: 'w', station: 'pc-1' })
  });
  const { id } = await response.json();
  await stopServer(child); // someone closes the window

  // While the app is down: 10 minutes pass, and yesterday someone was never checked out.
  const Database = require('better-sqlite3');
  const db = new Database(path.join(directory, 'test.sqlite'));
  db.prepare('UPDATE sessions SET timer_started_at = timer_started_at - 600000 WHERE id = ?').run(id);
  const yesterday = new Date(Date.now() - 86400000);
  const yesterdayIso = new Date(yesterday.getTime() - yesterday.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  db.prepare(`INSERT INTO sessions (player_name, age, gender, game, station, status, date, created_at, timer_started_at, remaining_seconds)
    VALUES ('Lou', 11, 'm', '', 'pc-2', 'active', ?, ?, ?, 3600)`).run(yesterdayIso, yesterday.getTime(), yesterday.getTime());
  db.close();

  child = await startServer(directory, port);
  const state = await (await fetch(`${baseUrl}/api/state`)).json();
  const kim = state.stations.find((room) => room.id === 'pc-1').sessions[0];
  assert.ok(kim.remainingSeconds <= 3000 && kim.remainingSeconds > 2980, `downtime counts as play time (got ${kim.remainingSeconds})`);

  const stats = await (await fetch(`${baseUrl}/api/stats?from=${yesterdayIso}&to=${yesterdayIso}`)).json();
  assert.equal(stats.total.minutes, 60, 'forgotten session from yesterday is capped at its play time, not 24h');

  const tooLongName = await fetch(`${baseUrl}/api/sessions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'x'.repeat(81), ageGroup: 'U12', gender: 'w', station: 'pc-1' })
  });
  assert.equal(tooLongName.status, 400, 'server enforces the 80-character name limit');
  const tooLongRoom = await fetch(`${baseUrl}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'r'.repeat(51) }) });
  assert.equal(tooLongRoom.status, 400, 'server enforces the 50-character room limit');
});
