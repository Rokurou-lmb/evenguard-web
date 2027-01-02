# Evenguard Web

A self hosted webapp for D&D 5e character sheets and session notes. It stores its data as Markdown files on the server.

You can create campaigns, fill in character sheets, and write session notes in Markdown. Each person at the table has their own login.

To run it for your table, follow [Set up Evenguard for your table](docs/setup.md).

Players who want only their characters can use the [player app](#player-app), which needs no server.

To try all of it on a phone without a server, install the [Android test app](docs/android.md).

## Who can do what

Whoever creates a campaign is its DM, and invites players with one-time links.

| | DM | Player |
| --- | --- | --- |
| Own characters | Edit | Edit |
| Other characters | Edit | No access |
| NPC sheets | Edit | No access |
| Session notes | Edit | Edit |
| Name, main picture and public text of players' characters and revealed NPCs | See | See |
| Hidden NPCs | Edit | No access |
| Gallery of other characters | Edit | No access |
| DM notes | Edit | No access |
| Invites and new passwords | Yes | No |

The server checks this on every request. A player can still read the names of hidden NPCs where the session notes mention them.

## Player app

The player app is a list of characters, each with its sheet and its own session notes. It runs in the browser without a server, and works offline once it has been opened.

Open <https://rokurou-lmb.github.io/evenguard-web/> and choose *Install* or *Add to Home Screen* in the browser's menu. On an iPhone, do that before you create a character, because the installed app keeps its own data. Your own server has the same app at `/player/`.

Everything stays on the device, in the browser's database. GitHub only delivers the app and never gets a character. **Save a copy** puts a character with its notes and pictures into a ZIP file of Markdown files, in the same folders as on the server. **Open a saved copy** adds such a file, or a single character's `.md` file, as a new character. Clearing the browser's data deletes the characters, so save copies.

### Join a campaign

Choose **Join a campaign**, paste the invite link from your DM, and pick a character. If you have an account on that server already, its address is enough.

- While a character is in a campaign, the server has the main copy of the sheet. You and the DM can both change it.
- **Notes** are the shared notes of the campaign. **My notes** are the character's own. They stay on the device, and neither the DM nor the other players can read them.
- When the server does not answer, the app shows the sheet as it last saw it. You can read it then, but not change it.
- **Leave** under **Party** ends the connection. The character stays on the device, and the campaign keeps its copy.

The browser may ask whether the app may reach your local network. Allow it, because a private Tailscale address counts as one. The app remembers the sign-in in the browser's database, but not the password.

## What players see in a campaign

A player gets three parts in a campaign: **Character**, **Party** and **Notes**. Someone who plays in only one campaign starts right at their character. On a phone, tap the tabs at the bottom or swipe. On a wide screen, **Character and notes** shows both side by side.

**My characters** on the sheet leads to the player's other characters and to a new one. **All campaigns and settings** leads to the start page, with the themes and signing out.

## Character register

The DM's campaign page and the players' **Party** list the party and the NPCs. The DM adds NPCs there, and each has the same sheet as a player's character. A character that no player plays is an NPC. To make a character for a player, the DM adds it and chooses who plays it.

An NPC stays hidden from the players until the DM presses **Reveal**. Then they see its name, its main picture and the text under **Character register** on its sheet, but never the sheet itself. **Hide** takes it back.

In the notes, type `@` and a part of a name to tag a character. Choose one with the arrow keys and Enter, or with a click. The tag is the file name, such as `@maelis-thornwick`, and the preview shows the current name. A tag opens the sheet for whoever may open it, and what the register says for everyone else. If you tag a hidden NPC in session notes, the app tells you that players can read the tag.

## Character sheet

Open a character and change anything on the sheet. It works out modifiers, proficiency bonus, saves, skills, initiative, passive Perception, attacks and the spell save DC, and saves in the background. Only what you enter goes into the file, never the calculated numbers.

Each character uses the 2014 or the 2024 rules. In the calculations only exhaustion differs. You enter armour class, maximum hit points and base speed yourself, and spells and items are your own text.

A long rest and a short rest follow the rules of the character's edition. The app rolls no dice: on a short rest you enter how many hit dice you spend and the hit points they restore.

Features, Spells, Backstory and Notes are `##` headings in the text of the file. Other `##` headings get their own box on the sheet.

**Add picture** at the top of the sheet sets the main picture. Everyone in the campaign sees it in the character register. The **Pictures** box is a gallery for the character's player and the DM, and any picture in it can become the main one. The main picture of an NPC stays hidden from the players until the DM reveals the NPC.

Pictures can be JPEG, PNG, WebP or GIF. The page makes large ones smaller before it sends them, and removes the location that a phone stores in a photo.

## Session notes

Open a campaign and choose **Open session notes**. The notes save in the background while you write. Tag a character with `@`, and tick `- [ ]` tasks in the preview.

**Add picture**, pasting or dropping puts pictures where the cursor is. Choose small, medium or full width beside the button, or later below the picture in the preview. In the text it looks like `![Caption|small](../pictures/sessions/…)`, so other Markdown apps show the picture too. Taking a picture out of the text leaves its file in the `pictures` folder.

A new session gets a file name from its number and title, such as `003-the-drowned-lamp.md`. The name stays the same when you change the title. If someone else saves a session while you write in it, the app shows both versions and lets you choose.

## Sheet and notes together

**Show notes** on a sheet opens the newest session next to it, and the notes have a button or a list to show a character. A character link in the notes does the same. Drag the divider to change the widths, or double-click it for equal halves. On a small screen, swipe or tap the tabs to switch.

## Themes

Choose a colour theme at the top of the start page. It is saved with your login, so it is the same on all your devices. The default theme follows the light or dark setting of the device.

## Run it

With Docker, follow [step 1a of the setup guide](docs/setup.md#1a-install-with-docker). The image is `ghcr.io/rokurou-lmb/evenguard-web`, for Intel, AMD and ARM computers.

Without Docker, you need [Node.js](https://nodejs.org) 22.12 or later.

```sh
npm install
npm run build
npm start
```

The first time, the server prints a link for creating your account. After that, open <http://localhost:3000>.

| Setting | Default | Meaning |
| --- | --- | --- |
| `DATA_DIR` | `data` in this folder | Where the Markdown files are kept |
| `ACCOUNTS_DIR` | `accounts` in this folder | Where the accounts are kept. It must be outside `DATA_DIR`. |
| `PORT` | `3000` | The port of the server |
| `PLAYER_APPS` | `https://rokurou-lmb.github.io` | The websites whose player app may connect to this server, separated by commas. Empty allows none. |
| `HOST` | `127.0.0.1` | The address it answers on. `0.0.0.0` opens it to your network, where passwords then travel without encryption. |

In the Docker image the folders are `/data` and `/accounts`, and `HOST` is `0.0.0.0` so that Docker can reach the app. `compose.yaml` opens it only to your own computer.

For example: `PORT=8080 DATA_DIR=/srv/evenguard npm start`

## Where the data is

```
data/
  the-ember-coast/
    campaign.md
    characters/maelis-thornwick.md
    sessions/003-the-drowned-lamp.md
    dm-notes/what-the-keeper-left-behind.md
    pictures/characters/maelis-thornwick/
    pictures/sessions/003-the-drowned-lamp/
accounts/
  dana.md
```

`campaign.md` names the `dm` and the `players` by username, and each character names its `owner`. The account files hold password hashes, never passwords.

Each file has structured fields at the top and free Markdown text below:

```markdown
---
name: Maelis Thornwick
hp: { current: 19, max: 27, temp: 0 }
---

## Notes

Does not trust the harbourmaster.
```

A character can have `about`, the text in the register, and an NPC has `revealed: true` once players may know it. Links such as `[[maelis-thornwick]]` work like tags.

You can also edit the files by hand. The app keeps comments and fields it does not know. If a file changed after the page loaded it, the app refuses to save over it.

Git ignores the `data` and `accounts` folders, because this repository is public. Back them up yourself.

File and folder names use lowercase letters, numbers and single dashes. The app does not show files with other names, and it does not follow links.

## Work on the code

```sh
npm run dev:player # the player app alone
npm run dev        # server on port 3000, page with live reload on http://localhost:5173
npm test
npm run typecheck
```

- `src/server` is the Fastify server. `app.ts` has the routes and the access check, `storage.ts` keeps the campaigns, and `accounts.ts` keeps the accounts.
- `src/web` is the React page.
- `src/player` is the player app. It uses the sheet and the notes from `src/web`, and `files.ts` answers their requests from the browser's database instead of the server. `campaigns.ts` sends them to a server for a character in a campaign.
- `src/shared` has what all of them use: the types, the rules and the Markdown format.

A change on `main` puts the player app on GitHub Pages. In the repository's settings, *Pages* needs *GitHub Actions* as its source.

To release a version, set it in `package.json` and `compose.yaml`, then publish a GitHub release with a tag such as `v0.1.0`. That builds the Docker image and publishes it, and adds the Android test app to the release.

While you develop, the page is on port 5173, so change the port in the link for the first account.

All requests except `GET /api/me`, signing in or out, and the two for links need the sign-in cookie. The player app has no cookie. It adds `wantsToken: true` when it signs in or uses a link, gets `{ token }`, and sends it as `Authorization: Bearer <token>`.

| Request | What it does |
| --- | --- |
| `GET /api/me` | Says who is signed in, and the `apiVersion`, which goes up when an older player app can no longer use the server |
| `PUT /api/me/theme` | Saves `{ theme }` for whoever is signed in, or `null` for the default |
| `POST /api/sign-in`, `POST /api/sign-out` | Signs in with `{ username, password }`, or out |
| `POST /api/links/check` | Says what the one-time link `{ token }` is for |
| `POST /api/links/use` | Uses it with `{ token, username, password }`. Someone signed in can join with only the token. An invite returns the id of its `campaign`. |
| `GET /api/campaigns/:campaign/members` | Lists the players. This and the next three are for the DM. |
| `POST /api/campaigns/:campaign/invites` | Creates an invite |
| `POST /api/campaigns/:campaign/members/:username/reset` | Creates a link for a new password |
| `DELETE /api/campaigns/:campaign/members/:username` | Removes a player |
| `GET /api/campaigns` | Lists the campaigns. Players get only the name, not the other fields. |
| `POST /api/campaigns` | Creates one from `{ id, name }` |
| `GET /api/campaigns/:campaign/:kind` | Lists the `characters`, `sessions` or `dm-notes` with their fields |
| `GET /api/campaigns/:campaign/:kind?q=text` | Lists only the ones that contain the text |
| `GET /api/campaigns/:campaign/:kind/:id` | Returns `{ id, fields, body, version }` |
| `PUT /api/campaigns/:campaign/:kind/:id` | Saves `{ fields, body, version }` |
| `GET /api/campaigns/:campaign/register` | Lists the characters that the person asking may know about, as `{ id, name, portrait, about, npc, visible, canOpen }`. The DM also gets `owner`. |
| `POST /api/campaigns/:campaign/:kind/:id/pictures` | Saves the picture in the body, up to 10 MB, and returns `{ file }` |
| `GET`, `DELETE /api/campaigns/:campaign/:kind/:id/pictures/:file` | Returns or removes a picture |

Send all fields when saving, because a field you leave out is removed. Send back the `version` you last received, or `null` to create a new file. The answer is `409` if the file changed since, or if a new file's name is taken.
