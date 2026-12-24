# AMQ Script Hub

A catalog of [Anime Music Quiz](https://animemusicquiz.com/) userscripts and userstyles (CSS themes), browsable **inside the game**.

## Install

1. Install a userscript manager such as [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. Click **[amqScriptHub.user.js](https://github.com/Nemesise6/AMQ-Script/raw/main/hub/amqScriptHub.user.js)** and accept the install.
3. In AMQ, open the gear menu (bottom right) → **Script Hub**.

## What you get

- Every known AMQ script, with its author, category, version, last update and a state:
  - **Working**: tested in game with the current AMQ
  - **Untested**: not tested yet, works as far as we know (the last update date is shown)
  - **Not updated**: works, but some parts look or behave differently since AMQ changed (see the note)
  - **Deprecated**: replaced or abandoned (the replacement is linked)
  - **Broken**: tested with the current AMQ, does not work
- **Essential** scripts marked with a star, recommended to every player.
- **New** badge on scripts added to the catalog in the last 30 days, with a *New only* filter and a *recently added* sort.
- **Userstyles** (CSS themes) marked as such: install them with [Stylus](https://add0n.com/stylus.html).
- Search, filters (category, author, state, type, repository) and sorting.
- One-click **Install**, source and repository links.
- **Installed** / **Update available** badges for scripts that register in AMQ's "Installed Userscripts" window. Most scripts don't register there: use **Mark as installed** on the ones you have, so *Installed only* and the conflict warnings know about them.
- A **Request a script** form that opens a pre-filled issue here.

## Suggest a script

Use the *Request a script* tab in the hub, or [open a request](https://github.com/Nemesise6/AMQ-Script/issues/new?template=script-request.yml) directly.

## Catalog format

Everything lives in [`scripts.json`](scripts.json): `categories`, `repos` and `scripts`. A script entry:

```json
{
  "id": "kempanator-amqMegaCommands",
  "name": "AMQ Mega Commands",
  "author": "kempanator",
  "repo": "kempanator/amq-scripts",
  "category": "chat",
  "status": "active",
  "version": "0.188",
  "updated": "2026-12-19",
  "added": "2026-12-24",
  "description": "Lots of chat commands...",
  "note": "optional warning or alternative",
  "replacedBy": "optional id of the replacement",
  "tags": ["commands"],
  "install": "https://github.com/kempanator/amq-scripts/raw/main/amqMegaCommands.user.js",
  "source": "https://github.com/kempanator/amq-scripts/blob/main/amqMegaCommands.user.js"
}
```

`regName` is the name a script registers in Installed Userscripts when it differs from `name` (the "AMQ" prefix is ignored anyway), and `noVersion: true` marks scripts that register a fixed old version number, so no update is claimed from it.

`added` is the day the entry joined the catalog (the Admin tab fills it in). Entries without it are older than the field and are never shown as New.

Pull requests editing `scripts.json` are welcome too. The maintainer edits it from the hub's Admin tab.

Scripts that give an unfair advantage (answer bots, answer sharing in ranked) are not listed, or carry a warning.
