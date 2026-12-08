#!/bin/sh
# preview.sh <name> → out/preview-<name>.png on a deck-like purple background (for checking only)
cd "$(dirname "$0")"
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu --hide-scrollbars \
  --window-size=1920,1080 --force-device-scale-factor=0.5 --default-background-color=3a0a70ff \
  --virtual-time-budget=6000 --screenshot="out/preview-$1.png" "file://$PWD/src/$1.html" 2>/dev/null
