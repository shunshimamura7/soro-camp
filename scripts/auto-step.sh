#!/usr/bin/env bash
# watch.yml から呼ぶ。自動の直しを1つ回し、データの検査に落ちたら、その分だけ元に戻す（2026-12-28）
set -u
F=data/campgrounds.json
cp "$F" /tmp/before.json
if node "scripts/$1" --write && npm run validate && npm test; then exit 0; fi
cp /tmp/before.json "$F"
echo "$1 は元に戻した"
exit 1
