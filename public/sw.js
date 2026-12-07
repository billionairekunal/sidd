// Service worker: only catches photos shared to the app (Android share list → "Siddheshwer").
// Everything else goes to the network as normal (no offline caching).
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
