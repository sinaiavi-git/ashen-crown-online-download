// Plays the packed game as a player does, on Linux, Mac or Windows: start screen, new account, new hero, a walk in the first land, back to the start screen, quit.
// It starts its own throwaway world unless WORLD is set, and keeps away from real settings.
//   node tools/app-test.mjs <the game's program file> [folder for pictures]        ARGS="--no-sandbox" adds switches, WORLD=http://... uses another world
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), [, , exe, out = path.join(os.tmpdir(), 'app-test')] = process.argv;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aco-app-')), PORT = 4170, CDP = 9337, wait = (ms) => new Promise((r) => setTimeout(r, ms)), t0 = Date.now();
fs.mkdirSync(out, { recursive: true }); const errors = [], say = (...a) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)} s`, ...a);
let game, realm; const end = (code) => { for (const c of [game, realm]) try { c?.kill('SIGKILL'); } catch { /* gone */ } fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); process.exit(code); };
const fail = (m) => { console.log('FAIL', m, errors.slice(0, 5).join(' | ')); try { console.log(fs.readFileSync(path.join(tmp, 'game', 'app', 'update.log'), 'utf8').slice(-1500)); } catch { /* none */ } end(1); }; setTimeout(() => fail('took too long'), (Number(process.env.LIMIT) || 240) * 1000);
const own = fs.existsSync(path.join(root, 'server.js')); // without the server's code (it is not in the download) a stand-in answers, and the test ends at the sign-in
if (!process.env.WORLD && !own) http.createServer((q, a) => { const js = q.url.includes('/socket.io.js') && [root, 'build', '.'].map((d) => path.join(d, 'node_modules/socket.io-client/dist/socket.io.js')).find((f) => fs.existsSync(f)); if (js) { a.writeHead(200, { 'content-type': 'text/javascript' }); return a.end(fs.readFileSync(js)); } a.writeHead(q.url === '/healthz' ? 200 : 503, { 'content-type': 'application/json' }); a.end(JSON.stringify({ ok: true, version: process.env.VERSION || JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version })); }).listen(PORT, '127.0.0.1');
else if (!process.env.WORLD) {
  realm = spawn(process.execPath, [path.join(root, 'server.js')], { env: { ...process.env, REALM: '1', PORT: String(PORT), HOST: '127.0.0.1', SAVE_DIR: path.join(tmp, 'world', 'saves') }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => realm.stdout.on('data', (b) => String(b).includes('listening') && r()));
}
/* a build without all its modules would open an error window on somebody's screen: it is never started */
const asar = [path.join(path.dirname(exe), 'resources'), path.join(path.dirname(exe), '..', 'Resources')].map((d) => path.join(d, 'app.asar')).find((f) => fs.existsSync(f));
if (asar) {
  const fd = fs.openSync(asar, 'r'), b = Buffer.alloc(16); fs.readSync(fd, b, 0, 16, 0); const h = Buffer.alloc(b.readUInt32LE(12)); fs.readSync(fd, h, 0, h.length, 16); fs.closeSync(fd);
  const inside = JSON.parse(h.toString('utf8')).files.node_modules?.files || {}, missing = ['express', 'body-parser', 'debug', 'ms', 'electron-updater', 'builder-util-runtime', 'fs-extra', 'js-yaml'].filter((m) => !inside[m]); if (missing.length) fail(`this build is not complete, so it was not started: ${missing.join(', ')}`);
}
game = spawn(exe, [`--remote-debugging-port=${CDP}`, ...(process.env.ARGS || '').split(' ').filter(Boolean)], { env: { ...process.env, ACO_REALM: process.env.WORLD || `http://127.0.0.1:${PORT}`, ACO_DATA: path.join(tmp, 'game') }, stdio: ['ignore', 'inherit', 'inherit'] });
let gone = null; game.on('exit', (c, s) => { gone = `${c ?? s}`; });
/* one page over the DevTools protocol */
const target = async () => { for (let i = 0; i < 120; i++) { if (gone) fail(`the game ended by itself (${gone})`); try { const p = (await (await fetch(`http://127.0.0.1:${CDP}/json`)).json()).find((x) => x.type === 'page'); if (p) return p; } catch { /* not up yet */ } await wait(500); } return fail('no window'); };
const ws = new WebSocket((await target()).webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); let id = 0; const open = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { open.get(m.id)?.(m); open.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(`${m.params.entry.text} ${m.params.entry.url || ''}`); };
const cdp = (method, params = {}) => new Promise((r) => { open.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const get = async (x) => { const r = (await cdp('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true })).result; return r?.exceptionDetails ? undefined : r?.result?.value; };
const until = async (x, sec, what) => { for (let i = 0; i < sec * 4; i++) { if (gone) fail(`the game ended by itself (${gone})`); if (await get(`!!(${x})`)) return say(what); await wait(250); } await shot('failed'); fail(`waited ${sec} s for: ${what}. On the screen: ${await get(`document.querySelector('#msg')?.textContent`) || ''}`); };
const shot = async (name) => { const r = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); if (r.result?.data) fs.writeFileSync(path.join(out, `${name}.jpg`), Buffer.from(r.result.data, 'base64')); };
const click = (sel) => get(`document.querySelector(${JSON.stringify(sel)}).click()`), type = async (sel, text) => { await get(`document.querySelector(${JSON.stringify(sel)}).focus()`); await cdp('Input.insertText', { text }); };
for (const d of ['Runtime', 'Log', 'Page']) await cdp(`${d}.enable`);

await until(`document.querySelector('#online') && !document.querySelector('#online').disabled`, 60, 'start screen'); say(await get(`document.querySelector('#version').textContent + ' ' + navigator.platform + ' ' + document.querySelector('#msg').textContent`)); await shot('1-start');
await click('#langs [lang=he]'); await until(`document.documentElement.dir === 'rtl' && document.querySelector('#quit').textContent !== 'Quit'`, 5, 'the start screen in Hebrew'); await shot('1-start-hebrew');
await click('#online'); await until(`document.querySelector('#form-account') && window.__aco`, 60, 'the game page, through the connection to the world');
await until(`document.documentElement.dir === 'rtl'`, 20, 'the game took the language of the start screen'); await click('.langs [data-lang=en]'); await until(`document.documentElement.dir === 'ltr'`, 5, 'and back to English');
say('graphics:', await get(`(() => { const g = document.createElement('canvas').getContext('webgl2'); const x = g?.getExtension('WEBGL_debug_renderer_info'); return x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : 'none'; })()`), '| fonts:', await get(`document.fonts.ready.then(() => [...document.fonts].filter((f) => f.status === 'loaded').length)`), '| ogg:', await get(`new Audio().canPlayType('audio/ogg; codecs=vorbis')`));
if (process.env.QUALITY) { await get(`localStorage.setItem('aco.settings', JSON.stringify({ quality: '${process.env.QUALITY}', weather: false })); location.reload()`); await wait(1500); }
await until(`window.__aco?.renderer?.assetsLoaded`, 120, 'models loaded'); await shot('2-title');
if (!process.env.WORLD && !own) { console.log('PASS up to the sign-in'); end(0); }
await click('[data-tab=create]'); await type('#form-account [name=login]', 'Tester'); await type('#form-account [name=pass]', 'Ember-4711-Vale'); await shot('3-account'); await click('#form-account button[type=submit]');
await until(`!document.querySelector('#form-hero').classList.contains('hidden') || !document.querySelector('#hero-panel').classList.contains('hidden')`, 20, 'account made');
if (await get(`document.querySelector('#form-hero').classList.contains('hidden')`)) await click('#hero-list button');
await type('#form-hero [name=name]', 'Alma'); await shot('4-hero'); await click('#form-hero button[type=submit]');
await until(`__aco.st.self || document.querySelector('#login').classList.contains('hidden')`, 60, 'hero made'); await wait(6000); await shot('5-opening');
await get(`__aco.socket.connected`) || fail('no live connection');
await get(`[...document.querySelectorAll('.st-skips button')].at(-1).click()`); await until(`[...document.querySelectorAll('button')].some((b) => b.textContent === 'Skip it' && b.offsetParent)`, 20, 'asked about the prologue'); await get(`[...document.querySelectorAll('button')].find((b) => b.textContent === 'Skip it').click()`); await until(`__aco.st.self && __aco.st.zone && !document.querySelector('#hud').classList.contains('hidden') && !document.body.classList.contains('prologue')`, 60, 'in the world'); await wait(4000);
const where = () => get(`document.querySelector('#minimap .coords').textContent`), before = await where(), at = JSON.parse(await get(`JSON.stringify([innerWidth, innerHeight])`));
for (let i = 0; i < 6 && (await where()) === before; i++) { const p = { x: at[0] * (i % 2 ? 0.62 : 0.4), y: at[1] * 0.45, button: 'left', clickCount: 1 }; await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...p, button: 'none' }); await wait(200); await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...p }); await wait(150); await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...p }); await wait(1500); }
await shot('6-world'); const after = await where(); say('walked', before, 'to', after); if (after === before) fail('the hero did not walk');
say('pictures a second:', await get(`new Promise((r) => { let n = 0; const t = performance.now(), f = () => { n++; performance.now() - t < 3000 ? requestAnimationFrame(f) : r(Math.round(n / 3)); }; f(); })`));
await get(`desktop.menu()`); await until(`document.querySelector('#online') && !document.querySelector('#online').disabled`, 30, 'back at the start screen'); if (await get(`document.documentElement.lang`) !== 'en') fail('the start screen forgot the language chosen in the game');
get(`desktop.quit()`); for (let i = 0; i < 40 && !gone; i++) await wait(250); if (!gone) fail('the game did not quit'); say('quit, code', gone);
const real = errors.filter((e) => !/favicon/.test(e)); say('errors:', real.slice(0, 5).join(' | ') || 'none'); console.log(real.length ? 'FAIL errors' : 'PASS'); end(real.length ? 1 : 0);
