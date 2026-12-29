// Accès aux données : les fichiers publiés par le dépôt de données (GitHub Pages),
// ou le mode démo si DATA_URL est vide dans config.js.
// Les deux exposent la même interface, utilisée par js/app/. Le site ne fait que lire :
// les ajouts passent par GitHub (formulaire, pull request, validation).
(function () {
  const { CONFIG, demoBackend, parseDelimited, bucketize } = Obs;

async function createBackend() {
  if (!CONFIG.DATA_URL) return demoBackend();
  const be = githubBackend();
  await be.load();
  return be;
}

// Liens GitHub du dépôt de données (aussi utilisés en mode démo)
const repoUrl = () => `https://github.com/${CONFIG.DATA_REPO}`;
function issueUrl(template, fields) {
  const q = new URLSearchParams({ template,
    ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v != null && v !== '')) });
  return `${repoUrl()}/issues/new?${q}`;
}
async function pendingFromGitHub() {
  const r = await fetch(`https://api.github.com/repos/${CONFIG.DATA_REPO}/pulls?state=open&per_page=50`,
    { headers: { Accept: 'application/vnd.github+json' } });
  if (!r.ok) throw new Error(`GitHub répond ${r.status}`);
  return (await r.json()).map(p => ({ title: p.title.replace(/^(Contribution|Plancton) : /, ''), url: p.html_url,
    created_at: p.created_at,
    by: (p.body || '').match(/@([\w-]+)/)?.[1] || p.user?.login }));
}

function githubBackend() {
  const base = CONFIG.DATA_URL.replace(/\/?$/, '/');
  let idx = null, fetchedAt = 0;
  const months = new Map();                      // "slug/AAAA-MM" -> Promise<[{t, variable, value, ...}]>
  async function get(path, type) {
    const r = await fetch(base + path, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`${path} : erreur ${r.status}`);
    return type === 'text' ? r.text() : r.json();
  }
  const table = text => {
    const p = parseDelimited(text);
    return p.rows.map(r => Object.fromEntries(p.header.map((h, i) => [h, (r[i] ?? '').trim()])));
  };
  const num = s => s === '' || s == null ? null : +s;
  function month(slug, m) {
    const k = slug + '/' + m;
    if (!months.has(k)) months.set(k, get(`stations/${slug}/${m}.csv`, 'text').then(t => table(t).map(r => ({
      t: Date.parse(r.time_utc), variable: r.variable, value: +r.value, quality_flag: +r.quality_flag,
        qc_reason: r.qc_reason || null, lat: num(r.lat), lon: num(r.lon)
    }))).catch(e => { months.delete(k); throw e; }));
    return months.get(k);
  }

  return {
    mode: 'github',
    repo: CONFIG.DATA_REPO,
    base,
    async load() { idx = await get('index.json'); fetchedAt = Date.now(); },
    // Relit index.json au plus toutes les 4 minutes ; true si de nouvelles données sont publiées
    async refresh() {
      if (Date.now() - fetchedAt < 4 * 60e3) return false;
      const before = idx.generated_at;
      await this.load();
      if (idx.generated_at === before) return false;
      months.clear();
      return true;
    },
    async settings() { return idx.settings; },
    async catalogue() { return idx.variables; },
    async zones() { return idx.zones; },
    async sites() { return idx.sites || []; },
    async sectors() { return idx.sectors || []; },
    async campaigns() { return idx.campaigns.map(({ positions, ...c }) => ({ ...c, status: 'validated' })); },
    async stations() { return idx.campaigns.flatMap(c => c.positions.map(p => ({ ...p, campaign_id: c.id }))); },
    async measurements(cid) {
      return table(await get(`campaigns/${encodeURIComponent(cid)}/data.csv`, 'text')).map(r => ({
        time: r.time_utc, lat: +r.lat, lon: +r.lon, depth_m: num(r.depth_m), variable: r.variable, value: +r.value,
          unit: r.unit, quality_flag: +r.quality_flag, instrument_id: r.instrument_id || null
      }));
    },
    async permStations() { return idx.stations.map(({ latest, ...s }) => s); },
    async latest() { return idx.stations.flatMap(s => s.latest.map(m => ({ ...m, station_id: s.id }))); },
    async series(sid, v, t0, t1, bucket_s) {
      const st = idx.stations.find(s => s.id === sid);
      if (!st) return [];
      const a = Date.parse(t0), b = Date.parse(t1), m0 = t0.slice(0, 7), m1 = t1.slice(0, 7);
      const parts = await Promise.all(st.months.filter(m => m >= m0 && m <= m1).map(m => month(st.slug, m)));
      return bucketize(parts.flat().filter(r => r.variable === v && r.t >= a && r.t < b), bucket_s);
    },
    fileUrl: path => base + path,
    pending: pendingFromGitHub
  };
}
  Object.assign(Obs, { createBackend, repoUrl, issueUrl });
})();
