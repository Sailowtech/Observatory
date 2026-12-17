// Mode démo, stations en continu : mêmes fonctions que la base (data.js),
// en mémoire. Une mesure "en direct" arrive toutes les 20 secondes.
(function () {
let seed = 11;
const R = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const nz = a => (R() - .5) * 2 * a;
const iso = t => new Date(t).toISOString();
const uid = p => p + Math.random().toString(36).slice(2, 10);
const EPOCH = Date.parse('2000-01-01T00:00:00Z');

function demoStations(CATALOGUE) {
  const cat = Object.fromEntries(CATALOGUE.map(v => [v.name, v]));
  const NOW = Date.now(), STEP = 600e3, DAY = 864e5;
  const stations = [], deployments = [], keys = [];
  const data = new Map();           // id de station -> { variable -> [{t, value, quality_flag, qc_reason, deployment_id}] }

  // Même contrôle qualité que qc_check() dans schema.sql
  function qc(st, v, t, val) {
    const c = cat[v], arr = data.get(st.id)?.[v] || [];
    if ((c.min_value != null && val < c.min_value) || (c.max_value != null && val > c.max_value)) return [4, 'hors de la plage plausible'];
    let prev = null;
    for (let i = arr.length - 1; i >= 0; i--) if (arr[i].t < t && arr[i].quality_flag === 1) { prev = arr[i]; break; }
    if (prev && c.max_step != null && t - prev.t <= 3 * st.interval_s * 1000 && Math.abs(val - prev.value) > c.max_step) return [3, 'saut brutal'];
    if (!(v === 'wind_speed' && val === 0)) {
      const last = arr.filter(m => m.t < t).slice(-6);
      if (last.length === 6 && last.every(m => m.value === val)) return [3, 'valeur bloquée'];
    }
    return [1, null];
  }
  function store(st, dep, v, t, val, lat, lon) {
    const d = data.get(st.id) || (data.set(st.id, {}), data.get(st.id));
    const arr = d[v] || (d[v] = []);
    if (arr.length && arr.at(-1).t >= t && arr.some(m => m.t === t)) return 0;   // doublon
    const [quality_flag, qc_reason] = qc(st, v, t, val);
    arr.push({ t, value: +val, quality_flag, qc_reason, deployment_id: dep.id, lat: lat ?? null, lon: lon ?? null });
    if (arr.length > 1 && arr.at(-2).t > t) arr.sort((a, b) => a.t - b.t);
    return 1;
  }
  const depAt = (sid, v, t) => deployments.filter(d => d.station_id === sid && Date.parse(d.started_at) <= t && (!d.ended_at || Date.parse(d.ended_at) > t) && d.variables.includes(v))
    .sort((a, b) => b.started_at.localeCompare(a.started_at))[0];

  // --- Station météo EPFL : 60 jours de mesures toutes les 10 minutes
  const epfl = { id: 'st-epfl', slug: 'epfl-meteo', name: 'Station météo EPFL', kind: 'fixed', lat: 46.518, lon: 6.566, elevation_m: 375,
    organization: 'Sailowtech', description: 'Sur la rive, capteurs à 2 m du sol.', license: 'CC BY 4.0', interval_s: 600, public: true, created_at: iso(NOW - 63 * DAY) };
  stations.push(epfl);
  const t0 = Math.ceil((NOW - 60 * DAY) / STEP) * STEP;
  deployments.push(
    { id: 'dp-met1', station_id: epfl.id, instrument: 'Station météo Sailowtech v1', serial_number: 'MET-01', calibration_date: '2026-09-20',
      variables: ['air_temperature', 'humidity', 'air_pressure', 'wind_speed'], height_m: 2, notes: 'Installation initiale.', started_at: iso(t0 - 2 * DAY), ended_at: null },
    { id: 'dp-co2', station_id: epfl.id, instrument: 'Open CO2 #2', serial_number: 'OCO2-02', calibration_date: '2026-11-15',
      variables: ['co2'], height_m: 2, notes: 'Ajouté après étalonnage en laboratoire.', started_at: iso(t0 + 26 * DAY), ended_at: null });
  const gap = [NOW - 10 * DAY - 6 * 36e5, NOW - 10 * DAY];       // panne de courant : pas de données
  const flat = [NOW - 5 * DAY, NOW - 5 * DAY + 2 * 36e5];        // hygromètre bloqué à 100 %
  const spike = Math.ceil((NOW - 3 * DAY) / STEP) * STEP;          // pic isolé de température
  const model = t => {
    const d = (t - t0) / DAY, h = ((t / 36e5) % 24 + 1) % 24;      // heure locale (UTC+1)
    const diurnal = Math.sin(2 * Math.PI * (h - 9) / 24);
    return {
      air_temperature: 8 - 6 * d / 60 + 3.5 * diurnal + 2 * Math.sin(d / 3.1),
      humidity: Math.max(35, Math.min(99, 78 - 14 * diurnal + 6 * Math.sin(d / 2.3))),
      air_pressure: 1015 + 8 * Math.sin(d / 4.2) + 3 * Math.sin(d / 1.7),
      wind_speed: Math.max(0, 2.2 + 2 * Math.sin(d * 1.7) + 1.2 * Math.sin(d * 9)),
      co2: 421 + 24 * Math.max(0, Math.cos(2 * Math.PI * (h - 4) / 24)) + 4 * Math.sin(d / 5)
    };
  };
  for (let t = t0; t <= NOW; t += STEP) {
    if (t >= gap[0] && t < gap[1]) continue;
    const m = model(t);
    for (const v of Object.keys(m)) {
      const dep = depAt(epfl.id, v, t); if (!dep) continue;
      let val = m[v] + nz(v === 'co2' ? 3 : v === 'air_pressure' ? .15 : v === 'humidity' ? 1.5 : .2);
      if (v === 'wind_speed' || v === 'humidity') val = Math.max(0, Math.min(100, val));
      if (v === 'humidity' && t >= flat[0] && t < flat[1]) val = 100;
      if (v === 'air_temperature' && t === spike) val += 11;
      store(epfl, dep, v, t, +val.toFixed(v === 'co2' ? 1 : 2));
    }
  }
  // Une période déjà écartée par un validateur
  const frozen = [NOW - 20 * DAY, NOW - 19.5 * DAY];
  for (const m of data.get(epfl.id).wind_speed) if (m.t >= frozen[0] && m.t < frozen[1]) Object.assign(m, { value: 0, quality_flag: 4, qc_reason: 'anémomètre gelé' });

  // --- Bateau autonome : déclaré, pas encore de mesures
  stations.push({ id: 'st-bateau', slug: 'bateau-autonome', name: 'Bateau autonome', kind: 'mobile', lat: null, lon: null, elevation_m: null,
    organization: 'Sailowtech', description: 'Mesures de surface pendant ses sorties ; chaque mesure porte sa position.', license: 'CC BY 4.0', interval_s: 10, public: true, created_at: iso(NOW - 2 * DAY) });
  keys.push({ id: 'k1', station_id: epfl.id, label: 'Raspberry Pi de la station', key: 'slt_demo', created_at: iso(t0 - 2 * DAY), last_used_at: iso(NOW), revoked: false });

  // --- Mesures "en direct" (démo) : marche aléatoire à partir de la dernière valeur
  setInterval(() => {
    const t = Date.now(), d = data.get(epfl.id);
    for (const v of Object.keys(d)) {
      const dep = depAt(epfl.id, v, t), last = d[v].filter(m => m.quality_flag < 3).at(-1);
      if (!dep || !last) continue;
      const step = { co2: 1.5, air_pressure: .05, humidity: .4, wind_speed: .4, air_temperature: .05 }[v] ?? .1;
      store(epfl, dep, v, t, +Math.max(0, last.value + nz(step)).toFixed(2));
    }
    keys[0].last_used_at = iso(t);
  }, 20000);

  const withDeps = s => ({ ...s, deployments: deployments.filter(d => d.station_id === s.id).map(d => ({ ...d })) });
  return {
    async permStations() { return stations.map(withDeps); },
    async latest() {
      const out = [];
      for (const [sid, d] of data) for (const v of Object.keys(d)) {
        const m = d[v].filter(x => x.quality_flag < 4).at(-1);
        if (m) out.push({ station_id: sid, variable: v, time: iso(m.t), value: m.value, quality_flag: m.quality_flag, lat: m.lat, lon: m.lon });
      }
      return out;
    },
    async series(sid, v, t0, t1, bucket_s) {
      const a = Date.parse(t0), b = Date.parse(t1);
      const arr = (data.get(sid)?.[v] || []).filter(m => m.t >= a && m.t < b);
      if (!bucket_s) return arr.map(m => ({ time: iso(m.t), value: m.value, vmin: m.value, vmax: m.value, n: 1, quality_flag: m.quality_flag, qc_reason: m.qc_reason }));
      const B = bucket_s * 1000, g = new Map();
      for (const m of arr) {
        if (m.quality_flag >= 3) continue;
        const k = EPOCH + Math.floor((m.t - EPOCH) / B) * B;
        const s = g.get(k) || (g.set(k, { sum: 0, n: 0, min: Infinity, max: -Infinity }), g.get(k));
        s.sum += m.value; s.n++; s.min = Math.min(s.min, m.value); s.max = Math.max(s.max, m.value);
      }
      return [...g].sort((x, y) => x[0] - y[0]).map(([k, s]) => ({ time: iso(k), value: s.sum / s.n, vmin: s.min, vmax: s.max, n: s.n, quality_flag: 1, qc_reason: null }));
    },
    async flagPeriod(sid, v, t0, t1, flag, reason) {
      const a = Date.parse(t0), b = Date.parse(t1); let c = 0;
      for (const [k, arr] of Object.entries(data.get(sid) || {})) {
        if (v && k !== v) continue;
        for (const m of arr) if (m.t >= a && m.t < b) { m.quality_flag = flag; m.qc_reason = reason || (flag === 1 ? null : m.qc_reason); c++; }
      }
      return c;
    },
    async createStation(o) { const s = { ...o, id: uid('st-'), created_at: iso(Date.now()) }; stations.push(s); return s.id; },
    async createDeployment(o) { const d = { ...o, id: uid('dp-') }; deployments.push(d); return d.id; },
    async endDeployment(id, t) { const d = deployments.find(x => x.id === id); if (d) d.ended_at = t; },
    async stationKeys(sid) { return keys.filter(k => k.station_id === sid).map(({ key, ...k }) => k); },
    async createKey(sid, label) { const key = 'slt_' + Array.from({ length: 48 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join(''); keys.push({ id: uid('k'), station_id: sid, label, key, created_at: iso(Date.now()), last_used_at: null, revoked: false }); return key; },
    async revokeKey(id) { const k = keys.find(x => x.id === id); if (k) k.revoked = true; },
    async ingest(key, readings) {
      const k = keys.find(x => x.key === key && !x.revoked);
      if (!k) throw new Error('Clé de station inconnue ou révoquée');
      if (!Array.isArray(readings) || readings.length > 1000) throw new Error('readings doit être un tableau de 1000 mesures au plus');
      const st = stations.find(s => s.id === k.station_id), refused = [];
      let saved = 0;
      for (const r of readings.slice().sort((a, b) => String(a.time).localeCompare(String(b.time)))) {
        const t = Date.parse(r.time), val = Number(r.value);
        if (isNaN(t) || !r.variable || r.value == null || isNaN(val)) { refused.push({ mesure: r, raison: 'format illisible ou champ manquant' }); continue; }
        if (t > Date.now() + 3e5) { refused.push({ mesure: r, raison: 'date dans le futur (UTC attendu)' }); continue; }
        const dep = depAt(st.id, r.variable, t);
        if (!dep) { refused.push({ mesure: r, raison: 'aucun déploiement ne mesure cette variable à cette date' }); continue; }
        saved += store(st, dep, r.variable, t, val, r.lat, r.lon);
      }
      k.last_used_at = iso(Date.now());
      return { recues: readings.length, enregistrees: saved, doublons: readings.length - saved - refused.length, refusees: refused };
    }
  };
}
Object.assign(Obs, { demoStations });
})();
