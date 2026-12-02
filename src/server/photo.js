// Photos are stored in Postgres as image data URLs (the browser shrinks them first, src/lib/image.js).
const MAX_PHOTO = 700_000; // chars of base64 ≈ 500 KB; the browser shrinks photos to ~180 KB

// p: undefined = leave as is, null/"" = remove, "data:image/jpeg;base64,..." = set. Returns [value, error].
export function cleanPhoto(p) {
  if (p === undefined) return [undefined, null];
  if (!p) return [null, null];
  if (typeof p !== "string" || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p)) return [undefined, "Photo must be a JPG or PNG image"];
  if (p.length > MAX_PHOTO) return [undefined, "Photo is too big"];
  return [p, null];
}
