---
name: disconnect
description: "Disconnect this folder from the GSF-E service, for someone who has stopped using it: GSF-E's locks come off and nothing of theirs changes. Use when the person asks (for example \"disconnect from GSF-E\", \"we stopped using GSF-E\", \"remove the GSF-E locks\")."
---
Talk to the person in plain words; never show them commands, and never ask them to commit or save anything themselves.

Say in one sentence what disconnecting does: GSF-E's locks come off and the AI stops talking to the GSF-E service; their code, documents and progress so far stay as they are, and the safety kit's house rules and GitHub checks stay too, theirs to keep. Only two lines GSF-E added come out: the rule in their Claude Code settings that kept the AI out of GSF-E's own folder, and the note about the GSF-E service at the top of `AGENTS.md` (a line they changed stays). Say it is saved in git, so teammates are disconnected too, and that Claude Code will ask them once to confirm. Then run, with the Bash tool, from the project folder:

`node "${CLAUDE_PLUGIN_ROOT}/scripts/disconnect.js"`

Never try to avoid the confirmation or disconnect another way. If it is declined, say nothing changed, and stop.

Tell the person in plain words what came back, including which of GSF-E's lines it removed and any it left because they were changed (offer to look at those with them). If it says git does not know who they are, ask for the name and email to use for git in this project, set them with `git config user.name` and `git config user.email` (this project only), and save the change after their yes. When it worked, tell them to open a new Claude Code session in this folder, so the connection is gone there too, and that saying "set up this project with GSF-E" brings it back.
