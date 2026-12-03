---
name: setup
description: "Connect this folder to the GSF-E service and add the GSF-E safety kit. Use when the person asks to set up this project with GSF-E (for example \"set up this project with GSF-E\", \"connect this folder to GSF-E\")."
---
Talk to the person in plain words; never show them commands, never ask them to type one, and never ask them to commit or save anything themselves.

Set-up uses GSF-E's own service. Only when the person names another address (for example a GSF-E service on this computer, for testing), add `--server <that address>` to every command below, the sign-in's too, and keep it the same throughout; and first point the plugin's GSF-E connection at that address too, as the update-plugin routine says ("Point GSF-E at a service on this computer, for testing": Claude Code asks them to confirm, and it takes effect in the next Claude Code session), so GSF-E's routines go there as well.

First make sure this computer is signed in to GSF-E and has accepted the GSF-E Terms: run, with the Bash tool, `node "${CLAUDE_PLUGIN_ROOT}/scripts/signin.js" status`, and follow the signin routine (its steps: the display name, the WorkOS page with its code, and the first time only the GSF-E Terms page in the browser) until it says nothing more is needed, or that the service is the local simulation. If the person stops there (a declined sign-in, or they said no to the Terms), set-up does not run: say so, and stop.

Say in one sentence what set-up does: it connects the folder to GSF-E, adds the safety kit (house rules for the AI, locks that stop risky actions, GitHub checks) and the project's record, signed by the service, and saves that in git; their own files are not touched. Say Claude Code will ask them once to confirm, and that their Yes there is their sign-off, because the AI may not approve its own rules. Then run, with the Bash tool, from the project folder:

`node "${CLAUDE_PLUGIN_ROOT}/scripts/setup.js"`

Never try to avoid the confirmation or set up another way. If it is declined or blocked, say set-up did not run, and stop.

Tell the person in plain words what came back. If it says this computer is not signed in, or the Terms must be accepted first, follow the signin routine, then run the same set-up again. If it says the GSF-E service couldn't be reached, say that in its words, and stop. If it says the kit the service sent is not GSF-E's own, tell them nothing was written and the GSF-E service team must be told, and stop: never set up another way, and never change the plugin's files or its trusted keys. If it says the service sent an older kit than the project has, tell them nothing was changed and the GSF-E service team must be told, and stop: never change `.gsf-e/project.json` to get past it. If it says git does not know who they are, ask for the name and email to use for git in this project, set them with `git config user.name` and `git config user.email` (this project only), then run the same set-up again: it sees the folder is connected and saves the kit (Claude Code asks them to confirm again). If it says the project's own `.mcp.json` has a connection named "gsf-e" too, offer to look at that file with them.

When it worked, tell them:
- the project is connected to GSF-E, and the safety kit is in the folder and saved;
- to close this Claude Code session and open a new one in this folder, so the kit loads;
- that Claude Code will ask once whether to trust this folder, and to say yes: GSF-E's connection comes with the GSF-E plugin and signs itself in with this computer's GSF-E sign-in, with nothing more for them to do;
- then to say "let's start a project".

Once only (the first set-up on this computer, or when they ask how GSF-E updates), tell them that they can say "update the GSF-E plugin" at any time, and the AI updates it for them.
