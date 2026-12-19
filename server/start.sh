#!/bin/bash
# Démarre le serveur Snake en arrière-plan (même méthode que les autres jeux).
# setsid : le processus survit à la fermeture du shell qui l'a lancé.
cd "$(dirname "$0")"
PORT="${PORT:-3001}"
LOG_DIR="${LOG_DIR:-$(pwd)/logs}"
mkdir -p "$LOG_DIR"
for p in $(pgrep -x node); do
  [ "$(readlink /proc/$p/cwd 2>/dev/null)" = "$PWD" ] && { echo "Déjà lancé (pid $p)."; exit 0; }
done
setsid nohup bash -c "PORT=$PORT node server.js" > "$LOG_DIR"/snake-server.log 2>&1 < /dev/null &
sleep 2
if curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:$PORT/health | grep -q 200; then
  echo "snake-server lancé sur 127.0.0.1:$PORT (log : $LOG_DIR/snake-server.log)"
else
  echo "Échec du démarrage, voir $LOG_DIR/snake-server.log"
  tail -5 "$LOG_DIR"/snake-server.log
  exit 1
fi
