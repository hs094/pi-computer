set -euo pipefail
if ! command -v chromium >/dev/null; then
 apt-get update
 DEBIAN_FRONTEND=noninteractive apt-get install -y xvfb xdotool x11-utils scrot fluxbox chromium ffmpeg python3 python3-pil util-linux
fi
id pi-desktop >/dev/null 2>&1 || useradd -m pi-desktop
mkdir -p /root/.pi-computer
nohup Xvfb :99 -screen 0 1280x720x24 -nolisten tcp > /tmp/pi-xvfb.log 2>&1 </dev/null &
export DISPLAY=:99
for i in $(seq 1 30); do xdpyinfo >/dev/null 2>&1 && break; sleep 1; done
xdpyinfo >/dev/null
nohup runuser -u pi-desktop -- fluxbox >/tmp/pi-fluxbox.log 2>&1 </dev/null &
nohup runuser -u pi-desktop -- chromium --no-first-run --disable-sync --disable-background-networking about:blank >/tmp/pi-chromium.log 2>&1 </dev/null &
