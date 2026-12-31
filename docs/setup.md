# Set up Evenguard for your table

The app runs on your own computer. Your players reach it through [Tailscale](https://tailscale.com), a private network app, so it never has to be opened to the internet. Your computer has to be on, and awake, while someone uses it.

## 1. Install the app

You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22.12 or later. The current long-term support version is best.

```sh
git clone https://github.com/Rokurou-lmb/evenguard-web.git
cd evenguard-web
npm ci
npm run build
npm start
```

The server prints a link for the first account. Open it on the same computer and choose a username and password. This account becomes the DM of the campaigns it creates, and of campaigns you made before there were accounts.

## 2. Start it with the computer

First stop the server from step 1 with Ctrl+C. In the examples, replace the folder with your own.

**Windows.** Open Task Scheduler and choose *Create Task*.

- *Triggers*: *At log on*.
- *Actions*: *Start a program*. Program: `node`. Arguments: `dist/server/main.js`. *Start in*: `C:\Users\you\evenguard-web`.
- *Conditions*: clear *Start the task only if the computer is on AC power* on a laptop.
- *Settings*: clear *Stop the task if it runs longer than*.

**macOS.** Save this as `~/Library/LaunchAgents/evenguard.plist`. Put the answer of `which node` in the first line of the list. Then run `launchctl load -w ~/Library/LaunchAgents/evenguard.plist`.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>evenguard</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/local/bin/node</string>
    <string>/Users/you/evenguard-web/dist/server/main.js</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict>
</plist>
```

**Linux.** Save this as `~/.config/systemd/user/evenguard.service`. Put the answer of `which node` in `ExecStart`. Then run `systemctl --user enable --now evenguard` and `loginctl enable-linger`.

```ini
[Unit]
Description=Evenguard

[Service]
ExecStart=/usr/bin/node %h/evenguard-web/dist/server/main.js
Restart=on-failure

[Install]
WantedBy=default.target
```

Restart the computer once and check that <http://localhost:3000> opens.

## 3. Give it a private address

1. [Install Tailscale](https://tailscale.com/download) on this computer and sign in.
2. Give the computer a neutral name on the [Machines page](https://login.tailscale.com/admin/machines). The next step publishes that name in a public list of certificates, but nobody outside your network can open the app with it.
3. Turn on MagicDNS and HTTPS certificates on the [DNS page](https://login.tailscale.com/admin/dns).
4. Run `tailscale serve --bg 3000`. It prints the address of the app, such as `https://table.yak-bebop.ts.net`. This setting stays after a restart.

Use `tailscale serve`, never `tailscale funnel`, which opens the app to the whole internet. Leave the app's `HOST` setting alone too, because Tailscale reaches it without that.

To stop sharing the app, run `tailscale serve --https=443 off`.

## 4. Invite your players

Do this for each player:

1. On the [Machines page](https://login.tailscale.com/admin/machines), open the menu of your computer, choose *Share* and copy the invite link. The player sees this one computer and nothing else in your network.
2. Open the app at its `https://…ts.net` address, open the campaign and choose *Create invite link*. A link made at `localhost` would not work for anyone else.
3. Send the player both links.

The player then:

1. Installs Tailscale on their phone or computer and signs in with their own account.
2. Opens the Tailscale link and accepts it.
3. Opens the Evenguard link and chooses a username and password.

Each link lets one person in, so send it only to that person. The Evenguard link works for 7 days.

## Forgotten passwords

Open the campaign, choose *New password link* beside the player, and send them the link. It works once, for one day.

For your own password, run this in the app's folder and open the link it prints:

```sh
npm run reset-password -- your-username
```

## Back up and update

Copy the `data` and `accounts` folders somewhere safe. They hold everything. `accounts` has the password hashes, so keep that copy private.

To update, run these in the app's folder, then restart the app:

```sh
git pull
npm ci
npm run build
```
