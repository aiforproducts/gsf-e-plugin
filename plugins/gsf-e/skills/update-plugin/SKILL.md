---
name: update-plugin
description: "Update the GSF-E plugin on this computer to its newest release; move from the old test plugin (gsf-e from the gsf-e-local marketplace) to the public one (gsf-e from aiforproducts); or point the plugin's GSF-E connection at a GSF-E service on this computer for testing, and back at the hosted service. Use when the person asks (for example \"update the GSF-E plugin\", \"is there a newer GSF-E plugin?\", \"move GSF-E to the public plugin\", \"point GSF-E at http://localhost:8780 for testing\", \"point GSF-E at the hosted service again\"), or when the session line or GSF-E says a newer GSF-E plugin is out, or that this plugin is too old, and the person agrees."
---
Talk to the person in plain words; never show them commands, and never ask them to type one. You run each command below with the Bash tool. Claude Code asks the person to confirm each change to their plugins: their Yes there is their decision, so never try to avoid it, and if they say no, say nothing changed, and stop.

## Update the GSF-E plugin

1. Say in one sentence what happens: the GSF-E plugin on this computer is updated to its newest release, from GSF-E's own plugin page (aiforproducts); their projects, documents and sign-in are not touched; and it takes effect once Claude Code is closed and opened again.
2. Run `claude plugin update gsf-e@aiforproducts`. Claude Code asks them to confirm.
3. Tell them in plain words what it says: updated (to which version, if it says), or already the newest. If it says the plugin or the aiforproducts marketplace is not installed, go to **Move to the public plugin** below. If it says it couldn't reach GitHub or the marketplace, say it couldn't be reached right now, and to try again in a minute.
4. After an update, tell them to close Claude Code and open it again, so the new GSF-E plugin loads.

## Move to the public plugin

For someone who used the early test plugin (gsf-e from the "gsf-e-local" marketplace). The old one comes off first, so the two never run side by side.

1. Run `claude plugin list` and `claude plugin marketplace list` (they change nothing). Note whether `gsf-e@gsf-e-local` is installed, whether the `gsf-e-local` marketplace is there, whether `gsf-e@aiforproducts` is installed already, and where each marketplace comes from. The old test marketplace is a folder on this computer (the GSF-E folder's `service/marketplace`); since its files now name it `aiforproducts`, it may be listed as `gsf-e-local` or as `aiforproducts`. An `aiforproducts` marketplace that comes from a folder on this computer, not from GitHub's aiforproducts/gsf-e-plugin, is that old one.
2. Say in plain words what happens: the old test GSF-E plugin and its marketplace are removed from Claude Code on this computer, then GSF-E's public plugin is added from GitHub (aiforproducts/gsf-e-plugin); their projects, documents and GSF-E sign-in are not touched; Claude Code asks them to confirm each step; and it takes effect once Claude Code is closed and opened again. Ask whether to go ahead.
3. After a clear yes, in this order, skipping a step whose part is not there. The old marketplace always comes off before GSF-E's public one is added, so the two never share the name:
   1. `claude plugin uninstall gsf-e@gsf-e-local`
   2. `claude plugin marketplace remove gsf-e-local`
   3. Only if an `aiforproducts` marketplace is listed from a folder on this computer (the old one under its new name): `claude plugin uninstall gsf-e@aiforproducts` if that plugin is installed, then `claude plugin marketplace remove aiforproducts`. Then run `claude plugin marketplace list` again, and go on only when no marketplace from that folder is left.
   4. `claude plugin marketplace add aiforproducts/gsf-e-plugin` (skip it only when `aiforproducts` is listed from GitHub's aiforproducts/gsf-e-plugin already)
   5. `claude plugin install gsf-e@aiforproducts`
4. Tell them in plain words what each step said. If a step failed, stop there and say which part is done and which is not; the steps before it stay done, and saying "move GSF-E to the public plugin" again picks up from there.
5. Tell them to close Claude Code and open it again, so the public GSF-E plugin loads. When Claude Code asks about the GSF-E plugin's service address, the answer is to leave it as it is.
6. If they open a GSF-E project set up with the old plugin, offer to upgrade GSF-E in that project (the upgrade routine): it takes out the older "gsf-e" connection that set-up wrote in the project's `.mcp.json` for GSF-E's own service, since the connection now comes with the plugin. A project on another service (the local simulation, http://127.0.0.1:8765) keeps its own connection, and the upgrade says so.

## Point GSF-E at a service on this computer, for testing

Only when the person asks, and names the address (for example http://localhost:8780). GSF-E's connection then goes there, not to GSF-E's own service, until they say "point GSF-E at the hosted service again".

1. Say in plain words what happens: the GSF-E plugin's connection on this computer goes to that address, for testing; their projects and files are not touched; it takes effect once Claude Code is closed and opened again; and saying "point GSF-E at the hosted service again" undoes it. Claude Code asks them to confirm.
2. Run, with the address they named and no slash at its end: `echo '{"service_url":"<the address>"}' | claude plugin configure gsf-e@aiforproducts --values-stdin`
3. Tell them what it said, and to close Claude Code and open it again. For the sign-in and set-up there, the signin and setup routines use the same address (they say how).

## Point GSF-E at the hosted service again

When the person says "point GSF-E at the hosted service again" (or asks to stop testing GSF-E on this computer):

1. Say in plain words what happens: the GSF-E plugin's connection goes back to GSF-E's own service (https://gsfe.aiforproducts.in); their projects and files are not touched; it takes effect once Claude Code is closed and opened again. Claude Code asks them to confirm.
2. Run: `echo '{"service_url":"https://gsfe.aiforproducts.in"}' | claude plugin configure gsf-e@aiforproducts --values-stdin`
3. Tell them what it said, and to close Claude Code and open it again. If they also signed in to the test service, that sign-in stays on this computer and is used only there; they can sign out of it ("sign out of GSF-E", with that address) whenever they like.
