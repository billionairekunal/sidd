// Shop UPI QR → pay links with the amount filled in.
// A UPI QR is text like "upi://pay?pa=shop@okaxis&pn=Shop%20Name&mc=5541". iPhone has no app chooser for upi://,
// so each app gets its own link there; Android's upi:// lists every UPI app.

// The text inside a QR picture (data URL). BarcodeDetector where the browser has it (Android Chrome), else jsQR.
export async function readQr(dataUrl) {
  const img = await new Promise((ok, bad) => {
    const el = new Image();
    el.onload = () => ok(el);
    el.onerror = () => bad(new Error("Can't open the picture"));
    el.src = dataUrl;
  });
  if (typeof BarcodeDetector !== "undefined") {
    try {
      const [hit] = await new BarcodeDetector({ formats: ["qr_code"] }).detect(img);
      if (hit?.rawValue) return hit.rawValue;
    } catch {}
  }
  const { default: jsQR } = await import("jsqr");
  // Big photos are slow and no easier to read: try at most 1000 px, then smaller (helps blurry ones).
  for (const side of [1000, 600]) {
    const k = Math.min(1, side / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    const x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(img, 0, 0, c.width, c.height);
    const hit = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
    if (hit?.data) return hit.data;
  }
  return null;
}

// { pa, pn, merchant, params } from a UPI QR's text, or null when it isn't a UPI payment QR.
export function parseUpi(text) {
  const m = /^upi:\/\/pay\?(.+)$/i.exec(String(text || "").trim());
  if (!m) return null;
  const params = new URLSearchParams(m[1]);
  const pa = params.get("pa") || "";
  if (!/^[\w.-]{1,256}@[a-z][a-z0-9.-]{1,63}$/i.test(pa)) return null;
  // merchant: a shop's business QR (merchant code). GPay refuses pay links to a person's UPI ID "for security reasons";
  // that is GPay's own rule, so a personal QR is paid by UPI ID or by scanning instead.
  const mc = params.get("mc") || "";
  return { pa, pn: params.get("pn") || "", merchant: /^\d{4}$/.test(mc) && mc !== "0000", params };
}

// Pay links for one QR and amount. tn = note shown in the app. A signed QR (sign=) breaks if changed, so it is used as it is.
export function payLinks(upi, amount, tn) {
  const p = new URLSearchParams(upi.params);
  if (!p.has("sign")) {
    if (!p.get("am") && amount > 0) p.set("am", Number(amount).toFixed(2));
    p.set("cu", "INR");
    if (!p.get("tn") && tn) p.set("tn", tn.slice(0, 50));
  }
  const q = p.toString().replace(/\+/g, "%20").replace(/%40/g, "@"); // some apps show "+" as is, or miss an encoded @
  return {
    upi: `upi://pay?${q}`,
    gpay: `gpay://upi/pay?${q}`,
    phonepe: `phonepe://pay?${q}`,
    paytm: `paytmmp://pay?${q}`,
    amountSet: p.get("am"),
  };
}

export const isIos = () => typeof navigator !== "undefined" && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
