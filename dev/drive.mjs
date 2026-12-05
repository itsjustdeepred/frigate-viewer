// Drives the app in headless Chrome with remote keys and takes a screenshot.
//   node dev/drive.mjs out.png [STEP ...]
// STEP: Left Right Up Down Enter Back Done ChUp ChDown 1-9 (a key), wait (2.5 s), wait:<ms>, type:<text> (into the focused input),
// eval:<js> (prints the result).
// Environment: URL (default app/index.html), LANG_AT (default en-US), SIZE=WxH (default 1920x1080), CLEAR=1 (empty
// localStorage first), SET=<json> (put this in localStorage as the saved connection), TRANSPARENT=1.
// Web security is off, as in the TV's web runtime, where the app's <access> rule lets it reach any address.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [out, ...steps] = process.argv.slice(2);
const [w, h] = (process.env.SIZE || '1920x1080').split('x').map(Number);
const lang = process.env.LANG_AT || 'en-US';
const url = process.env.URL || 'file://' + path.join(here, '..', 'app', 'index.html');
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ftv-chrome-'));
const port = 19300 + Math.floor(Math.random() * 500);
const chrome = spawn('google-chrome', ['--headless=new', '--hide-scrollbars', `--window-size=${w},${h}`, `--lang=${lang}`,
  '--disable-web-security', '--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required', ...(process.env.CHROME_FLAGS || '').split(' ').filter(Boolean),
  `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, 'about:blank'], { stdio: 'ignore', env: { ...process.env, LANGUAGE: lang } });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = {};
for (let i = 0; i < 60; i++) {
  try { const l = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); const p = l.find(t => t.type === 'page'); ws = new WebSocket(p.webSocketDebuggerUrl); break; } catch { await sleep(250); }
}
await new Promise(r => ws.onopen = r);
const logs = [];
ws.onmessage = m => {
  const d = JSON.parse(m.data);
  if (d.id && pend[d.id]) { pend[d.id](d.result || d.error); delete pend[d.id]; }
  if (d.method === 'Runtime.consoleAPICalled') logs.push(d.params.type + ': ' + d.params.args.map(a => a.value ?? a.description).join(' '));
  if (d.method === 'Runtime.exceptionThrown') logs.push('EXCEPTION: ' + JSON.stringify(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text));
};
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
await send('Emulation.setLocaleOverride', { locale: lang });
if (process.env.TRANSPARENT) await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
await send('Network.enable');
await send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (SMART-TV; Linux; Tizen 9.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 TV Safari/537.36', acceptLanguage: lang });
if (process.env.CLEAR || process.env.SET) {
  // localStorage belongs to the page's origin: open it once, write, then load it for real
  await send('Page.navigate', { url }); await sleep(800);
  const set = process.env.SET ? `localStorage.setItem('frigate-tv', ${JSON.stringify(process.env.SET)});` : '';
  await send('Runtime.evaluate', { expression: `localStorage.clear();${set}` });
}
await send('Page.navigate', { url });
await sleep(Number(process.env.FIRST_WAIT || 3500));
const KC = { Left: 37, Up: 38, Right: 39, Down: 40, Enter: 13, Back: 10009, Done: 65376, ChUp: 427, ChDown: 428, 1: 49, 2: 50, 3: 51, 4: 52, 5: 53, 6: 54, 7: 55, 8: 56, 9: 57 };
const key = (t, k) => send('Runtime.evaluate', { expression: `(document.activeElement||document).dispatchEvent(new KeyboardEvent('${t}',{keyCode:${k},which:${k},bubbles:true,cancelable:true}))` });
for (const s of steps) {
  if (s === 'wait') { await sleep(2500); continue; }
  if (s.startsWith('wait:')) { await sleep(Number(s.slice(5))); continue; }
  if (s.startsWith('type:')) { await send('Input.insertText', { text: s.slice(5) }); await sleep(200); continue; }
  if (s.startsWith('eval:')) { const r = await send('Runtime.evaluate', { expression: s.slice(5), returnByValue: true, awaitPromise: true }); console.log(JSON.stringify(r.result && r.result.value)); continue; }
  const k = KC[s];
  if (!k) throw new Error('Unknown step ' + s);
  await key('keydown', k); await sleep(60); await key('keyup', k); await sleep(450);
}
await sleep(500);
const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
if (logs.length) console.log(logs.join('\n'));
ws.close(); chrome.kill();
await sleep(400); try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Chrome may still be writing */ }
