# Evenguard Web

A self hosted webapp for D&D 5e character sheets and session notes. It stores its data as Markdown files on the server.

You can create campaigns, fill in character sheets, and write session notes in Markdown.

## Character sheet

Open a character and change anything on the sheet. It works out modifiers, proficiency bonus, saves, skills, initiative, passive Perception, attacks and the spell save DC, and saves in the background. Only what you enter goes into the file, never the calculated numbers.

Each character uses the 2014 or the 2024 rules. In the calculations only exhaustion differs. You enter armour class, maximum hit points and base speed yourself, and spells and items are your own text.

A long rest and a short rest follow the rules of the character's edition. The app rolls no dice: on a short rest you enter how many hit dice you spend and the hit points they restore.

Features, Spells, Backstory and Notes are `##` headings in the text of the file. Other `##` headings get their own box on the sheet.

## Session notes

Open a campaign and choose **Open session notes**. The notes save in the background while you write. Link to a character with its file name, such as `[[maelis-thornwick]]`, and tick `- [ ]` tasks in the preview.

A new session gets a file name from its number and title, such as `003-the-drowned-lamp.md`. The name stays the same when you change the title. If someone else saves a session while you write in it, the app shows both versions and lets you choose.

## Run it

You need [Node.js](https://nodejs.org) 22.12 or later.

```sh
npm install
npm run build
npm start
```

Then open <http://localhost:3000>.

**There is no login yet.** Accounts for each player are planned. By default the app only answers on the computer it runs on. Anyone who can reach it can read and change everything, so keep it on your own computer until then.

| Setting | Default | Meaning |
| --- | --- | --- |
| `DATA_DIR` | `data` in this folder | Where the Markdown files are kept |
| `PORT` | `3000` | The port of the server |
| `HOST` | `127.0.0.1` | The address it answers on. `0.0.0.0` opens it to your network. |

For example: `PORT=8080 DATA_DIR=/srv/evenguard npm start`

## Where the data is

```
data/
  the-ember-coast/
    campaign.md
    characters/maelis-thornwick.md
    sessions/003-the-drowned-lamp.md
```

Each file has structured fields at the top and free Markdown text below:

```markdown
---
name: Maelis Thornwick
hp: { current: 19, max: 27, temp: 0 }
---

## Notes

Does not trust the harbourmaster.
```

You can also edit the files by hand. The app keeps comments and fields it does not know. If a file changed after the page loaded it, the app refuses to save over it.

Git ignores the `data` folder, because this repository is public. Back the folder up yourself.

File and folder names use lowercase letters, numbers and single dashes. The app does not show files with other names, and it does not follow links.

## Work on the code

```sh
npm run dev        # server on port 3000, page with live reload on http://localhost:5173
npm test
npm run typecheck
```

- `src/server` is the Fastify server. `storage.ts` is the only part that touches the files.
- `src/web` is the React page.
- `src/shared` has the types that both use.

| Request | What it does |
| --- | --- |
| `GET /api/campaigns` | Lists the campaigns |
| `POST /api/campaigns` | Creates one from `{ id, name }` |
| `GET /api/campaigns/:campaign/:kind` | Lists the `characters` or `sessions` with their fields |
| `GET /api/campaigns/:campaign/:kind?q=text` | Lists only the ones that contain the text |
| `GET /api/campaigns/:campaign/:kind/:id` | Returns `{ id, fields, body, version }` |
| `PUT /api/campaigns/:campaign/:kind/:id` | Saves `{ fields, body, version }` |

Send all fields when saving, because a field you leave out is removed. Send back the `version` you last received, or `null` to create a new file. The answer is `409` if the file changed since, or if a new file's name is taken.
