// Service worker: catches photos shared to the app (Android share list → "Siddheshwer") and shows phone alerts
// ("Send to my phone" payment-screenshot requests). Everything else goes to the network as normal (no offline caching).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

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
    self.registration.showNotification(d.title || "Siddheshwer Transport", {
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
