// Service worker: (1) opens the app's screens from the phone at once, (2) catches photos shared to the app (Android
// share list → "Siddheshwar"), (3) shows phone alerts ("Send to my phone" payment-screenshot requests).

// (1) SAVED SCREENS. The screens' HTML is the same for everyone (no LRs, no money: those come from /api, which is never
// saved here). A saved screen shows at once; the newest one is fetched behind it for the next open.
// A screen is stored only after all its code files are, so an update can never leave half a page.
// OFF SWITCH: set SAVE to false and deploy: every phone drops its saved screens and works as before.
const SAVE = self.location.port !== "3323"; // not on the dev server, whose files change without changing name
const PAGES = "pages-v1"; // path → HTML
const FILES = "files-v1"; // /_next/static/… (names change with their content, so a saved one is never out of date)
const WEEK = 7 * 24 * 3600 * 1000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      const ours = SAVE ? [PAGES, FILES] : [];
      for (const k of await caches.keys()) if (/^(pages|files)-/.test(k) && !ours.includes(k)) await caches.delete(k);
      await self.clients.claim();
    })()
  )
);

// Screens only: no /api, no downloads (tablet.apk), no one-record pages (/lrs/12: would pile up), no /proof/… or /track/… links.
const isScreen = (path) => !/^\/(api|_next|_vercel|proof|track|share-target)(\/|$)|\.|\/\d+(\/|$)/.test(path);
const filesOf = (html) => [...new Set(html.match(/\/_next\/static\/[^"'\\\s)<>]+\.(?:js|css|woff2)/g) || [])];

// Fetch a screen and all its files, then store it. Returns the server's answer.
async function savePage(path, res) {
  res ??= await fetch(path, { cache: "no-cache", credentials: "same-origin" });
  if (!res.ok || res.redirected || !/text\/html/.test(res.headers.get("content-type") || "")) return false;
  const html = await res.text();
  const [pages, files] = [await caches.open(PAGES), await caches.open(FILES)];
  await Promise.all(
    filesOf(html).map(async (f) => {
      if (await files.match(f)) return;
      const r = await fetch(f);
      if (!r.ok) throw new Error(`${f} ${r.status}`); // not complete → keep the screen we have
      await files.put(f, r);
    })
  );
  const old = await (await pages.match(path))?.text();
  await pages.put(path, new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "x-saved": String(Date.now()) } }));
  return old !== undefined && old !== html; // a new version of the app?
}

// After an update: bring the other saved screens to the new version too, and drop files no screen uses.
async function refresh(path, res) {
  const pages = await caches.open(PAGES);
  const files = await caches.open(FILES);
  const kept = await files.keys();
  if (kept.length > 200) {
    const used = new Set();
    for (const k of await pages.keys()) for (const f of filesOf(await (await pages.match(k)).text())) used.add(f);
    for (const k of kept) if (!used.has(new URL(k.url).pathname)) await files.delete(k);
  }
  if (!(await savePage(path, res))) return;
  for (const k of await pages.keys()) {
    const p = new URL(k.url).pathname;
    if (p !== path) await savePage(p).catch(() => {});
  }
}

const NO_NET = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>No internet</title>
<body style="margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:24px;box-sizing:border-box;text-align:center;font-family:system-ui,sans-serif;color:#12303d">
<h1 style="font-size:22px;margin:0">No internet</h1><p style="margin:0;font-size:16px">This page needs the internet. Check the connection and try again.</p>
<button onclick="location.reload()" style="height:52px;padding:0 28px;border:0;border-radius:14px;background:#12303d;color:#fff;font-size:16px;font-weight:700">Try again</button>
<a href="/" style="color:#12303d;font-size:16px">Go to Home</a>`;

async function openPage(e, path) {
  const hit = await (await caches.open(PAGES)).match(path);
  if (hit && Date.now() - Number(hit.headers.get("x-saved")) < WEEK) {
    e.waitUntil(refresh(path).catch(() => {}));
    return hit;
  }
  try {
    const res = await fetch(e.request);
    if (isScreen(path) && !res.redirected) e.waitUntil(refresh(path, res.clone()).catch(() => {}));
    return res;
  } catch {
    return hit || new Response(NO_NET, { status: 503, headers: { "content-type": "text/html; charset=utf-8" } });
  }
}

async function openFile(e) {
  const hit = await (await caches.open(FILES)).match(e.request.url);
  if (hit) return hit;
  const res = await fetch(e.request);
  if (res.ok) {
    const copy = res.clone();
    e.waitUntil(caches.open(FILES).then((c) => c.put(e.request.url, copy)).catch(() => {}));
  } else if (res.status === 404) e.waitUntil(caches.delete(PAGES)); // an old screen asked for a file that is gone: next open comes fresh
  return res;
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (!SAVE || e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) e.respondWith(openFile(e));
  else if (e.request.mode === "navigate" && !/^\/api\/|\./.test(url.pathname)) e.respondWith(openPage(e, url.pathname));
});

// Moving inside the app doesn't load the page's HTML, so the app says which screen is open: save it too.
self.addEventListener("message", (e) => {
  const path = e.data?.keep;
  if (!SAVE || typeof path !== "string" || !path.startsWith("/") || !isScreen(path)) return;
  e.waitUntil(
    (async () => {
      if (!(await (await caches.open(PAGES)).match(path))) await savePage(path);
    })().catch(() => {})
  );
});

// (2) SHARED PHOTOS.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "POST" || url.pathname !== "/share-target") return;
  e.respondWith(
    (async () => {
      const form = await e.request.formData();
      // 1st picture = payment screenshot, the rest = its bills.
      const [file, ...bills] = form.getAll("proof").filter((f) => f instanceof File && f.size);
      const text = ["title", "text", "url"].map((k) => form.get(k)).filter(Boolean).join("\n");
      // The Add Expense page picks these up once, then deletes them.
      await caches.delete("shared"); // an older share nobody opened
      const cache = await caches.open("shared");
      if (file) await cache.put("/shared/proof", new Response(file, { headers: { "content-type": file.type } }));
      for (const [i, bill] of bills.entries()) await cache.put(`/shared/bill${i}`, new Response(bill, { headers: { "content-type": bill.type } }));
      if (text) await cache.put("/shared/text", new Response(text));
      return Response.redirect("/expenses/add?shared=1", 303);
    })()
  );
});

// Alert from the server: { title, body, url, tag }. Tapping it (or "Paste screenshot") opens the page.
self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {}
  e.waitUntil(
    self.registration.showNotification(d.title || "Siddheshwar Transport", {
      body: d.body || "",
      tag: d.tag,
      data: { url: d.url || "/" },
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      requireInteraction: true,
      actions: [{ action: "open", title: d.action || "Paste screenshot" }],
    })
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = e.notification.data?.url || "/";
  e.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const tab = open.find((c) => new URL(c.url).origin === self.location.origin);
      if (tab) {
        await tab.focus();
        return tab.navigate(url);
      }
      return self.clients.openWindow(url);
    })()
  );
});
