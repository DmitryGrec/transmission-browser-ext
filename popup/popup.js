import { getSettings, getTorrents, rpc, webUrl, STATUS } from "../lib/rpc.js";
import { t as tr, bytes, num, lang, localize, ready } from "../lib/i18n.js";

await ready;
localize();

const $ = (s) => document.querySelector(s);
const list = $("#list");
const tpl = $("#rowTpl");
const msg = $("#message");
let settings;
let filter = "all";
let torrents = [];
let loaded = false; // `torrents` is the server's answer, not a placeholder while connecting or failing
const confirming = new Set(); // hashes of torrents with an open delete prompt

// ---------- formatting ----------
const speed = (n) => tr("perSecond", n > 0 ? bytes(n) : "0 " + tr("byteUnits").split(" ")[1]);
function eta(s) {
  if (s < 0) return "";
  if (s < 60) return tr("etaS", s);
  if (s < 3600) return tr("etaM", Math.floor(s / 60));
  if (s < 86400) return tr("etaHM", Math.floor(s / 3600), Math.floor((s % 3600) / 60));
  return tr("etaDH", Math.floor(s / 86400), Math.floor((s % 86400) / 3600));
}

// ---------- filters ----------
const isActive = (t) => t.rateDownload > 0 || t.rateUpload > 0 || t.status === 2;
const FILTERS = {
  all: () => true,
  active: isActive,
  downloading: (t) => t.status === 3 || t.status === 4,
  seeding: (t) => t.status === 5 || t.status === 6,
  paused: (t) => t.status === 0,
};

const pctFormats = [0, 1].map((d) => new Intl.NumberFormat(lang, { style: "percent", minimumFractionDigits: d, maximumFractionDigits: d }));
const percent = (f, digits) => pctFormats[digits].format(f);

function describe(t) {
  if (t.error) return tr("torrentError", t.errorString);
  const pct = percent(t.percentDone, 1);
  const done = tr("pctOf", pct, bytes(t.sizeWhenDone));
  switch (t.status) {
    case 4: {
      const e = eta(t.eta);
      return [done, tr("peersOf", t.peersSendingToUs, t.peersConnected), e && tr("timeLeft", e)].filter(Boolean).join(" · ");
    }
    case 6:
      return tr("seedingInfo", t.uploadRatio < 0 ? "–" : num(t.uploadRatio, 2), t.peersGettingFromUs);
    case 2:
      return tr("verifyingPct", percent(t.recheckProgress, 0));
    case 0:
      return tr("pausedInfo", done);
    default:
      return `${STATUS[t.status]} · ${pct}`;
  }
}

function stateClass(t) {
  if (t.error) return "error";
  if (t.status === 0) return t.percentDone >= 1 ? "paused done" : "paused";
  if (t.status === 5 || t.status === 6) return "seeding";
  return "downloading";
}

// ---------- rendering ----------
function render() {
  for (const btn of document.querySelectorAll("#filters button")) {
    const f = btn.dataset.filter;
    btn.classList.toggle("on", f === filter);
    btn.setAttribute("aria-pressed", String(f === filter));
    btn.querySelector(".n").textContent = torrents.filter(FILTERS[f]).length;
  }
  $("#totDown").textContent = speed(torrents.reduce((a, t) => a + t.rateDownload, 0));
  $("#totUp").textContent = speed(torrents.reduce((a, t) => a + t.rateUpload, 0));

  if (!loaded) return; // keep the "Connecting…" or error message

  const shown = torrents.filter(FILTERS[filter]).sort((a, b) => a.queuePosition - b.queuePosition);
  if (!torrents.length) showMessage(tr("noTorrents"));
  else if (!shown.length) showMessage(tr("nothingHere"));
  else hideMessage();

  // Reuse rows and move only those whose place changed: detaching a row drops its keyboard focus and
  // any click in progress. Keyed by hash, because ids change when Transmission restarts.
  const existing = new Map([...list.children].map((li) => [li.dataset.id, li]));
  const keep = new Set(shown.map((t) => t.hashString));
  for (const [id, li] of existing) if (!keep.has(id)) li.remove();
  shown.forEach((t, i) => {
    const li = existing.get(t.hashString) || buildRow(t.hashString);
    fillRow(li, t);
    if (list.children[i] !== li) list.insertBefore(li, list.children[i] || null);
  });
}

function buildRow(id) {
  const li = tpl.content.firstElementChild.cloneNode(true);
  li.dataset.id = id;
  li.querySelector(".toggle").addEventListener("click", () => {
    const t = torrents.find((x) => x.hashString === id);
    if (t) act(t.status === 0 ? "torrent-start" : "torrent-stop", { ids: [id] });
  });
  li.querySelector(".remove").addEventListener("click", () => {
    confirming.has(id) ? confirming.delete(id) : confirming.add(id);
    li.querySelector(".confirm").hidden = !confirming.has(id);
  });
  li.querySelector(".cancel").addEventListener("click", () => {
    confirming.delete(id);
    li.querySelector(".confirm").hidden = true;
  });
  const remove = (wipe) => {
    confirming.delete(id);
    act("torrent-remove", { ids: [id], "delete-local-data": wipe });
  };
  li.querySelector(".keep").addEventListener("click", () => remove(false));
  li.querySelector(".wipe").addEventListener("click", () => remove(true));
  return li;
}

function fillRow(li, t) {
  li.className = "torrent " + stateClass(t);
  const name = li.querySelector(".name");
  name.textContent = t.name;
  name.title = t.name;
  li.querySelector(".fill").style.width = (t.status === 2 ? t.recheckProgress : t.percentDone) * 100 + "%";
  li.querySelector(".status").textContent = describe(t);
  li.querySelector(".status").title = describe(t);
  li.querySelector(".rates").textContent =
    t.status === 0 ? "" : `↓ ${speed(t.rateDownload)}  ↑ ${speed(t.rateUpload)}`;
  const toggle = li.querySelector(".toggle");
  const paused = t.status === 0;
  const icon = paused ? "\u25B6" : "\u275A\u275A";
  if (toggle.textContent !== icon) toggle.textContent = icon;
  toggle.title = tr(paused ? "start" : "pause");
  toggle.setAttribute("aria-label", `${toggle.title}: ${t.name}`);
  li.querySelector(".remove").setAttribute("aria-label", `${tr("remove")}: ${t.name}`);
  li.querySelector(".confirm").hidden = !confirming.has(t.hashString);
}

let shownMessage;
function showMessage(text, isError = false, withSettings = false) {
  // Every failed poll gets here: keep the same message, or its button would lose focus and clicks.
  const message = JSON.stringify([text, isError, withSettings]);
  if (!msg.hidden && message === shownMessage) return;
  shownMessage = message;
  msg.hidden = false;
  msg.className = isError ? "error" : "";
  msg.textContent = text;
  if (withSettings) {
    const b = document.createElement("button");
    b.textContent = tr("openSettings");
    b.onclick = () => chrome.runtime.openOptionsPage();
    msg.append(document.createElement("br"), b);
  }
}
function hideMessage() {
  msg.hidden = true;
}

// ---------- data ----------
let latest = 0;
async function refresh() {
  const run = ++latest; // an answer overtaken by a newer request is stale: ignore it
  try {
    const answer = await getTorrents(settings);
    if (run !== latest) return;
    torrents = answer;
    loaded = true;
    render();
  } catch (e) {
    if (run !== latest) return;
    torrents = [];
    loaded = false;
    render(); // speeds and filter counts
    list.replaceChildren();
    showMessage(e.message, true, e.kind !== "rpc");
  }
}

// Failed actions get their own line, which the list refresh does not clear.
let errorTimer;
function showActionError(text) {
  clearTimeout(errorTimer);
  $("#actionError").textContent = text;
  $("#actionError").hidden = !text;
  if (text) errorTimer = setTimeout(() => showActionError(""), 8000);
}

async function act(method, args) {
  showActionError("");
  try {
    await rpc(method, args, settings);
  } catch (e) {
    showActionError(e.message);
  }
  await refresh();
  chrome.runtime.sendMessage("refresh-badge").catch(() => {});
}

// ---------- wiring ----------
document.querySelectorAll("#filters button").forEach((b) =>
  b.addEventListener("click", () => {
    filter = b.dataset.filter;
    try { localStorage.setItem("filter", filter); } catch {}
    render();
  })
);
$("#startAll").onclick = () => act("torrent-start", {});
$("#stopAll").onclick = () => act("torrent-stop", {});
$("#openWeb").onclick = () => (settings?.url ? chrome.tabs.create({ url: webUrl(settings) }) : chrome.runtime.openOptionsPage());
$("#openOptions").onclick = () => chrome.runtime.openOptionsPage();

(async () => {
  try { filter = localStorage.getItem("filter") || "all"; } catch {}
  if (!FILTERS[filter]) filter = "all";
  settings = await getSettings();
  showMessage(tr("connecting"));
  // The next poll is planned only after an answer, so a slow server never gets a pile of requests.
  for (;;) {
    await refresh();
    await new Promise((r) => setTimeout(r, Math.max(1, settings.refreshSeconds) * 1000));
  }
})();
