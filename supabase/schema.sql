-- Sailowtech Observatory : schéma de la base Supabase
-- À coller une fois dans Supabase > SQL Editor > New query, puis Run.
-- Le script peut être relancé : il ne recrée que ce qui manque.

create extension if not exists postgis;

-- ---------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------
do $$ begin
  create type campaign_status as enum ('pending', 'validated', 'rejected');
exception when duplicate_object then null; end $$;

do $$ begin
  create type user_role as enum ('contributor', 'validator', 'admin');
exception when duplicate_object then null; end $$;

do $$ begin
  -- profile : profils verticaux (CTD) ; track : trajet (bateau) ; fixed : station fixe (météo, Open CO2)
  create type campaign_kind as enum ('profile', 'track', 'fixed');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- Utilisateurs : un profil par compte, créé automatiquement
-- ---------------------------------------------------------------------
create table if not exists profiles (
  id            uuid primary key references auth.users on delete cascade,
  display_name  text,
  organization  text,
  role          user_role not null default 'contributor',
  created_at    timestamptz not null default now()
);

create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, display_name) values (new.id, split_part(new.email, '@', 1))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

create or replace function is_validator() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role in ('validator', 'admin'));
$$;

-- ---------------------------------------------------------------------
-- Catalogue des variables : nom standard, unité imposée, plage plausible
-- ---------------------------------------------------------------------
create table if not exists variables (
  name       text primary key,
  label      text not null,
  unit       text not null,
  min_value  double precision,
  max_value  double precision,
  medium     text not null check (medium in ('water', 'air'))
);

insert into variables (name, label, unit, min_value, max_value, medium) values
  ('temperature',     'Température de l''eau',  '°C',     -2,   35,   'water'),
  ('oxygen',          'Oxygène dissous',        'µmol/L',  0,   600,  'water'),
  ('conductivity',    'Conductivité',           'µS/cm',   0,   60000,'water'),
  ('salinity',        'Salinité',               'PSU',     0,   42,   'water'),
  ('tds',             'Solides dissous (TDS)',  'ppm',     0,   40000,'water'),
  ('chlorophyll',     'Chlorophylle a',         'µg/L',    0,   500,  'water'),
  ('co2',             'CO2',                    'ppm',     250, 3000, 'air'),
  ('air_temperature', 'Température de l''air',  '°C',     -40,  50,   'air'),
  ('wind_speed',      'Vent',                   'm/s',     0,   60,   'air'),
  ('air_pressure',    'Pression',               'hPa',     850, 1090, 'air'),
  ('humidity',        'Humidité',               '%',       0,   100,  'air')
on conflict (name) do nothing;

-- ---------------------------------------------------------------------
-- Campagnes : un dépôt = une campagne, avec ses métadonnées
-- ---------------------------------------------------------------------
create table if not exists campaigns (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (length(name) between 3 and 200),
  description       text,
  organization      text not null,
  kind              campaign_kind not null default 'profile',
  instrument        text not null,
  serial_number     text,
  calibration_date  date,
  license           text not null default 'CC BY 4.0' check (license in ('CC BY 4.0', 'CC0 1.0')),
  status            campaign_status not null default 'pending',
  checks            jsonb,            -- résultat des vérifications automatiques au dépôt
  raw_file          text,             -- chemin du fichier d'origine dans le stockage
  submitted_by      uuid references auth.users default auth.uid(),
  submitted_at      timestamptz not null default now(),
  reviewed_by       uuid references auth.users,
  reviewed_at       timestamptz,
  review_comment    text
);
create index if not exists campaigns_status_idx on campaigns (status);

-- ---------------------------------------------------------------------
-- Mesures : une ligne par valeur (format "long")
-- ---------------------------------------------------------------------
create table if not exists measurements (
  id             bigint generated always as identity primary key,
  campaign_id    uuid not null references campaigns on delete cascade,
  time           timestamptz not null,
  lat            double precision not null check (lat between -90 and 90),
  lon            double precision not null check (lon between -180 and 180),
  geom           geography(Point, 4326),
  depth_m        real check (depth_m >= 0),
  variable       text not null references variables,
  value          double precision not null,
  instrument_id  text,
  -- drapeau qualité, convention océanographique : 1 bon, 3 douteux, 4 mauvais
  quality_flag   smallint not null default 1 check (quality_flag in (1, 2, 3, 4, 9))
);
create index if not exists measurements_campaign_idx on measurements (campaign_id);
create index if not exists measurements_var_time_idx on measurements (variable, time);
create index if not exists measurements_geom_idx on measurements using gist (geom);

create or replace function set_geom() returns trigger language plpgsql as $$
begin
  new.geom := st_setsrid(st_makepoint(new.lon, new.lat), 4326)::geography;
  return new;
end $$;
drop trigger if exists measurements_geom on measurements;
create trigger measurements_geom before insert or update of lat, lon on measurements
  for each row execute function set_geom();

-- ---------------------------------------------------------------------
-- Vue pour la carte : une ligne par position et par campagne
-- ---------------------------------------------------------------------
create or replace view campaign_positions with (security_invoker = true) as
select m.campaign_id,
       round(m.lat::numeric, 5)::double precision as lat,
       round(m.lon::numeric, 5)::double precision as lon,
       min(m.time)                       as t_start,
       max(m.time)                       as t_end,
       count(*)                          as n,
       max(m.depth_m)                    as max_depth,
       array_agg(distinct m.variable)    as variables
from measurements m
group by 1, 2, 3;

-- ---------------------------------------------------------------------
-- Sécurité (Row Level Security)
--   * tout le monde lit les campagnes validées et leurs mesures ;
--   * un compte connecté dépose des campagnes "pending" et voit les siennes ;
--   * les validateurs voient tout et décident via review_campaign().
-- ---------------------------------------------------------------------
alter table profiles     enable row level security;
alter table variables    enable row level security;
alter table campaigns    enable row level security;
alter table measurements enable row level security;

drop policy if exists "profil lisible" on profiles;
create policy "profil lisible" on profiles for select using (id = auth.uid() or is_validator());
drop policy if exists "profil modifiable" on profiles;
create policy "profil modifiable" on profiles for update using (id = auth.uid());
revoke update on profiles from authenticated, anon;
grant update (display_name, organization) on profiles to authenticated;   -- jamais le rôle

drop policy if exists "variables publiques" on variables;
create policy "variables publiques" on variables for select using (true);

drop policy if exists "campagnes lisibles" on campaigns;
create policy "campagnes lisibles" on campaigns for select
  using (status = 'validated' or submitted_by = auth.uid() or is_validator());
drop policy if exists "dépôt de campagne" on campaigns;
create policy "dépôt de campagne" on campaigns for insert to authenticated
  with check (submitted_by = auth.uid() and status = 'pending' and reviewed_by is null);
drop policy if exists "retrait de son dépôt" on campaigns;
create policy "retrait de son dépôt" on campaigns for delete to authenticated
  using ((submitted_by = auth.uid() and status = 'pending') or is_validator());
revoke update on campaigns from authenticated, anon;
grant update (raw_file) on campaigns to authenticated;
drop policy if exists "fichier d'origine" on campaigns;
create policy "fichier d'origine" on campaigns for update to authenticated
  using (submitted_by = auth.uid() and status = 'pending');

drop policy if exists "mesures lisibles" on measurements;
create policy "mesures lisibles" on measurements for select
  using (exists (select 1 from campaigns c where c.id = campaign_id
                 and (c.status = 'validated' or c.submitted_by = auth.uid() or is_validator())));
drop policy if exists "dépôt de mesures" on measurements;
create policy "dépôt de mesures" on measurements for insert to authenticated
  with check (exists (select 1 from campaigns c where c.id = campaign_id
                      and c.submitted_by = auth.uid() and c.status = 'pending'));
revoke update on measurements from authenticated, anon;
grant update (quality_flag) on measurements to authenticated;
drop policy if exists "drapeaux qualité" on measurements;
create policy "drapeaux qualité" on measurements for update to authenticated using (is_validator());

-- Décision d'un validateur : seule façon de changer le statut d'une campagne
create or replace function review_campaign(cid uuid, decision campaign_status, comment text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_validator() then
    raise exception 'Réservé aux validateurs';
  end if;
  if decision = 'pending' then
    raise exception 'Décision attendue : validated ou rejected';
  end if;
  update campaigns
     set status = decision, review_comment = comment, reviewed_by = auth.uid(), reviewed_at = now()
   where id = cid;
end $$;
revoke execute on function review_campaign(uuid, campaign_status, text) from anon, public;
grant execute on function review_campaign(uuid, campaign_status, text) to authenticated;

-- ---------------------------------------------------------------------
-- Stockage des fichiers d'origine (privé : déposant et validateurs)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('raw-files', 'raw-files', false)
on conflict (id) do nothing;

drop policy if exists "dépôt fichier" on storage.objects;
create policy "dépôt fichier" on storage.objects for insert to authenticated
  with check (bucket_id = 'raw-files' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "lecture fichier" on storage.objects;
create policy "lecture fichier" on storage.objects for select to authenticated
  using (bucket_id = 'raw-files' and ((storage.foldername(name))[1] = auth.uid()::text or is_validator()));
-- Une fois la campagne validée, son fichier d'origine est public (onglet « Reproduire » de la fiche)
drop policy if exists "fichier d'une campagne validée" on storage.objects;
create policy "fichier d'une campagne validée" on storage.objects for select to anon, authenticated
  using (bucket_id = 'raw-files' and exists (
    select 1 from campaigns c where c.raw_file = storage.objects.name and c.status = 'validated'));

-- =====================================================================
-- STATIONS EN CONTINU (station météo, Open CO2 fixe, plus tard le bateau)
--   * une station est permanente ; ses mesures arrivent automatiquement ;
--   * un déploiement = un instrument installé sur la station pendant une
--     période (numéro de série, étalonnage) : chaque mesure y est rattachée ;
--   * l'appareil envoie ses mesures avec une clé qui ne sert qu'à sa station ;
--   * chaque mesure reçoit un drapeau qualité automatique, qu'un validateur
--     peut corriger sur une période.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- Écart maximal plausible entre deux mesures successives (contrôle des sauts)
alter table variables add column if not exists max_step double precision;
update variables v set max_step = s.step
from (values ('temperature', 3), ('oxygen', 100), ('conductivity', 200), ('salinity', 2), ('tds', 200),
             ('chlorophyll', 50), ('co2', 200), ('air_temperature', 6), ('wind_speed', 25),
             ('air_pressure', 4), ('humidity', 30)) as s(name, step)
where v.name = s.name and v.max_step is null;

create table if not exists stations (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique check (slug ~ '^[a-z0-9-]{3,40}$'),
  name          text not null,
  kind          text not null default 'fixed' check (kind in ('fixed', 'mobile')),   -- mobile : le bateau
  lat           double precision check (lat between -90 and 90),
  lon           double precision check (lon between -180 and 180),
  elevation_m   real,                                  -- altitude du site
  organization  text not null,
  description   text,
  license       text not null default 'CC BY 4.0' check (license in ('CC BY 4.0', 'CC0 1.0')),
  interval_s    integer not null default 600 check (interval_s between 1 and 86400),  -- cadence attendue
  public        boolean not null default true,
  created_by    uuid references auth.users default auth.uid(),
  created_at    timestamptz not null default now()
);

create table if not exists deployments (
  id                uuid primary key default gen_random_uuid(),
  station_id        uuid not null references stations on delete cascade,
  instrument        text not null,
  serial_number     text,
  calibration_date  date,
  variables         text[] not null,                   -- variables mesurées par cet instrument
  height_m          real,                              -- hauteur du capteur (ou profondeur si < 0)
  notes             text,
  started_at        timestamptz not null default now(),
  ended_at          timestamptz,
  created_by        uuid references auth.users default auth.uid(),
  check (ended_at is null or ended_at > started_at)
);
create index if not exists deployments_station_idx on deployments (station_id, started_at);

create table if not exists station_measurements (
  station_id     uuid not null references stations on delete cascade,
  deployment_id  uuid references deployments on delete set null,
  time           timestamptz not null,
  variable       text not null references variables,
  value          double precision not null,
  lat            double precision,                     -- stations mobiles seulement
  lon            double precision,
  quality_flag   smallint not null default 1 check (quality_flag in (1, 2, 3, 4, 9)),
  qc_reason      text,
  primary key (station_id, variable, time)             -- un renvoi ne crée pas de doublon
);
create index if not exists station_measurements_time_idx on station_measurements (station_id, time desc);

create table if not exists station_keys (
  id            uuid primary key default gen_random_uuid(),
  station_id    uuid not null references stations on delete cascade,
  key_hash      text not null unique,                  -- on ne garde que l'empreinte de la clé
  label         text,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  revoked       boolean not null default false
);

-- Contrôle qualité automatique d'une nouvelle mesure
--   4 mauvais : hors de la plage plausible
--   3 douteux : saut brutal depuis la mesure précédente, ou valeur bloquée (6 fois la même)
create or replace function qc_check(sid uuid, vname text, t timestamptz, val double precision,
                                    out flag smallint, out reason text)
language plpgsql stable set search_path = public as $$
declare
  vmin double precision; vmax double precision; vstep double precision;
  iv integer; prev_t timestamptz; prev_v double precision; same integer;
begin
  flag := 1; reason := null;
  select min_value, max_value, max_step into vmin, vmax, vstep from variables where name = vname;
  if (vmin is not null and val < vmin) or (vmax is not null and val > vmax) then
    flag := 4; reason := 'hors de la plage plausible'; return;
  end if;
  select interval_s into iv from stations where id = sid;
  select m.time, m.value into prev_t, prev_v from station_measurements m
   where m.station_id = sid and m.variable = vname and m.time < t and m.quality_flag = 1   -- comparé à la dernière mesure bonne
   order by m.time desc limit 1;
  if prev_t is not null and vstep is not null and t - prev_t <= make_interval(secs => 3 * coalesce(iv, 600))
     and abs(val - prev_v) > vstep then
    flag := 3; reason := 'saut brutal'; return;
  end if;
  if not (vname = 'wind_speed' and val = 0) then        -- un vent nul pendant une heure est normal
    select count(*) into same from (
      select m.value from station_measurements m
       where m.station_id = sid and m.variable = vname and m.time < t
       order by m.time desc limit 6) s
     where s.value = val;
    if same >= 6 then flag := 3; reason := 'valeur bloquée'; end if;
  end if;
end $$;

-- Réception des mesures envoyées par une station (appelée sans compte, avec la clé de la station)
-- readings : [{"time": "2026-12-16T10:00:00Z", "variable": "air_temperature", "value": 4.2}, ...]
create or replace function ingest(station_key text, readings jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  k_id uuid; sid uuid; r jsonb; n integer := 0; saved integer := 0; c integer;
  t timestamptz; vname text; val double precision; la double precision; lo double precision;
  dep uuid; f smallint; why text;
  refused jsonb := '[]'::jsonb;
begin
  select id, station_id into k_id, sid from station_keys
   where key_hash = encode(digest(station_key, 'sha256'), 'hex') and not revoked;
  if k_id is null then
    raise exception 'Clé de station inconnue ou révoquée' using errcode = '28000';
  end if;
  if jsonb_typeof(readings) <> 'array' or jsonb_array_length(readings) > 1000 then
    raise exception 'readings doit être un tableau de 1000 mesures au plus';
  end if;
  for r in select e.value from jsonb_array_elements(readings) e order by e.value->>'time' loop
    n := n + 1;
    begin
      t := (r->>'time')::timestamptz;
      vname := r->>'variable';
      val := (r->>'value')::double precision;
      la := (r->>'lat')::double precision;
      lo := (r->>'lon')::double precision;
    exception when others then
      refused := refused || jsonb_build_object('mesure', r, 'raison', 'format illisible');
      continue;
    end;
    if t is null or vname is null or val is null then
      refused := refused || jsonb_build_object('mesure', r, 'raison', 'champ manquant'); continue;
    end if;
    if t > now() + interval '5 minutes' then
      refused := refused || jsonb_build_object('mesure', r, 'raison', 'date dans le futur (UTC attendu)'); continue;
    end if;
    select d.id into dep from deployments d
     where d.station_id = sid and d.started_at <= t and (d.ended_at is null or d.ended_at > t)
       and vname = any(d.variables)
     order by d.started_at desc limit 1;
    if dep is null then
      refused := refused || jsonb_build_object('mesure', r, 'raison', 'aucun déploiement ne mesure cette variable à cette date'); continue;
    end if;
    select q.flag, q.reason into f, why from qc_check(sid, vname, t, val) q;
    insert into station_measurements (station_id, deployment_id, time, variable, value, lat, lon, quality_flag, qc_reason)
    values (sid, dep, t, vname, val, la, lo, f, why)
    on conflict do nothing;
    get diagnostics c = row_count;
    saved := saved + c;
  end loop;
  update station_keys set last_used_at = now() where id = k_id;
  return jsonb_build_object('recues', n, 'enregistrees', saved, 'doublons', n - saved - jsonb_array_length(refused), 'refusees', refused);
end $$;
revoke execute on function ingest(text, jsonb) from public;
grant execute on function ingest(text, jsonb) to anon, authenticated;

-- Nouvelle clé d'envoi pour une station : renvoyée une seule fois, seule son empreinte est gardée
create or replace function create_station_key(sid uuid, label text default null)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare k text;
begin
  if not is_validator() then raise exception 'Réservé aux validateurs'; end if;
  k := 'slt_' || encode(gen_random_bytes(24), 'hex');
  insert into station_keys (station_id, key_hash, label) values (sid, encode(digest(k, 'sha256'), 'hex'), label);
  return k;
end $$;
revoke execute on function create_station_key(uuid, text) from anon, public;
grant execute on function create_station_key(uuid, text) to authenticated;

-- Un validateur marque une période (capteur sous la neige, en panne…)
create or replace function flag_period(sid uuid, vname text, t0 timestamptz, t1 timestamptz,
                                       flag smallint, reason text default null)
returns integer language plpgsql security definer set search_path = public as $$
declare c integer;
begin
  if not is_validator() then raise exception 'Réservé aux validateurs'; end if;
  if flag not in (1, 3, 4) then raise exception 'Drapeau attendu : 1 bon, 3 douteux ou 4 mauvais'; end if;
  update station_measurements m
     set quality_flag = flag, qc_reason = coalesce(reason, case when flag = 1 then null else m.qc_reason end)
   where m.station_id = sid and m.time >= t0 and m.time < t1 and (vname is null or m.variable = vname);
  get diagnostics c = row_count;
  return c;
end $$;
revoke execute on function flag_period(uuid, text, timestamptz, timestamptz, smallint, text) from anon, public;
grant execute on function flag_period(uuid, text, timestamptz, timestamptz, smallint, text) to authenticated;

-- Série d'une variable : brute (bucket_s = 0) ou en moyennes par tranche de bucket_s secondes
-- (les mesures douteuses et mauvaises sont exclues des moyennes)
create or replace function station_series(sid uuid, vname text, t0 timestamptz, t1 timestamptz, bucket_s integer default 0)
returns table ("time" timestamptz, value double precision, vmin double precision, vmax double precision,
               n bigint, quality_flag smallint, qc_reason text)
language sql stable security invoker set search_path = public as $$
  select m.time, m.value, m.value, m.value, 1::bigint, m.quality_flag, m.qc_reason
    from station_measurements m
   where bucket_s = 0 and m.station_id = sid and m.variable = vname and m.time >= t0 and m.time < t1
  union all
  select date_bin(make_interval(secs => bucket_s), m.time, timestamptz '2000-01-01'),
         avg(m.value), min(m.value), max(m.value), count(*), 1::smallint, null
    from station_measurements m
   where bucket_s > 0 and m.station_id = sid and m.variable = vname and m.time >= t0 and m.time < t1
     and m.quality_flag < 3
   group by 1
  order by 1;
$$;

-- Dernière valeur valable de chaque variable de chaque station
-- (une recherche par station et par variable : reste rapide avec des années de mesures)
create or replace view station_latest with (security_invoker = true) as
select s.id as station_id, v.variable, m.time, m.value, m.quality_flag, m.lat, m.lon
  from stations s
 cross join lateral (select distinct unnest(d.variables) as variable from deployments d where d.station_id = s.id) v
 cross join lateral (
   select x.time, x.value, x.quality_flag, x.lat, x.lon
     from station_measurements x
    where x.station_id = s.id and x.variable = v.variable and x.quality_flag < 4
    order by x.time desc limit 1) m;

-- Sécurité des stations
alter table stations             enable row level security;
alter table deployments          enable row level security;
alter table station_measurements enable row level security;
alter table station_keys         enable row level security;

drop policy if exists "stations lisibles" on stations;
create policy "stations lisibles" on stations for select using (public or is_validator());
drop policy if exists "stations gérées" on stations;
create policy "stations gérées" on stations for all to authenticated using (is_validator()) with check (is_validator());

drop policy if exists "déploiements lisibles" on deployments;
create policy "déploiements lisibles" on deployments for select
  using (exists (select 1 from stations s where s.id = station_id and (s.public or is_validator())));
drop policy if exists "déploiements gérés" on deployments;
create policy "déploiements gérés" on deployments for all to authenticated using (is_validator()) with check (is_validator());

drop policy if exists "mesures de station lisibles" on station_measurements;
create policy "mesures de station lisibles" on station_measurements for select
  using (exists (select 1 from stations s where s.id = station_id and (s.public or is_validator())));
revoke insert, update, delete on station_measurements from anon, authenticated;   -- seulement via ingest()

drop policy if exists "clés visibles des validateurs" on station_keys;
create policy "clés visibles des validateurs" on station_keys for select to authenticated using (is_validator());
drop policy if exists "révocation des clés" on station_keys;
create policy "révocation des clés" on station_keys for update to authenticated using (is_validator());
revoke all on station_keys from anon, authenticated;
grant select (id, station_id, label, created_at, last_used_at, revoked) on station_keys to authenticated;
grant update (revoked) on station_keys to authenticated;


-- =====================================================================
-- SIGNALEMENTS : n'importe quel visiteur peut signaler un problème sur une
-- campagne ou une station (valeurs bizarres, position, métadonnées…).
-- Seuls les validateurs les lisent et les traitent ; l'auteur voit les siens.
-- Pour réserver les signalements aux personnes connectées : retirer "anon"
-- de la règle "signaler".
-- =====================================================================
create table if not exists issues (
  id            uuid primary key default gen_random_uuid(),
  target_kind   text not null check (target_kind in ('campaign', 'station')),
  target_id     uuid not null,
  target_name   text not null check (length(target_name) <= 200),
  category      text not null check (category in ('values', 'position', 'metadata', 'other')),
  variable      text references variables,
  t0            timestamptz,
  t1            timestamptz,
  message       text not null check (length(message) between 10 and 2000),
  contact       text check (length(contact) <= 200),
  created_by    uuid references auth.users default auth.uid(),
  created_at    timestamptz not null default now(),
  status        text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  resolution    text check (length(resolution) <= 2000),
  resolved_by   uuid references auth.users,
  resolved_at   timestamptz,
  check (t1 is null or t0 is null or t1 > t0)
);
create index if not exists issues_open_idx on issues (status, created_at);
alter table issues enable row level security;

drop policy if exists "signaler" on issues;
create policy "signaler" on issues for insert to anon, authenticated
  with check (status = 'open' and resolution is null and resolved_by is null and resolved_at is null
              and created_by is not distinct from auth.uid());
drop policy if exists "lire les signalements" on issues;
create policy "lire les signalements" on issues for select to authenticated
  using (is_validator() or created_by = auth.uid());
revoke update, delete on issues from anon, authenticated;

create or replace function resolve_issue(iid uuid, decision text, comment text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_validator() then raise exception 'Réservé aux validateurs'; end if;
  if decision not in ('resolved', 'dismissed', 'open') then raise exception 'Décision inconnue'; end if;
  update issues set status = decision, resolution = comment,
         resolved_by = case when decision = 'open' then null else auth.uid() end,
         resolved_at = case when decision = 'open' then null else now() end
   where id = iid;
end $$;
revoke execute on function resolve_issue(uuid, text, text) from anon, public;
grant execute on function resolve_issue(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- Membres : les administrateurs voient les comptes et donnent les rôles
-- ---------------------------------------------------------------------
-- Les adresses e-mail sont dans auth.users, que le site ne peut pas lire :
-- list_members() les renvoie, seulement à un administrateur.
create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function list_members()
returns table (id uuid, email text, display_name text, organization text, role user_role,
               created_at timestamptz, last_sign_in_at timestamptz, n_campaigns bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Réservé aux administrateurs'; end if;
  return query
    select p.id, u.email::text, p.display_name, p.organization, p.role, p.created_at, u.last_sign_in_at,
           (select count(*) from campaigns c where c.submitted_by = p.id)
      from profiles p join auth.users u on u.id = p.id
     order by p.created_at;
end $$;
revoke execute on function list_members() from anon, public;
grant execute on function list_members() to authenticated;

-- Personne ne change son propre rôle : il reste donc toujours au moins un administrateur.
create or replace function set_member_role(uid uuid, new_role user_role)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Réservé aux administrateurs'; end if;
  if uid = auth.uid() then raise exception 'Vous ne pouvez pas changer votre propre rôle'; end if;
  update profiles set role = new_role where profiles.id = uid;
  if not found then raise exception 'Compte introuvable'; end if;
end $$;
revoke execute on function set_member_role(uuid, user_role) from anon, public;
grant execute on function set_member_role(uuid, user_role) to authenticated;
