FROM debian:bookworm-slim
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends xvfb xdotool x11-utils scrot fluxbox chromium ffmpeg python3 python3-pil util-linux fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
CMD ["sleep", "infinity"]
