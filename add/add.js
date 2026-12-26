import { getSettings, rpc, toBase64, fromBase64, cleanSubdir, isConfigured } from "../lib/rpc.js";
import { parseTorrent, parseMagnet } from "../lib/bencode.js";
import { t, plural, bytes, localize, ready, lang } from "../lib/i18n.js";

await ready;
localize();

const $ = (id) => document.getElementById(id);
const say = (t, cls = "") => { $("status").textContent = t; $("status").className = cls; };
let settings, job, meta, metainfo = null;

function fact(label, value) {
  if (!value) return;
  const dt = document.createElement("dt");
  const dd = document.createElement("dd");
  dt.textContent = label;
  dd.textContent = value;
  $("facts").append(dt, dd);
}

// Downloads the .torrent the way the page would: with the site's cookies and the page as Referer.
// Extension requests normally go out without them (Edge treats them as third-party), which makes
// many trackers answer 403, so a temporary header rule adds them, for this exact origin only: after a
// redirect to a subdomain or to plain http the cookies must not go along.
async function addHeaderRule(url, referrer) {
  const { origin } = new URL(url);
  if (job.incognito) return () => {}; // this dialog only sees the normal profile's cookies
  let cookie = "";
  try {
    const list = await chrome.cookies.getAll({ url });
    cookie = list.map((c) => `${c.name}=${c.value}`).join("; ");
  } catch {}
  const requestHeaders = [];
  const referer = refererFor(origin, referrer);
  if (referer) requestHeaders.push({ header: "referer", operation: "set", value: referer });
  if (cookie) requestHeaders.push({ header: "cookie", operation: "set", value: cookie });
  if (!requestHeaders.length) return () => {};
  // The window id as rule id lets the background worker remove the rule if this window closes first.
  const { id } = await chrome.windows.getCurrent();
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [id],
    addRules: [{
      id,
      priority: 1,
      action: { type: "modifyHeaders", requestHeaders },
      condition: { urlFilter: `|${origin}/`, initiatorDomains: [chrome.runtime.id], resourceTypes: ["xmlhttprequest", "other"] },
    }],
  }).catch(() => {});
  return () => chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [id] }).catch(() => {});
}

// What a browser sends by default: the page address on the same origin, else only its origin, and
// nothing from https to http.
function refererFor(origin, referrer) {
  let r;
  try { r = new URL(referrer); } catch { return ""; }
  if (!/^https?:$/.test(r.protocol)) return "";
  if (r.origin === origin) return r.origin + r.pathname + r.search;
  return r.protocol === "https:" && origin.startsWith("http:") ? "" : r.origin + "/";
}

async function loadTorrentBytes(url, referrer) {
  const removeRule = await addHeaderRule(url, referrer);
  try {
    // fetch() rejects with the browser's own English text ("Failed to fetch"), so replace it.
    const unreachable = () => { throw new Error(t("errSiteUnreachable")); };
    const res = await fetch(url, {
      credentials: job.incognito ? "omit" : "include",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    }).catch(unreachable);
    if (!res.ok) throw new Error(t("errSiteRefused", res.status));
    const buf = new Uint8Array(await res.arrayBuffer().catch(unreachable));
    if (buf[0] !== 0x64) throw new Error(t("errSiteNotTorrent"));
    return buf;
  } finally {
    removeRule();
  }
}

// ---------- files Edge downloaded ----------
const isTorrent = (buf) => buf && buf.length > 0 && buf[0] === 0x64; // bencoded dict starts with "d"

async function fileAccess() {
  try { return await chrome.extension.isAllowedFileSchemeAccess(); } catch { return false; }
}

// Edge is waiting for the user (paused, or a "Keep / Delete" safety prompt) rather than downloading.
const TRANSIENT_DANGER = ["safe", "accepted", "asyncScanning", "asyncLocalPasswordScanning", "deepScannedSafe", "allowlistedByPolicy"];
const needsUser = (item) => item.paused || (item.danger && !TRANSIENT_DANGER.includes(item.danger));

let waitingText = ""; // the last "Edge is waiting for you" message
function showWaiting(text) {
  $("loading").textContent = waitingText = text;
  if (!$("form").hidden && !submitting) say(text);
}

// Once the torrent is known or added, nobody waits for Edge's download any more, and its erased entry
// must not be reported as an error.
let watcher = new AbortController();
function stopWatching() {
  watcher.abort();
  watcher = new AbortController();
}

// Listens for changes *and* polls: a .torrent is tiny and often finishes between a state check and
// adding a listener, so relying on onChanged alone sometimes waits forever.
// Rejects with an AbortError after stopWatching().
function waitForDownload(id, timeoutMs = 60000) {
  const { signal } = watcher;
  const started = Date.now();
  let stuckSince = 0;
  let warned = false;
  return new Promise((resolve, reject) => {
    let finished = false;
    const stop = (fn, v) => {
      if (finished) return;
      finished = true;
      clearInterval(poll);
      chrome.downloads.onChanged.removeListener(onChange);
      fn(v);
    };
    signal.addEventListener("abort", () => stop(reject, signal.reason));
    const check = async () => {
      if (finished) return;
      let item;
      try { [item] = await chrome.downloads.search({ id }); } catch (e) { return stop(reject, e); }
      if (finished) return;
      if (!item) return stop(reject, new Error(t("errDownloadGone")));
      if (item.state === "complete") return stop(resolve, item);
      if (item.state === "interrupted") return stop(reject, new Error(t("errEdgeFailed", item.error || t("interrupted"))));
      if (needsUser(item)) {
        stuckSince = stuckSince || Date.now();
        if (!warned && Date.now() - stuckSince > 1500) {
          // The hidden download bubble would hide Edge's question, so bring it back.
          warned = true;
          timeoutMs = Math.max(timeoutMs, Date.now() - started + 180000);
          console.info("Download needs the user:", item.danger, item.paused ? "paused" : "");
          chrome.runtime.sendMessage({ type: "show-download-ui", id }).catch(() => {});
          showWaiting(item.paused
            ? t("edgePaused")
            : t("edgeAsksKeep"));
        }
      } else stuckSince = 0;
      if (Date.now() - started > timeoutMs) stop(reject, new Error(t("errTooLong")));
    };
    const onChange = (d) => d.id === id && check();
    chrome.downloads.onChanged.addListener(onChange);
    const poll = setInterval(check, 500);
    check();
  });
}

function fileUrl(path) {
  const parts = path.split(/[\\/]/).map((p, i) => (i === 0 && /^[a-zA-Z]:$/.test(p) ? p : encodeURIComponent(p)));
  return (path.startsWith("/") ? "file://" : "file:///") + parts.join("/");
}

// fetch() refuses file: URLs, XHR doesn't (when "Allow access to file URLs" is on).
function readLocalFile(path) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("GET", fileUrl(path));
    x.responseType = "arraybuffer";
    x.onload = () => (x.response ? resolve(new Uint8Array(x.response)) : reject(new Error(t("errReadFile"))));
    x.onerror = () => reject(new Error(t("errReadFile")));
    x.send();
  });
}

async function discardDownload(id) {
  if (id == null) return;
  await chrome.downloads.removeFile(id).catch(() => {});
  await chrome.downloads.erase({ id }).catch(() => {});
}

// Lets the background worker delete Edge's copy when this window is closed with its ✕.
async function markRead() {
  if (job.downloadId == null) return;
  const { id } = await chrome.windows.getCurrent();
  await chrome.storage.session.set({ ["read-" + id]: job.downloadId });
}

async function readDownload(id) {
  $("loading").textContent = t("waitingDownload");
  const item = await waitForDownload(id);
  const buf = await readLocalFile(item.filename);
  if (!isTorrent(buf)) throw new Error(t("errFileNotTorrent"));
  return buf;
}

// Ask the content script in the original page to fetch it: same origin, the site's own session.
async function fetchInTab(job) {
  if (job.tabId == null) return null;
  try {
    const r = await chrome.tabs.sendMessage(job.tabId, { type: "fetch-torrent", url: job.url }, { frameId: job.frameId || 0 });
    return r && r.data ? fromBase64(r.data) : null;
  } catch {
    return null; // tab closed, or the page was open before the extension was loaded
  }
}

// Tries, in order: bytes the page already sent, the file Edge downloaded, a fetch from inside the
// page, and finally a fetch from the extension with the site's cookies and Referer added.
// Edge's copy stays until the torrent is added (or cancelled), in case adding it fails.
async function loadTorrent(job) {
  if (job.data) return fromBase64(job.data);
  let firstError = null;
  if (job.downloadId != null && (await fileAccess())) {
    try { return await readDownload(job.downloadId); } catch (e) { firstError = e; }
  }
  const fromPage = await fetchInTab(job);
  if (isTorrent(fromPage)) return fromPage;
  try {
    return await loadTorrentBytes(job.url, job.referrer);
  } catch (e) {
    throw firstError || e;
  }
}

// Fallback: point at the file Edge saved (or download it now) so the user can pick it.
async function offerDownloadedFile(id) {
  try {
    const item = await waitForDownload(id);
    $("savedAs").textContent = t("savedAs", item.filename);
    $("savedAs").hidden = false;
    $("openNormally").hidden = true;
    return true;
  } catch (e) {
    if (e.name !== "AbortError" && !submitting) say(e.message, "err");
    return false;
  }
}

// Goes out with the site's cookies but no Referer: Edge neither accepts one here nor applies header rules.
async function downloadInBrowser(url) {
  $("openNormally").disabled = true;
  try {
    // This dialog handles the file; tell the download catcher not to open another one for it.
    await chrome.runtime.sendMessage({ type: "bypass", url }).catch(() => {});
    job.downloadId = await chrome.downloads.download({ url, saveAs: false });
    say(t("downloading"));
    if (await fileAccess()) {
      showTorrent(await readDownload(job.downloadId));
      clearStatus();
    } else if (await offerDownloadedFile(job.downloadId)) {
      clearStatus();
    }
  } catch (e) {
    if (e.name !== "AbortError" && !submitting) say(e.message, "err");
  } finally {
    $("openNormally").disabled = false;
  }
}

function showTorrent(raw) {
  meta = parseTorrent(raw);
  metainfo = toBase64(raw);
  stopWatching();
  markRead().catch(() => {});
  $("facts").replaceChildren();
  $("files").replaceChildren();
  $("title").textContent = meta.name;
  fact(t("factSize"), plural("sizeInFiles", meta.files.length, bytes(meta.totalSize), meta.files.length));
  if (meta.trackers.length) {
    let host;
    try { host = new URL(meta.trackers[0]).host || meta.trackers[0]; } catch { host = meta.trackers[0]; }
    fact(t("factTracker"), meta.trackers.length > 1 ? t("moreTrackers", host, meta.trackers.length - 1) : host);
  }
  fact(t("factComment"), meta.comment);
  fact(t("factCreated"), [meta.creationDate && meta.creationDate.toLocaleString(lang), meta.createdBy].filter(Boolean).join(" · "));
  fact(t("factPrivate"), meta.private ? t("yes") : "");
  $("fallback").hidden = true;
  showFiles(meta.files);
  if (dirsLoaded) checkFree(); // the size is known now
}

function showFiles(files) {
  if (!files.length) { $("filesBox").hidden = true; return; }
  $("filesBox").hidden = false;
  const ul = $("files");
  files.forEach((f, i) => {
    const li = document.createElement("li");
    li.innerHTML = `<label><input type="checkbox" checked data-i="${i}"><span class="p"></span></label><span class="s"></span>`;
    li.querySelector(".p").textContent = f.path;
    li.querySelector(".p").title = f.path;
    li.querySelector(".s").textContent = bytes(f.length);
    ul.append(li);
  });
  ul.onchange = updateSelection;
  $("allFiles").onchange = (e) => {
    ul.querySelectorAll("input").forEach((c) => (c.checked = e.target.checked));
    updateSelection();
  };
  updateSelection();
}

// Size of the ticked files, or of the whole torrent when there is no file list (magnet links).
function selectedSize() {
  const boxes = [...$("files").querySelectorAll("input")];
  if (!boxes.length) return meta.totalSize || 0;
  return boxes.reduce((a, b) => a + (b.checked ? meta.files[b.dataset.i].length : 0), 0);
}

// Transmission 4.0 leaves empty files out of its file list, so there they don't count in the numbering.
function unwantedIndexes() {
  const skipEmpty = /^4\.0\./.test(serverVersion);
  const unwanted = [];
  let index = 0;
  for (const b of $("files").querySelectorAll("input")) {
    if (skipEmpty && !meta.files[b.dataset.i].length) continue;
    if (!b.checked) unwanted.push(index);
    index++;
  }
  return unwanted;
}

function updateSelection() {
  const boxes = [...$("files").querySelectorAll("input")];
  const on = boxes.filter((b) => b.checked);
  $("selSize").textContent = t("selection", on.length, boxes.length, bytes(selectedSize()));
  showFree();
  $("allFiles").checked = on.length === boxes.length;
  $("allFiles").indeterminate = on.length > 0 && on.length < boxes.length;
  updateAdd();
}

// The only place that enables or disables Add.
function updateAdd() {
  const boxes = [...$("files").querySelectorAll("input")];
  $("add").disabled = submitting || !dirsLoaded || (boxes.length > 0 && !boxes.some((b) => b.checked));
}

let baseDir = "";
let serverVersion = "";
let allowed = []; // allowed subfolders ("" = download-dir itself)
let dirsLoaded = false; // the server answered and at least one folder is allowed
let submitting = false;
let settingsChanged = false; // while submitting; applied if adding fails

function joinBase(sub) {
  return sub ? baseDir.replace(/\/+$/, "") + "/" + sub : baseDir;
}

function needSetup(text) {
  // Already shown: keep the button. Clicking it can focus the window, which reconnects and gets here
  // in the middle of that click; a replaced button would never receive it.
  if (!$("status").querySelector("button") || $("status").firstChild.data !== text) {
    say(text, "err");
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = t("openSettings");
    b.onclick = () => chrome.runtime.openOptionsPage();
    $("status").append(b);
  }
  connectFailed = true;
  updateAdd();
}

// Asks the server for its folders. Runs again when the settings change or the user comes back to the
// window, so the dialog recovers once the server is set up or reachable.
let connectRun = 0;
let connectFailed = false; // the status line shows a connection error
async function connect() {
  const run = ++connectRun;
  dirsLoaded = false;
  updateAdd();
  settings = await getSettings();
  if (run !== connectRun) return;
  if (!isConfigured(settings)) return needSetup(t("setupFirst"));
  try {
    const session = await rpc("session-get", { fields: ["download-dir", "version"] }, settings);
    const { recentSubdirs } = await chrome.storage.local.get({ recentSubdirs: [] });
    if (run !== connectRun) return;
    loadDirs(session, recentSubdirs);
  } catch (e) {
    if (run !== connectRun) return;
    if (["config", "auth", "network", "http"].includes(e.kind)) return needSetup(e.message);
    say(e.message, "err");
    connectFailed = true;
  }
}

// Ends a "Downloading…" message; without a server, its error message has to come back.
function clearStatus() {
  say("");
  if (!dirsLoaded) connect();
}

function loadDirs(session, recentSubdirs) {
  const chosen = $("dir").options.length ? $("dir").value : undefined; // keep the choice on a reload
  baseDir = session["download-dir"] || "";
  serverVersion = session.version || "";
  if (!baseDir) throw new Error(t("errNoDownloadDir"));
  allowed = [];
  for (const d of settings.allowedDirs) {
    try {
      const c = cleanSubdir(d); // "" is download-dir itself
      if (!allowed.includes(c)) allowed.push(c);
    } catch {}
  }
  if (!allowed.length) return needSetup(t("noDirsAllowed"));
  $("dir").replaceChildren(
    ...allowed.map((d) => Object.assign(document.createElement("option"), { value: d, textContent: "/" + d, title: joinBase(d) }))
  );
  let preferred;
  if (typeof settings.defaultDir === "string") {
    try { preferred = cleanSubdir(settings.defaultDir); } catch {}
  }
  if (!allowed.includes(preferred)) preferred = recentSubdirs.find((d) => allowed.includes(d));
  if (allowed.includes(chosen)) preferred = chosen;
  if (preferred !== undefined) $("dir").value = preferred;
  dirsLoaded = true;
  if (connectFailed) say("");
  connectFailed = false;
  updateAdd();
  checkFree();
}

let freeBytes = null; // free space in the chosen folder, null = unknown
function showFree() {
  $("free").textContent = freeBytes == null ? ""
    : t(freeBytes < selectedSize() ? "freeSpaceLow" : "freeSpace", bytes(freeBytes));
}

let freeRun = 0;
async function checkFree() {
  const run = ++freeRun; // only the latest folder's answer counts
  const sub = $("dir").value;
  // A subfolder that doesn't exist yet has no free-space answer, so fall back to download-dir.
  for (const path of sub ? [joinBase(sub), baseDir] : [baseDir]) {
    try {
      const r = await rpc("free-space", { path }, settings);
      if (run !== freeRun) return;
      freeBytes = r["size-bytes"];
      return showFree();
    } catch {}
  }
  if (run !== freeRun) return;
  freeBytes = null;
  showFree();
}

async function submit(ev) {
  ev.preventDefault();
  if (submitting || !dirsLoaded) return;
  const sub = $("dir").value;
  if (!allowed.includes(sub)) return say(t("dirNotAllowed"), "err");
  const args = { "download-dir": joinBase(sub), paused: !$("start").checked };
  if (metainfo) args.metainfo = metainfo;
  else args.filename = job.url;
  const unwanted = unwantedIndexes();
  if (unwanted.length) args["files-unwanted"] = unwanted;

  submitting = true;
  updateAdd();
  say(t("adding"));
  try {
    const r = await rpc("torrent-add", args, settings);
    // The Start choice is for this torrent only; its default is a synced setting (options page).
    const { recentSubdirs } = await chrome.storage.local.get({ recentSubdirs: [] });
    await chrome.storage.local.set({
      recentSubdirs: [sub, ...recentSubdirs.filter((d) => d !== sub)].slice(0, 8),
    });
    chrome.runtime.sendMessage("refresh-badge").catch(() => {});
    stopWatching();
    discardDownload(job.downloadId); // the .torrent Edge saved is no longer needed
    if (r["torrent-duplicate"]) say(t("alreadyAdded"), "ok");
    else say(t("added"), "ok");
    setTimeout(() => window.close(), 1200);
  } catch (e) {
    say(e.message, "err");
    submitting = false;
    updateAdd();
    if (settingsChanged) {
      settingsChanged = false;
      connect();
    }
  }
}

(async () => {
  settings = await getSettings();
  $("start").checked = settings.startAdded;
  const key = new URLSearchParams(location.search).get("key");
  job = (await chrome.storage.session.get(key))[key];
  chrome.storage.session.remove(key).catch(() => {});
  if (!job) {
    $("loading").textContent = t("nothingToAdd");
    return;
  }
  // Edge's copy of the .torrent is only kept for this dialog (it used to be cancelled outright).
  $("cancel").onclick = async () => { await discardDownload(job.downloadId); window.close(); };
  $("form").addEventListener("submit", submit);
  $("dir").addEventListener("change", checkFree);

  try {
    if (job.url.startsWith("magnet:")) {
      meta = { ...parseMagnet(job.url), files: [] };
      $("title").textContent = meta.name || t("magnetLink");
      fact(t("factType"), t("magnetType"));
      fact(t("factSize"), meta.totalSize ? bytes(meta.totalSize) : "");
      fact(t("factInfoHash"), meta.hash);
      fact(t("factTrackers"), meta.trackers.length ? String(meta.trackers.length) : "");
    } else {
      showTorrent(await loadTorrent(job));
    }
  } catch (e) {
    // The site still refused: let the user pick the file Edge downloaded (or download it now).
    meta = { files: [], totalSize: 0 };
    const last = new URL(job.url).pathname.split("/").pop();
    try { $("title").textContent = decodeURIComponent(last) || t("torrentFallbackName"); } catch { $("title").textContent = last || t("torrentFallbackName"); }
    $("fallbackMsg").textContent = e.message + ".";
    $("fallback").hidden = false;
    $("openNormally").hidden = job.incognito; // it would download with the normal profile
    $("openNormally").onclick = () => downloadInBrowser(job.url);
    if (!(await fileAccess())) {
      $("fileAccessHint").hidden = false;
      $("openExtSettings").onclick = () => chrome.tabs.create({ url: `edge://extensions/?id=${chrome.runtime.id}` });
    }
    if (job.downloadId != null) offerDownloadedFile(job.downloadId).then((saved) => {
      // The user has answered Edge: end the message that asked for it.
      if (saved && !submitting && waitingText && $("status").textContent === waitingText) clearStatus();
    });
    $("pickFile").onchange = async (ev) => {
      const f = ev.target.files[0];
      if (!f) return;
      try {
        showTorrent(new Uint8Array(await f.arrayBuffer()));
        clearStatus();
      } catch (err) {
        say(err.message, "err");
      }
    };
    say("");
  }
  $("loading").hidden = true;
  $("details").hidden = false;
  $("form").hidden = false;
  const CONNECTION = ["url", "defaultProtocol", "defaultPort", "rpcPath", "username", "password", "allowedDirs", "defaultDir"];
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== "sync" || !CONNECTION.some((k) => k in c)) return;
    if (submitting) settingsChanged = true;
    else connect();
  });
  window.addEventListener("focus", () => { if (!dirsLoaded && !submitting) connect(); });
  await connect();
  if (dirsLoaded) $("dir").focus();
})();
