# pi-computer (experimental 0.2.0)

A Pi extension for screenshot-driven interaction with a disposable Linux desktop on macOS. Uses SmolVM as the sole microVM runtime. The provider class is replaceable. No extra model credentials are required.

## Install

Requires macOS 13+, Node 22+, a recent Pi and SmolVM and host FFmpeg. Install with `brew install smol-machines/tap/smolvm ffmpeg`. Clone this repository, then run `pi -e ./src/index.ts` for a trial, or `pi install "$PWD"` for persistent installation. The package uses the current Pi host-provided TypeBox and extension API imports. No npm publication has been performed.

## Use

1. Run `/computer start` and approve provisioning. Without a prebuilt image, first boot downloads Debian and installs Chromium, Xvfb, Fluxbox, xdotool and FFmpeg.
2. Ask Pi to use the computer tool to take a screenshot, navigate Chromium using Ctrl+l, type a test URL and press Return. Coordinates are 1280x720. Actions return PNG screenshots.
3. Ask Pi to start computer_record, approve recording, perform the walkthrough and stop recording.
4. Find demo.mp4 and manifest.json in .pi/proof/pic-<uuid>/. Review before sharing. Run /computer stop to delete the VM.

The guest has no host filesystem mounts. Use a reachable staging URL with synthetic data. Host-local application forwarding is deliberately not configured. The VM has outbound network access; this is not an egress firewall. Do not use production credentials. Pi itself retains its usual host permissions.

## Evidence in PRs

The MP4 is H.264 with a visible pointer, normalized resolution and fast-start metadata. Automatic zoom, click rings and idle compression are not implemented. The manifest records action types, coordinates, timestamps and the SHA-256 of the video, not typed text. It is not signed or independently attested. Visual evidence is not a substitute for automated assertions. Run your project's tests separately.

Review the video and attach it using GitHub's PR editor, or upload it as an approved CI artifact and link the artifact in the PR. Automatic publication is not implemented. Add .pi/proof/ to your project's gitignore.

## Architecture

src/index.ts: Pi commands and screenshot tools. src/core.mjs: process runner, validation, provider and session lifecycle. guest/setup.sh: guest provisioning. guest/worker.py: X11 actions and recording. The provider contract is start(), guest(argv, options) -> Buffer, stop(). Ordinary Pi tools emulate native desktop actions; provider-specific model wire protocols are not implemented.

## Tests

npm test runs mocked unit tests without Pi or a VM. npm run test:integration provisions a real VM, checks screenshot and MP4 headers, and deletes the VM. Run only on a supported SmolVM host; it downloads packages and consumes disk space. This integration test and actual Pi loading were not executed in the authoring environment. CI runs unit tests and Python syntax checks only.

## Recovery

If provisioning or cleanup fails, inspect smolvm machine ls and run smolvm machine stop --name <pic-id> followed by smolvm machine delete --name <pic-id> for the affected instance only. If recording export fails, raw video remains in the guest until deletion. Recording transfer is limited to 128 MiB; keep demos short. Session shutdown cleanup is best effort. No automatic recovery across Pi restarts.

## Prebuilt desktop

Build guest/Dockerfile for your host architecture with an OCI builder, export it as an image tar or push it to a trusted registry, then set PI_COMPUTER_IMAGE to the image reference or absolute tar path. Alternatively set PI_COMPUTER_PACK to a prebuilt .smolmachine artifact. The default Debian fallback provisions packages each session. Host FFmpeg produces the final MP4; raw MP4 is retained. Live branching is not implemented. The SmolVM backend has only mocked tests; CLI transport and desktop startup need real-host validation.

## Roadmap

Provider-native protocol adapter, recording effects, live preview, assertions, reviewed artifact publishing and real Mac CI. Contributions welcome. MIT licensed.
