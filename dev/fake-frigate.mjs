// A made-up Frigate for the screenshots: the API the app reads, with the pictures of dev/demo (python3 dev/make-demo.py).
//   node dev/fake-frigate.mjs [port] [home|cabin]
// Events and exports are dated from the moment it starts, so the pages always look recent. No video: the live view
// shows pictures under its Live badge and the recordings do not play.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const demo = path.join(here, 'demo');
const port = +(process.argv[2] || 5055);
const set = process.argv[3] || 'home';
const now = Math.floor(Date.now() / 1000);

const SETS = {
  home: [['driveway', 'Driveway'], ['street', 'Street'], ['front_porch', 'Front porch'], ['back_garden', 'Back garden'], ['courtyard', 'Courtyard'],
    ['garage', 'Garage'], ['side_path', 'Side path'], ['lane', 'Lane'], ['road', 'Road']],
  cabin: [['road', 'Mountain road'], ['side_path', 'Woodshed'], ['back_garden', 'Meadow'], ['driveway', 'Gate']]
};
const cams = SETS[set];
const have = new Set(cams.map(c => c[0]));

// what happened: minutes ago, camera, objects, severity, thumbnail, sub label, kept with the star
const HAPPENED = [
  [3, 'street', ['car'], 'alert', 'car_street'], [11, 'back_garden', ['dog'], 'detection', 'beagle'],
  [26, 'front_porch', ['person'], 'alert', 'postman', 'Postman'], [41, 'side_path', ['cat'], 'detection', 'cat1'],
  [58, 'courtyard', ['car'], 'detection', 'car_courtyard'], [77, 'lane', ['person', 'dog'], 'alert', 'walker'],
  [96, 'driveway', ['car'], 'alert', 'car_driveway', null, true], [130, 'road', ['car'], 'detection', 'car_road'],
  [174, 'back_garden', ['cat'], 'detection', 'cat2'], [212, 'garage', ['person'], 'alert', 'garage_door'],
  [260, 'lane', ['car'], 'detection', 'car_lane'], [318, 'front_porch', ['person'], 'alert', 'porch_door', null, true],
  [405, 'street', ['person', 'dog'], 'detection', 'walker'], [530, 'side_path', ['cat'], 'detection', 'cat1'],
  [690, 'driveway', ['car'], 'detection', 'car_driveway'], [880, 'courtyard', ['car'], 'alert', 'car_courtyard'],
  [1020, 'road', ['car'], 'detection', 'car_road'], [1300, 'back_garden', ['dog'], 'alert', 'beagle'],
  [1500, 'front_porch', ['person'], 'detection', 'postman', 'Postman']
].filter(h => have.has(h[1]) || set === 'cabin');
// the cabin has its own few, on its own cameras
const happened = set === 'cabin'
  ? [[18, 'road', ['car'], 'alert', 'car_road'], [140, 'back_garden', ['dog'], 'detection', 'beagle'], [610, 'side_path', ['cat'], 'detection', 'cat2']]
  : HAPPENED;

const reviews = happened.map((h, i) => {
  const t = now - h[0] * 60 - 17, id = `${t}.0-r${i}`;
  return { id, camera: h[1], start_time: t, end_time: t + 14 + (i % 5) * 6, severity: h[3], has_been_reviewed: i > 4,
    thumb_path: `/media/frigate/clips/review/thumb-${h[1]}-${id}.webp`,
    data: { objects: h[2], detections: [`${t}.0-e${i}`], sub_labels: h[5] ? [h[5]] : [], zones: [], audio: [] }, _thumb: h[4], _sub: h[5], _kept: !!h[6] };
});
const events = reviews.flatMap((r, i) => r.data.objects.map((o, j) => ({
  id: `${r.start_time}.${j}-e${i}`, camera: r.camera, label: o, sub_label: j === 0 && r._sub ? [r._sub, 0.9] : null,
  start_time: r.start_time, end_time: r.end_time, has_clip: true, has_snapshot: true, retain_indefinitely: r._kept,
  data: { top_score: 0.78 + ((i * 7 + j * 3) % 20) / 100 }, _thumb: r._thumb
})));
const exportsList = set === 'cabin' ? [] : [
  { id: 'driveway_a1b2c3', camera: 'driveway', name: 'New car delivered', date: now - 86400 * 2 - 3600 * 5, in_progress: false,
    video_path: '/media/frigate/exports/driveway_a1b2c3.mp4', thumb_path: '/media/frigate/clips/export/driveway_a1b2c3.webp', _thumb: 'car_driveway' },
  { id: 'front_porch_d4e5f6', camera: 'front_porch', name: 'Parcel at the door', date: now - 86400 * 5 - 3600 * 2, in_progress: false,
    video_path: '/media/frigate/exports/front_porch_d4e5f6.mp4', thumb_path: '/media/frigate/clips/export/front_porch_d4e5f6.webp', _thumb: 'postman' },
  { id: 'back_garden_g7h8i9', camera: 'back_garden', name: 'Dog in the garden', date: now - 86400 * 9, in_progress: false,
    video_path: '/media/frigate/exports/back_garden_g7h8i9.mp4', thumb_path: '/media/frigate/clips/export/back_garden_g7h8i9.webp', _thumb: 'beagle' }
];
const strip = o => Object.fromEntries(Object.entries(o).filter(([k]) => k[0] !== '_'));

function config() {
  const c = {};
  cams.forEach(([name, label], i) => { c[name] = { enabled: true, friendly_name: label, ui: { order: i, dashboard: true }, live: { streams: { main: name } } }; });
  return { cameras: c, semantic_search: { enabled: true } };
}
function summary() {
  const day = d => { const x = new Date((now - d * 86400) * 1000); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  const out = { last24Hours: { reviewed_alert: 3, reviewed_detection: 6, total_alert: reviews.filter(r => r.severity === 'alert').length + 4,
    total_detection: reviews.filter(r => r.severity === 'detection').length + 9 } };
  for (let d = 0; d < 7; d++) out[day(d)] = { day: day(d), reviewed_alert: 0, reviewed_detection: 0, total_alert: 6 - d % 3, total_detection: 9 - d % 4 };
  return out;
}
function recordings() {
  // every hour of the last week has something recorded, more in the day than at night
  const days = [];
  for (let d = 0; d < 7; d++) {
    const x = new Date((now - d * 86400) * 1000), key = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    const last = d === 0 ? new Date(now * 1000).getHours() : 23, hours = [];
    for (let h = last; h >= 0; h--) hours.push({ hour: String(h).padStart(2, '0'), events: h % 3, motion: 100, objects: 10, duration: h >= 7 && h <= 21 ? 3600 : 900 + (h * 137) % 900 });
    days.push({ day: key, events: 10, hours });
  }
  return days;
}
function picture(res, file) {
  fs.readFile(path.join(demo, file), (e, b) => {
    if (e) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' }); res.end(b);
  });
}
function json(res, v) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); }

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = decodeURIComponent(u.pathname), q = u.searchParams;
  res.setHeader('Access-Control-Allow-Origin', '*');
  let m;
  if (p === '/api/version') return json(res, '0.16.2-demo');
  if (p === '/api/config') return json(res, config());
  if (p === '/api/labels') return json(res, ['car', 'cat', 'dog', 'person']);
  if (p === '/api/review/summary') return json(res, summary());
  if (p === '/api/review') {
    let l = reviews;
    if (q.get('severity')) l = l.filter(r => r.severity === q.get('severity'));
    if (q.get('cameras')) l = l.filter(r => q.get('cameras').split(',').includes(r.camera));
    if (q.get('after')) l = l.filter(r => r.start_time >= +q.get('after') && r.start_time < +(q.get('before') || 1e12));
    return json(res, l.slice(0, +(q.get('limit') || 50)).map(strip));
  }
  if (p === '/api/exports') return json(res, exportsList.map(strip));
  if (p === '/api/events/search') {
    const words = (q.get('query') || '').toLowerCase();
    const hit = e => (words.includes('red') && e.camera === 'garage') || words.split(/\s+/).some(w => e.label.startsWith(w.replace(/s$/, '')) || e.camera.includes(w));
    return json(res, events.filter(hit).slice(0, 48).map(strip));
  }
  if (p === '/api/events') {
    let l = events;
    if (q.get('favorites') === '1') l = l.filter(e => e.retain_indefinitely);
    if (q.get('labels')) l = l.filter(e => q.get('labels').split(',').includes(e.label));
    return json(res, l.slice(0, +(q.get('limit') || 50)).map(strip));
  }
  if ((m = /^\/api\/events\/([^/]+)\/thumbnail\.(jpg|webp)$/.exec(p))) { const e = events.find(x => x.id === m[1]); return e ? picture(res, `thumbs/${e._thumb}.jpg`) : json(res, {}); }
  if ((m = /^\/clips\/review\/thumb-.+-(\d+\.0-r\d+)\.webp$/.exec(p))) { const r = reviews.find(x => x.id === m[1]); return r ? picture(res, `thumbs/${r._thumb}.jpg`) : json(res, {}); }
  if ((m = /^\/clips\/export\/(.+)\.webp$/.exec(p))) { const x = exportsList.find(e => e.id === m[1]); return x ? picture(res, `thumbs/${x._thumb}.jpg`) : json(res, {}); }
  if ((m = /^\/api\/([^/]+)\/latest\.jpg$/.exec(p))) return picture(res, `cams/${m[1]}.jpg`);
  if ((m = /^\/api\/([^/]+)\/recordings\/summary$/.exec(p))) return json(res, recordings());
  res.writeHead(404); res.end('{}');
});
// the live stream: accept the WebSocket and send nothing, so the app shows pictures under its Live badge
server.on('upgrade', (req, sock) => {
  const key = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + key + '\r\n\r\n');
  sock.on('error', () => {});
});
server.listen(port, '127.0.0.1', () => console.log(`fake Frigate (${set}) on http://127.0.0.1:${port}`));
