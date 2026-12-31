// Installs the APK on the connected phone or emulator and uses it: node check.mjs <apk>
// Removes the installed test version and its data first.
import { execFileSync } from "node:child_process";
import { deepStrictEqual } from "node:assert";
import { writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const APP = "io.github.rokurou_lmb.evenguard.test";
const adb = (...args) => execFileSync("adb", args, { maxBuffer: 2 ** 26, stdio: ["ignore", "pipe", "pipe"] });
const ADDRESS = "http://127.0.0.1:38217";

/** Starts the app again, and answers with the path that it shows first. */
async function start() {
  adb("shell", "am", "force-stop", APP);
  adb("forward", "tcp:38217", "tcp:38217");
  for (let tries = 0; tries < 60; tries++) {
    // Does nothing while the app runs. Right after the install, the first start can fail.
    adb("shell", "am", "start", "-n", `${APP}/io.github.rokurou_lmb.evenguard.MainActivity`);
    await sleep(2000);
    const response = await fetch(`${ADDRESS}/start`, { redirect: "manual" }).catch(() => null);
    if (response) return response.headers.get("location");
  }
  throw new Error("The server in the app does not answer.");
}

/** What a screen reader finds on the screen, as XML. */
function screen() {
  adb("shell", "uiautomator", "dump", "/sdcard/screen.xml");
  return adb("shell", "cat", "/sdcard/screen.xml").toString();
}

async function waitForText(text) {
  for (let tries = 0; tries < 20; tries++) {
    if (screen().includes(text)) return;
    await sleep(1000);
  }
  throw new Error(`The app does not show "${text}".`);
}

/** Where the element is on the screen: left, top, right and bottom. */
function boundsOf(pattern) {
  const node = screen().match(/<node [^>]*>/g)?.find((each) => pattern.test(each));
  if (!node) throw new Error(`Nothing on the screen fits ${pattern}.`);
  return node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).slice(1).map(Number);
}

let cookie = "";
async function send(method, path, body) {
  const isPicture = body instanceof Uint8Array;
  const response = await fetch(`${ADDRESS}/api${path}`, {
    method,
    headers: { cookie, ...(body && { "Content-Type": isPicture ? "image/png" : "application/json" }) },
    body: isPicture ? body : body && JSON.stringify(body),
  });
  cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie;
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return response;
}

const PICTURE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const person = { username: "dana", password: "Prüfung 1234" };
const character = { fields: { name: "Maëlis", owner: person.username }, body: "Grüße aus 龍", version: null };

try {
  try {
    adb("uninstall", APP);
  } catch {
    // It was not installed.
  }
  adb("install", process.argv[2]);

  const token = (await start()).split("#link=")[1];
  await waitForText("Create the first account");
  const page = /class="android.webkit.WebView"/;
  const [, , , bottom] = boundsOf(page);
  const [left, top, right, end] = boundsOf(/class="android.widget.EditText"/);
  adb("shell", "input", "tap", String((left + right) / 2), String((top + end) / 2));
  await sleep(4000);
  const [, , , bottomWithKeyboard] = boundsOf(page);
  if (bottomWithKeyboard >= bottom) throw new Error("The keyboard covers the page.");

  await send("POST", "/links/use", { token, ...person });
  await send("POST", "/campaigns", { id: "coast", name: "Küste" });
  await send("PUT", "/campaigns/coast/characters/maelis", character);
  const { file } = await (await send("POST", "/campaigns/coast/characters/maelis/pictures", PICTURE)).json();

  // Android ends apps in the background, so everything has to be there after another start.
  await start();
  await waitForText("Ask your DM for a link");
  cookie = "";
  await send("POST", "/sign-in", person);
  const { fields, body } = await (await send("GET", "/campaigns/coast/characters/maelis")).json();
  deepStrictEqual({ fields, body }, { fields: character.fields, body: character.body });
  const picture = await send("GET", `/campaigns/coast/characters/maelis/pictures/${file}`);
  deepStrictEqual(Buffer.from(await picture.arrayBuffer()), PICTURE);
  deepStrictEqual((await (await send("GET", "/campaigns/coast/characters?q=龍")).json()).length, 1);
  console.log("The app keeps what it is given.");
} catch (error) {
  console.error(error);
  console.error(adb("logcat", "-d", "-s", "nodejs", "libc", "AndroidRuntime").toString());
  console.error(screen());
  process.exitCode = 1;
}
writeFileSync("screenshot.png", adb("exec-out", "screencap", "-p"));
