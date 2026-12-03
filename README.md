---
title: "The GSF-E plugin for Claude Code"
status: living
owner: Arjun Sharma
phase: any
created: 2026-11-18
updated: 2026-11-18
tags: [service, plugin, marketplace, customers]
---

# The GSF-E plugin for Claude Code

GSF-E is a governed software factory for building enterprise-grade software with your own AI coding assistant (today, Claude Code). It guides your AI through 11 phases, one step at a time, with a checkpoint after each that only a person can sign, and it adds locks against risky actions. You only chat. Your code, your documents and the project's signed record stay in your own repository.

This repository holds the plugin only: the routines your AI follows, the set-up and upgrade scripts, and the public keys that check the safety kit. The method's steps come from the GSF-E service at `https://gsfe.aiforproducts.in`, one at a time, when your project reaches them.

**Price:** free until paid plans open. Nothing is charged now. You get at least 7 days' notice before paid plans start, and nothing is ever charged automatically. See [aiforproducts.in/products/gsf-e](https://aiforproducts.in/products/gsf-e/).

## What you need

Claude Code, git, the GitHub CLI, a repository on GitHub, and Node.js 18 or later. A Google or GitHub account to sign in with. GSF-E is for people 18 or older, and is not yet offered in the EU, the EEA, the UK, Jersey, Guernsey, the Isle of Man or Gibraltar.

## Install in 3 steps

1. **Add the plugin.** In Claude Code, say:

   > Install the GSF-E plugin from the aiforproducts/gsf-e-plugin marketplace on GitHub.

   Your AI adds this marketplace and installs `gsf-e@aiforproducts`; Claude Code asks you to confirm.

2. **Restart Claude Code,** so the plugin loads.

3. **Set up your project.** Open your project folder in Claude Code and say:

   > Set up this project with GSF-E.

   Your AI gives you the link to the [Privacy Notice](https://aiforproducts.in/legal/privacy/), asks which name your teammates should see, shows you a short code and opens a sign-in page in your browser: check that the code matches, sign in with Google or GitHub and click Confirm. The first time only, GSF-E's sign-up page opens in your browser: it links to the full Terms and the Privacy Notice and asks your age, your country and about sanctions, with nothing answered for you; click **I agree** to accept. When the Terms change, the same page asks you to confirm once. Then reopen Claude Code in the folder and trust it. That is all: you sign in once per computer, and the GSF-E connection comes with the plugin. A sign-in that never finishes sign-up is deleted after 7 days.

From then on, just talk: "what's next?", "where are we?", "I approve".

## Updates

Say "update the GSF-E plugin" whenever you like, and always when GSF-E says your plugin is too old: your AI updates it, then asks you to restart Claude Code. Had the earlier test plugin (`gsf-e@gsf-e-local`)? Say "move GSF-E to the public plugin": your AI takes the old one off first, then installs this one.

**The plugin's one setting:** `service_url`, the GSF-E service its connection goes to (`https://gsfe.aiforproducts.in`, GSF-E's own, by default). Leave it as it is. Only to test GSF-E on your own computer, say "point GSF-E at http://localhost:8780 for testing", and "point GSF-E at the hosted service again" when you are done; your AI changes it for you, after a pop-up. Each release is a tag here, `v<version>`, and changes the version in `plugins/gsf-e/.claude-plugin/plugin.json`.

## What the plugin keeps on your computer

Your sign-in (your GSF-E id, the display name you chose and your sign-in tokens) is kept in one file in your user folder, `.gsf-e/sign-in.json`, never in a project. "Sign out of GSF-E" deletes it. The safety kit the plugin writes into a project is signed by GSF-E; the plugin checks that signature with the keys in `plugins/gsf-e/scripts/kit-keys.json` before it writes anything.

## Legal

- The plugin's licence: [plugins/gsf-e/LICENSE](plugins/gsf-e/LICENSE). It is not open source: use it with the GSF-E service only.
- [Terms of Service](https://aiforproducts.in/legal/terms/) · [Privacy Notice](https://aiforproducts.in/legal/privacy/) · [Acceptable Use Policy](https://aiforproducts.in/legal/acceptable-use/)
- Security problems: see [SECURITY.md](SECURITY.md).

Provided by Arjun Sharma, sole proprietor, trading as AI for Products, Gwalior, Madhya Pradesh, India. Questions: help@aiforproducts.in.
