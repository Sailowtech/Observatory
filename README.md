# Sailowtech Observatory

Site de données ouvertes de Sailowtech : les mesures du Léman (CTD, Open CO2, station météo,
bateau autonome) et celles de partenaires, vérifiées, cartographiées et téléchargeables.

- **Carte** : profils CTD, trajets du bateau colorés selon la mesure, stations avec leur dernière valeur.
- **Stations en continu** (station météo, Open CO2 fixe, bateau) : envoi automatique des mesures,
  contrôle qualité à l'arrivée, historique des instruments et de leurs étalonnages, courbes sur
  24 h, 7 jours, 30 jours ou 1 an.
- **Graphiques** : profils en profondeur (avec détection de la thermocline), séries temporelles.
- **Contribuer** : dépôt d'un CSV (format standard ou export de la CTD Sailowtech), vérifications
  automatiques, puis relecture par un validateur.
- **Validation** : les validateurs acceptent ou rejettent les dépôts ; une campagne validée devient publique.
  Pour les stations, ils peuvent écarter une période (capteur sous la neige, en panne…).
- **Une fiche par jeu de données**, avec son adresse propre (`#fiche/campagne/<id>`,
  `#fiche/station/<nom-court>`) à mettre dans un article ou un message : onglets Graphique, Données,
  Télécharger (CSV et requête API prête à copier), Reproduire (instrument, étalonnage, fichier
  d'origine, vérifications, code utilisé) et Informations (citation).
- **Signaler un problème** : sur chaque fiche et chaque panneau, n'importe quel visiteur peut
  signaler une valeur bizarre, une position fausse ou une erreur d'information. Les validateurs les
  traitent dans la page Validation.
- **Données ouvertes** : téléchargement CSV, citation, API REST.

## Comment c'est construit

```
GitHub (ce dépôt)  ──push──►  GitHub Pages (le site public)  ◄──mesures──  Supabase (la base)
```

| Dossier | Contenu |
|---|---|
| `index.html`, `css/` | les pages |
| `js/app.js` | pages Carte, Stations, Campagnes, Contribuer, Validation, Données |
| `js/csv.js` | lecture des fichiers (format standard et export CTD) et vérifications |
| `js/map.js`, `js/charts.js` | carte (Leaflet ; par défaut fond gris Esri avec le relief du lac swissBATHY3D recoloré en bleus, ou OpenStreetMap, swisstopo) et graphiques (Plotly) |
| `js/data.js` | accès à la base Supabase |
| `js/demo.js`, `js/demo-stations.js` | mode démo : données d'exemple, quand `js/config.js` est vide |
| `js/config.js` | adresse de la base, vue de départ de la carte, zones connues |
| `supabase/schema.sql` | tables, catalogue des variables, règles de sécurité, réception des mesures des stations |
| `tools/station_upload.py` | script à faire tourner sur l'appareil d'une station pour envoyer ses mesures |

Pas d'étape de compilation : on modifie les fichiers et on pousse.

## Lancer en local

Double-cliquer sur `index.html` suffit (une connexion internet est nécessaire pour la carte et les
bibliothèques). Tant que `js/config.js` est vide, le site tourne en **mode démo**.

Seule la connexion par e-mail demande une vraie adresse web : sur le site en ligne, ou en local avec
`python -m http.server 8000` puis http://localhost:8000.

Les scripts sont des scripts classiques (pas des modules ES) chargés dans l'ordre par `index.html` ;
chacun publie ses fonctions dans l'objet global `Obs`.

## Mise en ligne (une seule fois)

### 1. La base Supabase

1. Créer un compte sur https://supabase.com, puis **New project**. Choisir une région en Europe
   (Zurich si elle est proposée). Garder le mot de passe de la base dans le gestionnaire de mots de
   passe de l'association.
2. **SQL Editor > New query** : coller tout `supabase/schema.sql`, puis **Run**.
3. **Authentication > URL Configuration** : mettre l'adresse du site dans *Site URL*
   (par exemple `https://sailowtech.github.io/Observatory/`) et l'ajouter aux *Redirect URLs*,
   avec `http://localhost:8000/` pour les tests.
4. **Project Settings > API** : copier *Project URL* et la clé *anon public* dans `js/config.js`.
   Cette clé peut être publique : ce sont les règles du schéma qui protègent les données.
   Ne jamais mettre la clé `service_role` dans le site.

### 2. Le site sur GitHub Pages

1. Le code est dans le dépôt `Sailowtech/Observatory`. Avec une organisation GitHub gratuite, Pages ne marche que si le dépôt est **public** (*Settings > General > Change visibility*).
2. **Settings > Pages** : *Deploy from a branch*, branche `main`, dossier `/ (root)`.
3. Le site est en ligne à `https://sailowtech.github.io/Observatory/` une minute après chaque push (attention à la majuscule : l'adresse suit le nom du dépôt).
   Un nom de domaine à vous (par exemple `data.sailowtech.ch`) peut s'ajouter dans la même page.

### 3. Le premier administrateur

Se connecter une fois sur le site (page Contribuer, lien par e-mail), puis dans le SQL Editor :

```sql
update profiles set role = 'admin'
where id = (select id from auth.users where email = 'votre.adresse@exemple.ch');
```

C'est la seule fois où il faut passer par le SQL. Ensuite, la page **Membres** du site (visible des
administrateurs seulement) liste les comptes avec leur adresse et permet de donner les rôles
de contributeur, validateur ou administrateur. Personne ne peut changer son propre rôle :
il reste donc toujours au moins un administrateur. Gardez-en au moins deux.

## Campagnes et stations

Deux façons d'arriver dans la base :

| | Campagne | Station en continu |
|---|---|---|
| Exemples | profils CTD d'une sortie, transect, contribution extérieure | station météo, Open CO2 fixe, bateau autonome |
| Arrivée | un fichier CSV déposé sur le site | l'appareil envoie lui-même, par exemple toutes les 10 minutes |
| Contrôle | relecture par un validateur avant publication | contrôle automatique de chaque mesure ; un validateur peut écarter une période |

### Mettre en route une station

1. **Page Stations > Créer une station** (validateurs) : nom, position, cadence prévue.
   Pour le bateau, choisir *Mobile* : la position vient de chaque mesure (`lat`, `lon`).
2. **Installer un instrument** : instrument, numéro de série, date d'étalonnage, variables mesurées.
   Quand on change ou réétalonne un capteur, on retire l'ancien instrument et on installe le nouveau :
   chaque mesure reste liée à l'étalonnage valable à son heure. Une mesure qu'aucun instrument
   installé ne couvre est refusée.
3. **Créer une clé** d'envoi. Elle n'est affichée qu'une fois. Elle permet seulement d'ajouter des
   mesures à cette station ; la base n'en garde que l'empreinte. Perdue ou fuitée : la révoquer et en
   créer une autre.
4. Sur l'appareil : copier `tools/station_upload.py` et `tools/station.env.example` (renommé
   `station.env`, avec l'URL, la clé anon et la clé de la station), écrire la fonction
   `read_sensors()` pour ses capteurs, puis :

   ```
   python3 station_upload.py --test   # envoie une mesure simulée et affiche la réponse
   python3 station_upload.py          # en boucle ; à lancer au démarrage (systemd ou cron @reboot)
   ```

   Sans réseau, les mesures attendent dans `queue.jsonl` et partent au retour de la connexion.
   Une mesure déjà reçue (même station, variable et heure) est ignorée : renvoyer ne crée pas de doublon.

Un microcontrôleur (ESP32…) peut aussi appeler l'API directement :

```
POST https://VOTRE-PROJET.supabase.co/rest/v1/rpc/ingest
apikey: <clé anon publique>
Content-Type: application/json

{"station_key": "slt_…", "readings": [{"time": "2026-12-16T10:00:00Z", "variable": "co2", "value": 421.5}]}
```

### Contrôle qualité des stations

À l'arrivée, chaque mesure reçoit un drapeau :

- **4 mauvais** : hors de la plage plausible de la variable (catalogue `variables`) ;
- **3 douteux** : saut brutal par rapport à la dernière bonne mesure (écart plus grand que
  `max_step`, par exemple 6 °C pour la température de l'air), ou même valeur 6 fois de suite
  (capteur bloqué) ;
- **1 bon** sinon.

Les courbes n'affichent que les mesures bonnes ; les douteuses et mauvaises apparaissent en points
orange et croix rouges. Un validateur peut marquer une période entière (panneau de la station sur la
carte > *Marquer une période*). Sur 30 jours et 1 an, le site affiche des moyennes horaires ou
journalières calculées par la base, avec la plage min–max.

## Le format des données

Une ligne par mesure (format « long »), séparateur `,` ou `;` :

```
time_utc,lat,lon,depth_m,variable,value,unit,instrument_id
2026-07-14T08:40:00Z,46.4880,6.6300,12.5,temperature,21.84,°C,CTD-SLT-01
```

- `time_utc` toujours en UTC ; `lat`, `lon` en degrés décimaux ; `depth_m` vide pour la surface.
- `variable` et `unit` doivent correspondre au catalogue (table `variables`) :
  `temperature` °C, `oxygen` µmol/L, `conductivity` µS/cm, `salinity` PSU, `tds` ppm,
  `chlorophyll` µg/L, `co2` ppm, `air_temperature` °C, `wind_speed` m/s, `air_pressure` hPa, `humidity` %.
  Ajouter une variable = une ligne dans cette table.
- L'export CSV de l'interface de la CTD (`ctd_interface.html`) est reconnu tel quel. Si la position
  n'a pas été saisie avec `pos`, on la donne dans le formulaire.
- **La CTD n'a pas encore de capteur de pression** : sans profondeur, ses mesures s'affichent en
  fonction du temps. Un capteur de pression rendra les vrais profils automatiques.

Chaque mesure d'une campagne porte un drapeau qualité : 1 bon, 3 douteux (hors de la plage
plausible au dépôt), 4 mauvais (écarté par un validateur).

## Lire les données par programme

Les campagnes validées sont lisibles sans compte par l'API REST de Supabase :

```python
import pandas as pd, requests

URL = "https://VOTRE-PROJET.supabase.co/rest/v1"
H = {"apikey": "CLE_ANON_PUBLIQUE"}

camps = pd.DataFrame(requests.get(f"{URL}/campaigns?status=eq.validated&select=id,name,kind", headers=H).json())
m = pd.DataFrame(requests.get(f"{URL}/measurements?campaign_id=eq.{camps.id[0]}"
                              "&select=time,lat,lon,depth_m,variable,value,quality_flag", headers=H).json())
```

Pour une station : la liste, les dernières valeurs, puis une série (brute avec `bucket_s` à 0, ou en
moyennes, par exemple 3600 pour des moyennes horaires) :

```python
st = pd.DataFrame(requests.get(f"{URL}/stations?select=id,name,lat,lon", headers=H).json())
last = pd.DataFrame(requests.get(f"{URL}/station_latest", headers=H).json())
s = pd.DataFrame(requests.post(f"{URL}/rpc/station_series", headers=H, json={
    "sid": st.id[0], "vname": "air_temperature",
    "t0": "2026-12-01T00:00:00Z", "t1": "2026-12-16T00:00:00Z", "bucket_s": 3600}).json())
```

L'API renvoie 1000 lignes au plus par requête : ajouter `&offset=1000`, `&offset=2000`… pour la suite.

## Fiches et signalements

- Dans `js/config.js`, `CODE_URL` reçoit l'adresse du dépôt GitHub du site une fois créé : l'onglet
  Reproduire des fiches pointe alors vers le code exact (`js/csv.js`, `supabase/schema.sql`…).
  `INSTRUMENT_CODE` relie un nom d'instrument au dépôt de son firmware (CTD → Sailowtech/CTD).
- Le fichier d'origine d'une campagne devient téléchargeable par tous quand elle est validée.
- Les signalements (table `issues`) sont ouverts aux visiteurs sans compte. Seuls les validateurs
  les lisent ; l'adresse e-mail laissée n'est jamais publique. En cas d'abus, retirer `anon` de la
  règle « signaler » dans `supabase/schema.sql` pour les réserver aux personnes connectées.

## Limites du plan gratuit de Supabase

- 500 Mo de base : de l'ordre de quelques millions de mesures, largement assez pour commencer.
  Une station qui mesure 5 grandeurs toutes les 10 minutes ajoute environ 260 000 lignes par an,
  quelques dizaines de Mo. À une mesure par minute, compter dix fois plus.
- Un projet gratuit **se met en pause après une semaine sans aucune visite** ; on le relance d'un
  clic dans le tableau de bord. Le plan payant ou un hébergement à l'EPFL règle ça plus tard.
- L'envoi des e-mails de connexion est limité à quelques-uns par heure : pour plus d'utilisateurs,
  brancher un serveur SMTP dans *Authentication > Emails*.

Supabase est open source : la base peut être déplacée sur un serveur de l'EPFL sans changer le site
(seulement `js/config.js`).

## Plus tard

- Le bateau autonome : il peut déjà envoyer comme une station mobile. À ajouter : découper ses
  sorties en « missions » et les tracer comme des trajets sur la carte.
- Alertes : prévenir par e-mail quand une station se tait depuis plus d'une heure.
- Export NetCDF des campagnes validées, pour Datalakes (Eawag).
- Un DOI par campagne via Zenodo, pour citer les données dans un article.
