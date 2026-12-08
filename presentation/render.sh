#!/bin/sh
# render.sh <name>  → out/<name>.png (1920x1080, transparent background)
cd "$(dirname "$0")"
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu --hide-scrollbars \
  --window-size=1920,1080 --force-device-scale-factor=1 --default-background-color=00000000 \
  --virtual-time-budget=6000 --screenshot="out/$1.png" "file://$PWD/src/$1.html" 2>/dev/null
ls -la "out/$1.png"
