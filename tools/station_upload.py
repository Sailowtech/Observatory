#!/usr/bin/env python3
"""Envoi automatique des mesures d'une station vers le Sailowtech Observatory.

Tourne sur l'appareil de la station (Raspberry Pi, PC…), avec Python 3.8+ seul
(aucune bibliothèque à installer).

  * toutes les INTERVAL_S secondes, lit les capteurs (fonction read_sensors à adapter) ;
  * range les mesures dans une file d'attente sur le disque (queue.jsonl) ;
  * envoie la file par paquets de 500 ; sans réseau, les mesures attendent
    et partent au retour de la connexion. Rien n'est perdu en cas de coupure.

Configuration : fichier station.env à côté du script (voir station.env.example).

Utilisation :
  python3 station_upload.py              lit les capteurs et envoie, en boucle
  python3 station_upload.py --once       une seule lecture puis envoi (pour cron)
  python3 station_upload.py --csv f.csv  envoie un fichier time_utc,variable,value
  python3 station_upload.py --test       envoie une mesure simulée et affiche la réponse
"""
import argparse
import csv
import json
import os
import random
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
QUEUE = HERE / "queue.jsonl"
BATCH = 500


def load_env(path=HERE / "station.env"):
    env = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"').strip("'")
    env.update({k: v for k, v in os.environ.items() if k in ("SUPABASE_URL", "SUPABASE_ANON_KEY", "STATION_KEY", "INTERVAL_S")})
    missing = [k for k in ("SUPABASE_URL", "SUPABASE_ANON_KEY", "STATION_KEY") if not env.get(k)]
    if missing:
        sys.exit(f"Il manque {', '.join(missing)} dans station.env (voir station.env.example).")
    return env


def now_utc():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


# --------------------------------------------------------------------------
# À ADAPTER : lecture des capteurs de votre station.
# Renvoie une liste de {"variable": ..., "value": ...} ; noms de variables du
# catalogue (page « Contribuer » du site) : air_temperature, humidity,
# air_pressure, wind_speed, co2…  Pour le bateau, ajoutez "lat" et "lon".
# --------------------------------------------------------------------------
def read_sensors():
    raise NotImplementedError(
        "Écrivez read_sensors() pour vos capteurs, ou lancez avec --test pour essayer l'envoi.")


def simulated():
    return [{"variable": "air_temperature", "value": round(4 + random.uniform(-1, 1), 2)},
            {"variable": "humidity", "value": round(80 + random.uniform(-5, 5), 1)}]


def enqueue(readings):
    t = now_utc()
    with QUEUE.open("a", encoding="utf-8") as f:
        for r in readings:
            f.write(json.dumps({"time": r.get("time", t), **r}) + "\n")


def post(env, readings):
    req = urllib.request.Request(
        env["SUPABASE_URL"].rstrip("/") + "/rest/v1/rpc/ingest",
        data=json.dumps({"station_key": env["STATION_KEY"], "readings": readings}).encode(),
        headers={"apikey": env["SUPABASE_ANON_KEY"], "Authorization": "Bearer " + env["SUPABASE_ANON_KEY"],
                 "Content-Type": "application/json"},
        method="POST")
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read() or b"{}")


def flush(env, verbose=False):
    """Envoie la file d'attente. Renvoie True si elle est vide à la fin."""
    if not QUEUE.exists():
        return True
    lines = [l for l in QUEUE.read_text(encoding="utf-8").splitlines() if l.strip()]
    while lines:
        batch = [json.loads(l) for l in lines[:BATCH]]
        try:
            res = post(env, batch)
        except urllib.error.HTTPError as e:
            body = e.read().decode(errors="replace")
            if e.code in (401, 403) or "Clé de station" in body:
                sys.exit(f"Envoi refusé ({e.code}) : clé de station inconnue ou révoquée. {body}")
            print(f"{now_utc()} erreur {e.code}, nouvel essai plus tard : {body[:200]}", file=sys.stderr)
            return False
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            print(f"{now_utc()} pas de réseau ({e}), {len(lines)} mesure(s) en attente", file=sys.stderr)
            return False
        for r in res.get("refusees", []):
            print(f"{now_utc()} refusée : {r.get('mesure')} : {r.get('raison')}", file=sys.stderr)
        if verbose:
            print(json.dumps(res, ensure_ascii=False, indent=1))
        lines = lines[BATCH:]
        tmp = QUEUE.with_suffix(".tmp")                 # réécriture atomique de ce qui reste
        tmp.write_text("".join(l + "\n" for l in lines), encoding="utf-8")
        tmp.replace(QUEUE)
    return True


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--once", action="store_true")
    ap.add_argument("--test", action="store_true")
    ap.add_argument("--csv")
    a = ap.parse_args()
    env = load_env()

    if a.csv:
        with open(a.csv, newline="", encoding="utf-8-sig") as f:
            rows = [{"time": r["time_utc"], "variable": r["variable"], "value": float(r["value"].replace(",", "."))}
                    for r in csv.DictReader(f)]
        with QUEUE.open("a", encoding="utf-8") as q:
            for r in rows:
                q.write(json.dumps(r) + "\n")
        print(f"{len(rows)} mesure(s) ajoutée(s) à la file.")
        sys.exit(0 if flush(env, verbose=True) else 1)
    if a.test:
        enqueue(simulated())
        sys.exit(0 if flush(env, verbose=True) else 1)

    interval = int(env.get("INTERVAL_S", 600))
    while True:
        try:
            enqueue(read_sensors())
        except NotImplementedError as e:
            sys.exit(str(e))
        except Exception as e:                          # un capteur en panne ne doit pas arrêter l'envoi
            print(f"{now_utc()} lecture impossible : {e}", file=sys.stderr)
        flush(env)
        if a.once:
            break
        time.sleep(interval - time.time() % interval)   # cale les mesures sur l'horloge (…:00, :10, :20)


if __name__ == "__main__":
    main()
