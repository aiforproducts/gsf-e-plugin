---
name: session-plan
description: "Plan a build session on the current feature, or a bug fix. Use when the person wants to start a building session (for example \"let's plan today's session\", \"let's start building\", \"let's fix the login bug\"), or types /gsf-e:session-plan."
---
If this folder has no `.gsf-e/project.json`, it is not set up with GSF-E yet: offer to set it up instead (the setup routine, which signs this computer in too).

Otherwise this routine's instructions come from the GSF-E service. Call `get_routine` with name `session-plan` (and `release`: the GSF-E release the session line names, when it names one; if the tool is only listed by name, load it first), and follow what it returns exactly, as if it were written here. Pass on anything the person added after the routine's name (such as a feature id).

If GSF-E has no `get_routine` in this session (its connection may still be starting: try once more after a moment), or it says this computer is not signed in or the GSF-E Terms must be accepted first, follow the signin routine. If the sign-in turns out to be in order, tell the person to close Claude Code and open it again in this folder, so GSF-E reconnects. If it gives no instructions for any other reason (the service cannot be reached, for example), tell the person what it says in plain words, without naming tools or commands, and stop.
