#!/bin/bash
# Open Session Hub (macOS): chạy server ngầm (nếu chưa chạy) rồi mở trình duyệt. Bấm đúp trong Finder để chạy.
cd "$(dirname "$0")" || exit 1
PORT="${PORT:-4747}"
URL="http://localhost:$PORT/"
# Session Hub thật trả "thresholds" ở /api/office; cổng bị app khác chiếm thì không tính
hub_up() { curl -s --max-time 2 "http://127.0.0.1:$PORT/api/office" | grep -q '"thresholds"'; }

if ! hub_up; then
  if ! command -v node >/dev/null 2>&1; then
    echo "Không thấy node. Cài Node.js (https://nodejs.org) rồi chạy lại."
    exit 1
  fi
  PORT="$PORT" nohup node server.js >/dev/null 2>&1 &
  for _ in $(seq 1 10); do
    hub_up && break
    sleep 0.5
  done
  if ! hub_up; then
    echo "Không khởi động được server (cổng $PORT bị chiếm?). Thử chạy tay: node server.js"
    exit 1
  fi
fi

open "$URL"
