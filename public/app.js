const state = { data: null, targetStation: null, editingSession: null, toastTimer: null };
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
    <div class="station-top"><p class="station-name">${escapeHtml(station.name)}</p><span class="station-indicator"></span></div>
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
  if (!data) return;
  document.querySelector('#current-date').textContent = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${data.date}T12:00:00`));
  document.querySelector('#active-count').textContent = data.summary.active;
  document.querySelector('#pause-count').textContent = data.summary.pause;
  document.querySelector('#waiting-count').textContent = data.summary.waiting;
  document.querySelector('#pause-total').textContent = data.pause.length;
  document.querySelector('#waiting-total').textContent = data.waiting.length;
  grid.innerHTML = data.stations.map(renderStation).join('');
  document.querySelector('#game-tags').innerHTML = data.games.map((game) => `<button class="game-tag ${data.defaultGames.includes(game) ? 'default-game' : ''}" type="button" draggable="true" data-game="${escapeHtml(game)}">${escapeHtml(game)}${data.defaultGames.includes(game) ? '<span title="Standardspiel">·</span>' : ''}</button>`).join('') || '<span class="queue-empty">Noch keine Spiele gespeichert.</span>';
  document.querySelector('#pause-list').innerHTML = data.pause.length ? data.pause.map((person) => renderPerson(person, 'pause')).join('') : '<div class="queue-empty">Niemand macht gerade Pause.</div>';
  document.querySelector('#waiting-list').innerHTML = data.waiting.length ? data.waiting.map((person) => renderPerson(person, 'waiting')).join('') : '<div class="queue-empty">Der Warteraum ist leer.</div>';
  wireDraggableElements();
}

async function refresh() {
  try {
    const response = await request('/api/state');
    state.data = await response.json();
    render();
  } catch (error) {
    showToast(error.message);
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
  modal.showModal();
  document.querySelector('#player-name').focus();
}

function openEditModal(id) {
  const person = [...state.data.stations.flatMap((room) => room.sessions), ...state.data.pause, ...state.data.waiting].find((item) => item.id === Number(id));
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
    showToast('Tagesabschluss abgeschlossen. CSV wurde heruntergeladen.');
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
    <label>Spalte<input name="gridColumn" type="number" min="1" max="8" value="${room.gridColumn}"></label>
    <label>Reihe<input name="gridRow" type="number" min="1" max="8" value="${room.gridRow}"></label>
    <label>Breite<input name="columnSpan" type="number" min="1" max="8" value="${room.columnSpan}"></label>
    <label>Höhe<input name="rowSpan" type="number" min="1" max="8" value="${room.rowSpan}"></label>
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
      await request(`/api/rooms/${row.dataset.roomId}`, { method: 'PUT', body: JSON.stringify(fields) });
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
    const label = card.querySelector('.timer-label');
    label.textContent = remaining <= 0 ? 'Overtime' : 'Restzeit';
  });
  document.querySelectorAll('[data-pause-timer]').forEach((element) => {
    const [mins, secs] = element.textContent.split(':').map(Number);
    if (Number.isFinite(mins) && Number.isFinite(secs)) element.textContent = formatTime(Math.max(0, mins * 60 + secs - 1));
  });
}, 1000);

loadGames();
refresh();
setInterval(refresh, 15000);