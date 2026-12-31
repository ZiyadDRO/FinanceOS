// Builds FinanceOS and runs it in this window. Start FinanceOS.bat calls it on Windows, and npm start on Linux.
// On a Mac it hands over to financeos.sh, which keeps FinanceOS running in the background instead.
//
//   start     open FinanceOS, building it first if needed
//   rebuild   the same, but download and build everything again
//   demo      open a second copy with made-up data; your own isn't touched
//   backup    save a copy of your data now
//
// This folder only holds the code and your settings. Your data and the running copy are in
// %LOCALAPPDATA%\FinanceOS (on Linux, ~/.local/share/FinanceOS), where OneDrive doesn't sync them
// and a newer download of the code doesn't replace them.

import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import util from "node:util";

const WINDOWS = process.platform === "win32", NODE = process.execPath;
const SOURCE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const command = process.argv[2] ?? "start";

if (process.platform === "darwin" && !process.env.FINANCEOS_IN_WINDOW) {
  process.exit(spawnSync("/bin/bash", [path.join(SOURCE, "bin", "financeos.sh"), ...process.argv.slice(2)], { stdio: "inherit" }).status ?? 1);
}

// Node.js for ARM can't load Prisma's engine for Windows, but Windows can run it as a program of its own.
if (WINDOWS && process.arch === "arm64") process.env.PRISMA_CLIENT_ENGINE_TYPE = "binary";

const BASE = process.env.FINANCEOS_HOME || path.join(
  WINDOWS ? process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local") : process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"),
  "FinanceOS",
);
const BUILD = path.join(BASE, "build"); //          a copy of the source, with its packages
const VERSIONS = path.join(BASE, "versions"); //    finished builds, one folder each
const CURRENT = path.join(BASE, "current.txt"); //  the last one that worked
const DB = path.join(BASE, "data", "finance.db"), BACKUPS = path.join(BASE, "backups");
const BUILD_LOG = path.join(BASE, "logs", "build.log");
const ENV = path.join(SOURCE, ".env"), LAST_ENV = path.join(BASE, "settings.env");
const PARTS = ["src", "public", "prisma", "package.json", "package-lock.json", "next.config.js", "postcss.config.js", "tailwind.config.ts", "tsconfig.json"];

// ---- small helpers --------------------------------------------------------------------------

const say = (text = "") => console.log(text);
const fail = (text) => { say(); say(text); process.exit(1); };
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const read = (file) => { try { return fs.readFileSync(file, "utf8").trim(); } catch { return ""; } };
const hash = (...parts) => parts.reduce((h, p) => h.update(p), createHash("sha256")).digest("hex").slice(0, 12);
const fileUrl = (file) => `file:${file.replaceAll("\\", "/")}`;
/** On Windows a virus scanner can hold a file for a moment, so deleting is tried again. */
const remove = (target) => fs.promises.rm(target, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
const tail = (file) => read(file).split("\n").slice(-15).join("\n");

/** On Windows, whatever runs in this window renames it. This puts its own name back. */
const nameWindow = () => { if (WINDOWS) process.title = command === "demo" ? "FinanceOS demo" : "FinanceOS"; };

/** Runs a command in the build folder, with its output in build.log. */
function run(file, args, env = {}, shell = false) {
  const log = fs.openSync(BUILD_LOG, "a");
  return new Promise((done) => {
    const child = spawn(file, args, { cwd: BUILD, env: { ...process.env, ...env }, stdio: ["ignore", log, log], shell, windowsHide: true });
    child.on("error", (e) => { fs.appendFileSync(BUILD_LOG, `${e.message}\n`); done(false); });
    child.on("exit", (code) => done(code === 0));
  }).finally(() => fs.closeSync(log));
}
const tool = (script, args, env) => run(NODE, [path.join("node_modules", ...script.split("/")), ...args], env);
const prisma = (args, db) => tool("prisma/build/index.js", args, { DATABASE_URL: fileUrl(db) });

/** The same, for something slow: shows a line of dots until it's done. */
async function slowly(what, job) {
  process.stdout.write(what);
  const dots = setInterval(() => { nameWindow(); process.stdout.write("."); }, 3000);
  const ok = await job().finally(() => clearInterval(dots));
  say(ok ? " done" : " failed");
  return ok;
}

function openPage(url) {
  if (process.env.FINANCEOS_NO_BROWSER) return;
  const [file, args] = WINDOWS ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  spawn(file, args, { stdio: "ignore", windowsHide: true }).on("error", () => {}).unref();
}

// ---- your settings --------------------------------------------------------------------------

/** What's in .env. Notepad can add a mark at the start and Windows line endings. */
const settings = () => util.parseEnv(fs.readFileSync(ENV, "utf8").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"));

/** Changes one line of .env and leaves the rest alone. */
function saveSetting(name, value) {
  const text = fs.readFileSync(ENV, "utf8"), line = `${name}="${value}"`, old = new RegExp(`^${name}=.*$`, "m");
  fs.writeFileSync(ENV, old.test(text) ? text.replace(old, () => line) : `${text.trimEnd()}\n${line}\n`);
}

function askHidden(question) {
  const { stdin, stdout } = process;
  return new Promise((done) => {
    let typed = "";
    const onData = (text) => {
      if (text.startsWith("\u001b")) return; // arrow keys and the like
      for (const c of text) {
        if (c === "\u0003") { stdout.write("\n"); process.exit(130); }
        if (c === "\r" || c === "\n") { stdin.off("data", onData).setRawMode(false).pause(); stdout.write("\n"); return done(typed); }
        if (c === "\b" || c === "\u007f") { if (typed) { typed = typed.slice(0, -1); stdout.write("\b \b"); } }
        else if (c >= " ") { typed += c; stdout.write("*"); }
      }
    };
    stdin.setRawMode(true).setEncoding("utf8").on("data", onData).resume();
    stdout.write(question);
  });
}

async function choosePassword() {
  if (!process.stdin.isTTY) fail(`Set APP_PASSWORD in ${ENV} first.`);
  say("Choose a password for FinanceOS. You'll use it to sign in.");
  for (;;) {
    const password = await askHidden("Password: ");
    if (/['"\\$`\s]/.test(password)) say("Please leave out spaces, quotes, $ and \\.");
    else if (password.length < 8) say("Please use at least 8 characters.");
    else return password;
  }
}

async function checkSettings() {
  if (!fs.existsSync(ENV)) {
    if (fs.existsSync(LAST_ENV)) say("Using your settings from last time.");
    fs.copyFileSync(fs.existsSync(LAST_ENV) ? LAST_ENV : path.join(SOURCE, ".env.example"), ENV);
  }
  const now = settings();
  if ((now.AUTH_SECRET ?? "").length < 16) saveSetting("AUTH_SECRET", randomBytes(32).toString("hex"));
  if (!now.APP_PASSWORD || now.APP_PASSWORD === "changeme") saveSetting("APP_PASSWORD", await choosePassword());
  if (now.DATABASE_URL !== fileUrl(DB)) saveSetting("DATABASE_URL", fileUrl(DB)); // so npm run dev sees the same data
  fs.copyFileSync(ENV, LAST_ENV);
  for (const file of [ENV, LAST_ENV]) fs.chmodSync(file, 0o600);
  return settings();
}

// ---- building -------------------------------------------------------------------------------

function sourceFiles(part = null) {
  if (part === null) return PARTS.flatMap((p) => sourceFiles(p));
  const full = path.join(SOURCE, part);
  if (!fs.statSync(full).isDirectory()) return [part];
  return fs.readdirSync(full).filter((name) => !/^(\.DS_Store|Thumbs\.db|desktop\.ini)$|\.db/i.test(name)).sort().flatMap((name) => sourceFiles(`${part}/${name}`));
}

/** Changes whenever the code does. */
const fingerprint = () => hash(`${process.platform} ${process.arch}`, ...sourceFiles().flatMap((f) => [`\n${f}\n`, fs.readFileSync(path.join(SOURCE, f))]));
const isReady = (version) => Boolean(version) && read(path.join(VERSIONS, version, "ready.txt")) === version;

async function makeVersion(version) {
  fs.appendFileSync(BUILD_LOG, `\n=== ${new Date().toISOString()} building ${version} with node ${process.version} on ${process.platform} ${process.arch}\n`);
  const disk = fs.statfsSync(BASE);
  if (disk.bavail * disk.bsize < 2e9) { say("This needs 2 GB of free space on your computer."); return false; }

  for (const part of ["src", "public", "prisma", ".next"]) await remove(path.join(BUILD, part));
  for (const file of sourceFiles()) {
    fs.mkdirSync(path.dirname(path.join(BUILD, file)), { recursive: true });
    fs.copyFileSync(path.join(SOURCE, file), path.join(BUILD, file));
  }

  const stamp = path.join(BUILD, "node_modules", ".financeos"), packages = hash(process.arch, fs.readFileSync(path.join(BUILD, "package-lock.json")));
  if (read(stamp) !== packages) {
    // npm is a script on Windows, which only starts through a shell.
    if (!(await slowly("Downloading what FinanceOS needs", () => run("npm ci --include=dev --no-audit --no-fund --loglevel=error", [], {}, true)))) {
      say("Are you online? The download has to finish once. After that it isn't needed.");
      return false;
    }
    fs.writeFileSync(stamp, packages);
  }

  const env = { NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", DATABASE_URL: fileUrl(path.join(BUILD, "none.db")) };
  if (!(await slowly("Building FinanceOS", async () => (await tool("prisma/build/index.js", ["generate"], env)) && tool("next/dist/bin/next", ["build"], env)))) return false;

  const built = path.join(BUILD, ".next"), to = path.join(VERSIONS, version), copy = (from, name) => fs.promises.cp(from, path.join(to, name), { recursive: true });
  await remove(to);
  await copy(path.join(built, "standalone"), "");
  await copy(path.join(built, "static"), path.join(".next", "static"));
  await copy(path.join(BUILD, "public"), "public");
  await copy(path.join(BUILD, "node_modules", ".prisma"), path.join("node_modules", ".prisma")); // Next.js can miss the database engine
  if (!fs.existsSync(path.join(to, "server.js"))) return false;
  fs.writeFileSync(path.join(to, "ready.txt"), version); // last, so a copy that was cut short is never used
  await remove(built); // several hundred MB that isn't needed any more
  return true;
}

/** Builds this folder's version if needed. If that fails, the last one that worked carries on. */
async function getVersion(version) {
  if (command === "rebuild") { say("Clearing the last build..."); await remove(path.join(BUILD, "node_modules")); await remove(path.join(VERSIONS, version)); }
  if (isReady(version)) return version;
  if (!read(CURRENT)) say("The first start takes a few minutes. After that it takes seconds.");
  if (await makeVersion(version).catch((e) => { fs.appendFileSync(BUILD_LOG, `${e.stack}\n`); return false; })) return version;
  const last = read(CURRENT);
  if (!isReady(last)) fail(`FinanceOS couldn't be built. The reason is at the end of ${BUILD_LOG}`);
  say("The new version couldn't be built, so FinanceOS is staying on the last one that worked.");
  say(`The reason is at the end of ${BUILD_LOG}`);
  return last;
}

// ---- your data ------------------------------------------------------------------------------

/** Adds any new tables or columns. Prisma refuses anything that would lose data. */
const updateTables = (db) => { fs.mkdirSync(path.dirname(db), { recursive: true }); return prisma(["db", "push", "--skip-generate"], db); };

/** A complete copy, even while FinanceOS is open. The newest 30 stay. */
async function backup() {
  if (!fs.existsSync(DB)) return true;
  fs.mkdirSync(BACKUPS, { recursive: true });
  const d = new Date(), two = (n) => String(n).padStart(2, "0");
  const file = path.join(BACKUPS, `finance-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.db`);
  if (fs.existsSync(file)) return true; // saved within this same second
  const code = `const { PrismaClient } = require("@prisma/client"), db = new PrismaClient();
    db.$executeRawUnsafe("VACUUM INTO '" + process.argv[1].replaceAll("'", "''") + "'").then(() => db.$disconnect(), (e) => { console.error(e); process.exit(1); });`;
  const ok = await run(NODE, ["-e", code, file], { DATABASE_URL: fileUrl(DB) });
  for (const old of fs.readdirSync(BACKUPS).filter((f) => /^finance-.*\.db$/.test(f)).sort().slice(0, -30)) await remove(path.join(BACKUPS, old));
  return ok;
}

// ---- one window at a time -------------------------------------------------------------------

const PIPE_NAME = `financeos-${hash(BASE, command === "demo" ? "demo" : "")}`;
const PIPE = WINDOWS ? `\\\\.\\pipe\\${PIPE_NAME}` : path.join(os.tmpdir(), `${PIPE_NAME}.sock`);
const open = { url: "", version: "", settings: "" }; // what this window is running, for a second one that asks

/** Asks the window that's already open what it's running, and can tell it to close. */
const otherWindow = (message = "") => new Promise((done) => {
  let text = "";
  const other = net.connect(PIPE, () => other.write(message || "?")).setEncoding("utf8");
  other.on("data", (t) => { text += t; }).on("error", () => done(null)).on("close", () => { try { done(JSON.parse(text)); } catch { done(null); } });
});

async function onlyWindow(version) {
  const other = await otherWindow();
  if (other && !other.url) fail("FinanceOS is already starting in another window. Let that one finish.");
  if (command !== "rebuild" && other?.version === version && other.settings === hash(read(ENV))) {
    say(`FinanceOS is already open at ${other.url}`);
    openPage(other.url);
    process.exit(0);
  }
  if (other) {
    say("Closing the FinanceOS window that was open, to start with your changes...");
    await otherWindow("stop");
    for (let i = 0; i < 100 && (await otherWindow()); i++) await wait(100); // until it's gone, and has let go of its port
  }
  if (!WINDOWS) fs.rmSync(PIPE, { force: true });
  await new Promise((done) => net.createServer((c) => {
    c.on("error", () => {}).once("data", (message) => { c.end(JSON.stringify(open)); if (String(message) === "stop") c.once("finish", () => stop(0)); });
  }).on("error", () => fail("FinanceOS is already starting in another window. Let that one finish.")).listen(PIPE, done).unref());
}

// ---- running --------------------------------------------------------------------------------

let server = null, stopping = false;
/** The server ends by itself once its input closes, and is only stopped by force if it doesn't. */
async function stop(code) {
  stopping = true;
  server?.stdin.end();
  await Promise.race([server?.ended, wait(3000)]);
  server?.kill();
  process.exit(code);
}
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => stop(0));

const isFree = (port, host) => new Promise((done) => {
  const probe = net.createServer().once("error", (e) => done(e.code === "EADDRNOTAVAIL" || e.code === "EAFNOSUPPORT")); // no IPv6 here
  probe.listen({ port, host }, () => probe.close(() => done(true)));
});
async function choosePort(first) {
  for (let port = first; port < first + 20; port++) if ((await isFree(port, "127.0.0.1")) && (await isFree(port, "::1"))) return port;
  fail(`Ports ${first} to ${first + 19} are all taken by other programs. Restart your computer, then try again.`);
}

/** Starts the server. Resolves to true once it answers, or false if it stops or never does. */
async function startServer({ version, port, db, env, log }) {
  if ((fs.statSync(log, { throwIfNoEntry: false })?.size ?? 0) > 2e6) fs.renameSync(log, `${log}.old`);
  const out = fs.openSync(log, "a");
  fs.writeSync(out, `--- ${new Date().toISOString()} starting version ${version}\n`);
  // The server watches its input, so it also shuts down properly if this window is closed by force.
  const child = spawn(NODE, ["-e", "process.stdin.on('end', () => { process.emit('SIGTERM'); setTimeout(process.exit, 500, 0); }).resume(); require('./server.js')"], {
    cwd: path.join(VERSIONS, version), stdio: ["pipe", out, out], windowsHide: true,
    env: { ...process.env, ...env, NODE_ENV: "production", PORT: String(port), HOSTNAME: env.FINANCEOS_HOST || "127.0.0.1", DATABASE_URL: fileUrl(db), FINANCEOS_BUILD: version },
  });
  fs.closeSync(out);
  server = child;
  child.ended = new Promise((done) => { child.on("exit", done); child.on("error", done); });
  let running = true;
  void child.ended.then(() => { running = false; });
  for (let i = 0; i < 240 && running; i++) {
    const health = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json()).catch(() => null);
    if (health?.ok && health.build === version) { nameWindow(); return true; }
    await wait(500);
  }
  child.kill();
  return false;
}

/** Keeps the server running until this window is closed. */
async function keepRunning(options) {
  let recent = [];
  for (;;) {
    await server.ended;
    if (stopping) return;
    recent = [...recent.filter((t) => Date.now() - t < 120_000), Date.now()];
    if (recent.length > 4) { say(tail(options.log)); fail(`FinanceOS keeps stopping. The lines above are the end of ${options.log}`); }
    say("FinanceOS stopped by itself. Starting it again...");
    await wait(1000);
    await startServer(options);
  }
}

// ---- the commands ---------------------------------------------------------------------------

async function start() {
  const wanted = fingerprint(), log = path.join(BASE, "logs", "server.log");
  await onlyWindow(wanted);
  const env = await checkSettings(), last = read(CURRENT);
  let version = await getVersion(wanted);

  if (!(await backup())) say(`Couldn't save a backup this time. Details are in ${BUILD_LOG}`);
  if ((version !== last || !fs.existsSync(DB)) && !(await updateTables(DB))) {
    if (!isReady(last) || last === version) fail(`The database couldn't be updated. Details are in ${BUILD_LOG}`);
    say("The database couldn't be updated for the new version, so FinanceOS is staying on the last one.");
    version = last;
  }

  say("Starting FinanceOS...");
  const port = await choosePort(Number(process.env.FINANCEOS_PORT) || 3000), url = `http://localhost:${port}`;
  let options = { version, port, db: DB, env, log };
  if (!(await startServer(options))) {
    if (version === last || !isReady(last)) { say(tail(log)); fail(`FinanceOS didn't start properly. The lines above are the end of ${log}`); }
    say("The new version didn't start, so I'm going back to the last one that worked.");
    options = { ...options, version: last };
    if (!(await startServer(options))) { say(tail(log)); fail(`FinanceOS didn't start properly. The lines above are the end of ${log}`); }
  }
  fs.writeFileSync(CURRENT, options.version);
  for (const old of fs.readdirSync(VERSIONS)) if (old !== options.version) await remove(path.join(VERSIONS, old)).catch(() => {});
  Object.assign(open, { url, version: wanted, settings: hash(read(ENV)) });

  say();
  say(`FinanceOS is open at ${url}`);
  say("Keep this window open while you use it. Closing it stops FinanceOS.");
  openPage(url);
  await keepRunning(options);
}

async function demo() {
  const wanted = fingerprint(), db = path.join(BASE, "demo", "demo.db"), log = path.join(BASE, "logs", "demo.log");
  await onlyWindow(wanted);
  const settings = await checkSettings(), version = await getVersion(wanted);
  // No keys, so nothing real can get in.
  const env = { ...settings, AUTO_SYNC_HOURS: "0", PLAID_CLIENT_ID: "", PLAID_PRODUCTION_SECRET: "", PLAID_SANDBOX_SECRET: "", KRAKEN_API_KEY: "", KRAKEN_API_SECRET: "" };
  await remove(path.dirname(db));
  if (!(await slowly("Making up some data", async () => (await updateTables(db)) && tool("tsx/dist/cli.mjs", ["prisma/seed.ts"], { DATABASE_URL: fileUrl(db) })))) fail(`The demo couldn't be set up. Details are in ${BUILD_LOG}`);
  const port = await choosePort((Number(process.env.FINANCEOS_PORT) || 3000) + 1), url = `http://localhost:${port}`, options = { version, port, db, env, log };
  if (!(await startServer(options))) { say(tail(log)); fail(`The demo didn't start properly. The lines above are the end of ${log}`); }
  Object.assign(open, { url, version: wanted, settings: hash(read(ENV)) });
  say();
  say(`The demo is open at ${url}. Sign in with your usual password.`);
  say("Everything in it is made up, and your own data isn't touched. Close this window to stop it.");
  openPage(url);
  await keepRunning(options);
}

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 20 || (major === 20 && minor < 12)) fail(`FinanceOS needs Node.js 20.12 or newer, and this computer has ${process.versions.node}. Install the LTS version from https://nodejs.org, then try again.`);

const saveBackup = async () => ((await backup()) ? say(`Saved in ${BACKUPS}`) : fail(`The backup failed. Details are in ${BUILD_LOG}`));
const job = { start, rebuild: start, demo, backup: saveBackup }[command];
if (job) {
  for (const dir of [BUILD, VERSIONS, path.dirname(BUILD_LOG)]) fs.mkdirSync(dir, { recursive: true });
  await job();
} else say(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n\n")[0].replace(/^\/\/ ?/gm, ""));
