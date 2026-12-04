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
    env: { ...process.env, PORT: String(port), DB_PATH: path.join(directory, 'test.sqlite') },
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
});
