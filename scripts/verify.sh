#!/bin/sh
# Real-app check: starts server.js on a temp SQLite file, drives the API with curl, reads the DB rows.
set -eu
cd "$(dirname "$0")/.."
PORT=${PORT:-3399}
DB=$(mktemp -d)/verify.db
B="http://localhost:$PORT"
PORT=$PORT SQLITE_PATH=$DB node server.js >/dev/null 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null; wait $PID 2>/dev/null || true; rm -rf "$(dirname "$DB")"' EXIT
for _ in 1 2 3 4 5 6 7 8 9 10; do curl -sf "$B/health" >/dev/null && break; sleep 0.3; done

j() { curl -s -X "$1" "$B$2" -H 'content-type: application/json' ${TOKEN:+-H "authorization: Bearer $TOKEN"} ${3:+-d "$3"}; }
code() { curl -s -o /dev/null -w '%{http_code}' -X "$1" "$B$2" -H 'content-type: application/json' -H "authorization: Bearer $TOKEN" -d "$3"; }
field() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s)[process.argv[1]]))' "$1"; }

TOKEN=""
TOKEN=$(j POST /api/register '{"email":"verify@test.local","password":"verify-pass"}' | field token)
LATE=$(j POST /api/todos '{"title":"late","due":"2027-03-01"}' | field id)
j POST /api/todos '{"title":"undated"}' >/dev/null
j POST /api/todos '{"title":"soon","due":"2027-01-05"}' >/dev/null

echo "C1 list order + due     -> $(j GET /api/todos | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).map(t=>t.title+"="+t.due).join(", ")))')"
echo "C2 bad due rejected     -> POST 2027-02-30: $(code POST /api/todos '{"title":"x","due":"2027-02-30"}')"
echo "C3 change due           -> $(j PATCH "/api/todos/$LATE" '{"due":"2026-12-01"}' | field due)"
echo "C4 clear due            -> $(j PATCH "/api/todos/$LATE" '{"due":null}' | field due)"
echo "C5 DB rows (title|due)  -> $(node -e 'const{DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(process.argv[1]);console.log(d.prepare("SELECT title, due FROM todos ORDER BY title").all().map(r=>r.title+"|"+r.due).join(", "))' "$DB" 2>/dev/null)"
