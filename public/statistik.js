const devMode = new URLSearchParams(location.search).get('data'); // dev-only stress test, see dev-fixtures.js
const devFixtures = devMode ? import('/dev-fixtures.js') : null;
devFixtures?.then((module) => module.mountToggle(devMode));
const fromInput = document.querySelector('#from');
const toInput = document.querySelector('#to');
const status = document.querySelector('#status');
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const iso = (date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const number = new Intl.NumberFormat('de-DE');
const n = (value) => number.format(value);
const hours = (minutes) => `${n(Math.floor(minutes / 60))} h ${String(minutes % 60).padStart(2, '0')} min`;
const dayLabel = (date) => new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(`${date}T12:00:00`));

function setRange(kind) {
  const today = new Date();
  const start = new Date(today);
  if (kind === 'week') start.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  if (kind === 'month') start.setDate(1);
  if (kind === 'year') start.setMonth(0, 1);
  fromInput.value = iso(start);
  toInput.value = iso(today);
}

const row = (label, entry) => `<tr><td>${label}</td>${['sessions', 'u12', 'ue12', 'ue16', 'm', 'w', 'd'].map((key) => `<td>${n(entry[key])}</td>`).join('')}<td>${hours(entry.minutes)}</td></tr>`;

async function load() {
  if (!fromInput.value || !toInput.value) return;
  let data;
  if (devMode && devMode !== 'demo') data = (await devFixtures).stats(devMode, fromInput.value, toInput.value);
  else {
    const response = await fetch(`/api/stats?from=${fromInput.value}&to=${toInput.value}`);
    data = await response.json();
    if (!response.ok) { status.textContent = data.error; return; }
  }
  const visitDays = data.days.length;
  document.querySelector('#tiles').innerHTML = [
    [n(data.total.sessions), 'Besuche'],
    [n(visitDays), 'Öffnungstage mit Besuch'],
    [visitDays ? new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(data.total.sessions / visitDays) : '0', 'Besuche pro Tag'],
    [hours(data.total.minutes), 'Spielzeit gesamt'],
    [`${n(data.total.u12)} / ${n(data.total.ue12)}`, 'U12 / Ü12'],
    [`${n(data.total.m)} / ${n(data.total.w)} / ${n(data.total.d)}`, 'm / w / d']
  ].map(([value, label]) => `<div class="tile"><strong>${value}</strong><span>${label}</span></div>`).join('');
  document.querySelector('#days').innerHTML = data.days.map((day) => row(dayLabel(day.date), day)).join('') || '<tr><td colspan="9" class="empty">Keine Daten in diesem Zeitraum.</td></tr>';
  document.querySelector('#total').innerHTML = data.days.length ? row('Summe', data.total) : '';
  document.querySelector('#games').innerHTML = data.games.map((game) => `<tr><td>${escapeHtml(game.game)}</td><td>${n(game.count)}</td></tr>`).join('') || '<tr><td colspan="2" class="empty">Keine Spiele erfasst.</td></tr>';
}

document.querySelectorAll('[data-range]').forEach((button) => button.addEventListener('click', () => { setRange(button.dataset.range); load(); }));
fromInput.addEventListener('change', load);
toInput.addEventListener('change', load);

document.querySelector('#export').addEventListener('click', async () => {
  if (!window.confirm('Export: Namen vergangener Tage im Zeitraum werden dabei endgültig anonymisiert (heutige erst beim Tagesabschluss). Fortfahren?')) return;
  const response = await fetch('/api/stats/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: fromInput.value, to: toInput.value }) });
  if (!response.ok) { status.textContent = (await response.json()).error; return; }
  const blob = await response.blob();
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = response.headers.get('Content-Disposition').match(/filename="(.+)"/)[1];
  link.click();
  URL.revokeObjectURL(link.href);
  status.textContent = `Gespeichert in ${decodeURIComponent(response.headers.get('X-Saved-To'))} und heruntergeladen.`;
});

const params = new URLSearchParams(location.search);
if (params.get('from') && params.get('to')) { fromInput.value = params.get('from'); toInput.value = params.get('to'); }
else setRange('week');
load();
