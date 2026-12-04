const view = { data: null, offset: 0 };
const devMode = new URLSearchParams(location.search).get('data'); // dev-only stress test, see dev-fixtures.js
const devFixtures = devMode ? import('/dev-fixtures.js') : null;
devFixtures?.then((module) => module.mountToggle(devMode));
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const clock = (time) => new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' }).format(time);

function countdown(ms) {
  const seconds = Math.round(Math.abs(ms) / 1000);
  const text = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return ms < 0 ? `+${text}` : text;
}

function render() {
  const data = view.data;
  if (!data) return;
  const now = Date.now() + view.offset; // server clock, so other PCs with a wrong clock still show correct times
  document.querySelector('#date').textContent = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${data.date}T12:00:00`));
  document.querySelector('#active').textContent = data.summary.active;
  document.querySelector('#pause').textContent = data.summary.pause;
  document.querySelector('#waiting').textContent = data.summary.waiting;
  document.querySelector('#rows').innerHTML = data.people.map((person) => {
    const left = person.changesAt === null ? null : person.changesAt - now;
    const what = person.status === 'spielt' ? (left <= 0 ? 'Spielzeit abgelaufen' : 'Spielzeit endet') : person.status === 'Pause' ? 'Pause endet' : 'wartet auf Platz';
    const rowClass = left === null ? '' : left <= 0 ? 'over' : left <= 5 * 60000 ? 'soon' : '';
    return `<tr class="${rowClass}">
      <td class="clock">${left === null ? '–' : clock(new Date(person.changesAt))}</td>
      <td class="countdown">${left === null ? '' : countdown(left)}</td>
      <td class="name">${escapeHtml(person.name)}</td>
      <td><span class="badge ${person.status}">${escapeHtml(person.status)}</span> ${what}</td>
      <td class="hide-sm">${escapeHtml(person.place || '')}</td>
    </tr>`;
  }).join('') || '<tr><td colspan="5" class="empty">Gerade ist niemand da.</td></tr>';
}

async function refresh() {
  try {
    const data = devMode && devMode !== 'demo' ? (await devFixtures).overview(devMode) : await (await fetch('/api/overview')).json();
    view.offset = data.now - Date.now();
    view.data = data;
    render();
  } catch { /* keep last data on network hiccups */ }
}

refresh();
setInterval(refresh, 10000);
setInterval(render, 1000);
