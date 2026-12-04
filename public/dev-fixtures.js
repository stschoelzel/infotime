// Dev-only stress data for the break-ui test. Loaded only when the URL has ?data=… (see app.js, ansicht.js, statistik.js).
// Never loaded in normal use. Modes: demo (real API), worst, empty, one, huge.

const rooms = [
  ['playstation', 'PlayStation', 1, 1, 1, 2], ['pc-1', 'PC 1', 2, 1, 1, 1], ['pc-2', 'PC 2', 2, 2, 1, 1], ['pc-3', 'PC 3', 2, 3, 1, 1],
  ['vr', 'VR-Station', 3, 2, 1, 1], ['pc-4', 'PC 4', 2, 4, 1, 1], ['pc-5', 'PC 5', 2, 5, 1, 1], ['nintendo', 'Nintendo', 1, 4, 1, 2],
  ['projekt-pc', 'Projekt-PC', 4, 4, 1, 2], ['pc-6', 'PC 6', 5, 1, 1, 2], ['pc-7', 'PC 7', 5, 3, 1, 2]
].map(([id, name, gridColumn, gridRow, columnSpan, rowSpan]) => ({ id, name, gridColumn, gridRow, columnSpan, rowSpan, shape: 'normal' }));

let nextId = 1;
function person(name, extra = {}) {
  const ageGroup = extra.ageGroup || 'Ü12';
  const over16 = Boolean(extra.over16);
  return {
    id: nextId++, name, age: 12, ageGroup, over16, ageLabel: `${ageGroup}${over16 ? ' · Ü16' : ''}`, gender: 'm', game: '', station: null,
    status: 'active', remainingSeconds: 3600, overtimeSeconds: 0, pauseRemainingSeconds: 1800, playedSeconds: 0, visitedToday: true, anonymized: false, ...extra
  };
}

// Plausible names for a German youth centre, plus the form's own 80-character limit.
const longName = 'Maximilian Konstantin Friedrich-Wilhelm von Hohenzollern-Sigmaringen-Wettstein'.slice(0, 80);
const worstGames = [
  'The Legend of Zelda: Tears of the Kingdom', 'EA SPORTS FC™ 25', 'Minecraft', 'Super Smash Bros.™ Ultimate',
  'Counter-Strike 2', 'Geschicklichkeitsspielesammlung', 'Mario Kart 8 Deluxe', 'Fortnite', 'Rocket League', 'Among Us',
  'Just Dance 2025 Edition', 'Beat Saber', 'Animal Crossing: New Horizons', 'Overcooked! All You Can Eat', 'Roblox',
  'League of Legends', 'Brawl Stars', 'Stardew Valley', 'It Takes Two', 'Pokémon Karmesin', 'GTA V (nur Ü16!)',
  'Hogwarts Legacy', 'Valorant', 'Splatoon 3', 'Tetris® Effect: Connected', 'Ori and the Will of the Wisps',
  'Super Mario Bros. Wonder – Nintendo Switch 2 Edition + Meetup in Bellabel Park', '<b>Leon</b>s Spiel & Co'
];

function worst() {
  nextId = 1;
  const at = (station, list) => list.map((entry) => ({ ...entry, station, status: 'active' }));
  const byStation = {
    playstation: at('playstation', [
      person('Aleksandra Wiśniewska-Kowalczyk', { game: worstGames[0], remainingSeconds: 2950 }),
      person('Jo', { ageGroup: 'U12', game: 'Mario Kart 8 Deluxe', remainingSeconds: 3 }),
      person('Şeyma-Nur Yılmaz-Öztürk', { game: worstGames[26], remainingSeconds: -5400, gender: 'w' }),
      person('J', { ageGroup: 'U12', game: '', remainingSeconds: 7500 }),
      person('Đặng Thị Ngọc Hân', { game: 'Just Dance 2025 Edition', remainingSeconds: 1200, gender: 'w' })
    ]),
    'pc-1': at('pc-1', [person(longName, { over16: true, game: 'Counter-Strike 2', remainingSeconds: -59940 })]),
    'pc-2': at('pc-2', [person('Mohammed-Ali Abdelrahman', { game: 'Geschicklichkeitsspielesammlung', remainingSeconds: 600 }), person('Konstantin Oberhauser-Wettstein', { game: worstGames[27], remainingSeconds: 35 })]),
    vr: at('vr', [person('🦊 Fox', { game: 'Beat Saber', remainingSeconds: 1800, gender: 'd' })]),
    nintendo: at('nintendo', [person('<b>Leon</b> & Co', { ageGroup: 'U12', game: 'Splatoon 3', remainingSeconds: 3599 })])
  };
  const stations = rooms.map((room) => ({ ...room, sessions: byStation[room.id] || [] }));
  stations.find((room) => room.id === 'projekt-pc').name = 'Projekt-PC (Medienwerkstatt, hinten links am Fens'; // 50 chars, the editor limit
  stations.find((room) => room.id === 'pc-7').name = 'Gruppenraumspielekonsolenstation';
  const pause = [
    person('Christopher-Alexander Montgomery', { status: 'pause', pauseRemainingSeconds: 0, game: 'Fortnite' }),
    person('Lia', { status: 'pause', ageGroup: 'U12', pauseRemainingSeconds: 1800 + 6 * 300, game: worstGames[26] }),
    person(longName, { status: 'pause', pauseRemainingSeconds: 59, game: '' })
  ];
  const waiting = [
    person('Ólafur Darri Ólafsson', { status: 'waiting', visitedToday: false, game: '' }),
    person('Emilia-Sophie Schmidt-Rottluff', { status: 'waiting', visitedToday: true, game: worstGames[0] }),
    person('Ben', { status: 'waiting', ageGroup: 'U12', visitedToday: false }),
    person('Ben', { status: 'waiting', ageGroup: 'U12', visitedToday: true, game: 'Roblox' }),
    person(longName, { status: 'waiting', visitedToday: false, over16: true, game: worstGames[26] })
  ];
  const left = [
    person('Friedrich-Wilhelm Hohenzollern-Sigmaringen', { status: 'completed', playedSeconds: 3600 * 7 + 1800, game: worstGames[26] }),
    person('Jo', { status: 'completed', playedSeconds: 0 }),
    person('🦊 Fox', { status: 'completed', playedSeconds: 59 })
  ];
  const active = stations.flatMap((room) => room.sessions).length;
  return state(stations, pause, waiting, left, worstGames, worstGames.slice(0, 10), active);
}

function state(stations, pause, waiting, left, games, defaultGames, active) {
  return { date: new Date().toISOString().slice(0, 10), stations, pause, waiting, left, games, defaultGames, summary: { active, pause: pause.length, waiting: waiting.length } };
}

function empty() {
  return state(rooms.map((room) => ({ ...room, sessions: [] })), [], [], [], [], [], 0);
}

function one() {
  nextId = 1;
  const stations = rooms.map((room) => ({ ...room, sessions: room.id === 'pc-1' ? [person('Emma', { station: 'pc-1', game: 'Minecraft', remainingSeconds: 2400 })] : [] }));
  return state(stations, [person('Noah', { status: 'pause', pauseRemainingSeconds: 900 })], [person('Mia', { status: 'waiting', visitedToday: false })], [person('Leon', { status: 'completed', playedSeconds: 60 })], ['Minecraft'], ['Minecraft'], 1);
}

// A very busy open day: ~120 visitors over the afternoon.
function huge() {
  nextId = 1;
  const first = ['Leon', 'Emma', 'Noah', 'Mia', 'Elias', 'Sophia', 'Paul', 'Hannah', 'Ben', 'Lina', 'Finn', 'Emilia', 'Luca', 'Marie', 'Jonas', 'Lea', 'Yusuf', 'Aylin', 'Mats', 'Zoe'];
  const name = (index) => `${first[index % first.length]} ${String.fromCharCode(65 + (index % 26))}.`;
  const stations = rooms.map((room, roomIndex) => ({ ...room, sessions: Array.from({ length: room.rowSpan > 1 ? 4 : 2 }, (_, index) => person(name(roomIndex * 4 + index), { station: room.id, game: worstGames[(roomIndex + index) % 25], remainingSeconds: 3600 - (roomIndex * 400 + index * 97) })) }));
  const pause = Array.from({ length: 14 }, (_, index) => person(name(index + 40), { status: 'pause', pauseRemainingSeconds: 1800 - index * 120 }));
  const waiting = Array.from({ length: 25 }, (_, index) => person(name(index + 60), { status: 'waiting', visitedToday: index % 3 === 0 }));
  const left = Array.from({ length: 60 }, (_, index) => person(name(index + 90), { status: 'completed', playedSeconds: 600 + index * 97 }));
  return state(stations, pause, waiting, left, worstGames.slice(0, 25), worstGames.slice(0, 10), stations.flatMap((room) => room.sessions).length);
}

const builders = { worst, empty, one, huge };
export function dashboardState(mode) { return builders[mode](); }

export function overview(mode) {
  const data = builders[mode]();
  const now = Date.now();
  const names = new Map(data.stations.map((room) => [room.id, room.name]));
  const people = [
    ...data.stations.flatMap((room) => room.sessions).map((entry) => ({ name: entry.name, status: 'spielt', place: names.get(entry.station), changesAt: now + entry.remainingSeconds * 1000 })),
    ...data.pause.map((entry) => ({ name: entry.name, status: 'Pause', place: 'Pausenraum', changesAt: now + entry.pauseRemainingSeconds * 1000 })),
    ...data.waiting.map((entry) => ({ name: entry.name, status: 'wartet', place: 'Warteraum', changesAt: null }))
  ].sort((a, b) => (a.changesAt ?? Infinity) - (b.changesAt ?? Infinity));
  return { now, date: data.date, people, summary: data.summary };
}

export function stats(mode, from, to) {
  if (mode === 'empty') return { from, to, total: blank(), days: [], games: [] };
  const dayCount = mode === 'one' ? 1 : mode === 'huge' ? 250 : 5;
  const days = Array.from({ length: dayCount }, (_, index) => {
    const date = new Date(Date.now() - (dayCount - 1 - index) * 86400000).toISOString().slice(0, 10);
    const sessions = mode === 'one' ? 1 : mode === 'huge' ? 80 + (index % 50) : [0, 1, 147, 12, 38][index];
    return { date, sessions, u12: Math.floor(sessions / 2), ue12: sessions - Math.floor(sessions / 2), ue16: Math.floor(sessions / 5), m: Math.ceil(sessions / 2), w: Math.floor(sessions / 3), d: sessions - Math.ceil(sessions / 2) - Math.floor(sessions / 3), minutes: sessions * 61 };
  });
  const total = days.reduce((sum, day) => { for (const key of Object.keys(sum)) sum[key] += day[key]; return sum; }, blank());
  const games = (mode === 'one' ? ['Minecraft'] : mode === 'huge' ? [...worstGames, ...Array.from({ length: 60 }, (_, index) => `Indie-Spiel Nr. ${index + 1}`)] : worstGames)
    .map((game, index) => ({ game, count: mode === 'one' ? 1 : Math.max(1, 12847 - index * 911) }));
  return { from, to, total, days, games };
}

function blank() { return { sessions: 0, u12: 0, ue12: 0, ue16: 0, m: 0, w: 0, d: 0, minutes: 0 }; }

// Dev toggle: plain chrome, bottom-center, switches the ?data= param.
export function mountToggle(current) {
  const bar = document.createElement('div');
  bar.setAttribute('style', 'position:fixed;left:50%;bottom:14px;z-index:9999;transform:translateX(-50%);display:flex;gap:2px;padding:3px;border-radius:999px;background:#e5e7eb;font:12px system-ui,sans-serif;box-shadow:0 2px 10px #0002');
  for (const [mode, label] of [['demo', 'Demo data'], ['worst', 'Worst case'], ['empty', 'Leer'], ['one', 'Eins'], ['huge', 'Viel los']]) {
    const link = document.createElement('a');
    const url = new URL(location.href);
    url.searchParams.set('data', mode);
    link.href = url;
    link.textContent = label;
    link.setAttribute('style', `padding:5px 12px;border-radius:999px;color:#111;text-decoration:none;${mode === current ? 'background:#fff;font-weight:600' : ''}`);
    bar.append(link);
  }
  document.body.append(bar);
}
