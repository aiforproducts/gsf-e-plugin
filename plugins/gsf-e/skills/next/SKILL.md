---
name: next
description: "Ask GSF-E for the next step on this project and do it with the person. Use when the person asks what comes next or to carry on (for example \"what's next?\", \"let's continue\", \"next step\", \"carry on\"), or types /gsf-e:next."
---
If this folder has no `.gsf-e/project.json`, it is not set up with GSF-E yet: offer to set it up instead (the setup routine, which signs this computer in too).

Otherwise this routine's instructions come from the GSF-E service. Call `get_routine` with name `next` (and `release`: the GSF-E release the session line names, when it names one; if the tool is only listed by name, load it first), and follow what it returns exactly, as if it were written here. Pass on anything the person added after the routine's name (such as a feature id).

If GSF-E has no `get_routine` in this session (its connection may still be starting: try once more after a moment), or it says this computer is not signed in or the GSF-E Terms must be accepted first, follow the signin routine. If the sign-in turns out to be in order, tell the person to close Claude Code and open it again in this folder, so GSF-E reconnects. If it gives no instructions for any other reason (the service cannot be reached, for example), tell the person what it says in plain words, without naming tools or commands, and stop.
