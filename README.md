# Sailowtech Observatory

Site de données ouvertes de Sailowtech : les mesures du Léman (CTD, Open CO2, station météo,
bateau autonome) et celles de partenaires, vérifiées, cartographiées et téléchargeables.

- **Carte** : profils CTD, trajets du bateau colorés selon la mesure, stations avec leur dernière valeur.
- **Stations en continu** : historique des instruments et de leurs étalonnages, contrôle qualité,
  courbes sur 24 h, 7 jours, 30 jours ou 1 an.
- **Graphiques** : profils en profondeur (avec détection de la thermocline), séries temporelles.
- **Contribuer** : on dépose un CSV (format standard ou export de la CTD Sailowtech), le site le
  vérifie, puis ouvre le formulaire GitHub déjà rempli. Un validateur relit avant publication.
- **Une fiche par jeu de données**, avec son adresse propre (`#fiche/campagne/<id>`,
  `#fiche/station/<nom-court>`) : onglets Graphique, Données, Télécharger, Reproduire (instrument,
  étalonnage, fichier d'origine, vérifications, code utilisé) et Informations (citation).
- **Signaler un problème** : chaque fiche ouvre un formulaire GitHub prérempli.

## Comment c'est construit

Deux dépôts, tout sur GitHub, sans serveur ni base de données :

```
Sailowtech/Observatory       le code du site          ──► GitHub Pages : sailowtech.github.io/Observatory/
Sailowtech/Observatory-data  les données (CSV, JSON)  ──► GitHub Pages : sailowtech.github.io/Observatory-data/
                              formulaires, Actions          (index.json et fichiers, lus par le site)
```

- Les **droits** se règlent par dépôt : les validateurs écrivent dans les données, pas dans le site.
- **Une contribution** = une issue (formulaire) → un robot vérifie et ouvre une pull request →
  un validateur accepte → les données sont publiées une minute après.
- **Une station** (Raspberry Pi) pousse ses mesures dans le dépôt de données toutes les heures, avec
  une clé de déploiement limitée à ce dépôt.
- Les **vérifications** utilisent le même code (`js/csv.js` de ce dépôt) sur le site et dans les
  Actions du dépôt de données.

Le fonctionnement du dépôt de données est décrit dans son propre README.

| Dossier | Contenu |
|---|---|
| `index.html`, `css/` | les pages |
| `js/app.js` | pages Carte, Stations, Campagnes, Contribuer, Données, et les fiches |
| `js/csv.js` | lecture des fichiers (format standard et export CTD), vérifications, moyennes ; aussi utilisé par les Actions du dépôt de données |
| `js/map.js`, `js/charts.js` | carte (Leaflet ; par défaut fond gris Esri avec le relief du lac swissBATHY3D recoloré) et graphiques (Plotly) |
| `js/data.js` | lecture des données publiées, liens vers les formulaires GitHub |
| `js/demo.js`, `js/demo-stations.js` | mode démo : données d'exemple, quand `DATA_URL` est vide |
| `js/config.js` | adresse des données, dépôts, vue de départ de la carte |
| `tools/station_upload.py` | script à faire tourner sur l'appareil d'une station |

Pas d'étape de compilation : on modifie les fichiers et on pousse.

## Lancer en local

Double-cliquer sur `index.html` suffit (une connexion internet est nécessaire pour la carte et les
bibliothèques). Tant que `DATA_URL` est vide dans `js/config.js`, le site tourne en **mode démo**.

Les scripts sont des scripts classiques (pas des modules ES) chargés dans l'ordre par `index.html` ;
chacun publie ses fonctions dans l'objet global `Obs`.

## Mise en ligne (une seule fois)

Avec une organisation GitHub gratuite, Pages ne marche que pour des dépôts **publics**. Les deux
dépôts doivent donc être publics, ce qui convient à des données ouvertes.

### 1. Le site

1. Dépôt `Sailowtech/Observatory` public (*Settings > General > Change visibility*).
2. **Settings > Pages** : *Deploy from a branch*, branche `main`, dossier `/ (root)`.
3. Le site est en ligne à `https://sailowtech.github.io/Observatory/` (attention à la majuscule :
   l'adresse suit le nom du dépôt). Un nom de domaine (par exemple `data.sailowtech.ch`) peut
   s'ajouter dans la même page.

### 2. Les données

1. Créer le dépôt public `Sailowtech/Observatory-data` et y pousser le dossier `Observatory-data`.
2. Suivre la partie « Mise en route » de son README : Pages par les Actions, droits du robot,
   protection de `main`, équipe des validateurs.
3. Dans `js/config.js` de ce dépôt-ci : `DATA_URL: 'https://sailowtech.github.io/Observatory-data/'`,
   puis pousser. Le site quitte le mode démo.

## Les stations

Le dossier d'une station dans le dépôt de données : `stations/<nom-court>/station.json` (position,
instruments, étalonnages) et `stations/<nom-court>/data/AAAA-MM.csv` (mesures brutes).

Sur l'appareil :

1. Créer une clé SSH : `ssh-keygen -t ed25519 -f ~/.ssh/observatory_station -N ""`.
2. Dans le dépôt de données sur GitHub, **Settings > Deploy keys > Add deploy key** : coller
   `~/.ssh/observatory_station.pub`, cocher **Allow write access**. Une clé par station : si
   l'appareil est perdu, on supprime sa clé et rien d'autre n'est touché.
3. Cloner le dépôt de données avec cette clé :
   `GIT_SSH_COMMAND="ssh -i ~/.ssh/observatory_station" git clone git@github.com:Sailowtech/Observatory-data.git`
4. Copier `tools/station_upload.py` et `tools/station.env.example` (renommé `station.env`, à
   remplir), écrire la fonction `read_sensors()` pour ses capteurs, puis :

   ```
   python3 station_upload.py --test   # ajoute une mesure simulée et l'envoie
   python3 station_upload.py          # en boucle ; à lancer au démarrage (systemd ou cron @reboot)
   ```

Les mesures sont écrites sur l'appareil toutes les 10 minutes et envoyées toutes les heures. Sans
réseau, elles attendent et partent au retour de la connexion. Le contrôle qualité est fait à la
publication : **4 mauvais** hors de la plage plausible, **3 douteux** saut brutal ou même valeur
6 fois de suite (capteur bloqué), **1 bon** sinon. Un validateur écarte une période entière depuis
la fiche de la station (*Écarter une période*), ce qui modifie `flags.csv` sur GitHub.

## Le format des données

Une ligne par mesure (format « long »), séparateur `,` ou `;` :

```
time_utc,lat,lon,depth_m,variable,value,unit,instrument_id
2026-07-14T08:40:00Z,46.4880,6.6300,12.5,temperature,21.84,°C,CTD-SLT-01
```

- `time_utc` toujours en UTC ; `lat`, `lon` en degrés décimaux ; `depth_m` vide pour la surface.
- `variable` et `unit` doivent correspondre au catalogue (`variables.json` du dépôt de données) :
  `temperature` °C, `oxygen` µmol/L, `conductivity` µS/cm, `salinity` PSU, `tds` ppm,
  `chlorophyll` µg/L, `co2` ppm, `air_temperature` °C, `wind_speed` m/s, `air_pressure` hPa, `humidity` %.
- L'export CSV de l'interface de la CTD est reconnu tel quel. Si la position n'a pas été saisie,
  on la donne dans le formulaire.
- **La CTD n'a pas encore de capteur de pression** : sans profondeur, ses mesures s'affichent en
  fonction du temps.

Drapeau qualité : 1 bon, 3 douteux, 4 mauvais.

## Lire les données par programme

Tout est en fichiers, sans compte ni clé :

```python
import pandas as pd, requests

BASE = "https://sailowtech.github.io/Observatory-data/"
index = requests.get(BASE + "index.json").json()          # campagnes, stations, catalogue

c = index["campaigns"][0]
df = pd.read_csv(BASE + f"campaigns/{c['id']}/data.csv")

st = index["stations"][0]                                  # un fichier par mois
s = pd.concat(pd.read_csv(BASE + f"stations/{st['slug']}/{m}.csv") for m in st["months"])
s = s[s.quality_flag == 1]
```

## Plus tard

- Un DOI par version des données via Zenodo, relié au dépôt de données.
- Le dépôt directement depuis le site, sans passer par le formulaire GitHub : une petite fonction
  en ligne (Cloudflare Workers) et une GitHub App limitée au dépôt de données.
- Le bateau autonome : découper ses sorties en missions et les tracer comme des trajets.
- Alertes quand une station se tait depuis plus de quelques heures.
- Export NetCDF pour Datalakes (Eawag).
