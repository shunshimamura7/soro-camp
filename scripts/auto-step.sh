#!/usr/bin/env bash
# watch.yml から呼ぶ。自動の直しを1つ回し、データの検査に落ちたら、その分だけ（控えも一緒に）元に戻す（2026-12-28）
set -u
B=$(mktemp -d)
FILES="data/campgrounds.json data/watch/closing.json data/watch/closing-seen.json data/watch/new-tried.json"
for f in $FILES; do [ -f "$f" ] && cp "$f" "$B/$(basename "$f")"; done
# 時間切れの時は、この中で確実に止める（札の timeout-minutes だけだと裏で動き続け、次の直しと重なった・12-29）
if timeout -k 20 "${2:-20}m" node "scripts/$1" --write && npm run validate && npm test; then exit 0; fi
for f in $FILES; do if [ -f "$B/$(basename "$f")" ]; then cp "$B/$(basename "$f")" "$f"; else rm -f "$f"; fi; done
node -e 'const fs=require("fs"),f="data/watch/health.json",h=fs.existsSync(f)?JSON.parse(fs.readFileSync(f)):{},k=process.argv[1].replace(/^auto-|\.js$/g,""),p=h[k]||{};if(!(p.at&&Date.now()-Date.parse(p.at)<36e5&&!p.ok)){h[k]={at:new Date().toISOString().slice(0,16)+"Z",ok:false,fails:(p.fails||0)+1,lastOk:p.lastOk||null,note:"時間切れか、検査に落ちて元に戻した"};fs.writeFileSync(f,JSON.stringify(h,null,1)+"\n")}' "$1"
echo "$1 は元に戻した"
exit 1
