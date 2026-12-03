---
name: session-plan
description: "Plan one build session on the current feature: at most 3 goals and 5 files; opens a fix task for a bug fix. Step BUILD-01 (FT-9 on the mvp and prototype tracks). Use when the person wants to start a building session (for example \"let's plan today's session\", \"let's start building\", \"let's fix the login bug\"), or types /gsf-e:session-plan."
---
This project is connected to the GSF-E service, and its record lives in the project (`.sdlc/`), signed by the service. Every GSF-E action runs through the project's helper, with the Bash tool, from the project folder: `node .gsf-e/gsf.js engine <command>` (below, `engine <command>` is short for it). It sends the service the record and the outline of each document, never its text, and saves the signed record that comes back; never edit `.sdlc/` yourself. If `.gsf-e/project.json` is missing, the folder is not set up yet: offer to set it up with GSF-E. If the helper says the service is not reachable, say the GSF-E service is not running and stop.

Talk to the person in plain words; never show them tool names or commands (see "Talking to People About GSF" in `.claude/rules/behavioral-standards.md`). Before anything is recorded, say in one plain sentence what will be recorded and wait for a clear yes.

1. Run `engine next`. The session-planning step is BUILD-01 on the full track and FT-9 on the mvp and prototype tracks; the answer shows which one is open (it says "session N"). If neither is open, tell the person what is next instead and stop.
2. Read the latest handoff for this feature in `docs/07-build/` (`handoff-<feature>-s<N>.md`, highest N), if there is one: it says where the last session stopped. Then run `engine run <ID>` with that step and follow it: write the session plan at the path it names. Write no product code here.
3. When the person approves the plan: run `engine done <ID>` for that step.
4. If a goal is fixing a bug, say so in the plan and, after the person agrees, run `engine fix start "<what is broken, in one line>"`. Test files stay locked until the fix task ends, so the bug is fixed in the code. A test that should catch the bug is written before the fix task starts. Never end a fix task yourself.
