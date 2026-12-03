---
title: "Reporting a security problem in GSF-E"
status: living
owner: Arjun Sharma
phase: any
created: 2026-11-18
updated: 2026-11-19
tags: [service, plugin, security]
---

# Reporting a security problem in GSF-E

**Write to help@aiforproducts.in.** Please do not open a public issue for a security problem.

Say what you found, where (this plugin, the safety kit it writes into a project, or the GSF-E service at `https://gsfe.aiforproducts.in`), how to reproduce it, and what it lets someone do. Leave out any secret or personal data you came across. We acknowledge a report within 24 hours and tell you what we will do about it.

Please do not test against other people's projects or accounts, overload the service, or try to reach data that is not yours: the GSF-E Acceptable Use Policy asks for our written permission before any security testing of the service.

## How you can check what you install

- **Releases:** each release of the plugin is a tag here, `v<version>`, and only the owner pushes to this repository (with two-factor sign-in on). Claude Code installs what this repository holds.
- **The safety kit is signed.** GSF-E signs the kit when it packs a release, with a key the GSF-E service never holds. The plugin writes a kit into a project only when its signature verifies with one of the public keys in `plugins/gsf-e/scripts/kit-keys.json`, and every file matches the signed list. A new kit key is added beside the old one in one release, and the old one is removed in a later release.
- **Your sign-in** is kept in your user folder (`.gsf-e/sign-in.json`), readable by you only, and sent only to the GSF-E service address it was issued for. The plugin asks before any command that names it; that is best effort, since any program running as you can read your files.
- **Only you accept the Terms,** on GSF-E's own sign-up page in your browser: no call your AI can make accepts them. The page's session lasts 10 minutes from your sign-in there, works only on the page the plugin opened, and takes one answer. That is best effort too: a program running as you, or a browser-automation tool working in your signed-in browser, could still answer the page in those minutes, so keep such tools away from it.
