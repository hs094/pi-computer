# pi-computer (experimental)

Pi extension that uses [OpenCode Browse](https://opencode.ai/product/browse) for agent-directed browser testing and PR evidence. It does not boot Debian, SmolVM, or a separate desktop. Browse gives the agent browser tools over your connected Chromium-family browser; its `snapshot` tool provides semantic page structure and element references, with screenshots available for visual inspection. The agent decides what to inspect and do.

## Setup

1. Install Browse: `curl -fsSL https://opencode.ai/browse/install | bash`.
2. Run `browse install --agent none`, add the Browse extension to Chrome/Chromium and complete pairing. MP4 export requires `ffmpeg` on the host (Browse uses it for H.264 encoding).
3. Restart Pi. This extension registers the Browse stdio MCP server automatically when it finds `browse` in PATH or `~/.local/bin/browse`. Override detection with `PI_COMPUTER_BROWSE_BIN=/absolute/path/to/browse`.
4. Run `/computer status`. It should report a connected browser.

If Browse is missing, install it before starting Pi. The extension does not run installers or download browser software.

## Agent-directed feature testing

Use Browse MCP tools to navigate, inspect snapshots/screenshots, and interact with the feature. Browse controls the real browser through semantic refs, selectors, or points; it is not a recorded fixed-coordinate script. Use a dedicated browser profile/tab for PR evidence when possible. Browse may access tabs, logins, and page contents from its connected browser.

## Entering browser secrets

The `computer_secret_fill` tool opens a local Pi TUI form that prompts for one named field at a time, masks each value, then fills the specified fields in a Browse tab. Values are excluded from model-visible tool arguments and results, never printed by the extension, and are not submitted automatically. Values are cleared from the prompt when submitted or canceled. The tool refuses to run while browser recording is active.

This is not end-to-end secret isolation: the Pi extension, Browse bridge, and browser automation runtime must handle the value to fill the field. Use only with a trusted local browser session, and do not use on untrusted pages.

## Recording PR evidence

Open a clean Browse tab (for example, `browse.tabs({action: "new", url: "about:blank"})`) and keep its returned tab id. Call `computer_record` with `operation: "start"` and that `tab` before navigating to the feature. Use Browse snapshots/refs to test it, then call `computer_record` with `operation: "stop"` after verifying behavior. Start asks for confirmation in interactive Pi. Browse records the active session tab directly to MP4. The plugin verifies the MP4 container, computes SHA-256, and writes a manifest:

```
.pi/proof/<session-id>/demo.mp4
.pi/proof/<session-id>/manifest.json
```

The manifest records times, file size, and hash. Add `.pi/proof/` to the project `.gitignore` if you do not intend to commit recordings. It does not claim the feature passed; review the video and run the project's assertions independently before attaching it to a PR. The Browse recorder has a five-minute maximum by default in this extension.

## Safety and cleanup

Do not record credentials, private tabs, one-time codes, payment details, or other sensitive content without explicit user approval. Stop recording after the test. If Pi closes while recording, use Browse's recording tool to stop or cancel it.

## Development

`npm test` runs unit tests without a browser. `npm run test:e2e` loads the plugin in Pi, then uses a connected Browse extension to navigate to a local feature fixture, click a semantic snapshot ref, assert the updated DOM, record MP4, and verify the manifest. It requires a connected Browse extension, `ffmpeg`, and must not be run on untrusted pages.
