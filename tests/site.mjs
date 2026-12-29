// Test du site : ouvre toutes les pages dans un vrai navigateur (Chrome ou Edge, sans fenêtre), clique partout,
// en français et en anglais, avec les données de démonstration puis les données publiées.
// Échoue si le site signale une erreur ou affiche « undefined », « NaN » ou « [object Object] ».
//
//   node tests/site.mjs                        tout tester (environ une minute)
//   node tests/site.mjs --data ../Observatory-data/_site    données d'un dossier local, à la place des données publiées
//   node tests/site.mjs --dump avant.json      garder aussi le contenu de chaque page, pour comparer deux versions du code
//
// Node 22 ou plus récent, rien à installer. CHROME=chemin/du/navigateur s'il n'est pas trouvé tout seul.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STEPS } from './steps.mjs';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const arg = name => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };
const DATA = arg('--data') && resolve(arg('--data')), DUMP = arg('--dump');
const NOW = arg('--now');                      // heure figée (AAAA-MM-JJTHH:MM:SSZ), pour comparer deux versions

const BROWSERS = [
  process.env.CHROME, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
];
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.csv': 'text/csv', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon'
};

// ---------------------------------------------------------------- serveur local
// /demo/ : le site avec DATA_URL vide ; /site/ : le site avec les données publiées, ou celles de --data
function serve() {
  const server = createServer((req, res) => {
    const [, mode, ...rest] = decodeURIComponent(new URL(req.url, 'http://x').pathname).split('/');
    const inData = mode === 'site' && rest[0] === 'data' && DATA;
    const base = inData ? DATA : ROOT, file = normalize(join(base, ...(inData ? rest.slice(1) : rest)) || 'index.html');
    const path = rest.join('/') === '' ? join(ROOT, 'index.html') : file;
    if (!path.startsWith(base) || !existsSync(path)) { res.writeHead(404); return res.end(); }
    let body = readFileSync(path);
    if (path.endsWith('config.js') && (mode === 'demo' || DATA)) {
      body = String(body).replace(/DATA_URL: '[^']*'/, `DATA_URL: '${mode === 'demo' ? '' : 'data/'}'`);
    }
    if (path.endsWith('index.html')) {           // zoom sans animation : le test n'a pas à l'attendre
      body = String(body).replace(/(<script src="[^"]*leaflet\.js"><\/script>)/, '$1<script>L.Map.mergeOptions({ zoomAnimation: false });</script>');
    }
    if (path.endsWith('index.html') && DUMP) {
      body = body.replace(/(<script src="js\/charts\.js[^>]*><\/script>)/, `$1<script>(${spy})()</script>`);
    }
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] || 'text/plain' });
    res.end(body);
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok(server)));
}
// Pour --dump : note ce qui est dessiné sur la carte et dans les graphiques, invisible dans le HTML
function spy() {
  window.__calls = [];
  const note = (name, args) => window.__calls.push(name + ' ' + JSON.stringify(args, (k, v) => v instanceof Element ? '#' + v.id : v));
  const create = Obs.createMap;
  Obs.createMap = (...a) => {
    const map = create(...a);
    for (const m of ['setData', 'setStations', 'setSites', 'setRings', 'select', 'values', 'fit', 'flyTo']) {
      const f = map[m];
      map[m] = function (...x) { note(m, x); return f.apply(this, x); };
    }
    return map;
  };
  const react = Plotly.react;
  Plotly.react = (el, data, layout, o) => { note('Plotly', ['#' + el.id, data, layout]); return react(el, data, layout, o); };
}

// ---------------------------------------------------------------- navigateur (protocole Chrome DevTools)
async function launch() {
  const exe = BROWSERS.find(b => b && existsSync(b));
  if (!exe) throw new Error('Aucun navigateur trouvé : indiquez-le avec la variable CHROME.');
  const dir = mkdtempSync(join(tmpdir(), 'observatory-test-'));
  const proc = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run',
    '--no-sandbox', '--window-size=1300,900', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const url = await new Promise((ok, ko) => {
    let s = '';
    proc.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) ok(m[0]); });
    proc.on('exit', () => ko(new Error('Le navigateur ne démarre pas.\n' + s)));
  });
  const ws = new WebSocket(url), wait = new Map(), listeners = [];
  await new Promise(ok => { ws.onopen = ok; });
  let id = 0;
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (!m.id) return listeners.forEach(f => f(m));
    const p = wait.get(m.id); wait.delete(m.id);
    m.error ? p.ko(new Error(m.error.message)) : p.ok(m.result);
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, ko) => {
    wait.set(++id, { ok, ko });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
  const close = async () => {
    const gone = new Promise(ok => proc.on('exit', ok));
    await send('Browser.close').catch(() => {});
    await gone;
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* dossier temporaire */ }
  };
  return { send, listeners, close };
}

async function openPage(browser, url, lang) {
  const { browserContextId } = await browser.send('Target.createBrowserContext');
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId, width: 1300, height: 900 });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => browser.send(m, p, sessionId), errors = [];
  browser.listeners.push(m => {
    if (m.sessionId !== sessionId) return;
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push(d.exception?.description || d.text);
    }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push(m.params.args.map(a => a.description || a.value).join(' '));
    }
  });
  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
  // fonds de carte inutiles ici ; aucune fenêtre GitHub ni téléchargement ne doit partir du test
  await send('Network.setBlockedURLs', { urls: ['*arcgisonline*', '*geo.admin.ch*', '*tile.openstreetmap*', '*/vault/*'] });
  await browser.send('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    try { localStorage.setItem('obs-lang', '${lang}'); } catch {}
    window.__opened = []; window.open = u => { window.__opened.push(u); };
    window.T = {
      // les données peuvent mettre un moment à arriver : on attend jusqu'à 15 secondes
      async filled(sel, name) {
        for (let i = 0; i < 150; i++) {
          if (document.querySelector(sel)?.innerText.trim()) return;
          await new Promise(r => setTimeout(r, 100));
        }
        throw new Error('rien ne s’affiche pour « ' + name + ' » (' + sel + ')');
      },
      wait: ms => new Promise(r => setTimeout(r, ms)),
      set(f, value) {
        const e = typeof f === 'string' ? document.querySelector(f) : f;
        e.value = value;
        for (const type of ['input', 'change']) e.dispatchEvent(new Event(type, { bubbles: true }));
      }
    };
    ${NOW ? `{ const D = Date, t = D.parse('${NOW}'); let seed = 1;
      window.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(t); } static now() { return t; } };
      Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647; }` : ''}` });
  await send('Page.navigate', { url });
  const run = async (fn, ...args) => {
    const r = await send('Runtime.evaluate', { expression: `(${fn})(${args.map(a => JSON.stringify(a)).join(',')})`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  return { run, errors };
}

// ---------------------------------------------------------------- dans la page
const loaded = async () => {
  for (let i = 0; i < 100; i++) {
    if (document.readyState === 'complete' && document.querySelector('#kpis')?.children.length) return true;
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('Le site ne se charge pas : ' + document.querySelector('#panel')?.innerText);
};
// Noms que les fichiers de js/app/ prennent dans Obs : un nom que personne ne fournit vaudrait « undefined » sans prévenir
const APP = join(ROOT, 'js/app');
const used = [...new Set(readdirSync(APP).flatMap(f => {
  const text = readFileSync(join(APP, f), 'utf8');
  const imported = (text.match(/const \{([^}]*)\} = Obs;/)?.[1] || '').split(',').map(n => n.trim()).filter(Boolean);
  return [...imported, ...[...text.matchAll(/\bObs\.(\w+)/g)].map(m => m[1])];
}))];
const missing = names => names.filter(n => Obs[n] === undefined);
// Textes visibles qui trahissent une valeur oubliée
const badText = () => (document.body.innerText.match(/.{0,40}(\bundefined\b|\bNaN\b|\[object Object\]).{0,40}/g) || []);
const snapshot = () => {
  const b = document.body.cloneNode(true);
  b.querySelectorAll('script,.leaflet-tile-pane,.svg-container,.leaflet-canvas-container,canvas').forEach(e => e.remove());
  const calls = window.__calls || []; window.__calls = [];
  return { html: b.innerHTML.replace(/base-layers_\d+/g, 'base-layers').replace(/\s+/g, ' ').replace(/> </g, '>\n<'), opened: window.__opened, calls, title: document.title, hash: location.hash,
    fields: [...document.querySelectorAll('input,select,textarea')].map(e => `${e.id}=${e.type === 'checkbox' ? e.checked : e.value}`) };
};

async function testOne(browser, port, mode, lang) {
  const name = `${mode === 'demo' ? 'démonstration' : 'données réelles'}, ${lang}`, out = {}, problems = [];
  const page = await openPage(browser, `http://127.0.0.1:${port}/${mode}/`, lang);
  const check = async step => {
    const seen = await page.run(badText);
    if (seen.length) problems.push(`${step} : texte suspect « ${seen[0].trim()} »`);
    page.errors.splice(0).forEach(e => problems.push(`${step} : ${e}`));
    if (DUMP) out[step] = await page.run(snapshot);
  };
  let done = 0;
  try {
    await page.run(loaded);
    const lost = await page.run(missing, used);
    if (lost.length) problems.push(`noms utilisés dans js/app/ mais fournis par aucun fichier : ${lost.join(', ')}`);
    await check('chargement');
    for (const [step, fn] of STEPS) {
      const list = await page.run(fn);          // une étape peut rendre d'autres sous-étapes à visiter : [[nom, adresse]]
      if (list === 'absent') continue;          // pas de telle donnée dans ce jeu
      await check(step); done++;
      for (const [sub, hash] of Array.isArray(list) ? list : []) {
        await page.run(async h => {
          location.hash = h; await T.wait(350);
          const v = h.split('/')[0];
          await T.filled('#v-' + v, h);
          if (v === 'fiche') await T.filled(h.endsWith('graphique') ? '#fpanel' : '#ft-other', h);
          if (v === 'lieu') await T.filled('#v-lieu .js-plotly-plot', h);
        }, hash);
        await check(`${step}, ${sub}`); done++;
      }
    }
  } catch (e) { problems.push(e.message); }
  console.log(`${problems.length ? '❌' : '✅'} ${name} : ${done} étapes${problems.length ? '' : ', aucune erreur'}`);
  [...new Set(problems)].forEach(p => console.log(`   ${p}`));
  return { name, out, ok: !problems.length };
}

const server = await serve(), browser = await launch(), port = server.address().port;
let results;
try {
  results = await Promise.all(['demo', 'site'].flatMap(m => ['fr', 'en'].map(l => testOne(browser, port, m, l))));
} finally { await browser.close(); server.close(); server.closeAllConnections(); }
if (DUMP) writeFileSync(DUMP, JSON.stringify(Object.fromEntries(results.map(r => [r.name, r.out])), null, 1));
process.exitCode = results.every(r => r.ok) ? 0 : 1;
