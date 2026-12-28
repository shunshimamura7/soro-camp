#!/usr/bin/env bash
# watch.yml から呼ぶ。自動の直しを1つ回し、データの検査に落ちたら、その分だけ（控えも一緒に）元に戻す（2026-12-28）
set -u
B=$(mktemp -d)
FILES="data/campgrounds.json data/watch/closing.json data/watch/new-tried.json"
for f in $FILES; do [ -f "$f" ] && cp "$f" "$B/$(basename "$f")"; done
if node "scripts/$1" --write && npm run validate && npm test; then exit 0; fi
for f in $FILES; do if [ -f "$B/$(basename "$f")" ]; then cp "$B/$(basename "$f")" "$f"; else rm -f "$f"; fi; done
echo "$1 は元に戻した"
exit 1
