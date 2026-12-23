---
title: "The GSF-E plugin for Claude Code"
status: living
owner: Arjun Sharma
phase: any
created: 2026-11-18
updated: 2026-12-23
tags: [service, plugin, marketplace, customers]
---

# The GSF-E plugin for Claude Code

GSF-E is a governed software factory for building enterprise-grade software with your own AI coding assistant (today, Claude Code). It guides your AI through 11 phases, one step at a time, with a checkpoint after each that only a person can sign, and it adds locks against risky actions. You only chat. Your code, your documents and the project's signed record stay in your own repository.

This repository holds the plugin only: a short pointer for each GSF-E routine, so your AI knows when to use it; the routines that must work before you sign in or without the service (signing in, setting up, updating the plugin, upgrading, exporting your data, disconnecting and closing your account); their scripts; and the public keys that check the safety kit. The method's steps, and the other routines' instructions, come from the GSF-E service at `https://gsfe.aiforproducts.in`, one at a time, when your project reaches them.

**Price:** free until paid plans open. Nothing is charged now. You get at least 7 days' notice before paid plans start, and nothing is ever charged automatically. See [aiforproducts.in/products/gsf-e](https://aiforproducts.in/products/gsf-e/).

## What you need

Claude Code, git, the GitHub CLI, a repository on GitHub, and Node.js 18 or later. A Google or GitHub account to sign in with. GSF-E is for people 18 or older, and is not yet offered in the EU, the EEA, the UK, Jersey, Guernsey, the Isle of Man or Gibraltar.

## Before you install

GSF-E's [Security and trust page](https://aiforproducts.in/products/gsf-e/security/) lists everything the plugin and the safety kit add to your computer and your repository, what they send to the GSF-E service and what they never send (your code, the text of your documents), where data is processed, and how to remove GSF-E. The plugin's hook is [plugins/gsf-e/hooks/hooks.json](plugins/gsf-e/hooks/hooks.json) and its connection is [plugins/gsf-e/.mcp.json](plugins/gsf-e/.mcp.json). New to GSF-E? Try it on a test repository first.

## Install in 4 steps

1. **Add the plugin to Claude Code,** once per computer. Pick the way that matches how you use Claude Code:

   - **Claude Code in VS Code:** type `/plugins` and press Enter: the **Manage plugins** window opens. On its **Marketplaces** tab, enter `aiforproducts/gsf-e-plugin` and add it. Then, on its **Plugins** tab, find **gsf-e**, click **Install** and choose **Install for you**.

   - **Claude Code in a terminal:** type this, press Enter, and choose **Install for you**. Claude Code first asks you to confirm this marketplace, then shows what the plugin adds (its skills, its hook and its connection to GSF-E).

     ```
     /plugin install gsf-e --marketplace aiforproducts/gsf-e-plugin
     ```

     This works only in a terminal: anywhere else, Claude Code answers "/plugin isn't available in this environment", so in VS Code use the steps above, and in the Claude desktop app the terminal command below. It needs Claude Code 2.1.275 or later; on an older one, type `/plugin marketplace add aiforproducts/gsf-e-plugin`, then `/plugin install gsf-e@aiforproducts`.

   - **Either way:** or just say to Claude: "Install the GSF-E plugin from the aiforproducts/gsf-e-plugin marketplace on GitHub." Your AI adds this marketplace and installs `gsf-e@aiforproducts`; Claude Code asks you to confirm.

   - **Prefer a terminal outside Claude Code?** With Claude Code installed (version 2.1.292 or later), run this in any terminal, such as PowerShell or Terminal. It installs straight away, without Claude Code's "what this plugin adds" screen.

     ```
     claude plugin install gsf-e --marketplace aiforproducts/gsf-e-plugin
     ```

2. **Open your project in Claude Code.** GSF-E works on the folder Claude Code is opened in, so open it in your project's folder:

   - **In a terminal:** go to your project's folder and run `claude`.
   - **In VS Code:** open your project's folder (**File › Open Folder**), then open Claude Code.

   If Claude Code was already open, close it and open it again in that folder, so GSF-E loads.

3. **Set up your project.** Say:

   > Set up this project with GSF-E.

   Your AI gives you the link to the [Privacy Notice](https://aiforproducts.in/legal/privacy/), asks which name your teammates should see, shows you a short code and opens a sign-in page in your browser: check that the code matches, sign in with Google or GitHub and click Confirm. The first time only, GSF-E's sign-up page opens in your browser: it links to the full Terms and the Privacy Notice and asks your age, your country and about sanctions, with nothing answered for you; click **I agree** to accept. When the Terms change, the same page asks you to confirm once. Then reopen Claude Code in the folder and trust it. That is all: you sign in once per computer, and the GSF-E connection comes with the plugin. A sign-in that never finishes sign-up is deleted after 7 days.

4. **Start building.** Say "Let's start a project", then "What's next?". From then on, just talk: "what's next?", "where are we?", "I approve".

## Updates

Say "update the GSF-E plugin" whenever you like, and always when GSF-E says your plugin is too old: your AI updates it, then asks you to restart Claude Code. Had the earlier test plugin (`gsf-e@gsf-e-local`)? Say "move GSF-E to the public plugin": your AI takes the old one off first, then installs this one.

**The plugin's one setting:** `service_url`, the GSF-E service its connection goes to (`https://gsfe.aiforproducts.in`, GSF-E's own, by default). Leave it as it is. Only to test GSF-E on your own computer, say "point GSF-E at http://localhost:8780 for testing", and "point GSF-E at the hosted service again" when you are done; your AI changes it for you, after a pop-up. Each release is a tag here, `v<version>`, and changes the version in `plugins/gsf-e/.claude-plugin/plugin.json`.

## What the plugin keeps on your computer

Your sign-in (your GSF-E id, the display name you chose and your sign-in tokens) is kept in one file in your user folder, `.gsf-e/sign-in.json`, never in a project. "Sign out of GSF-E" deletes it. The safety kit the plugin writes into a project is signed by GSF-E; the plugin checks that signature with the keys in `plugins/gsf-e/scripts/kit-keys.json` before it writes anything.

## Remove GSF-E

- **From a project:** say "disconnect from GSF-E". GSF-E's locks come off and your AI stops talking to the service; your code, documents and progress stay as they are, and the house rules and GitHub checks stay too, yours to keep. It works without the service.
- **From this computer:** say "sign out of GSF-E", then type `/plugin uninstall gsf-e@aiforproducts` and `/plugin marketplace remove aiforproducts`, or ask Claude to uninstall the GSF-E plugin and remove its marketplace (in VS Code, use the `/plugins` menu).
- **Your account:** say "close my GSF-E account". It is deleted at once; the record that you accepted the Terms is kept for 3 years, as the [Privacy Notice](https://aiforproducts.in/legal/privacy/) explains.

## Legal

- The plugin's licence: [plugins/gsf-e/LICENSE](plugins/gsf-e/LICENSE). It is not open source: use it with the GSF-E service only.
- [Terms of Service](https://aiforproducts.in/legal/terms/) · [Privacy Notice](https://aiforproducts.in/legal/privacy/) · [Acceptable Use Policy](https://aiforproducts.in/legal/acceptable-use/)
- Security problems: see [SECURITY.md](SECURITY.md).

Provided by Arjun Sharma, sole proprietor, trading as AI for Products, Gwalior, Madhya Pradesh, India. Questions: help@aiforproducts.in.
