#!/usr/bin/env python3
"""Envoi automatique des mesures d'une station vers le dépôt de données du Sailowtech Observatory.

Tourne sur l'appareil de la station (Raspberry Pi, PC…), avec Python 3.8+ et git
(aucune bibliothèque Python à installer).

  * toutes les INTERVAL_S secondes, lit les capteurs (fonction read_sensors à adapter)
    et ajoute les mesures au fichier du mois, dans une copie locale du dépôt de données :
    stations/<STATION>/data/AAAA-MM.csv  (time_utc,variable,value,lat,lon) ;
  * toutes les PUSH_EVERY_S secondes (une heure par défaut), enregistre ces lignes
    (commit) et les envoie sur GitHub (push), avec la clé de déploiement de la station ;
  * sans réseau, les mesures restent enregistrées sur l'appareil et partent au
    prochain envoi réussi. Rien n'est perdu en cas de coupure.

Le contrôle qualité (plage plausible, saut brutal, valeur bloquée) est fait à la
publication, par tools/build.mjs du dépôt de données : la station envoie ses valeurs brutes.

Configuration : fichier station.env à côté du script (voir station.env.example).

Utilisation :
  python3 station_upload.py              lit les capteurs et envoie, en boucle
  python3 station_upload.py --once       une lecture, et un envoi s'il est l'heure (pour cron)
  python3 station_upload.py --push       envoie tout de suite ce qui attend
  python3 station_upload.py --csv f.csv  ajoute un fichier time_utc,variable,value[,lat,lon] puis envoie
  python3 station_upload.py --test       ajoute une mesure simulée et l'envoie
"""
import argparse
import csv
import os
import random
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
LAST_PUSH = HERE / ".last_push"
HEADER = "time_utc,variable,value,lat,lon\n"


def load_env(path=HERE / "station.env"):
    env = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"').strip("'")
    keys = ("REPO_DIR", "STATION", "SSH_KEY", "INTERVAL_S", "PUSH_EVERY_S", "BRANCH")
    env.update({k: v for k, v in os.environ.items() if k in keys})
    missing = [k for k in ("REPO_DIR", "STATION") if not env.get(k)]
    if missing:
        sys.exit(f"Il manque {', '.join(missing)} dans station.env (voir station.env.example).")
    if not (Path(env["REPO_DIR"]) / "stations" / env["STATION"] / "station.json").exists():
        sys.exit(f"{env['REPO_DIR']}/stations/{env['STATION']}/station.json introuvable : "
                 "clonez le dépôt de données et vérifiez le nom de la station.")
    return env


def now_utc():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


# --------------------------------------------------------------------------
# À ADAPTER : lecture des capteurs de votre station.
# Renvoie une liste de {"variable": ..., "value": ...} ; noms de variables du
# catalogue (variables.json du dépôt de données) : air_temperature, humidity,
# air_pressure, wind_speed, co2…  Pour le bateau, ajoutez "lat" et "lon".
# --------------------------------------------------------------------------
def read_sensors():
    raise NotImplementedError(
        "Écrivez read_sensors() pour vos capteurs, ou lancez avec --test pour essayer l'envoi.")


def simulated():
    return [{"variable": "air_temperature", "value": round(4 + random.uniform(-1, 1), 2)},
            {"variable": "humidity", "value": round(80 + random.uniform(-5, 5), 1)}]


def data_dir(env):
    return Path(env["REPO_DIR"]) / "stations" / env["STATION"] / "data"


def append(env, readings):
    """Ajoute les mesures au fichier de leur mois (créé avec son en-tête si besoin)."""
    t = now_utc()
    d = data_dir(env)
    d.mkdir(parents=True, exist_ok=True)
    by_month = {}
    for r in readings:
        when = r.get("time", t)
        by_month.setdefault(when[:7], []).append(
            f"{when},{r['variable']},{r['value']},{r.get('lat', '')},{r.get('lon', '')}\n")
    for month, lines in by_month.items():
        f = d / f"{month}.csv"
        new = not f.exists()
        with f.open("a", encoding="utf-8", newline="") as out:
            if new:
                out.write(HEADER)
            out.writelines(lines)
    return sum(len(v) for v in by_month.values())


def git(env, *args, check=True):
    genv = dict(os.environ)
    if env.get("SSH_KEY"):
        genv["GIT_SSH_COMMAND"] = f'ssh -i "{env["SSH_KEY"]}" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new'
    who = ["-c", f"user.name=Station {env['STATION']}", "-c", f"user.email={env['STATION']}@stations.invalid"]
    return subprocess.run(["git", "-C", env["REPO_DIR"], *who, *args], env=genv, check=check,
                          capture_output=True, text=True, timeout=120)


def push(env):
    """Enregistre et envoie les nouvelles lignes. Renvoie True si tout est parti."""
    rel = f"stations/{env['STATION']}/data"
    branch = env.get("BRANCH", "main")
    try:
        git(env, "add", rel)
        if git(env, "diff", "--cached", "--quiet", check=False).returncode == 1:
            added = git(env, "diff", "--cached", "-U0", "--", rel).stdout.splitlines()
            n = sum(1 for l in added if l.startswith("+") and not l.startswith("+++") and not l.startswith("+time_utc"))
            git(env, "commit", "-q", "-m", f"{env['STATION']} : {n} mesure(s)")
        git(env, "pull", "-q", "--rebase", "origin", branch)
        if git(env, "rev-list", "--count", f"origin/{branch}..HEAD").stdout.strip() != "0":
            git(env, "push", "-q", "origin", f"HEAD:{branch}")
        LAST_PUSH.write_text(str(time.time()))
        return True
    except subprocess.CalledProcessError as e:
        print(f"{now_utc()} envoi impossible, nouvel essai plus tard : {(e.stderr or e.stdout or '').strip()[:300]}", file=sys.stderr)
        return False
    except subprocess.TimeoutExpired:
        print(f"{now_utc()} pas de réseau (délai dépassé), nouvel essai plus tard", file=sys.stderr)
        return False


def push_due(env):
    every = int(env.get("PUSH_EVERY_S", 3600))
    try:
        return time.time() - float(LAST_PUSH.read_text()) >= every
    except (OSError, ValueError):
        return True


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--once", action="store_true")
    ap.add_argument("--push", action="store_true")
    ap.add_argument("--test", action="store_true")
    ap.add_argument("--csv")
    a = ap.parse_args()
    env = load_env()

    if a.csv:
        with open(a.csv, newline="", encoding="utf-8-sig") as f:
            rows = [{"time": r["time_utc"], "variable": r["variable"], "value": float(r["value"].replace(",", ".")),
                     "lat": r.get("lat") or "", "lon": r.get("lon") or ""} for r in csv.DictReader(f)]
        print(f"{append(env, rows)} mesure(s) ajoutée(s).")
        sys.exit(0 if push(env) else 1)
    if a.test:
        print(f"{append(env, simulated())} mesure(s) simulée(s) ajoutée(s).")
        ok = push(env)
        print("Envoyé." if ok else "Pas envoyé : voir le message ci-dessus.")
        sys.exit(0 if ok else 1)
    if a.push:
        sys.exit(0 if push(env) else 1)

    interval = int(env.get("INTERVAL_S", 600))
    while True:
        try:
            append(env, read_sensors())
        except NotImplementedError as e:
            sys.exit(str(e))
        except Exception as e:                          # un capteur en panne ne doit pas arrêter l'envoi
            print(f"{now_utc()} lecture impossible : {e}", file=sys.stderr)
        if push_due(env):
            push(env)
        if a.once:
            break
        time.sleep(interval - time.time() % interval)   # cale les mesures sur l'horloge (…:00, :10, :20)


if __name__ == "__main__":
    main()
