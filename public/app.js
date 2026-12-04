const state = { data: null, targetStation: null, editingSession: null, toastTimer: null };
// Dev-only stress test: /?data=worst|empty|one|huge swaps in fixtures, /?data=demo shows just the toggle.
const devMode = new URLSearchParams(location.search).get('data');
const devFixtures = devMode ? import('/dev-fixtures.js') : null;
devFixtures?.then((module) => module.mountToggle(devMode));
const grid = document.querySelector('#station-grid');
const modal = document.querySelector('#user-modal');
const editor = document.querySelector('#room-editor');
const form = document.querySelector('#user-form');
const toast = document.querySelector('#toast');

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

async function request(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers }
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || 'Die Anfrage ist fehlgeschlagen.');
  }
  return response;
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toast.classList.remove('visible'), 3200);
}

function formatTime(seconds) {
  const absolute = Math.abs(Math.floor(seconds));
  const mins = Math.floor(absolute / 60);
  const secs = absolute % 60;
  return `${seconds < 0 ? '+' : ''}${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function renderStation(station) {
  const people = station.sessions || [];
  const full = people.length > 0 && people.every((person) => person.remainingSeconds <= 0);
  const shape = station.shape === 'circle' ? ' room-circle' : station.shape === 'wide' ? ' room-wide' : '';
  const cards = people.map((person) => renderStationUser(person)).join('');
  return `<article class="station-card${people.length ? ' occupied' : ''}${full ? ' overtime' : ''}${shape}" data-station="${escapeHtml(station.id)}" data-drop="station" style="--room-col:${station.gridColumn};--room-row:${station.gridRow};--room-colspan:${station.columnSpan};--room-rowspan:${station.rowSpan}">
    <span class="room-resize" data-resize="${escapeHtml(station.id)}" title="Ziehen zum Vergrößern" aria-hidden="true"></span>
    <div class="station-top" data-move="${escapeHtml(station.id)}" title="Ziehen zum Verschieben"><p class="station-name">${escapeHtml(station.name)}</p><span class="station-indicator"></span></div>
    <div class="station-people">${cards || '<p class="station-empty">Noch niemand hier</p>'}</div>
    <button class="add-person" type="button" data-action="add" data-station="${escapeHtml(station.id)}">+ Person</button>
  </article>`;
}

function renderStationUser(person) {
  const seconds = person.remainingSeconds;
  const overtime = seconds <= 0;
  return `<div class="session-card person-bubble ${overtime ? 'overtime' : ''}" draggable="true" data-session="${person.id}" data-drop="user" data-id="${person.id}">
    <div class="bubble-main">
      <div class="player-line"><span class="player-name">${escapeHtml(person.name)}</span><span class="played-marker" title="Heute schon gespielt">✓</span><button class="edit-user" type="button" data-action="edit" data-id="${person.id}" aria-label="${escapeHtml(person.name)} bearbeiten" title="Person bearbeiten">⚙</button></div>
      <div class="player-details">${escapeHtml(person.ageLabel)} · ${escapeHtml(person.game || 'Spiel offen')}</div>
      <div class="timer-row"><span class="timer ${overtime ? 'timer-overtime' : ''}" data-timer="${person.id}" data-remaining="${seconds}">${formatTime(seconds)}</span><span class="timer-label">${overtime ? 'Overtime' : 'Restzeit'}</span></div>
    </div>
    <div class="station-actions"><button class="time-adjust" type="button" data-action="adjust" data-id="${person.id}" data-minutes="-5" aria-label="Fünf Minuten abziehen">−5</button><button class="time-adjust" type="button" data-action="adjust" data-id="${person.id}" data-minutes="5" aria-label="Fünf Minuten hinzufügen">+5</button><button class="small-action" type="button" data-action="pause" data-id="${person.id}" title="Pause starten" aria-label="Pause starten">Ⅱ</button><button class="small-action end-action" type="button" data-action="finish" data-id="${person.id}" title="Session beenden" aria-label="Session beenden">×</button></div>
  </div>`;
}

function renderLeftPerson(person) {
  return `<article class="person-card left-card" draggable="true" data-session="${person.id}" data-id="${person.id}">
    <div class="person-top"><div class="person-name"><span>${escapeHtml(person.name)}</span><button class="edit-user" type="button" data-action="edit" data-id="${person.id}" aria-label="${escapeHtml(person.name)} bearbeiten" title="Person bearbeiten">⚙</button></div><span class="mini-timer">${Math.floor(person.playedSeconds / 60)} Min.</span></div>
    <div class="person-meta"><span>${escapeHtml(person.ageLabel)} · ${escapeHtml(person.game || 'Spiel offen')}</span><span>${person.gender}</span></div>
    <button class="queue-action" type="button" data-action="wait" data-id="${person.id}">Wieder da → Warteraum</button>
  </article>`;
}

function renderPerson(person, type) {
  const isWaiting = type === 'waiting';
  const attention = isWaiting && !person.visitedToday;
  const time = isWaiting ? 'bereit' : formatTime(person.pauseRemainingSeconds);
  const label = isWaiting ? 'An Station setzen' : 'Zurück in den Warteraum';
  const action = isWaiting ? 'choose' : 'wait';
  return `<article class="person-card ${attention ? 'not-played' : ''}" draggable="true" data-session="${person.id}" data-drop="user" data-id="${person.id}">
    <div class="person-top"><div class="person-name"><span>${escapeHtml(person.name)}</span>${person.visitedToday ? '<span class="played-marker" title="Heute schon gespielt">✓</span>' : ''}<button class="edit-user" type="button" data-action="edit" data-id="${person.id}" aria-label="${escapeHtml(person.name)} bearbeiten" title="Person bearbeiten">⚙</button></div><span class="mini-timer" data-pause-timer="${person.id}">${time}</span></div>
    <div class="person-meta"><span>${escapeHtml(person.ageLabel)} · ${escapeHtml(person.game || 'Spiel offen')}</span><span>${person.gender}</span></div>
    ${isWaiting ? `<button class="queue-action" type="button" data-action="choose" data-id="${person.id}">${label} <span aria-hidden="true">→</span></button>` : `<div class="pause-actions"><button class="time-adjust" type="button" data-action="adjust-pause" data-id="${person.id}" data-minutes="-5">−5</button><button class="time-adjust" type="button" data-action="adjust-pause" data-id="${person.id}" data-minutes="5">+5</button><button class="queue-action" type="button" data-action="wait" data-id="${person.id}">${label} →</button></div>`}
  </article>`;
}

function render() {
  const data = state.data;
  if (!data || state.dragging) return;
  document.querySelector('#current-date').textContent = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${data.date}T12:00:00`));
  document.querySelector('#active-count').textContent = data.summary.active;
  document.querySelector('#pause-count').textContent = data.summary.pause;
  document.querySelector('#waiting-count').textContent = data.summary.waiting;
  document.querySelector('#pause-total').textContent = data.pause.length;
  document.querySelector('#waiting-total').textContent = data.waiting.length;
  grid.innerHTML = data.stations.map(renderStation).join('');
  document.querySelector('#game-tags').innerHTML = data.games.map((game) => `<div class="game-tag ${data.defaultGames.includes(game) ? 'default-game' : ''}" draggable="true" data-game="${escapeHtml(game)}" title="${escapeHtml(game)}"><span class="game-name">${escapeHtml(game)}</span><button class="game-delete" type="button" data-action="delete-game" aria-label="${escapeHtml(game)} löschen" title="Spiel löschen">×</button></div>`).join('') || '<span class="queue-empty">Noch keine Spiele gespeichert.</span>';
  document.querySelector('#left-total').textContent = data.left.length;
  // Newest first; only the last few by default, the list is for looking things up, not daily work.
  const leftShown = state.showAllLeft ? data.left : data.left.slice(0, 5);
  const leftMore = data.left.length > 5 ? `<button class="list-more" type="button" data-action="toggle-left">${state.showAllLeft ? 'Weniger anzeigen' : `Alle ${data.left.length} anzeigen`}</button>` : '';
  document.querySelector('#left-list').innerHTML = data.left.length ? leftShown.map(renderLeftPerson).join('') + leftMore : '<div class="queue-empty">Heute ist noch niemand gegangen.</div>';
  document.querySelector('#pause-list').innerHTML = data.pause.length ? data.pause.map((person) => renderPerson(person, 'pause')).join('') : '<div class="queue-empty">Niemand macht gerade Pause.</div>';
  // "Noch nicht gespielt zuerst", otherwise arrival order (sort is stable).
  const waiting = [...data.waiting].sort((a, b) => Number(a.visitedToday) - Number(b.visitedToday));
  document.querySelector('#waiting-list').innerHTML = waiting.length ? waiting.map((person) => renderPerson(person, 'waiting')).join('') : '<div class="queue-empty">Der Warteraum ist leer.</div>';
  wireDraggableElements();
}

async function refresh() {
  try {
    state.data = devMode && devMode !== 'demo'
      ? (await devFixtures).dashboardState(devMode)
      : await (await request('/api/state')).json();
    document.querySelector('#offline').hidden = true;
    render();
  } catch (error) {
    if (error instanceof TypeError) document.querySelector('#offline').hidden = false; // fetch failed: server is down
    else showToast(error.message);
  }
}

function openModal(station) {
  const target = station ? state.data.stations.find((item) => item.id === station) : null;
  if (station && !target) return;
  state.editingSession = null;
  form.reset();
  document.querySelector('#modal-eyebrow').textContent = 'NEUE SESSION';
  document.querySelector('#modal-subtitle').textContent = station ? 'Spielzeit startet direkt mit 60 Minuten.' : 'Wartet hier, bis eine Station zugewiesen wird.';
  document.querySelector('#session-id').value = '';
  state.targetStation = station || null;
  document.querySelector('#station-id').value = station || '';
  document.querySelector('#session-status').value = station ? 'active' : 'waiting';
  document.querySelector('#modal-station').textContent = target?.name || 'Warteraum';
  document.querySelector('#submit-session').innerHTML = station ? 'Session starten <span aria-hidden="true">→</span>' : 'In Warteliste aufnehmen <span aria-hidden="true">→</span>';
  document.querySelector('#form-error').textContent = '';
  document.querySelector('#delete-session').hidden = true;
  modal.showModal();
  document.querySelector('#player-name').focus();
}

function openEditModal(id) {
  const person = [...state.data.stations.flatMap((room) => room.sessions), ...state.data.pause, ...state.data.waiting, ...state.data.left].find((item) => item.id === Number(id));
  if (!person) return;
  state.editingSession = person;
  form.reset();
  document.querySelector('#modal-eyebrow').textContent = 'PERSON BEARBEITEN';
  document.querySelector('#modal-subtitle').textContent = 'Spiel und Profildaten können angepasst werden.';
  document.querySelector('#session-id').value = person.id;
  document.querySelector('#station-id').value = person.station || '';
  document.querySelector('#modal-station').textContent = person.name;
  form.elements.name.value = person.name;
  form.querySelector(`[name="ageGroup"][value="${person.ageGroup}"]`).checked = true;
  form.querySelector(`[name="gender"][value="${person.gender}"]`).checked = true;
  form.elements.over16.checked = person.over16;
  form.elements.game.value = person.game;
  document.querySelector('#form-error').textContent = '';
  document.querySelector('#delete-session').hidden = false;
  document.querySelector('#submit-session').innerHTML = 'Speichern <span aria-hidden="true">→</span>';
  updateOver16Visibility();
  modal.showModal();
}

function updateOver16Visibility() {
  const selected = form.querySelector('[name="ageGroup"]:checked')?.value;
  document.querySelector('#over16-option').hidden = selected !== 'Ü12';
}

function wireDraggableElements() {
  document.querySelectorAll('[data-session]').forEach((element) => {
    element.addEventListener('dragstart', (event) => {
      event.dataTransfer.setData('text/plain', element.dataset.session);
      event.dataTransfer.effectAllowed = 'move';
    });
  });
  document.querySelectorAll('[data-game]').forEach((element) => {
    element.addEventListener('dragstart', (event) => {
      event.dataTransfer.setData('application/x-game', element.dataset.game);
      event.dataTransfer.effectAllowed = 'copy';
    });
  });
  document.querySelectorAll('[data-drop]').forEach((target) => {
    target.addEventListener('dragover', (event) => {
      event.preventDefault();
      target.classList.add('drag-over');
    });
    target.addEventListener('dragleave', (event) => {
      if (!target.contains(event.relatedTarget)) target.classList.remove('drag-over');
    });
    target.addEventListener('drop', async (event) => {
      event.preventDefault();
      target.classList.remove('drag-over');
      try {
        const dropTarget = event.target.closest('[data-drop]');
        if (target !== dropTarget) return;
        if (event.dataTransfer.types.includes('application/x-game')) {
          if (dropTarget.dataset.drop !== 'user') return;
          const game = event.dataTransfer.getData('application/x-game');
          await request(`/api/sessions/${dropTarget.dataset.id}/game`, { method: 'POST', body: JSON.stringify({ game }) });
          await refresh();
          return;
        }
        const id = Number(event.dataTransfer.getData('text/plain'));
        if (!id) return;
        const roomTarget = dropTarget.dataset.drop === 'user' ? dropTarget.closest('.station-card') : dropTarget;
        if (roomTarget?.dataset.drop === 'pause') await request(`/api/sessions/${id}/pause`, { method: 'POST' });
        else if (roomTarget?.dataset.drop === 'station') await request(`/api/sessions/${id}/assign`, { method: 'POST', body: JSON.stringify({ station: roomTarget.dataset.station }) });
        else if (roomTarget?.dataset.drop === 'waiting') await request(`/api/sessions/${id}/wait`, { method: 'POST' });
        else if (roomTarget?.dataset.drop === 'left') await request(`/api/sessions/${id}/finish`, { method: 'POST' });
        await refresh();
      } catch (error) { showToast(error.message); }
    });
  });
}

grid.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const { action, station, id, minutes } = button.dataset;
  if (action === 'add') openModal(station);
  if (action === 'edit') openEditModal(id);
  if (action === 'pause') {
    try { await request(`/api/sessions/${id}/pause`, { method: 'POST' }); await refresh(); }
    catch (error) { showToast(error.message); }
  }
  if (action === 'adjust') {
    try { await request(`/api/sessions/${id}/adjust`, { method: 'POST', body: JSON.stringify({ minutes: Number(minutes) }) }); await refresh(); }
    catch (error) { showToast(error.message); }
  }
  if (action === 'finish') {
    try { await request(`/api/sessions/${id}/finish`, { method: 'POST' }); await refresh(); }
    catch (error) { showToast(error.message); }
  }
});

document.querySelector('#pause-list').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  try {
    if (button.dataset.action === 'edit') return openEditModal(button.dataset.id);
    if (button.dataset.action === 'adjust-pause') await request(`/api/sessions/${button.dataset.id}/adjust-pause`, { method: 'POST', body: JSON.stringify({ minutes: Number(button.dataset.minutes) }) });
    else if (button.dataset.action === 'wait') await request(`/api/sessions/${button.dataset.id}/wait`, { method: 'POST' });
    else return;
    await refresh();
  }
  catch (error) { showToast(error.message); }
});

document.querySelector('#waiting-list').addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  if (button.dataset.action === 'edit') return openEditModal(button.dataset.id);
  if (button.dataset.action !== 'choose') return;
  const person = state.data.waiting.find((entry) => entry.id === Number(button.dataset.id));
  const station = state.data.stations[0];
  request(`/api/sessions/${person.id}/assign`, { method: 'POST', body: JSON.stringify({ station: station.id }) })
    .then(refresh).catch((error) => showToast(error.message));
});

document.querySelector('#left-list').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  if (button.dataset.action === 'edit') return openEditModal(button.dataset.id);
  if (button.dataset.action === 'toggle-left') { state.showAllLeft = !state.showAllLeft; return render(); }
  try { await request(`/api/sessions/${button.dataset.id}/wait`, { method: 'POST' }); await refresh(); }
  catch (error) { showToast(error.message); }
});

document.querySelector('#game-tags').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action="delete-game"]');
  if (!button) return;
  const game = button.closest('[data-game]').dataset.game;
  if (!window.confirm(`Spiel „${game}“ aus der Liste löschen?`)) return;
  try { await request(`/api/games/${encodeURIComponent(game)}`, { method: 'DELETE' }); await refresh(); }
  catch (error) { showToast(error.message); }
});

document.querySelector('#delete-session').addEventListener('click', async () => {
  const person = state.editingSession;
  if (!person || !window.confirm(`„${person.name}“ endgültig löschen? Der Eintrag taucht dann auch nicht im Tagesexport auf.`)) return;
  try {
    await request(`/api/sessions/${person.id}`, { method: 'DELETE' });
    modal.close();
    state.editingSession = null;
    await refresh();
  } catch (error) { document.querySelector('#form-error').textContent = error.message; }
});

// Rooms: drag the name bar to move, the corner to resize. Saved on release.
function gridCellAt(x, y) {
  const rect = grid.getBoundingClientRect();
  const style = getComputedStyle(grid);
  const pick = (tracks, gap, offset, extra) => {
    const sizes = tracks.split(' ').map(parseFloat);
    let edge = 0;
    for (let index = 0; index < sizes.length; index += 1) {
      edge += sizes[index] + gap;
      if (offset < edge) return index + 1;
    }
    return sizes.length + extra; // below the last row: open a new one
  };
  return {
    col: Math.min(8, Math.max(1, pick(style.gridTemplateColumns, parseFloat(style.columnGap) || 0, x - rect.left, 0))),
    row: Math.min(30, Math.max(1, pick(style.gridTemplateRows, parseFloat(style.rowGap) || 0, y - rect.top, 1)))
  };
}

const overlaps = (a, b) => a.gridColumn < b.gridColumn + b.columnSpan && b.gridColumn < a.gridColumn + a.columnSpan && a.gridRow < b.gridRow + b.rowSpan && b.gridRow < a.gridRow + a.rowSpan;

// Keeps `fixed` where it is and shifts every room that collides (directly or in a chain) downward.
// Returns only the rooms that moved.
function pushDown(fixed, rooms) {
  const settled = [fixed];
  const moved = [];
  for (const original of [...rooms].sort((a, b) => a.gridRow - b.gridRow || a.gridColumn - b.gridColumn)) {
    const room = { ...original };
    let blocker;
    while ((blocker = settled.find((entry) => overlaps(entry, room)))) room.gridRow = blocker.gridRow + blocker.rowSpan;
    settled.push(room);
    if (room.gridRow !== original.gridRow) moved.push(room);
  }
  return moved;
}

const saveRoom = (room) => request(`/api/rooms/${room.id}`, { method: 'PUT', body: JSON.stringify(room) });

grid.addEventListener('pointerdown', (event) => {
  const handle = event.target.closest('[data-move], [data-resize]');
  if (!handle || event.button !== 0 || matchMedia('(max-width: 1120px)').matches) return; // small screens auto-flow the grid
  const mode = handle.dataset.move ? 'move' : 'resize';
  const room = state.data.stations.find((entry) => entry.id === (handle.dataset.move || handle.dataset.resize));
  const card = handle.closest('.station-card');
  const next = { ...room };
  event.preventDefault();
  handle.setPointerCapture(event.pointerId);
  state.dragging = true;
  card.classList.add('room-dragging');
  const onMove = (moveEvent) => {
    const cell = gridCellAt(moveEvent.clientX, moveEvent.clientY);
    if (mode === 'move') { next.gridColumn = cell.col; next.gridRow = cell.row; }
    else { next.columnSpan = Math.max(1, cell.col - room.gridColumn + 1); next.rowSpan = Math.max(1, cell.row - room.gridRow + 1); }
    card.style.setProperty('--room-col', next.gridColumn);
    card.style.setProperty('--room-row', next.gridRow);
    card.style.setProperty('--room-colspan', next.columnSpan);
    card.style.setProperty('--room-rowspan', next.rowSpan);
  };
  const onUp = async () => {
    handle.removeEventListener('pointermove', onMove);
    state.dragging = false;
    card.classList.remove('room-dragging');
    const changed = ['gridColumn', 'gridRow', 'columnSpan', 'rowSpan'].some((key) => next[key] !== room[key]);
    try {
      if (changed) {
        const others = state.data.stations.filter((entry) => entry.id !== room.id);
        // Dropped onto another room's corner: swap places, if both still fit.
        const other = mode === 'move' && others.find((entry) => entry.gridColumn === next.gridColumn && entry.gridRow === next.gridRow);
        const swapped = other && { ...other, gridColumn: room.gridColumn, gridRow: room.gridRow };
        const swapFits = swapped && !overlaps(next, swapped) && others.every((entry) => entry.id === other.id || (!overlaps(entry, next) && !overlaps(entry, swapped)));
        // Otherwise: whatever is in the way gets pushed down.
        const moved = swapFits ? [swapped] : pushDown(next, others);
        for (const entry of moved) await saveRoom(entry);
        await saveRoom(next);
      }
    } catch (error) { showToast(error.message); }
    await refresh();
  };
  handle.addEventListener('pointermove', onMove);
  handle.addEventListener('pointerup', onUp, { once: true });
  handle.addEventListener('pointercancel', onUp, { once: true });
});

document.querySelector('#reset-layout').addEventListener('click', async () => {
  if (!window.confirm('Alle Räume wieder in der Originalanordnung platzieren?')) return;
  try { await request('/api/rooms/reset-layout', { method: 'POST' }); await refresh(); showToast('Anordnung zurückgesetzt.'); }
  catch (error) { showToast(error.message); }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(form).entries());
  payload.over16 = form.elements.over16.checked;
  if (!payload.station) payload.station = null;
  const sessionId = payload.sessionId;
  delete payload.sessionId;
  try {
    if (sessionId) await request(`/api/sessions/${sessionId}`, { method: 'PATCH', body: JSON.stringify(payload) });
    else await request('/api/sessions', { method: 'POST', body: JSON.stringify(payload) });
    form.reset();
    modal.close();
    state.editingSession = null;
    await refresh();
  } catch (error) {
    document.querySelector('#form-error').textContent = error.message;
  }
});

document.querySelector('#close-modal').addEventListener('click', () => modal.close());
document.querySelector('#cancel-modal').addEventListener('click', () => modal.close());
document.querySelector('#add-waiting-person').addEventListener('click', () => openModal(null));
form.querySelectorAll('[name="ageGroup"]').forEach((radio) => radio.addEventListener('change', updateOver16Visibility));

document.querySelector('#player-game').addEventListener('focus', async () => {
  try {
    const response = await request('/api/games');
    const games = await response.json();
    document.querySelector('#game-options').innerHTML = games.map((game) => `<option value="${escapeHtml(game)}">`).join('');
  } catch { /* suggestions are optional */ }
});

document.querySelector('#close-day').addEventListener('click', async () => {
  const confirmed = window.confirm('Tagesabschluss: Namen aller heutigen Sessions werden unwiderruflich anonymisiert. Danach wird der CSV-Export heruntergeladen. Fortfahren?');
  if (!confirmed) return;
  const button = document.querySelector('#close-day');
  button.classList.add('is-loading');
  try {
    const response = await request('/api/day-close', { method: 'POST' });
    const blob = await response.blob();
    const disposition = response.headers.get('Content-Disposition') || '';
    const filename = disposition.match(/filename="(.+)"/)?.[1] || 'spielzeiten.csv';
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    URL.revokeObjectURL(link.href);
    showToast(`Tagesabschluss abgeschlossen. CSV gespeichert in ${decodeURIComponent(response.headers.get('X-Saved-To') || 'exporte')}.`);
    await refresh();
  } catch (error) { showToast(error.message); }
  finally { button.classList.remove('is-loading'); }
});

async function loadGames() {
  try {
    const response = await request('/api/games');
    const games = await response.json();
    document.querySelector('#game-options').innerHTML = games.map((game) => `<option value="${escapeHtml(game)}">`).join('');
  } catch { /* suggestions are optional */ }
}

function renderRoomEditor() {
  if (!state.data) return;
  document.querySelector('#default-games').value = state.data.defaultGames.join('\n');
  document.querySelector('#room-editor-list').innerHTML = state.data.stations.map((room) => `<article class="room-editor-row" data-room-id="${escapeHtml(room.id)}">
    <label>Name<input name="name" value="${escapeHtml(room.name)}" maxlength="50" required></label>
    <label>Form<select name="shape"><option value="normal" ${room.shape === 'normal' ? 'selected' : ''}>Eckig</option><option value="circle" ${room.shape === 'circle' ? 'selected' : ''}>Kreis</option><option value="wide" ${room.shape === 'wide' ? 'selected' : ''}>Breit</option></select></label>
    <div class="room-editor-actions"><button class="room-save" type="button" data-action="save-room">Speichern</button><button class="room-delete" type="button" data-action="delete-room" title="Raum löschen">×</button></div>
  </article>`).join('');
}

document.querySelector('#open-editor').addEventListener('click', () => {
  renderRoomEditor();
  editor.showModal();
});
document.querySelector('#close-editor').addEventListener('click', () => editor.close());
document.querySelector('#close-editor-bottom').addEventListener('click', () => editor.close());
document.querySelector('#room-editor-list').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const row = button.closest('[data-room-id]');
  try {
    if (button.dataset.action === 'save-room') {
      const fields = Object.fromEntries([...row.querySelectorAll('input, select')].map((input) => [input.name, input.value]));
      await saveRoom({ ...state.data.stations.find((room) => room.id === row.dataset.roomId), ...fields });
    } else if (button.dataset.action === 'delete-room') {
      if (!window.confirm(`Raum „${row.querySelector('[name="name"]').value}“ löschen?`)) return;
      await request(`/api/rooms/${row.dataset.roomId}`, { method: 'DELETE' });
    }
    await refresh();
    renderRoomEditor();
  } catch (error) { showToast(error.message); }
});

document.querySelector('#add-room').addEventListener('click', async () => {
  const name = window.prompt('Name des neuen Raums');
  if (!name?.trim()) return;
  try { await request('/api/rooms', { method: 'POST', body: JSON.stringify({ name }) }); await refresh(); renderRoomEditor(); }
  catch (error) { showToast(error.message); }
});

document.querySelector('#save-games').addEventListener('click', async () => {
  const games = document.querySelector('#default-games').value.split('\n').map((game) => game.trim()).filter(Boolean);
  try { await request('/api/default-games', { method: 'PUT', body: JSON.stringify({ games }) }); await refresh(); renderRoomEditor(); showToast('Standardspiele gespeichert.'); }
  catch (error) { showToast(error.message); }
});

document.querySelector('#room-editor').addEventListener('close', refresh);

setInterval(() => {
  document.querySelectorAll('[data-timer]').forEach((element) => {
    const remaining = Number(element.dataset.remaining) - 1;
    element.dataset.remaining = String(remaining);
    element.textContent = formatTime(remaining);
    const bubble = element.closest('.person-bubble');
    bubble.classList.toggle('overtime', remaining <= 0);
    const card = element.closest('.station-card');
    const timers = [...card.querySelectorAll('[data-timer]')];
    card.classList.toggle('overtime', timers.length > 0 && timers.every((timer) => Number(timer.dataset.remaining) <= 0));
    if (remaining > 0) {
      const ratio = Math.max(0, Math.min(1, remaining / 3600));
      const hue = 165 - (1 - ratio) * 112;
      const saturation = 31 + (1 - ratio) * 14;
      const lightness = 95 - (1 - ratio) * 13;
      card.style.setProperty('--station-tint', `hsl(${hue} ${saturation}% ${lightness}%)`);
    }
    const label = bubble.querySelector('.timer-label'); // this person's label, not the room's first one
    label.textContent = remaining <= 0 ? 'Overtime' : 'Restzeit';
  });
  document.querySelectorAll('[data-pause-timer]').forEach((element) => {
    const [mins, secs] = element.textContent.split(':').map(Number);
    if (Number.isFinite(mins) && Number.isFinite(secs)) element.textContent = formatTime(Math.max(0, mins * 60 + secs - 1));
  });
}, 1000);

async function checkReminder() {
  try {
    const info = await (await request('/api/reminder')).json();
    document.querySelector('#lan-url').textContent = info.lanUrls.length ? `Leseansicht im LAN: ${info.lanUrls[0]}` : '';
    document.querySelector('#reminder-link').href = `/statistik?from=${info.from}&to=${info.to}`;
    document.querySelector('#reminder').hidden = !info.due || sessionStorage.getItem('reminder-later') === info.to;
  } catch { /* reminder is optional */ }
}
document.querySelector('#reminder-later').addEventListener('click', async () => {
  const info = await (await request('/api/reminder')).json();
  sessionStorage.setItem('reminder-later', info.to); // hidden until the browser is restarted
  document.querySelector('#reminder').hidden = true;
});

loadGames();
checkReminder();
refresh();
setInterval(refresh, 15000);