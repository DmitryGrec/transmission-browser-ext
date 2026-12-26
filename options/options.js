import { DEFAULTS, getSettings, settingsStore, rpc, webUrl, baseUrl, originPattern, normalizeServer, cleanSubdir } from "../lib/rpc.js";
import { t, localize, ready, LANGUAGES } from "../lib/i18n.js";

await ready;
localize();

const $ = (id) => document.getElementById(id);

// Language picker: "Automatic" (the default) plus each language in its own name.
{
  const sel = $("language");
  sel.replaceChildren(
    new Option(t("langAuto"), "auto"),
    ...Object.entries(LANGUAGES).map(([k, name]) => new Option(name, k)),
  );
}
// A new language takes effect by reloading the page (the background worker reloads its own copy).
chrome.storage.onChanged.addListener((c, area) => {
  if (area !== "sync") return;
  if (c.language) return reloadPage();
  takeOver();
});

// Settings changed, maybe on another page or PC: show them, or the next edit or test here would work with
// old ones. What the user is editing right now stays.
let outdated = false; // a change came while this page was loading or saving
async function takeOver() {
  outdated = true;
  if (saving || !savedAddr) return;
  const s = await getSettings();
  if (saving) return;
  outdated = false;
  let reconnect = false;
  for (const k of SIMPLE) {
    if (k in pending || k === "language" || fieldValue(k) === s[k]) continue;
    if ($(k).type === "checkbox") $(k).checked = !!s[k];
    else $(k).value = s[k];
    if (["username", "password", "rpcPath"].includes(k)) reconnect = true;
  }
  const edited = formAddr() !== savedAddr;
  if (addrKey(s) !== savedAddr) {
    savedAddr = addrKey(s);
    if (!edited) {
      showAddress(s);
      reconnect = true;
    }
  }
  updateResolved();
  if (JSON.stringify([dirs, defaultDir]) !== JSON.stringify([s.allowedDirs || [], s.defaultDir ?? null])) showFolders(s);
  if (!reconnect || edited) return;
  $("welcome").hidden = !!s.url;
  if (s.url) connect(false);
  else $("foldersBox").disabled = true;
}

async function loadFolders() {
  const s = await getSettings();
  if (!saving) showFolders(s); // else edited here meanwhile
}
function showFolders(s) {
  dirs = [...(s.allowedDirs || [])];
  defaultDir = s.defaultDir ?? null;
  renderDirs();
}

// The address row is only saved by a successful test, so carry an untested one over the reload. An
// unedited row is left out: the stored address may be newer (synced from another PC).
const ADDRESS = ["server", "defaultProtocol", "defaultPort"];
async function reloadPage() {
  await flushPending();
  if (savedAddr && formAddr() !== savedAddr) {
    sessionStorage.setItem("address", JSON.stringify(ADDRESS.map((id) => $(id).value)));
  }
  location.reload();
}
function restoreAddress() {
  const kept = sessionStorage.getItem("address");
  sessionStorage.removeItem("address");
  if (!kept) return;
  JSON.parse(kept).forEach((v, i) => ($(ADDRESS[i]).value = v));
  updateResolved();
}

// Autosaved fields. The address row (defaultProtocol, server, defaultPort) is saved by Test connection.
const SIMPLE = ["username", "password", "rpcPath", "webPath",
  "badge", "interceptClicks", "interceptDownloads", "startAdded", "language"];

let dirs = [];          // allowed subfolders
let downloadDir = "";   // reported by the server
let savedAddr = "";     // address row currently in storage, see addrKey(); "" until the form is filled
let defaultDir = null; // preselected folder ("" = download-dir), null = last used

function say(el, text, cls = "") {
  $(el).textContent = text;
  $(el).className = cls + ($(el).classList.contains("small") ? " small" : "");
}

// ---------- reading / writing the form ----------
function fill(s) {
  for (const k of SIMPLE) {
    const el = $(k);
    if (el.type === "checkbox") el.checked = !!s[k];
    else el.value = s[k];
  }
  showAddress(s);
  savedAddr = addrKey(s);
  showFolders(s);
  updateResolved();
}
function showAddress(s) {
  $("server").value = s.url || "";
  $("defaultProtocol").value = s.defaultProtocol;
  $("defaultPort").value = s.defaultPort;
}

const addrKey = (s) => JSON.stringify([s.url || "", s.defaultProtocol, s.defaultPort]);
const formAddr = () => addrKey({ url: $("server").value.trim(), defaultProtocol: $("defaultProtocol").value, defaultPort: Number($("defaultPort").value) });

// Throws if the address is not usable. url stays as typed; baseUrl() resolves it.
function readConnection() {
  const proto = $("defaultProtocol").value;
  const port = Number($("defaultPort").value) || DEFAULTS.defaultPort;
  const url = $("server").value.trim();
  normalizeServer(url, proto, port);
  return {
    url,
    defaultProtocol: proto,
    defaultPort: port,
    username: $("username").value.trim(),
    password: $("password").value,
    rpcPath: fixPath($("rpcPath").value, DEFAULTS.rpcPath),
    webPath: fixPath($("webPath").value, DEFAULTS.webPath),
  };
}

function updateResolved() {
  try {
    const c = readConnection();
    $("resolved").textContent = t("connectsTo", baseUrl(c) + c.rpcPath);
    $("webLink").href = webUrl(c);
    const { protocol, hostname } = new URL(baseUrl(c));
    $("httpWarning").hidden = !(c.password && protocol === "http:" && !/^(localhost|127\..*|\[::1\])$/.test(hostname));
  } catch (e) {
    $("resolved").textContent = $("server").value.trim() ? e.message : "";
  }
}

// ---------- connection ----------
// Edge only lets a click ask for the permission, not the check that runs when the page opens.
async function ensurePermission(s, mayAsk) {
  const origins = [originPattern(s)];
  if (await chrome.permissions.contains({ origins })) return true;
  return mayAsk && chrome.permissions.request({ origins });
}

let connectRun = 0;
async function connect(byUser = true) {
  const run = ++connectRun; // a late answer for an earlier address must not replace a newer one
  let c;
  try { c = readConnection(); } catch (e) { say("connStatus", e.message, "err"); return false; }
  const permitted = await ensurePermission(c, byUser).catch(() => false);
  if (run !== connectRun) return false;
  if (!permitted) { say("connStatus", t("permissionDenied"), "err"); return false; }
  await chrome.storage.session.remove("sid").catch(() => {});
  if (run !== connectRun) return false;
  say("connStatus", t("connecting"));
  try {
    const [session, torrents] = await Promise.all([
      rpc("session-get", { fields: ["version", "download-dir"] }, { ...DEFAULTS, ...c }),
      rpc("torrent-get", { fields: ["downloadDir"] }, { ...DEFAULTS, ...c }).then((r) => r.torrents || []).catch(() => []),
    ]);
    if (run !== connectRun) return false;
    downloadDir = serverPath(session["download-dir"]);
    say("connStatus", t("connectedTo", session.version || "").trim(), "ok");
    // The address row is the only part that waits for a successful test before it is saved.
    if (addrKey(c) !== savedAddr) {
      if (await save({ url: c.url, defaultProtocol: c.defaultProtocol, defaultPort: c.defaultPort })) {
        savedAddr = addrKey(c);
        $("welcome").hidden = true;
      }
      if (run !== connectRun) return false;
    }
    $("foldersBox").disabled = false;
    $("rootLabel").textContent = downloadDir ? `: ${downloadDir}` : "";
    $("prefix").textContent = (downloadDir || "download-dir") + "/";
    showSuggestions(torrents.map((t) => t.downloadDir));
    renderDirs();
    return true;
  } catch (e) {
    if (run !== connectRun) return false;
    say("connStatus", e.message, "err");
    return false;
  }
}

// ---------- allowed folders ----------
// Without a trailing slash. Windows servers may report backslashes; elsewhere those belong to the name.
function serverPath(p) {
  p = p || "";
  if (/^([a-z]:|\\\\)/i.test(p)) p = p.replace(/\\/g, "/");
  return p.replace(/\/+$/, "");
}

function renderDirs() {
  if (!dirs.includes(defaultDir)) defaultDir = null;
  const ul = $("dirList");
  // The rows are rebuilt: note which button has the keyboard focus, to give it back afterwards.
  const focused = ul.contains(document.activeElement) ? document.activeElement : null;
  const row = focused && focused.closest("li");
  const rowIndex = [...ul.children].indexOf(row);
  ul.replaceChildren();
  if (!dirs.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = t("noFoldersYet");
    ul.append(li);
  }
  for (const d of dirs) {
    const li = document.createElement("li");
    li.dataset.dir = d;
    const span = document.createElement("span");
    const i = document.createElement("i");
    const base = downloadDir || "download-dir";
    i.textContent = d ? base + "/" : base;
    span.append(i, d);
    span.title = d ? base + "/" + d : base;
    const rm = document.createElement("button");
    rm.type = "button";
    rm.className = "rm";
    rm.textContent = "✕";
    rm.title = t("remove");
    rm.setAttribute("aria-label", `${t("remove")}: ${span.title}`);
    rm.onclick = () => { dirs = dirs.filter((x) => x !== d); dirsChanged(); };
    li.append(span, defaultButton(document.createElement("button"), d), rm);
    ul.append(li);
  }
  if (!row) return;
  const same = [...ul.children].find((li) => li.dataset.dir === row.dataset.dir);
  const next = same || ul.children[Math.min(rowIndex, ul.children.length - 1)];
  (next.querySelector(same && focused.classList.contains("def") ? ".def" : ".rm") || $("newDir")).focus();
}

// "Default" toggle shown right of a folder; d is "" for download-dir itself.
// Clicking the current default clears it, so the add dialog falls back to the last used folder.
function defaultButton(b, d) {
  const on = defaultDir === d;
  b.type = "button";
  b.className = on ? "def on" : "def";
  b.textContent = t(on ? "defaultOn" : "setDefault");
  b.title = t(on ? "defaultOnTitle" : "setDefaultTitle");
  b.setAttribute("aria-pressed", String(on));
  b.onclick = () => { defaultDir = on ? null : d; dirsChanged(); };
  return b;
}


function addDir(value) {
  try {
    const d = cleanSubdir(value);
    if (!dirs.includes(d)) dirs.push(d);
    dirs.sort((a, b) => a.localeCompare(b));
    $("newDir").value = "";
    say("dirError", "", "err");
    dirsChanged();
  } catch (e) {
    say("dirError", e.message, "err");
  }
}

function showSuggestions(paths) {
  const subs = new Set();
  for (const p of paths) {
    const d = serverPath(p);
    if (downloadDir && d.startsWith(downloadDir + "/")) subs.add(d.slice(downloadDir.length + 1));
  }
  const box = $("suggest");
  box.replaceChildren(...[...subs].sort().map((d) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "+ " + d;
    b.onclick = () => addDir(d);
    return b;
  }));
  $("suggestBox").hidden = !subs.size;
}

// ---------- saving (everything but the server address saves as soon as it changes) ----------
let statusTimer;
let saving = 0; // writes under way
async function save(values) {
  clearTimeout(statusTimer);
  saving++;
  try {
    await settingsStore.set(values);
  } catch (e) {
    say("status", t("errSave", e.message), "err");
    return false;
  } finally {
    saving--;
    if (outdated) takeOver();
  }
  say("status", t("saved"), "ok");
  statusTimer = setTimeout(() => say("status", t("autosaveNote"), "muted"), 1500);
  return true;
}

async function dirsChanged() {
  renderDirs(); // also drops a default that is no longer in the list
  say("dirError", dirs.length ? "" : t("noFoldersAllowed"), "err");
  if (!(await save({ allowedDirs: dirs, defaultDir }))) loadFolders(); // show what is really stored
}

const fixPath = (p, d) => { p = (p || "").trim() || d; return p.startsWith("/") ? p : "/" + p; };

// Value to store for a SIMPLE field.
function fieldValue(k) {
  const el = $(k);
  if (el.type === "checkbox") return el.checked;
  if (k === "rpcPath" || k === "webPath") return fixPath(el.value, DEFAULTS[k]);
  if (k === "username") return el.value.trim();
  return el.value;
}

const pending = {}; // field → timer of a save that has not run yet
function saveField(k) {
  clearTimeout(pending[k]);
  delete pending[k];
  return save({ [k]: fieldValue(k) });
}
const flushPending = () => Promise.all(Object.keys(pending).map(saveField));
window.addEventListener("pagehide", flushPending);
document.addEventListener("visibilitychange", () => { if (document.hidden) flushPending(); });
for (const k of SIMPLE) {
  const el = $(k);
  el.addEventListener("change", () => saveField(k));
  if (el.type !== "checkbox" && el.tagName !== "SELECT") el.addEventListener("input", () => {
    clearTimeout(pending[k]);
    pending[k] = setTimeout(() => saveField(k), 500);
  });
}

// ---------- wiring ----------
$("connect").onclick = () => connect();
$("form").addEventListener("submit", (e) => e.preventDefault());
$("addDir").onclick = () => addDir($("newDir").value);
$("newDir").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addDir($("newDir").value); } });
for (const id of ["server", "defaultProtocol", "defaultPort", "rpcPath", "webPath", "password"]) $(id).addEventListener("input", updateResolved);
$("server").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); connect(); } });

getSettings().then((s) => {
  fill(s);
  restoreAddress();
  if (outdated) takeOver();
  if (s.url && formAddr() !== savedAddr) {
    $("foldersBox").disabled = true; // an untested address waits for Test connection
  } else if (!s.url) {
    $("welcome").hidden = false;
    $("server").focus();
  } else {
    connect(false);
  }
});
