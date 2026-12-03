---
name: prd
description: "Write the specification and one user-story file per feature, with acceptance criteria, from the earlier phases' documents. Use after research, or when the person asks for user stories or a PRD (for example \"let's write the user stories\"); they may also type /gsf-e:prd."
---
This project is connected to the GSF-E service, and its record lives in the project (`.sdlc/`), signed by the service. Every GSF-E action runs through the project's helper, with the Bash tool, from the project folder: `node .gsf-e/gsf.js engine <command>` (below, `engine <command>` is short for it). It sends the service the record and the outline of each document, never its text, and saves the signed record that comes back; never edit `.sdlc/` yourself. If `.gsf-e/project.json` is missing, the folder is not set up yet: offer to set it up with GSF-E. If the helper says the service is not reachable, say the GSF-E service is not running and stop.

Talk to the person in plain words; never show them tool names or commands (see "Talking to People About GSF" in `.claude/rules/behavioral-standards.md`). Before anything is recorded, say in one plain sentence what will be recorded and wait for a clear yes.

This routine's instructions come from the GSF-E service. Call `get_routine` with name `prd` (and `release`: the GSF-E release the session line names, when it names one) and follow what it returns exactly, as if it were written here. Where it names a GSF-E command (`node .gsf-e/gsf.js engine ...`), run it with the Bash tool from the project folder. Pass on anything the person added after the routine's name (such as a feature id).
