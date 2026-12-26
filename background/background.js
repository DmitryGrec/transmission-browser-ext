// Toolbar badge, context menu, download catching and opening the add dialog.
import { getSettings, getTorrents } from "../lib/rpc.js";
import { t, ready, loadLanguage } from "../lib/i18n.js";

const ALARM = "badge-refresh";

async function updateBadge() {
  await ready;
  const s = await getSettings();
  if (!s.url) {
    await chrome.action.setBadgeBackgroundColor({ color: "#777" });
    await chrome.action.setBadgeText({ text: "?" });
    await chrome.action.setTitle({ title: t("badgeNotSetUp") });
    return;
  }
  if (!s.badge) {
    await chrome.action.setBadgeText({ text: "" });
    await chrome.action.setTitle({ title: t("actionTitle") });
    return;
  }
  try {
    const torrents = await getTorrents(s);
    const downloading = torrents.filter((t) => t.status === 4).length;
    const errors = torrents.some((t) => t.error);
    await chrome.action.setBadgeBackgroundColor({ color: errors ? "#c62828" : "#2e7d32" });
    await chrome.action.setBadgeText({ text: downloading ? String(downloading) : errors ? "!" : "" });
    await chrome.action.setTitle({ title: t("badgeSummary", downloading, torrents.length) });
  } catch (e) {
    await chrome.action.setBadgeBackgroundColor({ color: "#777" });
    await chrome.action.setBadgeText({ text: "!" });
    await chrome.action.setTitle({ title: t("badgeError", e.message) });
  }
}

// ---------- add dialog ----------
// tabId/frameId: the page the link came from, so the dialog can fetch the file from inside that page
// (with the site's own session). downloadId: a download Edge already started for this torrent.
// The click was already cancelled on the page, so this must end in a dialog whenever possible.
async function openAddDialog({ url, data, referrer, tabId, frameId, downloadId, incognito }) {
  const key = "add-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
  const job = {
    url,
    data: data || null,
    referrer: referrer || "",
    tabId: tabId ?? null,
    frameId: frameId ?? 0,
    downloadId: downloadId ?? null,
    incognito: !!incognito,
  };
  try {
    await chrome.storage.session.set({ [key]: job });
  } catch {
    // Session storage is small (10 MB, 1 MB before Chromium 112): let the dialog fetch the file itself.
    await chrome.storage.session.set({ [key]: { ...job, data: null } });
  }
  let left, top;
  try {
    const w = await chrome.windows.getLastFocused();
    left = Math.round(w.left + (w.width - 600) / 2);
    top = Math.round(w.top + 80);
  } catch {}
  const options = {
    url: chrome.runtime.getURL(`add/add.html?key=${key}`),
    type: "popup",
    width: 600,
    height: url.startsWith("magnet:") ? 400 : 640,
    focused: true,
  };
  // Edge refuses a position that leaves most of the window off-screen; then let it choose one.
  const win = await chrome.windows.create({ ...options, left, top }).catch(() => chrome.windows.create(options));
  if (downloadId != null && win) await chrome.storage.session.set({ ["win-" + win.id]: downloadId }).catch(() => {});
}

// Dialog closed, maybe with its window's ✕: drop the header rule it may have left behind (add.js uses
// the window id as rule id) and bring Edge's download UI back for its download. Once the dialog has read
// the torrent ("read-" key), Edge's copy goes too, as with Cancel; an unread one stays for the user.
chrome.windows.onRemoved.addListener(async (winId) => {
  chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [winId] }).catch(() => {});
  const win = "win-" + winId;
  const read = "read-" + winId;
  const ids = await chrome.storage.session.get([win, read]).catch(() => ({}));
  await chrome.storage.session.remove([win, read]).catch(() => {});
  if (ids[read] != null) {
    // Both fail harmlessly when the dialog has already deleted it.
    await chrome.downloads.removeFile(ids[read]).catch(() => {});
    await chrome.downloads.erase({ id: ids[read] }).catch(() => {});
  }
  if (ids[win] != null) restoreDownloadUi(ids[win]);
});

async function setupMenu() {
  await ready;
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "add-link",
      title: t("menuAdd"),
      contexts: ["link"],
      // Only links to .torrent files (optionally with a query string). Links such as dl.php?t=… are
      // still handled on a normal click, by catching the download Edge starts.
      targetUrlPatterns: ["*://*/*.torrent", "*://*/*.torrent?*", "*://*/*.TORRENT", "*://*/*.TORRENT?*"],
    });
  });
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "add-link" && info.linkUrl) {
    openAddDialog({ url: info.linkUrl, referrer: info.pageUrl, tabId: tab && tab.id, frameId: info.frameId, incognito: tab && tab.incognito });
  }
});

// Downloads don't say which tab started them; find the tab showing the referring page. Only in the same
// profile: an InPrivate download must not be fetched again with the normal profile's cookies.
async function tabForReferrer(referrer, incognito) {
  const sameProfile = (t) => t.incognito === !!incognito;
  try {
    if (referrer) {
      const exact = (await chrome.tabs.query({})).find((t) => t.url === referrer && sameProfile(t));
      if (exact) return exact.id;
    }
    const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (active && sameProfile(active) && referrer && active.url && new URL(active.url).origin === new URL(referrer).origin) return active.id;
  } catch {}
  return null;
}

// Catch .torrent files the browser is about to download (covers links like download.php?id=123).
const looksLikeTorrent = (item) =>
  item.mime === "application/x-bittorrent" || /\.torrent$/i.test(item.filename || "") || /\.torrent(\?|$)/i.test(item.finalUrl || item.url || "");

const bypass = new Map(); // url -> expiry time, for Ctrl+clicked links
const bypassed = (u) => [...bypass].some(([url, until]) => url === u && until > Date.now());

// While the add dialog handles a caught download, Edge's own download bubble is hidden so the user
// only sees the dialog. It comes back once those downloads are erased (the dialog does that), or
// after a safety alarm, since a hidden download UI would otherwise affect every download.
const UI_ALARM = "restore-download-ui";
async function hiddenDownloads() {
  try { return (await chrome.storage.session.get({ hiddenDownloads: [] })).hiddenDownloads; } catch { return []; }
}
// Two downloads can start together: run read-modify-write updates of session storage one at a time.
let queue = Promise.resolve();
const locked = (fn) => (queue = queue.then(fn, fn));

const hideDownloadUi = (id) => locked(async () => {
  try { await chrome.downloads.setUiOptions({ enabled: false }); } catch { return; }
  const ids = await hiddenDownloads();
  await chrome.storage.session.set({ hiddenDownloads: [...ids, id] }).catch(() => {});
  chrome.alarms.create(UI_ALARM, { delayInMinutes: 3 });
});
// force: show the UI even while other downloads are still being handled.
const restoreDownloadUi = (id, force = false) => locked(async () => {
  let ids = [];
  if (id != null) {
    ids = (await hiddenDownloads()).filter((x) => x !== id);
    await chrome.storage.session.set({ hiddenDownloads: ids }).catch(() => {});
  } else {
    await chrome.storage.session.remove("hiddenDownloads").catch(() => {});
  }
  if (ids.length && !force) return;
  if (!ids.length) chrome.alarms.clear(UI_ALARM);
  try { await chrome.downloads.setUiOptions({ enabled: true }); } catch {}
});
chrome.downloads.onErased.addListener(async (id) => {
  if ((await hiddenDownloads()).includes(id)) restoreDownloadUi(id);
});

// onCreated also fires for old entries Edge loads from its download history (at browser start, or
// when the downloads manager initializes later): only a download that is running and started just
// now is a new one.
const FRESH_MS = 60_000;
const isRecent = (item) => !(Date.now() - Date.parse(item.startTime) > FRESH_MS);

// True the first time it is asked about a download, so each one opens a single dialog.
const claimDownload = (id) => locked(async () => {
  const { caughtDownloads } = await chrome.storage.session.get({ caughtDownloads: [] });
  if (caughtDownloads.includes(id)) return false;
  await chrome.storage.session.set({ caughtDownloads: [...caughtDownloads, id].slice(-50) });
  return true;
});

chrome.downloads.onCreated.addListener((item) => {
  if (item.state === "in_progress") catchDownload(item);
});
// The file name often comes later: links like download.php?id=123 may be sent as a generic
// application/octet-stream and only the Content-Disposition name says .torrent.
chrome.downloads.onChanged.addListener(async (delta) => {
  if (!/\.torrent$/i.test((delta.filename && delta.filename.current) || "")) return;
  const [item] = await chrome.downloads.search({ id: delta.id });
  if (item && item.state !== "interrupted") catchDownload(item);
});

async function catchDownload(item) {
  if (bypassed(item.url) || bypassed(item.finalUrl)) {
    // Remember it by id: the worker may be suspended, losing `bypass`, before the file name arrives.
    await claimDownload(item.id);
    return;
  }
  if (!looksLikeTorrent(item) || item.byExtensionId === chrome.runtime.id) return;
  if (!isRecent(item)) return;
  if (!/^https?:/i.test(item.finalUrl || item.url)) return;
  if (!(await getSettings()).interceptDownloads) return;
  if (!(await claimDownload(item.id))) return;
  await hideDownloadUi(item.id);
  // Let Edge finish this download: its request carried the site's full session (cookies, Referer,
  // POST form data, ...), which a second request from the extension often can't reproduce. The add
  // dialog reads the finished file and then deletes it.
  const url = item.finalUrl || item.url;
  try {
    await openAddDialog({
      url,
      referrer: item.referrer,
      downloadId: item.id,
      tabId: await tabForReferrer(item.referrer, item.incognito),
      incognito: item.incognito,
    });
  } catch {
    restoreDownloadUi(item.id); // no dialog: leave the download to Edge
  }
}

// ---------- lifecycle ----------
// Settings hold the server password: keep them out of reach of content scripts, which share a process
// with web pages. Not available for these areas in every version, hence the guards.
for (const area of ["sync", "local"]) {
  try { chrome.storage[area].setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })?.catch(() => {}); } catch {}
}

async function clearHeaderRules() {
  const rules = await chrome.declarativeNetRequest.getSessionRules();
  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: rules.map((r) => r.id) });
}

function init() {
  clearHeaderRules().catch(() => {}); // rules hold site cookies; none may outlive its dialog
  restoreDownloadUi(); // never leave Edge's download UI hidden across restarts
  chrome.alarms.create(ALARM, { periodInMinutes: 1 });
  setupMenu();
  updateBadge();
}
chrome.runtime.onInstalled.addListener(async (details) => {
  init();
  // First start: ask for the server and allowed folders.
  if (details.reason === "install" || !(await getSettings()).url) chrome.runtime.openOptionsPage();
});
chrome.runtime.onStartup.addListener(init);
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === ALARM) updateBadge();
  else if (a.name === UI_ALARM) restoreDownloadUi();
});
chrome.storage.onChanged.addListener(async (c, area) => {
  if (area !== "sync") return;
  if (c.language) {
    await loadLanguage();
    setupMenu();
  }
  updateBadge();
});
// Messages also come from content scripts, which run on any page: check what they send.
const linkUrl = (u) => typeof u === "string" && u.length < 65536 && /^(magnet:|https?:\/\/)/i.test(u);
const MAX_TORRENT_B64 = 9 * 1024 * 1024; // must fit in chrome.storage.session
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return;
  if (msg === "refresh-badge") updateBadge();
  else if (!msg || typeof msg !== "object") return;
  else if (msg.type === "show-download-ui") restoreDownloadUi(msg.id, true);
  else if (msg.type === "intercept-clicks") {
    getSettings().then((s) => sendResponse(s.interceptClicks), () => sendResponse(true));
    return true; // answered asynchronously
  }
  else if (msg.type === "bypass" && linkUrl(msg.url)) {
    const now = Date.now();
    for (const [u, until] of bypass) if (until <= now) bypass.delete(u);
    bypass.set(msg.url, now + 60000);
  } else if (msg.type === "add-torrent" && linkUrl(msg.url)) {
    if (msg.data != null && (typeof msg.data !== "string" || msg.data.length > MAX_TORRENT_B64)) msg.data = null;
    openAddDialog({
      url: msg.url,
      data: msg.data,
      referrer: sender.url, // not from the message: the page's process could make one up
      tabId: sender.tab && sender.tab.id,
      frameId: sender.frameId,
      incognito: sender.tab && sender.tab.incognito,
    });
  }
});
