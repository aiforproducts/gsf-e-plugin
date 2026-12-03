---
name: export
description: "Save a copy of this project's GSF-E data as a file the person keeps: its progress record (steps, checkpoints, sign-offs, who is who) and the outlines of its documents. Use when the person asks to export or download their GSF-E data or progress (for example \"export my GSF-E data\", \"give me a copy of our progress\"), and before closing a project or an account."
---
Talk to the person in plain words; never show them commands, and never ask them to save anything themselves.

The project's record is already in the project (`.sdlc/`), in git; the export puts it and the rest in one file the person keeps, also when the project is closed or the service is down. If `.gsf-e/project.json` is missing, the folder is not connected to GSF-E: say there is nothing to export from here, and stop.

Run, with the Bash tool, from the project folder:

`node .gsf-e/gsf.js export`

It writes the project's data to a new file in the project folder (`gsf-e-export-<project>-<date>.json`, which git ignores). Tell the person in plain words where the file is and what is in it: the project's progress record (steps done or skipped and why, checkpoints and their sign-offs, track changes, fix tasks), who is who on the team, the checkpoint check results, and the outline of each document (its label and headings, never its text). Say it names the people on the team, so they should keep it where only the team can read it.

If it says the record here is not signed by GSF-E, say so: the copy is made anyway, and the AI can put back the signed record from git with them.
