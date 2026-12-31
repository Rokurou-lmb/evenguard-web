// Installs the APK on an emulator and uses the server inside it: node check.mjs <apk>
// Removes the installed test version and its data first. Needs an emulator that allows `adb root`, one without Google apps.
import { execFileSync } from "node:child_process";
import { deepStrictEqual } from "node:assert";
import { writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const APP = "io.github.rokurou_lmb.evenguard.test";
const adb = (...args) => execFileSync("adb", args, { maxBuffer: 2 ** 26, stdio: ["ignore", "pipe", "pipe"] });
const readAnswer = () => {
  try {
    return JSON.parse(adb("shell", "cat", `/data/data/${APP}/cache/answer.json`).toString());
  } catch {
    return null;
  }
};

async function start() {
  adb("shell", "am", "force-stop", APP);
  adb("shell", "rm", "-f", `/data/data/${APP}/cache/answer.json`);
  for (let tries = 0; tries < 150; tries++) {
    // Does nothing while the app runs. Right after the install, the first start can fail.
    adb("shell", "am", "start", "-n", `${APP}/io.github.rokurou_lmb.evenguard.MainActivity`);
    await sleep(2000);
    const answer = readAnswer();
    if (answer?.error) throw new Error(answer.error);
    if (answer) {
      const address = new URL(answer.address);
      adb("forward", `tcp:${address.port}`, `tcp:${address.port}`);
      return address;
    }
  }
  throw new Error("The server in the app does not answer.");
}

let cookie = "";
async function send(address, method, path, body) {
  const isPicture = body instanceof Uint8Array;
  const response = await fetch(new URL(`/api${path}`, address), {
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
  adb("root");
  adb("wait-for-device");

  let address = await start();
  const token = new URLSearchParams(address.hash.slice(1)).get("link");
  await send(address, "POST", "/links/use", { token, ...person });
  await send(address, "POST", "/campaigns", { id: "coast", name: "Küste" });
  await send(address, "PUT", "/campaigns/coast/characters/maelis", character);
  const { file } = await (await send(address, "POST", "/campaigns/coast/characters/maelis/pictures", PICTURE)).json();

  // Android ends apps in the background, so everything has to be there after another start.
  address = await start();
  cookie = "";
  await send(address, "POST", "/sign-in", person);
  const { fields, body } = await (await send(address, "GET", "/campaigns/coast/characters/maelis")).json();
  deepStrictEqual({ fields, body }, { fields: character.fields, body: character.body });
  const picture = await send(address, "GET", `/campaigns/coast/characters/maelis/pictures/${file}`);
  deepStrictEqual(Buffer.from(await picture.arrayBuffer()), PICTURE);
  deepStrictEqual((await (await send(address, "GET", "/campaigns/coast/characters?q=龍")).json()).length, 1);
  await sleep(5000);
  console.log("The app keeps what it is given.");
} catch (error) {
  console.error(error);
  console.error(adb("logcat", "-d", "-s", "nodejs", "libc", "AndroidRuntime").toString());
  try {
    console.error(adb("shell", "cat", `/data/data/${APP}/cache/server.log`).toString());
  } catch {
    // The server never started.
  }
  process.exitCode = 1;
}
writeFileSync("screenshot.png", adb("exec-out", "screencap", "-p"));
