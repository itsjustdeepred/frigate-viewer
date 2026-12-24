// Frigate Viewer: one or more Frigate NVRs on a Samsung TV. A rail on the left opens the pages: the cameras live, the
// events (Frigate's reviews), what is saved (exports and kept events), a search by object or by description, and a
// timeline of a camera's day. Everything talks to Frigate directly, with GET requests only; nothing else runs.
'use strict';

var $ = function (id) { return document.getElementById(id); };
var KEY = 'frigate-tv';
var K = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, OK: 13, BACK: 10009, ESC: 27, DONE: 65376, CANCEL: 65385, CHUP: 427, CHDN: 428,
  PLAY: 415, PAUSE: 19, PLAYPAUSE: 10252, FF: 417, RW: 412 };
var PAGES = ['live', 'events', 'saved', 'search', 'timeline'];

var S = {
  cfg: { servers: [], view: 'all' },   // as saved: servers { id, name, url, user, pass }, view 'all' or a server id
  srv: {},          // by id: { cams, version, online, err, labels, semantic, busy }
  cams: [],         // the cameras of the view, in order: { srv, name, label, stream }
  page: 'live',
  layer: 'main',    // main, live, setup
  focus: null,
  items: {},        // what the cards stand for, by data-k
  ev: { filter: 'all', list: [], sig: '' },
  saved: { tab: 'exports' },
  search: { label: '', query: '' },
  tl: { key: '', day: 0, cursor: 0, reviews: [], hours: {} },
  live: null,
  editing: null,
  form: null        // the server being changed in the panel: { id } (id empty for a new one), or null on the list
};

// ---------- the stage: 1920 x 1080, scaled to the screen ----------
function fit() { $('stage').style.transform = 'scale(' + (window.innerWidth / 1920) + ')'; }
window.addEventListener('resize', fit);

// ---------- saved settings ----------
function load() {
  var c = null;
  try { c = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { /* nothing saved */ }
  if (c && c.url && !c.servers) c = { servers: [{ id: newId(), name: '', url: c.url, user: c.user || '', pass: c.pass || '' }], view: 'all' };   // the one-server format
  if (!c || !Array.isArray(c.servers)) c = { servers: [], view: 'all' };
  c.servers = c.servers.filter(function (s) { return s && s.id && s.url; });
  if (c.view !== 'all' && !server(c.view, c)) c.view = 'all';
  return c;
}
function store() { localStorage.setItem(KEY, JSON.stringify(S.cfg)); }
function newId() { return 's' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); }
function server(id, cfg) { var l = (cfg || S.cfg).servers; for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
function srvName(s) { return s.name || host(s.url); }
function host(u) { var m = /^https?:\/\/([^\/:]+|\[[^\]]+\])(:\d+)?/i.exec(u || ''); return m ? m[1] + (m[2] && m[2] !== ':5000' ? m[2] : '') : u; }
function cleanUrl(u) {
  u = String(u || '').trim().replace(/\/+$/, '');
  if (u && !/^https?:\/\//i.test(u) && /^[A-Za-z0-9.\-\[\]:]+$/.test(u)) u = 'http://' + u;   // a bare address: plain http
  return /^https?:\/\/([A-Za-z0-9.\-]+|\[[0-9A-Fa-f:.]+\])(:\d+)?(\/.*)?$/i.test(u) ? u : '';
}
// the servers the pages show: all of them, or the one picked at the top
function viewServers() { return S.cfg.servers.filter(function (s) { return S.cfg.view === 'all' || s.id === S.cfg.view; }); }
function liveServers() { return viewServers().filter(function (s) { return S.srv[s.id] && S.srv[s.id].cams; }); }
function many() { return S.cfg.servers.length > 1 && S.cfg.view === 'all'; }

// ---------- talking to Frigate ----------
function timeout(p, ms) {
  return new Promise(function (ok, no) {
    var t = setTimeout(function () { no(new Error('timeout')); }, ms);
    p.then(function (v) { clearTimeout(t); ok(v); }, function (e) { clearTimeout(t); no(e); });
  });
}
function get(s, path) { return timeout(fetch(s.url + path, { credentials: s.user ? 'include' : 'omit', cache: 'no-store' }), 12000); }
function getJson(s, path) { return get(s, path).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }
function fail(code) { var e = new Error(code); e.code = code; return e; }
// Checks an address (and the login) and reads the cameras. Rejects with a code the panel can explain.
function connect(s) {
  var step = s.user
    ? timeout(fetch(s.url + '/api/login', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: s.user, password: s.pass || '' }) }), 10000)
      .then(function (r) { if (r.status === 401 || r.status === 400 || r.status === 403) throw fail('errAuth'); if (!r.ok && r.status !== 404) throw fail('errNotFrigate'); },
        function () { throw fail('errReach'); })
    : Promise.resolve();
  var version;
  return step.then(function () { return get(s, '/api/version').catch(function () { throw fail('errReach'); }); })
    .then(function (r) {
      if (r.status === 401) throw fail(s.user ? 'errAuth' : 'errLogin');
      if (!r.ok) throw fail('errNotFrigate');
      return r.text();
    })
    .then(function (v) {
      version = String(v).replace(/"/g, '').split('-')[0].trim();
      if (!/^\d+\.\d+/.test(version)) throw fail('errNotFrigate');
      return get(s, '/api/config');
    })
    .then(function (r) { if (!r.ok) throw fail('errNotFrigate'); return r.json(); })
    .then(function (c) {
      var cams = Object.keys(c.cameras || {}).map(function (name, at) {
        var x = c.cameras[name] || {}, ui = x.ui || {}, live = x.live || {}, streams = live.streams, stream = name;
        if (streams && typeof streams === 'object') { var k = Object.keys(streams); if (k.length) stream = streams[k[0]]; }
        else if (typeof live.stream_name === 'string' && live.stream_name) stream = live.stream_name;
        var rec = x.record || {}, days = function (o) { return o && o.days > 0; };
        return { srv: s.id, name: name, label: x.friendly_name || prettify(name), stream: stream, order: ui.order || 0, at: at,
          show: x.enabled !== false && ui.dashboard !== false, records: rec.enabled !== false,
          // a whole day on the timeline: continuous or motion recording kept (retain in Frigate before 0.14)
          full: rec.enabled !== false && !!(days(rec.continuous) || days(rec.motion) || days(rec.retain)) };
      }).filter(function (x) { return x.show; });
      cams.sort(function (a, b) { return a.order - b.order || a.at - b.at; });
      if (!cams.length) throw fail('errNoCams');
      return { version: version, cams: cams, semantic: !!(c.semantic_search && c.semantic_search.enabled) };
    });
}
function prettify(n) { return String(n).replace(/[_-]+/g, ' ').replace(/\b\w/g, function (m) { return m.toUpperCase(); }); }

// ---------- pictures: plain <img> without a login; with one, fetched with the cookie and shown as blobs ----------
function picture(img, s, path, done) {
  done = done || function () {};
  img.want = path;   // an answer that comes after another picture was asked for is not shown
  if (!s.user) {
    var im = new Image();
    im.onload = function () { if (img.want !== path) return done(false); img.src = im.src; img.classList.add('on'); done(true); };
    im.onerror = function () { done(false); };
    im.src = s.url + path;
    return;
  }
  get(s, path).then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); }).then(function (b) {
    if (img.want !== path || !img.isConnected) return done(false);
    var old = img.dataset.blob, u = URL.createObjectURL(b);
    img.onload = function () { if (old) URL.revokeObjectURL(old); };
    img.src = u; img.dataset.blob = u; img.classList.add('on'); done(true);
  }).catch(function () { done(false); });
}
// the blobs of pictures about to leave the page (a login's pictures are blobs, and one kept is never freed)
function drop(el) { Array.prototype.forEach.call(el.querySelectorAll('img[data-blob]'), function (i) { URL.revokeObjectURL(i.dataset.blob); }); el.innerHTML = ''; }
function snapPath(cam, h) { return '/api/' + encodeURIComponent(cam.name) + '/latest.jpg?h=' + h + '&t=' + Date.now(); }
function base(path) { return String(path || '').split('/').pop(); }

// ---------- the servers: connect each one, try again the ones that fail ----------
function connectAll() { S.cfg.servers.forEach(function (s) { connectOne(s.id); }); paintStatus(); }
function connectOne(id) {
  var s = server(id); if (!s) return;
  var st = S.srv[id] = S.srv[id] || {};
  if (st.busy) return;
  st.busy = true; st.err = null;
  connect(s).then(function (d) {
    st.busy = false;
    if (!server(id)) return;
    st.cams = d.cams; st.version = d.version; st.semantic = d.semantic; st.online = true; st.err = null;
    getJson(s, '/api/labels').then(function (l) { st.labels = Array.isArray(l) ? l : []; if (S.page === 'search') buildObjs(); }, function () { st.labels = []; });
    changed();
  }, function (e) {
    st.busy = false; st.online = false; st.err = e.code || 'errReach';
    if (!st.cams) st.cams = null;
    changed();
  });
}
setInterval(function () {
  S.cfg.servers.forEach(function (s) {
    var st = S.srv[s.id];
    if (!st || st.busy) return;
    if (!st.cams) return connectOne(s.id);
    get(s, '/api/version').then(function (r) {
      if (r.status === 401 && s.user && st.err !== 'errAuth') return connectOne(s.id);   // the session ended (a day, in Frigate): log in again
      if (st.online !== r.ok) { st.online = r.ok; paintStatus(); paintChips(); }
    }, function () { if (st.online) { st.online = false; paintStatus(); paintChips(); } });
  });
}, 20000);
// a server came, went or changed: the cameras of the view, the top bar, the page
function changed() {
  S.cams = [];
  viewServers().forEach(function (s) { var st = S.srv[s.id]; if (st && st.cams) S.cams = S.cams.concat(st.cams); });
  paintStatus(); paintChips();
  var any = S.cfg.servers.some(function (s) { return S.srv[s.id] && S.srv[s.id].cams; });
  var waiting = S.cfg.servers.some(function (s) { return !S.srv[s.id] || S.srv[s.id].busy; });
  if (!any && !waiting && S.cfg.servers.length) return problem(L[(S.srv[S.cfg.servers[0].id] || {}).err] || L.errReach);
  $('problem').classList.remove('on');
  $('view').classList.remove('down');
  showPage(S.page, true);
}
function problem(msg) {
  $('view').classList.add('down');
  $('pt').textContent = S.cfg.servers.length > 1 ? L.problemAll : L.problem; $('pm').textContent = msg;
  $('problem').classList.add('on');
  if (S.layer === 'main' && !(S.focus && S.focus.closest('#rail'))) setFocus($('pRetry'));
  paintHint();
}
function paintStatus() {
  var st = $('status'), l = S.cfg.servers, on = 0, off = 0, ver = '';
  l.forEach(function (s) { var x = S.srv[s.id]; if (x && x.online) { on++; ver = x.version; } else if (x && x.online === false) off++; });
  st.className = !l.length ? 'hide' : off === l.length ? 'off' : on === l.length ? 'on' : off ? 'some' : '';
  st.querySelector('b').textContent = !l.length ? '' : on === l.length ? L.online + (l.length === 1 ? ' · ' + ver : '') :
    off === l.length ? L.offline : off ? L.someDown(off) : '…';
}
// the servers at the top, to show one of them or all: only with more than one
function paintChips() {
  var c = $('chips');
  if (S.cfg.servers.length < 2) { c.innerHTML = ''; return; }
  var was = S.focus && S.focus.classList.contains('chip') ? S.focus.dataset.v : null;
  c.innerHTML = [{ id: 'all' }].concat(S.cfg.servers).map(function (s) {
    var x = S.srv[s.id], cls = s.id === 'all' ? '' : x && x.online ? ' up' : x && x.online === false ? ' down' : '';
    return '<div class="chip fc' + (S.cfg.view === s.id ? ' sel' : '') + cls + '" data-v="' + esc(s.id) + '">' + (s.id === 'all' ? '' : '<i></i>') +
      esc(s.id === 'all' ? L.all : srvName(s)) + '</div>';
  }).join('');
  if (was) setFocus(c.querySelector('[data-v="' + was + '"]'));
}
function pickView(v) {
  if (S.cfg.view === v) return;
  S.cfg.view = v; store();
  S.ev.sig = ''; S.tl.key = '';
  changed(); newAlerts();
}

// ---------- pages ----------
function showPage(p, keep) {
  var was = S.page;
  S.page = p;
  PAGES.forEach(function (x) { $('pg-' + x).classList.toggle('on', x === p); });
  Array.prototype.forEach.call(document.querySelectorAll('.nav[data-page]'), function (n) { n.classList.toggle('sel', n.dataset.page === p); });
  if (was !== p) { var sc = document.querySelector('#pg-' + p + ' .pscroll'); sc.dataset.y = 0; sc.style.transform = ''; }
  if ($('view').classList.contains('down')) return;
  if (p === 'live') buildGrid();
  else if (p === 'events') loadEvents();
  else if (p === 'saved') loadSaved();
  else if (p === 'search') buildSearch();
  else if (p === 'timeline') buildTimeline();
  if (!keep && S.layer === 'main') { S.pending = p; setFocus(firstOf(p)); }
  else if (S.focus && !S.focus.isConnected) setFocus(firstOf(p));
  settle();
  paintHint();
}
// a page opened before its content came: the focus moves onto the content once it is there
function settle() {
  if (S.pending !== S.page || S.layer !== 'main') return;
  var f = $('pg-' + S.page).querySelector('.cam, .card');
  if (f && (!S.focus || S.focus.closest('#rail') || S.focus.classList.contains('tab') || (S.page === 'live' && S.focus.classList.contains('cam')))) {
    setFocus(f);
    if (S.page !== 'live' || !S.cfg.servers.some(function (s) { return !S.srv[s.id] || S.srv[s.id].busy; })) S.pending = null;   // the grid waits for every server
  }
}
function firstOf(p) {
  var pg = $('pg-' + p), f = pg.querySelector('.card.fc, .cam.fc') || pg.querySelector('.fc');
  if (p === 'events' || p === 'saved') f = pg.querySelector('.card') || pg.querySelector('.tab.sel') || f;
  if (p === 'search') f = pg.querySelector('.tab.sel') || pg.querySelector('.card') || pg.querySelector('.fc');
  if (p === 'timeline') f = $('tlbar');
  return f && f.offsetParent !== null ? f : document.querySelector('.nav[data-page="' + p + '"]');
}

// ---------- the cameras ----------
function columns(n) { return n <= 1 ? 1 : n <= 4 ? 2 : 3; }
function liveKey(c) { return JSON.stringify([c.srv, c.name, c.stream]); }
function disabled(c) { return (S.cfg.failedLive || []).indexOf(liveKey(c)) >= 0; }
function markDisabled(cam, failed) {
  var key = liveKey(cam);
  var keys = (S.cfg.failedLive || []).filter(function (k) { return k !== key; });
  if (failed) keys.push(key);
  S.cfg.failedLive = keys;
  try { store(); } catch (e) { /* keep the state for this session */ }
  (S.tiles || []).forEach(function (tile) {
    if (liveKey(tile.cam) === key) tile.el.classList.toggle('disabled', failed);
  });
}
function explainFailure(cam) {
  if (S.layer === 'live') closeLive();
  S.failedCam = cam;
  S.returnFocus = S.focus;
  S.layer = 'setup'; S.form = null;
  $('setup').classList.add('on');
  $('pform').classList.add('hide'); $('plist').classList.remove('hide');
  $('st').textContent = cam.label;
  $('ss').textContent = L.decodeError;
  $('shelp').textContent = '';
  $('plist').innerHTML = '<div class="btns"><div class="btn fc" data-act="close">' + esc(L.close) +
    '</div><div class="btn fc" data-act="retryLive">' + esc(L.retry) + '</div></div>';
  setFocus($('plist').querySelector('.btn'));
}
function buildGrid() {
  var g = $('grid'), html = '', i = 0, was = S.focus && S.focus.classList.contains('cam') ? S.focus.dataset.k : null;
  viewServers().forEach(function (s) {
    var st = S.srv[s.id] || {}, cams = st.cams || [];
    if (many()) html += '<h2>' + esc(srvName(s)) + '<small>' + (cams.length ? cams.length : st.busy || !st.err ? '…' : esc(L.offline)) + '</small></h2>';
    if (!cams.length) return;
    html += '<div class="grid" data-css="grid-template-columns:repeat(' + columns(cams.length) + ',1fr)">' + cams.map(function (c, j) {
      var n = i++;
      return '<div class="cam fc' + (disabled(c) ? ' disabled' : '') + '" data-i="' + n + '" data-row="' + Math.floor(j / columns(cams.length)) + '" data-k="' + esc(c.srv + '|' + c.name) + '"><img alt=""><span class="disabledLabel">' + esc(L.disabled) + '</span><div class="stale"></div>' +
        (n < 9 ? '<div class="num">' + (n + 1) + '</div>' : '') + '<div class="nm">' + esc(c.label) + '</div></div>';
    }).join('') + '</div>';
  });
  if (!many()) html = '<h2>' + esc(L.cameras) + '<small>' + S.cams.length + '</small></h2>' + html;
  var sig = html.replace(/<small>.*?<\/small>/g, '');
  if (g.dataset.sig === sig && S.tiles) { g.querySelectorAll('h2 small').forEach(function (sm, k) { var m = html.match(/<small>(.*?)<\/small>/g); if (m && m[k]) sm.innerHTML = m[k].slice(7, -8); }); return; }
  g.dataset.sig = sig;
  drop(g);
  g.innerHTML = html;
  css(g);
  S.tiles = Array.prototype.map.call(g.querySelectorAll('.cam'), function (el) {
    var c = S.cams[+el.dataset.i]; return { el: el, img: el.querySelector('img'), cam: c, at: 0, busy: false, okAt: Date.now() };
  });
  if (was) { var el = g.querySelector('[data-k="' + cssq(was) + '"]'); if (el) setFocus(el); }
  settle();
}
// each visible tile asks for a new picture about every 1.5 s, one request at a time
var REFRESH = 1500;
setInterval(function () {
  if (S.layer === 'live' || S.page !== 'live' || !S.tiles || document.hidden) return;
  var view = $('view').getBoundingClientRect(), now = Date.now();
  S.tiles.forEach(function (t) {
    if (t.busy && now - t.at > 8000) { t.busy = false; t.el.classList.add('late'); }   // a request that never answers
    if (t.busy || now - t.at < REFRESH || !t.el.isConnected) return;
    var r = t.el.getBoundingClientRect(), s = server(t.cam.srv);
    if (!s || r.bottom < view.top || r.top > view.bottom) return;
    t.busy = true; t.at = now;
    picture(t.img, s, snapPath(t.cam, 360), function (ok) {
      t.busy = false;
      if (ok) t.okAt = Date.now();
      t.el.classList.toggle('late', Date.now() - t.okAt > 10000);
    });
  });
}, 250);

// ---------- cards: events, exports, search results ----------
function camLabel(srv, name) {
  var st = S.srv[srv], l = st && st.cams || [];
  for (var i = 0; i < l.length; i++) if (l[i].name === name) return l[i].label;
  return prettify(name);
}
function when(ts) {
  var d = new Date(ts * 1000), now = new Date(), t = d.toLocaleTimeString(LANG, { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return t;
  var y = new Date(now.getTime() - 86400000);
  if (d.toDateString() === y.toDateString()) return L.yesterday + ' ' + t;
  return d.toLocaleDateString(LANG, { day: 'numeric', month: 'short' }) + ' ' + t;
}
function objName(o) { return L.obj[o] || prettify(o); }
function srvTag(id) { var s = server(id); return many() && s ? ' · ' + srvName(s) : ''; }
// one card: { k, srv, thumb (a path on that server), badge, badgeCls, line1, line2, mark }
function card(c) {
  return '<div class="card fc' + (c.cls ? ' ' + c.cls : '') + '" data-k="' + esc(c.k) + '"><div class="th"><img alt="">' +
    (c.badge ? '<div class="sv' + (c.badgeCls ? ' ' + c.badgeCls : '') + '">' + esc(c.badge) + '</div>' : '') +
    (c.mark ? '<div class="mk">' + esc(c.mark) + '</div>' : '') + '</div><div class="tx"><div class="c1">' + esc(c.line1) +
    '</div><div class="c2">' + esc(c.line2) + '</div></div></div>';
}
// puts the cards in a list, keeping the focus on the same one when it is still there
function fill(list, cards, empty) {
  var was = S.focus && S.focus.classList.contains('card') && list.contains(S.focus) ? S.focus.dataset.k : null;
  drop(list);
  if (!cards.length) { list.innerHTML = '<div class="none">' + esc(empty || L.noneHere) + '</div>'; if (was) setFocus(firstOf(S.page)); return; }
  list.innerHTML = cards.map(card).join('');
  var els = list.querySelectorAll('.card');
  cards.forEach(function (c, i) {
    S.items[c.k] = c;
    var s = server(c.srv);
    if (s && c.thumb) picture(els[i].querySelector('img'), s, c.thumb);
    if (was && c.k === was) setFocus(els[i]);
  });
  if (was && !(S.focus && S.focus.isConnected)) setFocus(els[0]);
  settle();
}
function reviewCard(x, srv) {
  var objs = ((x.data && x.data.objects) || []).filter(function (o) { return !/verified/i.test(o); }).map(objName);
  objs = objs.filter(function (o, i) { return objs.indexOf(o) === i; });
  return { k: srv + '|r|' + x.id, srv: srv, kind: 'review', data: x, thumb: x.thumb_path ? '/clips/review/' + encodeURIComponent(base(x.thumb_path)) : '',
    badge: L.sev[x.severity] || x.severity, badgeCls: x.severity === 'alert' ? 'alert' : '', mark: x.end_time ? '' : L.ongoing,
    cls: x.has_been_reviewed ? 'seen' : '', line1: camLabel(srv, x.camera) + srvTag(srv), line2: when(x.start_time) + (objs.length ? ' · ' + objs.join(', ') : '') };
}
function eventCard(x, srv) {
  var name = objName(x.label) + (x.sub_label ? ' (' + (Array.isArray(x.sub_label) ? x.sub_label[0] : x.sub_label) + ')' : '');
  var score = x.data && (x.data.top_score || x.data.score);
  return { k: srv + '|e|' + x.id, srv: srv, kind: 'event', data: x, thumb: '/api/events/' + encodeURIComponent(x.id) + '/thumbnail.jpg',
    badge: name, mark: x.retain_indefinitely ? '★' : (x.end_time ? '' : L.ongoing),
    line1: camLabel(srv, x.camera) + srvTag(srv), line2: when(x.start_time) + (score ? ' · ' + Math.round(score * 100) + '%' : '') };
}
function exportCard(x, srv) {
  return { k: srv + '|x|' + x.id, srv: srv, kind: 'export', data: x, thumb: x.thumb_path ? '/clips/export/' + encodeURIComponent(base(x.thumb_path)) : '',
    badge: x.in_progress ? L.exporting : '', mark: '',
    line1: camLabel(srv, x.camera) + srvTag(srv), line2: when(x.date) + (x.name && !/\d{4}-\d\d-\d\d \d\d:\d\d/.test(x.name) ? ' · ' + x.name : '') };
}
// asks every server of the view, puts the answers together newest first
function gather(path, pick) {
  return Promise.all(liveServers().map(function (s) {
    return getJson(s, typeof path === 'function' ? path(s) : path).then(function (l) { return (Array.isArray(l) ? l : []).map(function (x) { return { srv: s.id, x: x }; }); }, function () { return []; });
  })).then(function (all) {
    var l = [].concat.apply([], all);
    l.sort(function (a, b) { return pick(b.x) - pick(a.x); });
    return l;
  });
}
function tabs(el, list, cur, attr) {
  var was = S.focus && el.contains(S.focus) ? S.focus.dataset[attr] : null;
  el.innerHTML = list.map(function (t) { return '<div class="tab fc' + (t[0] === cur ? ' sel' : '') + '" data-' + attr + '="' + esc(t[0]) + '">' + esc(t[1]) + '</div>'; }).join('');
  if (was != null) setFocus(el.querySelector('[data-' + attr + '="' + cssq(was) + '"]') || el.querySelector('.tab'));
}

// ---------- events: Frigate's reviews ----------
function loadEvents() {
  var f = S.ev.filter;
  tabs($('evtabs'), [['all', L.all], ['alert', L.fAlert], ['detection', L.fDet]], f, 'f');
  gather('/api/review?limit=80&after=' + Math.floor(Date.now() / 1000 - 7 * 86400) + (f === 'all' ? '' : '&severity=' + f), function (x) { return x.start_time; }).then(function (l) {
    if (S.page !== 'events' || S.ev.filter !== f) return;
    var cards = l.slice(0, 80).map(function (o) { return reviewCard(o.x, o.srv); });
    var sig = f + cards.map(function (c) { return c.k + c.mark + c.cls; }).join();
    if (sig === S.ev.sig && $('evlist').children.length) return;
    S.ev.sig = sig;
    fill($('evlist'), cards, L.noEvents);
    if (S.focus && !S.focus.isConnected) setFocus(firstOf('events'));
  });
  // the last 24 hours, at the side
  Promise.all(liveServers().map(function (s) { return getJson(s, '/api/review/summary').catch(function () { return null; }); })).then(function (l) {
    var a = 0, d = 0;
    l.forEach(function (x) { if (x && x.last24Hours) { a += x.last24Hours.total_alert || 0; d += x.last24Hours.total_detection || 0; } });
    $('evsum').textContent = L.last24(a, d);
  });
}
setInterval(function () { if (S.layer === 'main' && S.page === 'events') loadEvents(); }, 30000);
// the dot on the rail: alerts nobody has looked at in Frigate
setInterval(newAlerts, 60000);
function newAlerts() {
  Promise.all(liveServers().map(function (s) { return getJson(s, '/api/review/summary').catch(function () { return null; }); })).then(function (l) {
    var n = 0;
    l.forEach(function (x) { if (x && x.last24Hours) n += (x.last24Hours.total_alert || 0) - (x.last24Hours.reviewed_alert || 0); });
    document.querySelector('.nav[data-page="events"] .dot').classList.toggle('on', n > 0);
  });
}

// ---------- saved: exports and the events kept for good ----------
function loadSaved() {
  var t = S.saved.tab;
  tabs($('svtabs'), [['exports', L.exports], ['kept', L.kept]], t, 'f');
  var p = t === 'exports' ? gather('/api/exports', function (x) { return x.date || 0; })
    : gather('/api/events?favorites=1&limit=80', function (x) { return x.start_time; });
  p.then(function (l) {
    if (S.page !== 'saved' || S.saved.tab !== t) return;
    fill($('svlist'), l.slice(0, 80).map(function (o) { return t === 'exports' ? exportCard(o.x, o.srv) : eventCard(o.x, o.srv); }), t === 'exports' ? L.noExports : L.noKept);
  });
}

// ---------- search: by object, or by a description when Frigate's semantic search is on ----------
function buildSearch() {
  var sem = liveServers().some(function (s) { return S.srv[s.id].semantic; });
  $('qfield').classList.toggle('hide', !sem);
  buildObjs();
  if (!S.search.label && !S.search.query) { $('srinfo').textContent = sem ? L.searchHelp : L.searchHelpObj; drop($('srlist')); }
}
function buildObjs() {
  var all = [];
  liveServers().forEach(function (s) { (S.srv[s.id].labels || []).forEach(function (l) { if (all.indexOf(l) < 0) all.push(l); }); });
  all.sort(function (a, b) { return objName(a).localeCompare(objName(b)); });
  tabs($('objs'), all.map(function (l) { return [l, objName(l)]; }), S.search.label, 'f');
}
function runSearch() {
  var lab = S.search.label, q = S.search.query, servers = liveServers();
  if (q) servers = servers.filter(function (s) { return S.srv[s.id].semantic; });
  if (!lab && !q) return buildSearch();
  $('srinfo').textContent = L.searching;
  var path = function () {
    return q ? '/api/events/search?query=' + encodeURIComponent(q) + '&search_type=thumbnail,description&limit=48' + (lab ? '&labels=' + encodeURIComponent(lab) : '')
      : '/api/events?labels=' + encodeURIComponent(lab) + '&limit=60';
  };
  Promise.all(servers.map(function (s) {
    return getJson(s, path()).then(function (l) { return (Array.isArray(l) ? l : []).map(function (x) { return { srv: s.id, x: x }; }); }, function () { return []; });
  })).then(function (all) {
    if (S.search.label !== lab || S.search.query !== q) return;
    var l = [].concat.apply([], all);
    if (!q) l.sort(function (a, b) { return b.x.start_time - a.x.start_time; });   // the semantic search comes best match first
    $('srinfo').textContent = (q ? '“' + q + '”' + (lab ? ' · ' + objName(lab) : '') : objName(lab)) + ' · ' + L.results(l.length);
    fill($('srlist'), l.slice(0, 60).map(function (o) { return eventCard(o.x, o.srv); }), L.noResults);
  });
}

// ---------- the timeline: one camera, one day, the recorded hours and the events on a bar ----------
function dayStart(off) { var d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - off); return d.getTime() / 1000; }
// the cameras with a timeline: those that keep a whole day; when none does, those that keep at least their events
function tlCams() {
  var full = S.cams.filter(function (c) { return c.full; });
  return full.length ? full : S.cams.filter(function (c) { return c.records; });
}
function tlCam() {
  var k = S.tl.key, l = tlCams();
  for (var i = 0; i < l.length; i++) if (l[i].srv + '|' + l[i].name === k) return l[i];
  return l[0] || null;
}
function buildTimeline() {
  var cam = tlCam();
  if (!cam) { $('tlcams').innerHTML = ''; $('tldays').innerHTML = ''; $('tlbar').classList.add('hide'); $('tlticks').innerHTML = ''; drop($('tllist')); $('tlinfo').textContent = L.noTimeline; return; }
  $('tlbar').classList.remove('hide');
  var key = cam.srv + '|' + cam.name;
  tabs($('tlcams'), tlCams().map(function (c) { return [c.srv + '|' + c.name, c.label + (many() ? ' · ' + srvName(server(c.srv)) : '')]; }), key, 'f');
  var days = [];
  for (var d = 0; d < 7; d++) days.push([String(d), d === 0 ? L.today : d === 1 ? L.yesterday : new Date(dayStart(d) * 1000).toLocaleDateString(LANG, { weekday: 'short', day: 'numeric' })]);
  tabs($('tldays'), days, String(S.tl.day), 'f');
  var ticks = '';
  for (var h = 0; h <= 24; h += 3) ticks += '<span data-css="left:' + (h / 24 * 100) + '%">' + (h < 10 ? '0' : '') + h + '</span>';
  $('tlticks').innerHTML = ticks; css($('tlticks'));
  if (S.tl.loaded !== key + '/' + S.tl.day || S.tl.d0 !== dayStart(S.tl.day) || (S.tl.day === 0 && Date.now() - S.tl.at > 60000)) loadTimeline(cam);
  else paintTimeline();
}
function loadTimeline(cam) {
  var s = server(cam.srv), d0 = dayStart(S.tl.day), d1 = d0 + 86400, want = cam.srv + '|' + cam.name + '/' + S.tl.day;
  S.tl.loaded = want; S.tl.d0 = d0; S.tl.at = Date.now(); S.tl.reviews = []; S.tl.hours = {};
  $('tlinfo').textContent = L.loading; $('tlmarks').innerHTML = ''; $('tlhours').innerHTML = ''; drop($('tllist'));
  var tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { /* the server's own zone */ }
  var day = new Date(d0 * 1000), dayKey = day.getFullYear() + '-' + pad(day.getMonth() + 1) + '-' + pad(day.getDate());
  Promise.all([
    getJson(s, '/api/review?cameras=' + encodeURIComponent(cam.name) + '&after=' + d0 + '&before=' + d1 + '&limit=500').catch(function () { return []; }),
    getJson(s, '/api/' + encodeURIComponent(cam.name) + '/recordings/summary' + (tz ? '?timezone=' + encodeURIComponent(tz) : '')).catch(function () { return []; })
  ]).then(function (r) {
    if (S.tl.loaded !== want) return;
    S.tl.reviews = (Array.isArray(r[0]) ? r[0] : []).filter(function (x) { return x.start_time >= d0 && x.start_time < d1; })
      .sort(function (a, b) { return a.start_time - b.start_time; });
    (Array.isArray(r[1]) ? r[1] : []).forEach(function (d) { if (d.day === dayKey) (d.hours || []).forEach(function (h) { S.tl.hours[+h.hour] = h; }); });
    var last = S.tl.reviews[S.tl.reviews.length - 1], now = Date.now() / 1000;
    S.tl.cursor = last ? Math.floor(last.start_time) - 5 : Math.min(now - 300, d0 + 43200);
    if (S.tl.cursor < d0) S.tl.cursor = d0;
    paintTimeline(true);
  });
}
function pad(n) { return (n < 10 ? '0' : '') + n; }
function paintTimeline(all) {
  var d0 = dayStart(S.tl.day), cam = tlCam();
  if (!cam) return;
  if (all) {
    var hrs = '';
    for (var h = 0; h < 24; h++) {
      var x = S.tl.hours[h], a = x ? Math.min(1, 0.25 + (x.duration || 0) / 3600 * 0.75) : 0;
      hrs += '<i data-css="left:' + (h / 24 * 100) + '%;opacity:' + a.toFixed(2) + '"></i>';
    }
    $('tlhours').innerHTML = hrs; css($('tlhours'));
    $('tlmarks').innerHTML = S.tl.reviews.map(function (r) {
      var l = (r.start_time - d0) / 864, w = Math.max(0.12, ((r.end_time || Date.now() / 1000) - r.start_time) / 864);
      return '<i class="' + (r.severity === 'alert' ? 'alert' : '') + '" data-css="left:' + l.toFixed(3) + '%;width:' + w.toFixed(3) + '%"></i>';
    }).join('');
    css($('tlmarks'));
    var cards = S.tl.reviews.slice().reverse().map(function (r) { return reviewCard(r, cam.srv); });
    cards.forEach(function (c) { var t = when(c.data.start_time); c.line1 = t.replace(/^.* (\d)/, '$1'); c.line2 = c.line2.slice(t.length + 3) || c.badge; });
    fill($('tllist'), cards, L.noEvents);
  }
  var c = S.tl.cursor, cur = $('tlcur');
  cur.style.left = ((c - d0) / 864).toFixed(3) + '%';
  cur.querySelector('b').textContent = new Date(c * 1000).toLocaleTimeString(LANG, { hour: '2-digit', minute: '2-digit' });
  var h = new Date(c * 1000).getHours(), inHour = S.tl.reviews.filter(function (r) { return new Date(r.start_time * 1000).getHours() === h; }).length;
  $('tlinfo').textContent = (S.tl.hours[h] ? L.recorded : L.notRecorded) + ' · ' + L.inHour(inHour) + ' · ' + L.reviewsDay(S.tl.reviews.length);
}
function moveCursor(sec) {
  var d0 = dayStart(S.tl.day), end = Math.min(d0 + 86399, Date.now() / 1000 - 30);
  S.tl.cursor = Math.max(d0, Math.min(end, S.tl.cursor + sec));
  paintTimeline();
}
function jumpEvent(dir) {
  var l = S.tl.reviews, c = S.tl.cursor, t = null;
  for (var i = 0; i < l.length; i++) {
    var s = Math.floor(l[i].start_time) - 5;
    if (dir > 0 && s > c + 1) { t = s; break; }
    if (dir < 0 && s < c - 1) t = s;
  }
  if (t != null) { S.tl.cursor = t; paintTimeline(); }
}

// ---------- focus and moving with the arrows ----------
function layerRoot() { return S.layer === 'setup' ? $('panel') : S.layer === 'main' ? $('main') : null; }
function focusables() {
  var root = layerRoot();
  if (!root) return [];
  return Array.prototype.filter.call(root.querySelectorAll('.fc'), function (el) { return el.offsetParent !== null; });
}
function setFocus(el) {
  if (S.focus) S.focus.classList.remove('focus');
  document.querySelectorAll('.cam.near').forEach(function (n) { n.classList.remove('near'); });
  S.focus = el || null;
  if (!el) return;
  el.classList.add('focus');
  if (el.classList.contains('cam')) {
    var row = el.parentNode.children, i = Array.prototype.indexOf.call(row, el), cols = el.parentNode.style.gridTemplateColumns.split(',')[0].replace(/\D/g, '') | 0 || 1;
    [i - 1, i + 1].forEach(function (j) { if (row[j] && Math.floor(j / cols) === Math.floor(i / cols)) row[j].classList.add('near'); });
    S.tl.key = el.dataset.k;   // the timeline opens on the camera last looked at
  }
  if (S.layer === 'main') { scrollTo(el); paintHint(); }
}
// the nearest focusable in a direction, by where things are on screen
function step(dir) {
  var list = focusables(), cur = S.focus;
  if (!cur || list.indexOf(cur) < 0) return setFocus(list[0]);
  if (S.layer === 'setup') {   // the panel is a column of rows, then a row of buttons
    var rows = list.filter(function (el) { return !el.classList.contains('btn'); }), btns = list.filter(function (el) { return el.classList.contains('btn'); });
    var ri = rows.indexOf(cur), bi = btns.indexOf(cur);
    if (dir === K.DOWN) return setFocus(ri >= 0 ? (rows[ri + 1] || btns[0] || cur) : cur);
    if (dir === K.UP) return setFocus(ri > 0 ? rows[ri - 1] : bi >= 0 ? (rows[rows.length - 1] || cur) : cur);
    if (bi >= 0 && dir === K.LEFT) return setFocus(btns[bi - 1] || cur);
    if (bi >= 0 && dir === K.RIGHT) return setFocus(btns[bi + 1] || cur);
    return;
  }
  // the rail is a column: up and down stay in it, right goes back to the page
  var inRail = !!cur.closest('#rail');
  if (inRail && (dir === K.UP || dir === K.DOWN)) {
    var navs = list.filter(function (el) { return el.closest('#rail'); }), ni = navs.indexOf(cur);
    return setFocus(navs[ni + (dir === K.DOWN ? 1 : -1)] || cur);
  }
  if (inRail && dir === K.RIGHT) return setFocus(S.lastPageFocus && S.lastPageFocus.isConnected && S.lastPageFocus.offsetParent ? S.lastPageFocus : firstOf(S.page));
  var a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2, best = null, bs = 1e9;
  list.forEach(function (el) {
    if (el === cur || (!inRail && dir !== K.LEFT && el.closest('#rail'))) return;
    var b = el.getBoundingClientRect(), bx = b.left + b.width / 2, by = b.top + b.height / 2, dx = bx - ax, dy = by - ay, main, side;
    if (dir === K.LEFT) { if (b.right > a.left + 4) return; main = -dx; side = Math.abs(dy); }
    else if (dir === K.RIGHT) { if (b.left < a.right - 4) return; main = dx; side = Math.abs(dy); }
    else if (dir === K.UP) { if (b.bottom > a.top + 4) return; main = -dy; side = Math.abs(dx); }
    else { if (b.top < a.bottom - 4) return; main = dy; side = Math.abs(dx); }
    var s = main + side * 2.2;
    if (s < bs) { bs = s; best = el; }
  });
  if (best) {
    if (!inRail && best.closest('#rail')) { S.lastPageFocus = cur; best = document.querySelector('.nav.sel') || best; }
    setFocus(best);
  }
}
// keeps the focused thing inside the window: each page moves up and down on its own
function scrollTo(el) {
  var sc = el.closest('.pscroll');
  if (!sc) return;
  var y = +sc.dataset.y || 0, vh = $('view').clientHeight, top = el.offsetTop, node = el.offsetParent;
  while (node && node !== sc) { top += node.offsetTop; node = node.offsetParent; }
  var h = el.offsetHeight;
  if (el.classList.contains('cam') && el.dataset.row === '0') { var hd = el.parentNode.previousElementSibling; if (hd && hd.tagName === 'H2') { h += top - hd.offsetTop; top = hd.offsetTop; } }
  if (top - y < 24) y = top - 24;
  if (top + h - y > vh - 90) y = top + h - vh + 90;
  if (el === sc.querySelector('.fc')) y = 0;
  y = Math.max(0, y);
  sc.dataset.y = y;
  sc.style.transform = 'translateY(' + (-y) + 'px)';
}
function paintHint() {
  var f = S.focus, h = '';
  if ($('problem').classList.contains('on') && !(f && f.closest('#rail'))) h = '';
  else if (!f) h = '';
  else if (f.closest('#rail')) h = L.railHint;
  else if (f.classList.contains('cam')) h = L.gridHint;
  else if (f.classList.contains('card')) h = L.cardHint;
  else if (f.id === 'tlbar') h = L.tlHint;
  else if (f.classList.contains('chip')) h = L.chipHint;
  else if (f.classList.contains('field')) h = L.editHint;
  $('hint').textContent = h;
}

// ---------- full screen: a camera live (go2rtc's MSE through Frigate), or a recording ----------
var CODECS = ['avc1.640029', 'avc1.64002A', 'avc1.640033', 'hvc1.1.6.L153.B0', 'mp4a.40.2', 'mp4a.40.5', 'flac', 'opus'];
function codecs() {
  if (!window.MediaSource) return '';
  return CODECS.filter(function (c) { return MediaSource.isTypeSupported('video/mp4; codecs="' + c + '"'); }).join();
}
function openLive(i) {
  if (!S.cams.length) return;
  i = (i + S.cams.length) % S.cams.length;
  if (disabled(S.cams[i])) return explainFailure(S.cams[i]);
  closeStream();
  var cam = S.cams[i], lv = $('live');
  S.live = { idx: i, cam: cam, srv: server(cam.srv), gen: (S.live ? S.live.gen : 0) + 1 };
  S.layer = 'live';
  lv.className = 'on waiting';
  $('lname').textContent = cam.label + srvTag(cam.srv);
  badge(L.live, true);
  $('lhint').textContent = L.liveHint;
  $('limg').removeAttribute('src');
  quietSoon();
  stills(S.live.gen);
  mse(S.live.gen);   // with a login the video may still be refused (no header on a WebSocket): then the pictures stay
}
function badge(text, live) { $('lbadge').textContent = text; $('lbadge').className = live ? 'live' : ''; }
// pictures every half second until the video plays, or for good when it cannot
function stills(gen) {
  var l = S.live;
  if (!l || l.gen !== gen || l.clip || l.asking) return;
  if ($('live').classList.contains('playing')) return;
  l.asking = true;   // one round at a time: every failed try of the video comes back here
  picture($('limg'), l.srv, snapPath(l.cam, 1080), function (ok) {
    if (ok) $('live').classList.remove('waiting');
    setTimeout(function () { l.asking = false; stills(gen); }, 500);
  });
}
function mse(gen) {
  var list = codecs();
  if (!list) return toStills(gen);
  var v = $('lvid'), ms = new MediaSource(), ws, sb = null, queue = [], att = S.live.att = (S.live.att || 0) + 1;
  S.live.ms = ms;
  // the next piece into the buffer; when it is full (a TV gives it little room) the seconds already seen go first
  function feed() {
    if (sb.updating || !queue.length) return;
    try { sb.appendBuffer(queue[0]); queue.shift(); } catch (e) {
      var from = v.buffered.length ? v.buffered.start(0) : 0;
      try { if (v.currentTime - from > 3) sb.remove(from, v.currentTime - 2); else queue.shift(); } catch (x) { queue.shift(); }
    }
  }
  v.src = S.live.url = URL.createObjectURL(ms);
  ms.addEventListener('sourceopen', function () {
    if (!S.live || S.live.gen !== gen) return;
    try { ws = new WebSocket(S.live.srv.url.replace(/^http/i, 'ws') + '/live/mse/api/ws?src=' + encodeURIComponent(S.live.cam.stream)); } catch (e) { return toStills(gen); }
    ws.binaryType = 'arraybuffer';
    S.live.ws = ws;
    ws.onopen = function () { ws.send(JSON.stringify({ type: 'mse', value: list })); };
    ws.onmessage = function (m) {
      if (!S.live || S.live.gen !== gen) return;
      S.live.heard = Date.now();
      if (typeof m.data === 'string') {
        var msg; try { msg = JSON.parse(m.data); } catch (e) { return; }
        if (msg.type === 'mse') {
          try { sb = ms.addSourceBuffer(msg.value); sb.mode = 'segments'; } catch (e) { return toStills(gen); }
          sb.addEventListener('updateend', function () { if (queue.length) feed(); else trim(v, sb); });
        } else if (msg.type === 'error') toStills(gen);
        return;
      }
      if (!sb) return;
      queue.push(m.data); if (queue.length > 60) queue.shift();
      feed();
    };
    ws.onclose = function () { if (S.live && S.live.gen === gen && !S.live.clip) toStills(gen); };
  });
  // Some TVs fire playing before the decoder rejects the first frames.
  // Keep showing pictures until the viewer closes the player.
  v.onerror = function () {
    if (!S.live || S.live.ms !== ms || !v.error || v.error.code !== 3) return;
    markDisabled(S.live.cam, true);
    toStills(gen, true);
  };
  v.onplaying = function () { if (S.live && S.live.gen === gen) { $('live').classList.add('playing'); $('live').classList.remove('waiting'); badge(L.live, true); } };
  v.play().catch(function () { /* starts when the first data comes */ });
  setTimeout(function () { if (S.live && S.live.ms === ms && S.live.att === att && !$('live').classList.contains('playing')) toStills(gen); }, 8000);
}
// The connection can die without closing (the Wi-Fi gone, the camera off): with nothing new for ten seconds the picture on
// screen is old, so it ends as a close would. A video that has played for a minute gets its tries back.
setInterval(function () {
  var l = S.live;
  if (!l || !l.ws || !$('live').classList.contains('playing')) { if (l) l.good = 0; return; }
  if (Date.now() - l.heard > 10000) return toStills(l.gen);
  l.good = (l.good || 0) + 1;
  if (l.good === 30) l.tries = 0;
}, 2000);
// stay near the live edge, and do not let the buffer grow without end
function trim(v, sb) {
  if (!v.buffered.length || (S.live && S.live.clip)) return;
  var end = v.buffered.end(v.buffered.length - 1), start = v.buffered.start(0);
  if (end - v.currentTime > 1.5) v.currentTime = end - 0.4;
  if (v.paused) v.play().catch(function () {});
  if (end - start > 30 && !sb.updating) { try { sb.remove(start, end - 15); } catch (e) { /* later */ } }
}
function toStills(gen, noRetry) {
  if (!S.live || S.live.gen !== gen) return;
  closeStream();
  badge(L.stills, false);
  $('live').classList.remove('playing');
  stills(gen);
  if (noRetry) return;
  // the video is tried again a few times: the TV's decoder may still have been busy with what was playing before
  var l = S.live;
  l.tries = (l.tries || 0) + 1;
  if (l.tries <= 3) setTimeout(function () { if (S.live === l && l.gen === gen && S.layer === 'live') mse(gen); }, 5000 * l.tries);
}
function closeStream() {
  var l = S.live, v = $('lvid');
  if (!l) return;
  if (l.ws) { l.ws.onclose = null; try { l.ws.close(); } catch (e) { /* closed */ } l.ws = null; }
  if (l.ms) { try { if (l.ms.readyState === 'open') l.ms.endOfStream(); } catch (e) { /* ended */ } l.ms = null; }
  if (l.url) { URL.revokeObjectURL(l.url); l.url = null; }
  v.onplaying = null; v.onerror = null; v.onwaiting = null;
  v.pause(); v.removeAttribute('src'); v.load();
}
// a recording: a review or an event (its span), an export (its file), or the timeline (from a moment on)
function play(srvId, cam, label, src, note, fallback) {
  closeStream();
  var lv = $('live'), v = $('lvid'), s = server(srvId);
  if (!s) return;
  S.live = { idx: -1, cam: { name: cam, label: label }, srv: s, clip: true, gen: (S.live ? S.live.gen : 0) + 1 };
  S.layer = 'live';
  lv.className = 'on waiting';
  $('lname').textContent = label + srvTag(srvId);
  badge(note, false);
  $('lhint').textContent = L.clipHint;
  $('limg').removeAttribute('src');
  quietSoon();
  v.onplaying = function () { lv.classList.add('playing'); lv.classList.remove('waiting'); };
  v.onwaiting = function () { lv.classList.add('waiting'); };
  v.onerror = function () {
    if (fallback) { var f = fallback; fallback = null; v.src = s.url + f; v.play().catch(function () {}); return; }
    lv.classList.remove('waiting'); badge(L.cantPlay, false);
  };
  v.src = s.url + src;
  v.play().catch(function () {});
}
function clipPath(cam, a, b) { return '/api/' + encodeURIComponent(cam) + '/start/' + Math.floor(a) + '/end/' + Math.ceil(b) + '/clip.mp4'; }
function hls() { var v = $('lvid'); return !!(v.canPlayType && v.canPlayType('application/vnd.apple.mpegurl')); }
function openItem(c) {
  var x = c.data, s = c.srv;
  if (c.kind === 'export') return play(s, x.camera, camLabel(s, x.camera), '/exports/' + encodeURIComponent(base(x.video_path)), L.saved1 + ' · ' + when(x.date));
  if (!x.end_time) { for (var i = 0; i < S.cams.length; i++) if (S.cams[i].srv === s && S.cams[i].name === x.camera) return openLive(i); }
  var note = L.recording + ' · ' + when(x.start_time);
  if (c.kind === 'event' && x.has_clip !== false) return play(s, x.camera, camLabel(s, x.camera), '/api/events/' + encodeURIComponent(x.id) + '/clip.mp4', note);
  play(s, x.camera, camLabel(s, x.camera), clipPath(x.camera, x.start_time - 2, (x.end_time || x.start_time + 30) + 2), note);
}
// from the timeline: from the first recorded moment at or after the cursor (cameras that record on motion leave gaps),
// an hour of it as HLS when the TV plays it, otherwise ten minutes as one mp4
function playFrom(cam, t) {
  var s = server(cam.srv), now = Date.now() / 1000;
  var segments = function (to) {
    return getJson(s, '/api/' + encodeURIComponent(cam.name) + '/recordings?after=' + Math.floor(t - 15) + '&before=' + Math.ceil(Math.min(to, now))).then(function (l) {
      return (Array.isArray(l) ? l : []).filter(function (r) { return r.end_time > t; }).sort(function (a, b) { return a.start_time - b.start_time; });
    });
  };
  // a minute first, which is enough when the camera was recording; six hours only to find the end of a gap
  segments(t + 60).then(function (l) { return l.length ? l : segments(t + 6 * 3600); }).then(function (segs) {
    if (S.layer !== 'main' || S.page !== 'timeline') return;
    if (!segs.length) { $('tlinfo').textContent = L.noRecording; return; }
    var from = Math.max(t, segs[0].start_time);
    if (from - t > 60) { S.tl.cursor = from; paintTimeline(); }
    var note = L.recording + ' · ' + when(from), end = Math.min(from + 3600, Date.now() / 1000);
    var mp4 = clipPath(cam.name, from, Math.min(from + 600, Date.now() / 1000));
    if (hls()) play(cam.srv, cam.name, cam.label, '/vod/' + encodeURIComponent(cam.name) + '/start/' + Math.floor(from) + '/end/' + Math.ceil(end) + '/index.m3u8', note, mp4);
    else play(cam.srv, cam.name, cam.label, mp4, note);
  }, function () { $('tlinfo').textContent = L.noRecording; });
}
function closeLive() {
  closeStream();
  S.live = null;
  $('live').className = '';
  S.layer = 'main';
  setFocus(S.focus);
}
var quietT = null;
function quietSoon() {
  $('live').classList.remove('quiet');
  clearTimeout(quietT);
  quietT = setTimeout(function () { $('live').classList.add('quiet'); }, 4000);
}

// ---------- the servers panel: the list, and the form for one server ----------
function openServers() {
  stopEdit();
  S.layer = 'setup'; S.form = null;
  $('setup').classList.add('on');
  $('pform').classList.add('hide'); $('plist').classList.remove('hide');
  $('st').textContent = L.servers; $('ss').textContent = L.serversSub; $('shelp').textContent = '';
  var was = S.listFocus;
  $('plist').innerHTML = S.cfg.servers.map(function (s) {
    var x = S.srv[s.id] || {}, state = x.online ? L.online + ' · ' + x.version + ' · ' + L.nCams(x.cams ? x.cams.length : 0) : x.busy ? '…' : L[x.err] || L.offline;
    return '<div class="srow fc" data-id="' + esc(s.id) + '"><i class="' + (x.online ? 'up' : x.online === false ? 'down' : '') + '"></i><div><b>' + esc(srvName(s)) +
      '</b><small>' + esc(s.url) + ' · ' + esc(state) + '</small></div><em>›</em></div>';
  }).join('') + '<div class="srow add fc" data-id=""><i></i><div><b>' + esc(L.addServer) + '</b></div><em>+</em></div>' +
    '<div class="btns"><div class="btn fc" data-act="close">' + esc(L.close) + '</div></div>';
  var el = was != null && $('plist').querySelector('[data-id="' + cssq(was) + '"]');
  setFocus(el || $('plist').querySelector('.srow'));
}
function openForm(id, msg, bad) {
  stopEdit();
  S.layer = 'setup';
  var s = id ? server(id) : null;
  S.form = { id: s ? s.id : '' };
  $('setup').classList.add('on');
  $('plist').classList.add('hide'); $('pform').classList.remove('hide');
  $('st').textContent = s ? L.editTitle : L.setupTitle; $('ss').textContent = L.setupSub; $('shelp').textContent = L.editHint;
  $('fName').value = s ? s.name || '' : ''; $('fUrl').value = s ? s.url : ''; $('fUser').value = s ? s.user || '' : ''; $('fPass').value = s ? s.pass || '' : '';
  $('bDel').classList.toggle('hide', !s); $('bDel').textContent = L.del; $('bDel').dataset.sure = '';
  $('bCancel').classList.toggle('hide', !S.cfg.servers.length);
  result(msg || '', bad);
  setFocus(document.querySelector('.field[data-in="' + (s ? 'fUrl' : 'fName') + '"]'));
}
function closeSetup() {
  stopEdit();
  $('setup').classList.remove('on'); S.layer = 'main'; S.form = null;
  if (S.failedCam) {
    S.failedCam = null;
    return setFocus(S.returnFocus && S.returnFocus.isConnected ? S.returnFocus : firstOf(S.page));
  }
  setFocus(S.focus && S.focus.isConnected && !S.focus.closest('#panel') ? S.focus : firstOf(S.page));
  if (!S.focus || S.focus.closest('#panel')) setFocus(firstOf(S.page));
}
function result(msg, bad) { var r = $('sres'); r.textContent = msg; r.className = bad === true ? 'bad' : bad === false ? 'ok' : ''; }
function formServer() {
  var url = cleanUrl($('fUrl').value);
  if (!url) return null;
  return { id: S.form.id || newId(), name: $('fName').value.trim(), url: url, user: $('fUser').value.trim(), pass: $('fPass').value };
}
var trying = 0;
function test(andSave) {
  stopEdit();
  var s = formServer();
  if (!s) return result(L.errUrl, true);
  var n = ++trying;
  result(L.testing);
  connect(s).then(function (d) {
    if (n !== trying) return;
    result(L.ok(d.version, d.cams.length), false);
    $('fUrl').value = s.url;
    if (!andSave) return;
    var first = !S.cfg.servers.length, i = -1;
    S.cfg.servers.forEach(function (x, j) { if (x.id === s.id) i = j; });
    if (i >= 0) S.cfg.servers[i] = s; else S.cfg.servers.push(s);
    store();
    S.srv[s.id] = { cams: d.cams, version: d.version, semantic: d.semantic, online: true };
    getJson(s, '/api/labels').then(function (l) { S.srv[s.id].labels = l; }, function () {});
    S.listFocus = s.id;
    changed();
    setTimeout(function () { if (S.layer !== 'setup' || !S.form) return; if (first) closeSetup(); else openServers(); }, 700);
  }, function (e) { if (n === trying) result(L[e.code] || L.errReach, true); });
}
function removeServer() {
  var b = $('bDel');
  if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = L.delSure; return; }
  var id = S.form.id;
  S.cfg.servers = S.cfg.servers.filter(function (s) { return s.id !== id; });
  if (S.cfg.view === id) S.cfg.view = 'all';
  delete S.srv[id];
  store();
  S.listFocus = null;
  changed();
  if (S.cfg.servers.length) openServers(); else openForm('');
}
function edit(field) {
  var inp = $(field.dataset.in);
  field.classList.add('editing');
  S.editing = inp;
  inp.focus();
  try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) { /* password fields */ }
}
function stopEdit() {
  if (!S.editing) return;
  var inp = S.editing, f = inp.closest('.field');
  inp.blur(); S.editing = null;
  if (f) f.classList.remove('editing');
  if (inp.id === 'fQuery' && inp.value.trim() !== S.search.query) { S.search.query = inp.value.trim(); runSearch(); }
}

// the app comes back to the screen: the live video is started again (its connection does not survive), the pages are read again
document.addEventListener('visibilitychange', function () {
  if (document.hidden) return;
  if (S.layer === 'live' && S.live && !S.live.clip) return openLive(S.live.idx);
  if (S.layer === 'main' && S.cfg.servers.length) { showPage(S.page, true); newAlerts(); }
});

// ---------- the clock ----------
function tick() {
  var t = new Date().toLocaleTimeString(LANG, { hour: '2-digit', minute: '2-digit' });
  $('clock').textContent = t; $('lclock').textContent = t;
}
setInterval(tick, 5000);

// ---------- the remote ----------
function act(el) {
  if (!el) return;
  var a = el.dataset.act, k = el.dataset.k;
  if (el.classList.contains('nav') && el.dataset.page) return showPage(el.dataset.page);
  if (a === 'servers') return openServers();
  if (el.classList.contains('chip')) return pickView(el.dataset.v);
  if (el.classList.contains('cam')) return openLive(+el.dataset.i);
  if (el.classList.contains('card')) return S.items[k] && openItem(S.items[k]);
  if (el.classList.contains('field')) return edit(el);
  if (el.classList.contains('srow')) { S.listFocus = el.dataset.id; return openForm(el.dataset.id); }
  if (el.classList.contains('tab')) {
    var v = el.dataset.f, box = el.parentNode.id;
    if (box === 'evtabs') { S.ev.filter = v; S.ev.sig = ''; return loadEvents(); }
    if (box === 'svtabs') { S.saved.tab = v; return loadSaved(); }
    if (box === 'objs') { S.search.label = S.search.label === v ? '' : v; buildObjs(); return runSearch(); }
    if (box === 'tlcams') { S.tl.key = v; return buildTimeline(); }
    if (box === 'tldays') { S.tl.day = +v; return buildTimeline(); }
  }
  if (el.id === 'tlbar') { var c = tlCam(); if (c) playFrom(c, S.tl.cursor); return; }
  if (a === 'retry') { $('problem').classList.remove('on'); S.cfg.servers.forEach(function (s) { if (S.srv[s.id]) S.srv[s.id].busy = false; }); return connectAll(); }
  if (a === 'test') return test(false);
  if (a === 'save') return test(true);
  if (a === 'del') return removeServer();
  if (a === 'cancel') return S.cfg.servers.length ? openServers() : null;
  if (a === 'retryLive' && S.failedCam) {
    var key = liveKey(S.failedCam);
    markDisabled(S.failedCam, false);
    closeSetup();
    var idx = S.cams.findIndex(function (cam) { return liveKey(cam) === key; });
    if (idx >= 0) return openLive(idx);
    return;
  }
  if (a === 'close') return closeSetup();
}
function isBack(k) { return k === K.BACK || k === K.ESC; }
function exitApp() { try { tizen.application.getCurrentApplication().exit(); } catch (e) { /* not on a TV */ } }
document.addEventListener('keydown', function (e) {
  var k = e.keyCode;
  if (S.editing) {   // typing in a field: only the keys that end it count here
    if (k === K.OK || k === K.DONE || k === K.CANCEL || isBack(k) || k === K.UP || k === K.DOWN) {
      e.preventDefault();
      stopEdit();
      if (k === K.UP || k === K.DOWN) step(k);
    }
    return;
  }
  if (S.layer === 'live') {
    e.preventDefault();
    quietSoon();
    var l = S.live, v = $('lvid');
    if (isBack(k)) return closeLive();
    if (l && l.clip) {
      if (k === K.OK || k === K.PLAY || k === K.PAUSE || k === K.PLAYPAUSE) { if (e.repeat) return; if (v.paused) v.play().catch(function () {}); else v.pause(); return; }
      if (k === K.RIGHT || k === K.FF) { try { v.currentTime = Math.min((v.duration || 1e9) - 0.5, v.currentTime + 10); } catch (x) { /* not yet */ } return; }
      if (k === K.LEFT || k === K.RW) { try { v.currentTime = Math.max(0, v.currentTime - 10); } catch (x) { /* not yet */ } return; }
      return;
    }
    if (k === K.RIGHT || k === K.CHUP) return openLive(l.idx + 1);
    if (k === K.LEFT || k === K.CHDN) return openLive(l.idx - 1);
    if (k >= 49 && k <= 57 && S.cams[k - 49]) return openLive(k - 49);
    return;
  }
  if (S.layer === 'main' && S.focus && S.focus.id === 'tlbar') {
    if (k === K.LEFT || k === K.RIGHT) { e.preventDefault(); return moveCursor(k === K.RIGHT ? 300 : -300); }
    if (k === K.CHUP || k === K.FF) { e.preventDefault(); return jumpEvent(1); }
    if (k === K.CHDN || k === K.RW) { e.preventDefault(); return jumpEvent(-1); }
  }
  if (k >= K.LEFT && k <= K.DOWN) { e.preventDefault(); return step(k); }
  if (k === K.OK) { e.preventDefault(); if (e.repeat) return; return act(S.focus); }   // OK held down counts once

  if (S.layer === 'main' && S.page === 'live' && k >= 49 && k <= 57 && S.cams[k - 49]) { e.preventDefault(); return openLive(k - 49); }
  if (isBack(k)) {
    e.preventDefault();
    if (S.layer === 'setup') {
      if (S.form && S.cfg.servers.length) return openServers();
      if (S.form) return exitApp();
      return closeSetup();
    }
    if (S.focus && !S.focus.closest('#rail')) { S.lastPageFocus = S.focus; return setFocus(document.querySelector('.nav.sel')); }
    if (S.page !== 'live') return showPage('live');
    exitApp();
  }
});

// styles for generated HTML: set through the CSSOM, since the TV's CSP (style-src 'self') drops style attributes in markup
function css(root) {
  Array.prototype.forEach.call(root.querySelectorAll('[data-css]'), function (el) {
    el.getAttribute('data-css').split(';').forEach(function (d) { var i = d.indexOf(':'); if (i > 0) el.style.setProperty(d.slice(0, i).trim(), d.slice(i + 1).trim()); });
    el.removeAttribute('data-css');
  });
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
function cssq(s) { return String(s).replace(/["\\]/g, '\\$&'); }

// ---------- words, keys, and off we go ----------
function words() {
  document.documentElement.lang = LANG;
  Array.prototype.forEach.call(document.querySelectorAll('.nav'), function (n) { n.querySelector('span').textContent = L.nav[n.dataset.page || 'servers']; });
  $('lName').innerHTML = esc(L.name) + '<small>' + esc(L.optional) + '</small>';
  $('lUrl').textContent = L.url;
  $('lUser').innerHTML = esc(L.user) + '<small>' + esc(L.optional) + '</small>';
  $('lPass').innerHTML = esc(L.pass) + '<small>' + esc(L.optional) + '</small>';
  $('lQuery').textContent = L.describe;
  $('fName').placeholder = L.namePh;
  $('fUrl').placeholder = 'http://192.168.1.20:5000';
  $('fQuery').placeholder = L.queryPh;
  $('bTest').textContent = L.test; $('bSave').textContent = L.save; $('bCancel').textContent = L.cancel;
  $('pRetry').textContent = L.retry; $('pSetup').textContent = L.nav.servers;
}
try {
  ['ChannelUp', 'ChannelDown', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaFastForward', 'MediaRewind']
    .forEach(function (k) { try { tizen.tvinputdevice.registerKey(k); } catch (x) { /* not on this model */ } });
} catch (e) { /* not on a TV */ }
fit();
words();
tick();
S.cfg = load();
showPage('live', true);
if (S.cfg.servers.length) { connectAll(); S.pending = 'live'; setFocus(firstOf('live')); setTimeout(newAlerts, 4000); }
else { paintStatus(); openForm(''); }
