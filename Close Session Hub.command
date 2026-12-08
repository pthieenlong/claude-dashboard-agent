#!/bin/bash
# Close Session Hub (macOS): dừng tiến trình node ghi trong .server.json (chỉ khi đúng là node).
# Mất .server.json: tìm tiến trình node đang nghe 127.0.0.1:$PORT VÀ trả lời đúng /api/office của Session Hub rồi mới dừng.
cd "$(dirname "$0")" || exit 1
PORT="${PORT:-4747}"
is_node() { [ -n "$1" ] && ps -p "$1" -o comm= 2>/dev/null | grep -q 'node$'; }

pid=$(sed -n 's/.*"pid":\([0-9][0-9]*\).*/\1/p' .server.json 2>/dev/null)
if ! is_node "$pid"; then
  pid=$(lsof -nP -t -iTCP@127.0.0.1:"$PORT" -sTCP:LISTEN 2>/dev/null | head -n 1)
  if ! is_node "$pid" || ! curl -s --max-time 3 "http://127.0.0.1:$PORT/api/office" | grep -q '"thresholds"'; then
    echo "Session Hub không chạy."
    rm -f .server.json
    exit 0
  fi
fi

kill "$pid" 2>/dev/null
for _ in 1 2 3 4; do
  kill -0 "$pid" 2>/dev/null || break
  sleep 0.5
done
if kill -0 "$pid" 2>/dev/null; then
  echo "CHƯA TẮT ĐƯỢC pid $pid (vẫn còn chạy). Thử: kill -9 $pid"
  exit 2
fi
rm -f .server.json
echo "Đã tắt Session Hub (pid $pid)."
