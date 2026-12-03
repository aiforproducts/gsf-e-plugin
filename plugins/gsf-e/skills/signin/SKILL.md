---
name: signin
description: "Sign this computer in to GSF-E, accept the GSF-E Terms (on GSF-E's page in the browser), show the person's GSF-E id, change their GSF-E display name, or sign out. Use when the person asks (for example \"sign in to GSF-E\", \"sign up to GSF-E\", \"accept the GSF-E Terms\", \"what's my GSF-E id?\", \"what is my GSF-E id?\", \"who am I signed in as?\", \"change my GSF-E name\", \"sign out of GSF-E\"), when GSF-E says this computer is not signed in or the Terms must be accepted first, and before set-up. Closing the whole account is the close routine."
---
Talk to the person in plain words; never show them commands, and never ask them to type one. Each step below runs with the Bash tool, from the folder you are in: `node "${CLAUDE_PLUGIN_ROOT}/scripts/signin.js" <command>` (below, `signin <command>` is short for it). It uses GSF-E's own service; add `--server <address>` to every `signin` command only when the person named another address (for example a GSF-E service on this computer, for testing), and keep it the same throughout.

GSF-E keeps one sign-in per computer, in the person's own folder, never in a project. Never read, open, list, copy or show anything in that folder (`~/.gsf-e`), never run `sign-in-store.js` or `.gsf-e/sign-in.js` yourself (they can print a token), and never put a token in the chat. Claude Code asks the person before any command that names that folder or "sign-in": do not try to get around it.

The GSF-E Terms are never asked or answered in the chat: the person reads and answers them on GSF-E's own page, in their browser.

## Where things stand

Run `signin status` first, and go by what it says:
- the service is the local simulation: no sign-in is needed. Say so, and stop.
- the Terms are accepted, nothing more to do: say who this computer is signed in as, and stop.
- not signed in: **Sign in**, below.
- not signed up yet, or updated Terms need their OK: **The GSF-E Terms**, below.

If it says the GSF-E service, or its sign-in service, couldn't be reached, say that in its words, and stop.

## Sign in

1. First give them the link to GSF-E's Privacy Notice that `signin status` named, with what it said about it (signing in makes an account at WorkOS with their email address and name, deleted after 7 days if they don't finish signing up). Then ask for the display name teammates will see in their projects' records (60 characters at most, on one line). Suggest one that is not their full name, since older commits keep the name they had. Wait for the answer.
2. Run `signin start --name "<the name>"` (add `--again` when GSF-E said to sign in once more). If Claude Code asks first (the service is not at GSF-E's own address), the person decides there; if they say no, say nothing was started, and stop.
3. Tell the person what it says, the Privacy Notice's line first, and always say the code it printed in the chat: a WorkOS page opened in their browser with the code filled in; they check that the page shows the same code as the one you said, and only then sign in with Google or GitHub and click Confirm. If the page shows a different code, they must not confirm: they close the page and tell you, and you start again. If it says no page opened, give them the link and the code it printed.
4. Run `signin wait`. While it says it is still waiting, run it again (tell the person once that you are waiting for their Confirm). If it says the sign-in was declined or the code ran out, say so, and offer to start again.
5. When it says they are signed in, go on as it says: if the GSF-E Terms page opened, **The GSF-E Terms**, from step 2. If it says to close and reopen Claude Code, tell them so (GSF-E reconnects with their sign-in only in a new session).

## The GSF-E Terms

1. If the page is not open yet, run `signin terms`: it opens GSF-E's Terms page in the browser (the first time, or when updated Terms need their OK). Tell them what it says: the page shows the GSF-E Terms and the Privacy Notice, and they accept them or say no there. If the page asks them to sign in, they use the same Google or GitHub account they signed in to GSF-E with (the page says so if another one is signed in in that browser). Never answer for them, and never suggest an answer.
2. Run `signin terms --wait`. While it says it is still waiting, run it again (tell the person once that you are waiting for their answer on the page). It stops by itself after 15 minutes with no answer: then say nothing changed, and that they can say "accept the GSF-E Terms" when they are ready.
3. Tell them in plain words what came back, in its words:
   - accepted: they can use GSF-E now. If it says to sign in once more, run **Sign in** steps 2 to 4 again with the same name and `--again`. If it says to close and reopen Claude Code, tell them so.
   - said no, or not offered to them: say it as it says (whether their account was kept or deleted, and whether this computer is still signed in). Stop.

## The person's GSF-E id

Run `signin whoami` (nothing changes, so Claude Code does not ask). Tell them in plain words their GSF-E id and the display name they chose; a teammate adds them to a project with that id. If this computer is not signed in, say so, and offer to sign in.

## Change the display name

Ask for the new name if they did not give it. Run `signin name "<new name>"`: Claude Code asks them to confirm, and that is the only question. Say teammates see it from their next GSF-E action in each project, and that earlier commits keep the old name.

## Sign out

Run `signin sign-out` straight away: Claude Code asks them to confirm, and its question says what signing out does, so do not ask in the chat first. Then tell them the result.

To close the whole account, use the close routine instead.
