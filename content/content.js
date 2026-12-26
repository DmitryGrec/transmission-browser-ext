// Intercepts clicks on .torrent and magnet links and hands them to the extension's add dialog.
(() => {
  let enabled; // undefined until the background worker has answered
  // Content scripts can't read the settings (they include the server password). Ask the background
  // worker when the user points at or focuses a torrent link, so the answer is usually there before the
  // click; a click that comes first waits for it.
  const askEnabled = () => chrome.runtime.sendMessage({ type: "intercept-clicks" }).then((on) => {
    if (typeof on === "boolean") enabled = on;
  }, () => {});
  for (const type of ["pointerover", "pointerdown", "focusin"]) {
    document.addEventListener(type, (ev) => {
      if (!ev.isTrusted || !chrome.runtime?.id) return;
      if (!torrentLink(ev.target.closest && ev.target.closest("a[href]"))) return;
      askEnabled();
    }, { capture: true, passive: true });
  }

  function torrentLink(a) {
    if (!a || !a.href) return null;
    let u;
    try { u = new URL(a.href, location.href); } catch { return null; }
    if (u.protocol === "magnet:") return { kind: "magnet", url: u.href };
    if ((u.protocol === "http:" || u.protocol === "https:") && /\.torrent$/i.test(u.pathname)) return { kind: "file", url: u.href };
    return null;
  }

  async function fetchHere(url, timeoutMs) {
    // Fetching from the page keeps the site's login cookies; works for same-origin links.
    try {
      const res = await fetch(url, { credentials: "include", signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) return null;
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf[0] !== 0x64) return null; // bencoded torrents start with "d"
      let s = "";
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(s);
    } catch {
      return null;
    }
  }

  // The add dialog asks the page to download a torrent for it, so the request goes out exactly like
  // the site's own (same origin, the site's cookies and this page as Referer).
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || msg.type !== "fetch-torrent") return;
    fetchHere(msg.url, 15_000).then((data) => sendResponse({ data }));
    return true;
  });

  document.addEventListener(
    "click",
    async (ev) => {
      // isTrusted: ignore clicks the page fakes with element.click() / dispatchEvent, so a site can't
      // pop up the add dialog (or set a bypass) on its own. chrome.runtime.id is gone after the
      // extension was reloaded; then leave the click to the browser instead of swallowing it.
      if (!ev.isTrusted || ev.button !== 0 || !chrome.runtime?.id) return;
      const a = ev.target.closest && ev.target.closest("a[href]");
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) {
        // Let the browser handle it, and tell the download catcher to leave this one alone. For any web
        // link, since download.php?id=123 may turn out to be a torrent too.
        if (a && /^https?:/.test(a.protocol)) chrome.runtime.sendMessage({ type: "bypass", url: a.href }).catch(() => {});
        return;
      }
      const link = torrentLink(a);
      if (!link || enabled === false) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (enabled === undefined) {
        await askEnabled();
        // Turned off: repeat the click for the page and the browser. It is untrusted, so ignored here.
        if (enabled === false) return a.click();
      }
      // Nothing is visible until the dialog opens, so don't wait long for a slow site: without data the
      // dialog opens anyway and tries again.
      const data = link.kind === "file" ? await fetchHere(link.url, 4_000) : null;
      try {
        await chrome.runtime.sendMessage({ type: "add-torrent", url: link.url, data });
      } catch {
        // Extension reloaded meanwhile: follow the link after all.
        if (!chrome.runtime?.id) location.assign(link.url);
      }
    },
    true
  );
})();
