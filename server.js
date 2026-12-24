// TypingSprint battle backend: POST /api/battles, GET /api/battles/:code,
// WebSocket /ws (battle:join/ready/switch_team/start_request/progress/rematch),
// plus career leaderboard stubs. Serves ./public if present, else proxies the
// existing static site so the game and API share one origin.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const UPSTREAM = process.env.UPSTREAM || 'https://typingsprint.unaux.com';
const rooms = new Map();
const career = [];

const TEXTS = {
  english: {
    easy: 'the quick brown fox jumps over the lazy dog and runs through the green field under the bright sun',
    medium: 'practice makes progress every single day because small efforts repeated with patience build real skill over time',
    hard: 'extraordinary determination transforms ordinary moments into remarkable achievements when discipline meets consistent deliberate practice daily',
  },
  roman_urdu: {
    easy: 'mehnat karne wala kabhi haar nahi maanta aur har din thoda thoda aage barhta rehta hai',
    medium: 'waqt ki qadar karne wale log zindagi mein kamyabi hasil karte hain kyun ke har lamha qeemti hota hai',
    hard: 'mustaqil mizaji aur sabr ke saath ki gayi mehnat insaan ko manzil tak pohanchati hai chahe raasta kitna hi mushkil ho',
  },
  urdu: {
    easy: 'محنت کرنے والا کبھی ہار نہیں مانتا اور ہر دن تھوڑا تھوڑا آگے بڑھتا رہتا ہے',
    medium: 'وقت کی قدر کرنے والے لوگ زندگی میں کامیابی حاصل کرتے ہیں کیونکہ ہر لمحہ قیمتی ہوتا ہے',
    hard: 'مستقل مزاجی اور صبر کے ساتھ کی گئی محنت انسان کو منزل تک پہنچاتی ہے چاہے راستہ کتنا ہی مشکل ہو',
  },
};

function makeText(language, difficulty, durationSeconds) {
  const base = (TEXTS[language] || TEXTS.english)[difficulty] || TEXTS.english.medium;
  const words = base.split(' ');
  const target = Math.max(30, Math.round(durationSeconds * 1.2));
  const out = [];
  let i = Math.floor(Math.random() * words.length);
  while (out.length < target) { out.push(words[i % words.length]); i += 1 + Math.floor(Math.random() * 3); }
  return out.join(' ');
}

function newCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code;
  do { code = Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join(''); }
  while (rooms.has(code));
  return code;
}
const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

function publicRoom(room) {
  const now = Date.now();
  let elapsedMs = 0, remainingSeconds = room.config.durationSeconds, countdownSeconds = 0;
  if (room.status === 'countdown') countdownSeconds = Math.max(0, Math.ceil((room.countdownEndsAt - now) / 1000));
  if (room.status === 'running' || room.status === 'finished') {
    elapsedMs = Math.min(room.config.durationSeconds * 1000, now - room.startedAt);
    remainingSeconds = Math.max(0, Math.ceil((room.startedAt + room.config.durationSeconds * 1000 - now) / 1000));
  }
  return {
    roomId: room.roomId, hostPlayerId: room.hostPlayerId, status: room.status,
    config: room.config, text: room.text, elapsedMs, remainingSeconds, countdownSeconds,
    winner: room.winner,
    players: [...room.players.values()].map(p => ({
      playerId: p.playerId, name: p.name, team: p.team, slot: p.slot, ready: p.ready,
      connected: p.connected, wpm: p.wpm, accuracy: p.accuracy,
      progressPct: p.progressPct, correctChars: p.correctChars,
    })),
  };
}

function broadcast(room) {
  const msg = JSON.stringify({ type: 'battle:state', room: publicRoom(room) });
  for (const p of room.players.values()) if (p.ws && p.ws.readyState === 1) p.ws.send(msg);
}

function teamCounts(room) {
  let a = 0, b = 0;
  for (const p of room.players.values()) (p.team === 'A' ? a++ : b++);
  return { a, b };
}

function finishRoom(room, reason) {
  if (room.status === 'finished') return;
  room.status = 'finished';
  clearInterval(room.tick);
  const byTeam = { A: [], B: [] };
  for (const p of room.players.values()) byTeam[p.team].push(p);
  const avg = arr => arr.length ? arr.reduce((s, p) => s + (p.wpm || 0), 0) / arr.length : 0;
  const avgA = avg(byTeam.A), avgB = avg(byTeam.B);
  const all = [...room.players.values()].sort((x, y) => (y.wpm || 0) - (x.wpm || 0));
  const mvp = all[0] || null;
  const tie = Math.abs(avgA - avgB) < 0.01;
  room.winner = {
    tie, reason,
    winningTeam: tie ? null : (avgA > avgB ? 'A' : 'B'),
    teamLabel: tie ? 'Tie' : `Team ${avgA > avgB ? 'A' : 'B'}`,
    avgWpm: Math.round(Math.max(avgA, avgB)),
    mvpPlayerId: mvp ? mvp.playerId : null,
    mvpName: mvp ? mvp.name : null,
    mvpWpm: mvp ? Math.round(mvp.wpm || 0) : 0,
  };
  broadcast(room);
}

function startCountdown(room) {
  if (room.status !== 'waiting') return;
  room.status = 'countdown';
  room.countdownEndsAt = Date.now() + 3000;
  room.text = makeText(room.config.language, room.config.difficulty, room.config.durationSeconds);
  for (const p of room.players.values()) { p.wpm = 0; p.accuracy = 100; p.progressPct = 0; p.correctChars = 0; p.completed = false; }
  room.winner = null;
  broadcast(room);
  room.tick = setInterval(() => {
    if (room.status === 'countdown' && Date.now() >= room.countdownEndsAt) {
      room.status = 'running'; room.startedAt = Date.now();
    }
    if (room.status === 'running' && Date.now() >= room.startedAt + room.config.durationSeconds * 1000) {
      finishRoom(room, 'time'); return;
    }
    broadcast(room);
  }, 500);
}

function maybeAutoStart(room) {
  const max = room.config.teamSize * 2;
  if (room.status === 'waiting' && room.players.size >= max &&
      [...room.players.values()].every(p => p.ready)) startCountdown(room);
}

function addPlayer(room, playerId, name, preferredTeam) {
  const { a, b } = teamCounts(room);
  let team = preferredTeam === 'B' ? 'B' : 'A';
  if (team === 'A' && a >= room.config.teamSize) team = 'B';
  if (team === 'B' && b >= room.config.teamSize) team = 'A';
  const slot = [...room.players.values()].filter(p => p.team === team).length + 1;
  const player = {
    playerId, name: name || 'Player', team, slot, ready: false, connected: false,
    wpm: 0, accuracy: 100, progressPct: 0, correctChars: 0, completed: false, ws: null,
  };
  room.players.set(playerId, player);
  return player;
}

function json(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(body);
}
function readBody(req) {
  return new Promise(resolve => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); } });
  });
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' });
    return res.end();
  }
  if (url.pathname === '/api/battles' && req.method === 'POST') {
    const body = await readBody(req);
    const config = {
      teamSize: [1, 2, 3, 4].includes(body.teamSize) ? body.teamSize : 1,
      language: ['english', 'roman_urdu', 'urdu'].includes(body.language) ? body.language : 'english',
      difficulty: ['easy', 'medium', 'hard'].includes(body.difficulty) ? body.difficulty : 'medium',
      durationSeconds: [30, 60, 120].includes(body.durationSeconds) ? body.durationSeconds : 60,
    };
    const roomId = newCode();
    const playerId = newId();
    const room = {
      roomId, hostPlayerId: playerId, status: 'waiting', config,
      players: new Map(), text: '', winner: null, startedAt: 0, countdownEndsAt: 0, tick: null,
      createdAt: Date.now(),
    };
    rooms.set(roomId, room);
    addPlayer(room, playerId, (body.hostName || 'Host').toString().trim().slice(0, 30), body.team);
    return json(res, 200, { roomId, playerId });
  }
  const m = url.pathname.match(/^\/api\/battles\/([A-Za-z0-9]+)$/);
  if (m && req.method === 'GET') {
    const room = rooms.get(m[1].toUpperCase());
    if (!room) return json(res, 404, { error: 'Battle room not found.' });
    const { a, b } = teamCounts(room);
    const pub = publicRoom(room);
    return json(res, 200, {
      ...pub, playerCount: room.players.size, maxPlayers: room.config.teamSize * 2,
      teamACount: a, teamBCount: b,
    });
  }
  if (url.pathname === '/api/career/leaderboard' && req.method === 'GET') {
    return json(res, 200, { top5: [...career].sort((x, y) => y.totalXp - x.totalXp).slice(0, 5) });
  }
  if (url.pathname === '/api/career/score' && req.method === 'POST') {
    const body = await readBody(req);
    const entry = { id: newId(), name: body.name || 'Player', city: body.city || '', jobTitle: body.jobTitle || '', wpm: body.wpm || 0, accuracy: body.accuracy || 0, totalXp: body.totalXp || 0 };
    career.push(entry);
    const sorted = [...career].sort((x, y) => y.totalXp - x.totalXp);
    return json(res, 200, { top5: sorted.slice(0, 5), playerRank: sorted.findIndex(e => e.id === entry.id) + 1 });
  }
  if (url.pathname.startsWith('/api/')) return json(res, 404, { error: 'Not found' });

  // Static: ./public first, else proxy upstream site (same-origin for /api and /ws).
  const filePath = path.join(__dirname, 'public', url.pathname === '/' ? 'index.html' : url.pathname);
  if (filePath.startsWith(path.join(__dirname, 'public')) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    return fs.createReadStream(filePath).pipe(res);
  }
  try {
    const upstream = await fetch(UPSTREAM + url.pathname + url.search, {
      headers: { 'User-Agent': req.headers['user-agent'] || 'Mozilla/5.0' },
    });
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') || 'text/html' });
    res.end(buf);
  } catch {
    res.writeHead(502, { 'Content-Type': 'text/plain' });
    res.end('Upstream site unreachable');
  }
});

const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', ws => {
  let room = null, player = null;
  ws.on('message', raw => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === 'battle:join') {
      room = rooms.get((msg.roomId || '').toString().toUpperCase());
      if (!room) return ws.send(JSON.stringify({ type: 'battle:error', message: 'Battle room not found.' }));
      player = msg.playerId ? room.players.get(msg.playerId) : null;
      if (!player) {
        if (room.players.size >= room.config.teamSize * 2)
          return ws.send(JSON.stringify({ type: 'battle:error', message: 'Battle room is full.' }));
        player = addPlayer(room, newId(), (msg.playerName || 'Player').toString().trim().slice(0, 30), msg.preferredTeam);
      }
      player.ws = ws; player.connected = true;
      ws.send(JSON.stringify({ type: 'battle:joined', playerId: player.playerId, room: publicRoom(room) }));
      broadcast(room);
      return;
    }
    if (!room || !player) return;
    if (msg.type === 'battle:switch_team' && room.status === 'waiting') {
      const target = msg.team === 'B' ? 'B' : 'A';
      const { a, b } = teamCounts(room);
      if ((target === 'A' ? a : b) < room.config.teamSize) {
        player.team = target;
        player.slot = [...room.players.values()].filter(p => p.team === target).length;
      }
      broadcast(room);
    } else if (msg.type === 'battle:ready') {
      player.ready = !!msg.ready; broadcast(room); maybeAutoStart(room);
    } else if (msg.type === 'battle:start_request') {
      const { a, b } = teamCounts(room);
      if (player.playerId === room.hostPlayerId && a >= 1 && b >= 1) startCountdown(room);
    } else if (msg.type === 'battle:progress' && room.status === 'running') {
      player.correctChars = msg.correctChars || 0;
      player.wpm = msg.wpm || 0;
      player.accuracy = msg.accuracy ?? player.accuracy;
      player.completed = !!msg.completed;
      player.progressPct = room.text.length ? Math.min(100, Math.round((msg.typedLength || 0) / room.text.length * 100)) : 0;
      broadcast(room);
      const teamDone = team => {
        const ps = [...room.players.values()].filter(p => p.team === team);
        return ps.length > 0 && ps.every(p => p.completed);
      };
      if (teamDone('A') || teamDone('B')) finishRoom(room, 'completed');
    } else if (msg.type === 'battle:rematch') {
      clearInterval(room.tick);
      room.status = 'waiting'; room.winner = null; room.text = '';
      for (const p of room.players.values()) { p.ready = false; p.wpm = 0; p.progressPct = 0; p.correctChars = 0; p.completed = false; }
      broadcast(room);
    }
  });
  ws.on('close', () => {
    if (player) { player.connected = false; player.ws = null; }
    if (room) broadcast(room);
  });
});

// Clean up old rooms hourly.
setInterval(() => {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const [id, room] of rooms) if (room.createdAt < cutoff) { clearInterval(room.tick); rooms.delete(id); }
}, 60 * 60 * 1000);

server.listen(PORT, () => console.log(`TypingSprint battle server on :${PORT}`));
