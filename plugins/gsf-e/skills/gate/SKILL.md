---
name: gate
description: "Check a GSF-E gate (checkpoint) and record the person's own sign-offs. Use when the person asks to check, review or approve a checkpoint (for example \"are we ready to move on?\", \"check the problem checkpoint\", \"I approve\"), or types /gsf-e:gate."
---
This project is connected to the GSF-E service, and its record lives in the project (`.sdlc/`), signed by the service. Every GSF-E action runs through the project's helper, with the Bash tool, from the project folder: `node .gsf-e/gsf.js engine <command>` (below, `engine <command>` is short for it). It sends the service the record and the outline of each document, never its text, and saves the signed record that comes back; never edit `.sdlc/` yourself. If `.gsf-e/project.json` is missing, the folder is not set up yet: offer to set it up with GSF-E. If the helper says the service is not reachable, say the GSF-E service is not running and stop.

Talk to the person in plain words; never show them tool names or commands (see "Talking to People About GSF" in `.claude/rules/behavioral-standards.md`). Before anything is recorded, say in one plain sentence what will be recorded and wait for a clear yes.

1. Work out which gate they mean (ask if unclear; `engine next` names the open one).
2. Run `node .gsf-e/gsf.js sync --gate <N>` with the Bash tool. It runs that gate's checks that are commands (tests, build) here and sends only pass or fail; Claude Code asks first.
3. Run `engine gate <N>` (with `--feature <ID>` for gates 6 and 7). Show the result, then explain in plain words what is still open and who must sign each item. Do not re-judge the automatic items.
4. If the person is the signer and says they approve, and no red flag applies, run `engine gate <N> --approve` (with the same `--feature`). Claude Code asks them to confirm, naming who signs: that confirmation is their signature.

Check results (tests, build) count only on the day they were reported. When the person signs on a later day than the checks last ran (the checkpoint says to run them again today), run step 2 again before signing; never ask the person to run anything.
