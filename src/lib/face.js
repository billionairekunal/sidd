// Face check rules, shared by the API and the camera. Check: node src/lib/face.check.mjs
// A face is 128 numbers made on the phone (public/face); the closer two faces' numbers, the more alike.

export const MATCH = 0.46; // calibration: up to this far apart = the same person (0.6 is the model's usual, looser limit)
export const TWIN = 0.4; // saving a face this close to a colleague's is surely a mistake

export const faceDistance = (a, b) => Math.sqrt(a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0));

// Samples sent by the phone → clean numbers, or null.
export const cleanFace = (list) =>
  Array.isArray(list) && list.length >= 2 && list.length <= 4 && list.every((d) => Array.isArray(d) && d.length === 128 && d.every((x) => Number.isFinite(x) && Math.abs(x) <= 2))
    ? list.map((d) => d.map((x) => Math.round(x * 1e4) / 1e4))
    : null;

// How far the shown face is from the saved one: every shown sample must be close, so the worst counts.
export const matchFace = (shown, saved) => Math.max(...shown.map((s) => Math.min(...saved.map((d) => faceDistance(s, d)))));

// ---------- Is it a real person? Look straight → turn the head (random side) → look straight again ----------
// A printed photo can't turn its head. ponytail: checked on the phone only, so a skilled hacker could skip it;
// the saved face never leaves the server, and the office still has the selfie.
const STRAIGHT = 0.1;
const TURNED = 0.2;
const LOST_MS = 1000; // face gone this long = start again, so people can't swap halfway

export const startFace = (side) => ({ stage: 0, side, good: 0, seen: 0 }); // side: 1 = own left, -1 = own right

// see = { faces, size, turn, now }: how many faces, face width ÷ picture's short side, head turn
// (0 straight, + to own left), time in ms. → the new state, with `say` for the person and `shoot` when a sample is due.
export function nextFace(s, see) {
  const base = { ...s, shoot: false };
  const ask = ["Look straight at the camera", `Turn your head slowly to the ${s.side > 0 ? "left" : "right"}`, "Look straight again"][s.stage];
  const wait = (say) => (s.stage && see.now - s.seen > LOST_MS ? { ...startFace(s.side), shoot: false, say } : { ...base, good: 0, say });
  if (!see.faces) return wait(s.stage === 1 ? "Too far. Turn back a little" : "Show your face, in good light");
  if (see.faces > 1) return wait("Only one person, please");
  const here = { ...base, seen: see.now };
  if (see.size < 0.22) return { ...here, good: 0, say: "Come closer" };
  if (s.stage === 1) return see.turn * s.side >= TURNED ? { ...here, stage: 2, good: 0, say: "Look straight again" } : { ...here, say: ask };
  if (Math.abs(see.turn) > STRAIGHT) return { ...here, good: 0, say: ask };
  return s.good < 1 ? { ...here, good: 1, say: ask } : { ...here, good: 0, stage: s.stage + 1, shoot: true, say: "Hold still" };
}
