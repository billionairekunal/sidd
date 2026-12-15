// Shrinks a photo in the browser before upload, so the database and the app stay fast.
// WebP where the browser can make it (about 30% smaller than JPEG), else JPEG. Steps quality
// down, then size down, until the picture fits in maxBytes. Returns a data URL.
// ponytail: photos live in Postgres as data URLs; move to object storage if they pass a few GB.

export const dataUrlBytes = (u) => Math.ceil(((u.length - u.indexOf(",") - 1) * 3) / 4);

let webp;
const canWebp = () =>
  (webp ??= (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    return c.toDataURL("image/webp").startsWith("data:image/webp");
  })());

// What drivers upload (receipts, odometer, parts), often on weak signal: numbers stay readable, half the size.
export const DRIVER_PHOTO = { maxSide: 1600, maxBytes: 120_000 };

export async function compressPhoto(file, { maxSide = 1280, maxBytes = 180_000 } = {}) {
  if (!file.type.startsWith("image/")) throw new Error("Please pick a photo (JPG, PNG or screenshot).");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("This file isn't a photo the browser can open. Please use a JPG or PNG."));
      el.src = url;
    });
    const type = canWebp() ? "image/webp" : "image/jpeg";
    const long = Math.max(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    let side = Math.min(maxSide, long);
    let out = "";
    for (let round = 0; round < 6; round++) {
      const scale = side / long;
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      ctx.fillStyle = "#fff"; // PNG screenshots with transparency → white, not black
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      for (const q of [0.72, 0.6, 0.5]) {
        out = canvas.toDataURL(type, q);
        if (dataUrlBytes(out) <= maxBytes) return out;
      }
      side = Math.round(side * 0.8);
    }
    return out; // smallest we managed; the server still caps the size
  } finally {
    URL.revokeObjectURL(url);
  }
}

const IMG_EXT = /\.(jpe?g|jfif|png|webp|gif|bmp)$/i;
// Windows sometimes gives no type (e.g. .jfif); go by the name.
export const typedPhoto = (f) => (!f.type && IMG_EXT.test(f.name) ? new File([f], f.name, { type: "image/jpeg" }) : f);

// The photo files dropped on a box.
export async function droppedPhotos(dt) {
  const files = [...dt.files];
  if (files.length) return files.map(typedPhoto);
  // A picture dragged from a web page (WhatsApp Web, Gmail…) arrives as a link, not a file.
  const src = dt.getData("text/uri-list").split(/\r?\n/).find((l) => l && !l.startsWith("#")) ||
    dt.getData("text/html").match(/<img[^>]+src="([^"]+)"/i)?.[1];
  if (!src) throw new Error("Drop a photo file (JPG, PNG or screenshot).");
  try {
    const blob = await (await fetch(src)).blob();
    return [new File([blob], "photo", { type: blob.type })];
  } catch {
    throw new Error("Couldn't take that picture from the page. Save it to the computer first, then drop the file.");
  }
}
