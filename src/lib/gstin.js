// The 15th letter of a GST number is worked out from the first 14, so a misread one is caught.
const ABC = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export function gstinOk(g) {
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]{3}$/.test(g)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const p = ABC.indexOf(g[i]) * (1 + (i % 2));
    sum += Math.floor(p / 36) + (p % 36);
  }
  return ABC[(36 - (sum % 36)) % 36] === g[14];
}
