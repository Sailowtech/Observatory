// Accès aux données : la base Supabase, ou le mode démo si config.js est vide.
// Les deux exposent la même interface, utilisée par app.js.
(function () {
  const { CONFIG, demoBackend } = Obs;
async function createBackend() {
  if (!CONFIG.SUPABASE_URL || !CONFIG.SUPABASE_ANON_KEY || !window.supabase) return demoBackend();
  return supabaseBackend();
}

function supabaseBackend() {
  const sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);
  const must = ({ data, error }) => { if (error) throw error; return data; };

  // Supabase renvoie au plus 1000 lignes par requête : on pagine
  async function all(build) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const data = must(await build().range(from, from + 999));
      out.push(...data);
      if (data.length < 1000) return out;
    }
  }

  return {
    mode: 'live',
    apiBase: CONFIG.SUPABASE_URL,
    anonKey: CONFIG.SUPABASE_ANON_KEY,

    async catalogue() { return must(await sb.from('variables').select('*')); },

    async session() {
      const { data: { session } } = await sb.auth.getSession();
      const user = session?.user ?? null;
      let profile = null;
      if (user) profile = (await sb.from('profiles').select('role, display_name, organization').eq('id', user.id).maybeSingle()).data;
      return { user, profile };
    },
    onAuth(cb) {
      sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') setTimeout(cb, 0); });
    },
    async signIn(email) {
      if (location.protocol === 'file:') throw new Error('la connexion par e-mail ne marche que sur le site en ligne (ou via http://localhost).');
      must(await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname + '#contribuer' } }));
      return {};
    },
    async signOut() { await sb.auth.signOut(); },

    async campaigns() {
      return all(() => sb.from('campaigns')
        .select('id, name, description, organization, kind, instrument, serial_number, calibration_date, license, status, checks, raw_file, submitted_by, submitted_at, review_comment, reviewed_at')
        .order('submitted_at', { ascending: false }));
    },
    async stations() { return all(() => sb.from('campaign_positions').select('*')); },
    async measurements(cid) {
      return all(() => sb.from('measurements')
        .select('time, lat, lon, depth_m, variable, value, instrument_id, quality_flag')
        .eq('campaign_id', cid).order('time').order('id'));
    },

    async submit(meta, rows, file, onProgress) {
      const { data: { user } } = await sb.auth.getUser();
      if (!user) throw new Error('Connectez-vous d’abord.');
      const c = must(await sb.from('campaigns').insert(meta).select('id').single());
      try {
        if (file) {
          const path = `${user.id}/${c.id}/${file.name.replace(/[^\w.\-]+/g, '_')}`;
          const up = await sb.storage.from('raw-files').upload(path, file);
          if (!up.error) await sb.from('campaigns').update({ raw_file: path }).eq('id', c.id);
        }
        for (let i = 0; i < rows.length; i += 1000) {
          must(await sb.from('measurements').insert(rows.slice(i, i + 1000).map(r => ({ ...r, campaign_id: c.id }))));
          onProgress?.(Math.min(1, (i + 1000) / rows.length));
        }
      } catch (e) {
        await sb.from('campaigns').delete().eq('id', c.id);   // pas de campagne à moitié déposée
        throw e;
      }
      return c.id;
    },
    async review(id, decision, comment) {
      must(await sb.rpc('review_campaign', { cid: id, decision, comment: comment || null }));
    },
    async remove(id) { must(await sb.from('campaigns').delete().eq('id', id)); },
    async rawFileUrl(path) {
      const { data } = await sb.storage.from('raw-files').createSignedUrl(path, 600);
      return data?.signedUrl ?? null;
    },

    // ---- stations en continu
    async permStations() {
      return must(await sb.from('stations').select('*, deployments(*)').order('name'));
    },
    async latest() { return all(() => sb.from('station_latest').select('*')); },
    async series(sid, variable, t0, t1, bucket_s) {
      return all(() => sb.rpc('station_series', { sid, vname: variable, t0, t1, bucket_s: bucket_s || 0 }));
    },
    async flagPeriod(sid, variable, t0, t1, flag, reason) {
      return must(await sb.rpc('flag_period', { sid, vname: variable || null, t0, t1, flag, reason: reason || null }));
    },
    async createStation(o) { return must(await sb.from('stations').insert(o).select('id').single()).id; },
    async createDeployment(o) { return must(await sb.from('deployments').insert(o).select('id').single()).id; },
    async endDeployment(id, t) { must(await sb.from('deployments').update({ ended_at: t }).eq('id', id)); },
    async stationKeys(sid) {
      return must(await sb.from('station_keys').select('id, station_id, label, created_at, last_used_at, revoked').eq('station_id', sid).order('created_at'));
    },
    async createKey(sid, label) { return must(await sb.rpc('create_station_key', { sid, label: label || null })); },
    async revokeKey(id) { must(await sb.from('station_keys').update({ revoked: true }).eq('id', id)); },
    async ingest(station_key, readings) { return must(await sb.rpc('ingest', { station_key, readings })); },

    // ---- signalements
    async report(o) { must(await sb.from('issues').insert(o)); },
    async issues() {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) return [];
      return must(await sb.from('issues').select('*').order('created_at', { ascending: false }).limit(200));
    },
    async resolveIssue(id, decision, comment) { must(await sb.rpc('resolve_issue', { iid: id, decision, comment: comment || null })); },
    // Membres (administrateurs seulement : la base refuse les autres)
    async members() { return must(await sb.rpc('list_members')); },
    async setMemberRole(uid, role) { must(await sb.rpc('set_member_role', { uid, new_role: role })); },
    publicRawUrl(path) { return sb.storage.from('raw-files').createSignedUrl(path, 3600).then(r => r.data?.signedUrl ?? null); }
  };
}
  Object.assign(Obs, { createBackend });
})();
