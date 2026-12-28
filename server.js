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
    easy: [
      'Ali woke up early in the morning and opened his window to see the sun rising over the green hills near his small village',
      'Sara packed her school bag with books and pencils then walked with her friend to the park where birds were singing in tall trees',
      'The little cat ran across the garden chasing a red ball while children laughed and played near the old mango tree',
      'Ahmed rode his bicycle to the market to buy fresh bread milk and sweet oranges for his family breakfast',
      'Rain fell softly on the roof as grandmother told a story about a brave sailor who crossed the wide blue sea',
      'The train moved slowly through fields of wheat and farmers waved at passengers sitting near the open windows',
      'Fatima planted small seeds in wet soil and watered them every day until tiny green leaves appeared in the sunlight',
      'A kind shopkeeper gave the hungry boy a warm meal and told him to study hard and never give up his dreams',
    ],
    medium: [
      'When Bilal started learning computer skills he made many mistakes but his teacher encouraged him to practice daily and soon he built his first small website for a local bakery',
      'The old library at the corner of the street held thousands of stories and every evening students gathered there to read discuss ideas and prepare for their exams together',
      'During the long journey through the mountains the travelers shared food helped each other cross narrow bridges and watched clouds drift below the high rocky peaks',
      'Ayesha opened a small tailoring shop with one sewing machine and within a year her honest work and fair prices brought customers from every neighborhood in the town',
      'The football team trained before sunrise in cold weather because their coach believed discipline teamwork and patience mattered more than talent alone on match day',
      'After months of saving money Hassan bought tools for his workshop and began repairing bicycles for children who could not afford expensive services elsewhere',
      'The river flooded the low fields after heavy rain so villagers worked together building sand walls and moving animals to higher ground before night arrived',
      'Learning a new language felt difficult at first but listening to conversations reading short stories and speaking without fear slowly made every word easier to remember',
    ],
    hard: [
      'Extraordinary entrepreneurs understand that sustainable growth requires disciplined experimentation careful measurement of customer behavior and the courage to abandon attractive ideas when evidence consistently contradicts initial assumptions about the market',
      'The ancient astronomers meticulously recorded celestial movements across generations enabling later scientists to calculate planetary orbits predict eclipses and comprehend humanity position within an immense expanding universe',
      'Successful organizations cultivate psychological safety because employees who fear humiliation rarely report errors propose unconventional solutions or challenge flawed strategies before minor problems become catastrophic institutional failures',
      'Photographers working in remote wilderness must anticipate rapidly changing light protect sensitive equipment from moisture and remain patient for hours awaiting a fleeting moment of extraordinary natural beauty',
      'The professor argued that technological progress without ethical reflection could amplify inequality concentrate power and erode public trust even while delivering remarkable convenience to privileged consumers worldwide',
      'Mountain rescue teams coordinate helicopters medical specialists and experienced climbers under severe weather conditions where every decision involves uncertainty limited visibility and potentially life threatening consequences',
      'Architects designing libraries for crowded cities balance natural illumination acoustic comfort flexible study spaces and durable materials while preserving an atmosphere that encourages concentration curiosity and quiet collaboration',
      'Translating poetry demands sensitivity to rhythm metaphor cultural memory and emotional nuance because literal accuracy alone often destroys the music and deeper meaning of the original work',
    ],
  },
  roman_urdu: {
    easy: [
      'Ali subah jaldi utha aur khirki khol kar hare bhare paharon ke peeche se nikalta hua suraj dekhne laga',
      'Sara ne apna school bag tayyar kiya aur dost ke saath park gayi jahan unche darakhton par parinde ga rahe thay',
      'Chhoti si billi bagh mein laal giend ke peeche bhagti rahi aur bachay aam ke darakht ke paas khelte rahe',
      'Ahmed cycle par bazaar gaya taake ghar walon ke nashtay ke liye taza roti doodh aur meethay santray le aaye',
      'Barish ki halki boonden chhat par gir rahi theen aur dadi ek bahadur mallah ki kahani suna rahi theen',
      'Train gehun ke kheton se guzarti rahi aur kisan khirkiyon ke paas baithe musafiron ko haath hila kar salaam karte rahe',
      'Fatima ne geeli mitti mein chhote beej boye aur roz paani diya yahan tak ke hare patte nikal aaye',
      'Ek meherbaan dukandaar ne bhooke larke ko garam khana diya aur kaha ke mehnat se parho aur sapne kabhi na chhoro',
    ],
    medium: [
      'Jab Bilal ne computer seekhna shuru kiya to us se bohat ghaltiyan huin lekin ustaad ne roz mashq karne ko kaha aur jald hi us ne ek bakery ke liye chhoti si website bana li',
      'Gali ke kone wali purani library mein hazaron kahaniyan theen aur har shaam talib ilm wahan parhne khayalat par baat karne aur imtihan ki tayyari karne aate thay',
      'Paharon ke lambe safar mein musafiron ne khana baanta tang pulon ko paar karne mein ek doosre ki madad ki aur unchi chotiyon ke neeche badal dekhay',
      'Ayesha ne ek silai machine se chhoti si dukaan kholi aur ek saal ke andar us ke imaandaar kaam aur munasib qeematon ne poore sheher se gahak la diye',
      'Football team thand mein suraj nikalne se pehle mashq karti thi kyunke coach ka khayal tha ke nazm o zabt aur team work sirf hunar se zyada zaroori hai',
      'Kai maheenay paisay bacha kar Hassan ne apni workshop ke auzaar khareeday aur un bachon ki cycle theek karna shuru ki jo mehngi service nahi le sakte thay',
      'Tez barish ke baad darya ka paani kheton mein aa gaya to gaon walon ne mil kar rait ki deewarein banayen aur janwaron ko unchi jagah le gaye',
      'Nayi zuban seekhna pehle mushkil laga lekin guftagu sunne chhoti kahaniyan parhne aur baghair dare bolne se har lafz yaad karna aasan hota gaya',
    ],
    hard: [
      'Kamyab karobari log samajhte hain ke mustaqil taraqqi ke liye musalsal tajarbay gahak ke rawaiye ki durust pemaish aur un khayalat ko chhorne ki himmat chahiye jinhen saboot ghalat sabit kar dein',
      'Qadeem mahireen e falakiyat ne naslon tak sitaron ki harkat likhi jis se baad ke sciencedanon ko sayyaron ke madaar aur grahan ka hisaab lagana mumkin hua',
      'Behtareen idaray mulazimeen ko mehfooz mahol dete hain kyunke jo log zillat se darte hain woh ghalti ki khabar nahi dete aur naye hal bhi nahi batate',
      'Door daraz janglon mein kaam karne wale photographer ko badalti roshni ka andaza lagana auzaaron ko nami se bachana aur ghanton sabr se intezaar karna parta hai',
      'Professor ka kehna tha ke akhlaqi soch ke baghair technology taraqqi na insafi barha sakti hai aur awam ka aitmaad kamzor kar sakti hai',
      'Pahari bachao teamen sakht mausam mein helicopter doctor aur tajarbakaar koh paimaon ko mila kar kaam karti hain jahan har faisla khatarnak ho sakta hai',
      'Bheer bharay shehron ke liye library banane wale mahireen roshni khamoshi parhne ki jagah aur mazboot samaan ka tawazun rakhte hain',
      'Shayari ka tarjuma karne ke liye lay istaaray saqafati yaad aur jazbaat ki bareeki samajhna zaroori hai kyunke sirf lafzi tarjuma asal husn khatam kar deta hai',
    ],
  },
  urdu: {
    easy: [
      'علی صبح جلدی اٹھا اور کھڑکی کھول کر سبز پہاڑوں کے پیچھے سے نکلتا ہوا سورج دیکھنے لگا',
      'سارہ نے اپنا اسکول بیگ تیار کیا اور دوست کے ساتھ پارک گئی جہاں اونچے درختوں پر پرندے گا رہے تھے',
      'چھوٹی سی بلی باغ میں لال گیند کے پیچھے بھاگتی رہی اور بچے آم کے درخت کے پاس کھیلتے رہے',
      'احمد سائیکل پر بازار گیا تاکہ گھر والوں کے ناشتے کے لیے تازہ روٹی دودھ اور میٹھے سنترے لے آئے',
      'بارش کی ہلکی بوندیں چھت پر گر رہی تھیں اور دادی ایک بہادر ملاح کی کہانی سنا رہی تھیں',
      'ٹرین گندم کے کھیتوں سے گزرتی رہی اور کسان کھڑکیوں کے پاس بیٹھے مسافروں کو ہاتھ ہلا کر سلام کرتے رہے',
      'فاطمہ نے گیلی مٹی میں چھوٹے بیج بوئے اور روز پانی دیا یہاں تک کہ سبز پتے نکل آئے',
      'ایک مہربان دکاندار نے بھوکے لڑکے کو گرم کھانا دیا اور کہا کہ محنت سے پڑھو اور خواب کبھی نہ چھوڑو',
    ],
    medium: [
      'جب بلال نے کمپیوٹر سیکھنا شروع کیا تو اس سے بہت غلطیاں ہوئیں لیکن استاد نے روز مشق کرنے کو کہا اور جلد ہی اس نے ایک بیکری کے لیے چھوٹی سی ویب سائٹ بنا لی',
      'گلی کے کونے والی پرانی لائبریری میں ہزاروں کہانیاں تھیں اور ہر شام طالب علم وہاں پڑھنے خیالات پر بات کرنے اور امتحان کی تیاری کرنے آتے تھے',
      'پہاڑوں کے لمبے سفر میں مسافروں نے کھانا بانٹا تنگ پلوں کو پار کرنے میں ایک دوسرے کی مدد کی اور اونچی چوٹیوں کے نیچے بادل دیکھے',
      'عائشہ نے ایک سلائی مشین سے چھوٹی سی دکان کھولی اور ایک سال کے اندر اس کے ایماندار کام اور مناسب قیمتوں نے پورے شہر سے گاہک لا دیے',
      'فٹبال ٹیم ٹھنڈ میں سورج نکلنے سے پہلے مشق کرتی تھی کیونکہ کوچ کا خیال تھا کہ نظم و ضبط اور ٹیم ورک صرف ہنر سے زیادہ ضروری ہے',
      'کئی مہینے پیسے بچا کر حسن نے اپنی ورکشاپ کے اوزار خریدے اور ان بچوں کی سائیکل ٹھیک کرنا شروع کی جو مہنگی سروس نہیں لے سکتے تھے',
      'تیز بارش کے بعد دریا کا پانی کھیتوں میں آ گیا تو گاؤں والوں نے مل کر ریت کی دیواریں بنائیں اور جانوروں کو اونچی جگہ لے گئے',
      'نئی زبان سیکھنا پہلے مشکل لگا لیکن گفتگو سننے چھوٹی کہانیاں پڑھنے اور بغیر ڈرے بولنے سے ہر لفظ یاد کرنا آسان ہوتا گیا',
    ],
    hard: [
      'کامیاب کاروباری لوگ سمجھتے ہیں کہ مستقل ترقی کے لیے مسلسل تجربے گاہک کے رویے کی درست پیمائش اور ان خیالات کو چھوڑنے کی ہمت چاہیے جنہیں ثبوت غلط ثابت کر دیں',
      'قدیم ماہرین فلکیات نے نسلوں تک ستاروں کی حرکت لکھی جس سے بعد کے سائنس دانوں کو سیاروں کے مدار اور گرہن کا حساب لگانا ممکن ہوا',
      'بہترین ادارے ملازمین کو محفوظ ماحول دیتے ہیں کیونکہ جو لوگ ذلت سے ڈرتے ہیں وہ غلطی کی خبر نہیں دیتے اور نئے حل بھی نہیں بتاتے',
      'دور دراز جنگلوں میں کام کرنے والے فوٹوگرافر کو بدلتی روشنی کا اندازہ لگانا اوزاروں کو نمی سے بچانا اور گھنٹوں صبر سے انتظار کرنا پڑتا ہے',
      'پروفیسر کا کہنا تھا کہ اخلاقی سوچ کے بغیر ٹیکنالوجی ترقی ناانصافی بڑھا سکتی ہے اور عوام کا اعتماد کمزور کر سکتی ہے',
      'پہاڑی بچاؤ ٹیمیں سخت موسم میں ہیلی کاپٹر ڈاکٹر اور تجربہ کار کوہ پیماؤں کو ملا کر کام کرتی ہیں جہاں ہر فیصلہ خطرناک ہو سکتا ہے',
      'بھیڑ بھرے شہروں کے لیے لائبریری بنانے والے ماہرین روشنی خاموشی پڑھنے کی جگہ اور مضبوط سامان کا توازن رکھتے ہیں',
      'شاعری کا ترجمہ کرنے کے لیے لے استعارے ثقافتی یاد اور جذبات کی باریکی سمجھنا ضروری ہے کیونکہ صرف لفظی ترجمہ اصل حسن ختم کر دیتا ہے',
    ],
  },
};

function makeText(language, difficulty, durationSeconds) {
  const stories = (TEXTS[language] || TEXTS.english)[difficulty] || TEXTS.english.medium;
  const target = Math.max(30, Math.round(durationSeconds * 1.2));
  const shuffled = [...stories].sort(() => Math.random() - 0.5);
  const out = [];
  for (const story of shuffled) {
    out.push(...story.split(' '));
    if (out.length >= target) break;
  }
  return out.slice(0, target).join(' ');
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
