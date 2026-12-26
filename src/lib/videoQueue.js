import { api, getStoredUser } from "./api";

// A driver's video goes to the office after its spend is saved, straight from the phone to the video storage. Until it has
// arrived it is kept on the phone (Cache Storage), so bad network or a closed app doesn't lose it: components/VideoSender.jsx
// sends what is waiting whenever the app is open.
const STORE = "videos";
const path = (claimId) => `/_video/${claimId}`;

export async function keepVideo(claimId, { blob, ...info }) {
  const headers = { "content-type": blob.type, "x-user": String(getStoredUser()?.id), "x-info": JSON.stringify(info) };
  await (await caches.open(STORE)).put(path(claimId), new Response(blob, { headers }));
  window.dispatchEvent(new Event("video-kept"));
}

function upload(url, blob, onProgress) {
  return new Promise((done, fail) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.setRequestHeader("content-type", blob.type);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    x.onload = () => (x.status < 300 ? done() : fail(new Error(`Upload ${x.status}`)));
    x.onerror = x.ontimeout = () => fail(new TypeError("No internet"));
    x.timeout = 5 * 60_000;
    x.send(blob);
  });
}

// Sends this login's waiting videos one by one → { sent, left }.
export async function sendVideos(onProgress) {
  const out = { sent: 0, left: 0 };
  const store = globalThis.caches && (await caches.open(STORE));
  for (const req of store ? await store.keys() : []) {
    const res = await store.match(req);
    if (res?.headers.get("x-user") !== String(getStoredUser()?.id)) continue; // another driver's, on the same phone
    const claimId = req.url.split("/").pop();
    try {
      onProgress(0);
      const blob = await res.blob();
      const { done, key, url } = await api.driver.claimVideo(claimId, { type: blob.type, size: blob.size });
      if (!done) {
        await upload(url, blob, onProgress);
        await api.driver.claimVideo(claimId, { ...JSON.parse(res.headers.get("x-info")), key });
      }
      await store.delete(req);
      out.sent++;
    } catch {
      out.left++; // stays on the phone, tried again
    }
  }
  return out;
}
