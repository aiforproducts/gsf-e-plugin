---
name: start
description: "Start a GSF-E project: where it starts, how big it is, who is on it. Use when the person asks to start the project (for example \"let's start a project\", \"let's begin\"), or types /gsf-e:start. Never when the project has already started."
---
This project is connected to the GSF-E service, and its record lives in the project (`.sdlc/`), signed by the service. Every GSF-E action runs through the project's helper, with the Bash tool, from the project folder: `node .gsf-e/gsf.js engine <command>` (below, `engine <command>` is short for it). It sends the service the record and the outline of each document, never its text, and saves the signed record that comes back; never edit `.sdlc/` yourself. If `.gsf-e/project.json` is missing, the folder is not set up yet: offer to set it up with GSF-E. If the helper says the service is not reachable, say the GSF-E service is not running and stop.

Talk to the person in plain words; never show them tool names or commands (see "Talking to People About GSF" in `.claude/rules/behavioral-standards.md`). Before anything is recorded, say in one plain sentence what will be recorded and wait for a clear yes.

Ask three questions in plain words, with the structured question tool when available (one call, all three):

1. **Where are we starting?**
   - "Just an idea, nothing yet" -> entry `new-product`
   - "The idea is already tested; start with the problem" -> `validated-idea`
   - "The specs are written; start building" -> `specs-ready`
   - "There is existing code to change" -> `existing-code` (a short assessment of the code comes first)
   - "Partway: some phases were done somewhere else" -> `partway`
   - "A problem showed up in a live product" -> `monitoring-breach`
2. **How big is it?** "The full method" -> `full`; "a first real version with fewer steps" -> `mvp`; "a quick prototype that cannot go live as it is" -> `prototype`.
3. **Who is on it?** Just them (their name), or names for the product manager, the tech lead and the developer. If a team, also ask which of them they are.

If "existing code", also ask once: is this code already in production, live for its users? Only "yes" makes it a live product (a release can then go out before checkpoint 9 with a reason, and GitHub's watchdog lists the answer first); "no" or "not sure" takes it through the checkpoints first. It cannot be changed later.

If "partway", also ask which phase to start at (Problem Validation 2, Solution Design 3, Design 4, Architecture 5, Specs 6, Build 7) and, in one sentence, what was done elsewhere.

Say back what you will record and wait for a yes. Then run `engine start --track <track> --entry <entry>` with the answers: `--team "pm:Name,tl:Name,dev:Name" --as <their role>` for a team, or `--name "<their name>"` when solo; add `--in-production yes` or `--in-production no` for existing code, and `--from <N> --why "<what was done elsewhere>"` for partway (Claude Code asks them to confirm a start that skips phases or says who they are). Tell them in plain words where the project starts, what was skipped and why, and, if documents from skipped phases are listed, which of their own documents to put where. On a team, the person who set the project up adds each teammate by their GSF-E account: say what it means, and after a yes run `node .gsf-e/gsf.js team add <account> --role <pm|tl|dev>` (Claude Code asks them to confirm). Finish with: say "what's next?" when you are ready.
