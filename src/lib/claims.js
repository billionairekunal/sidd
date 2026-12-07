// Money a driver spends from his own pocket on a trip and gets back after it (drivers call it "advance").
// Shared by the API, the driver app and the office.
export const CLAIM_KINDS = [
  { key: "grease", label: "Grease", hint: "Greasing of the truck" },
  { key: "puncture", label: "Puncture", hint: "Tyre puncture repair" },
  { key: "emergency", label: "Emergency", hint: "Breakdown or any urgent repair" },
];
export const claimLabel = (k) => CLAIM_KINDS.find((x) => x.key === k)?.label || k;

// A location vaguer than this (metres) can't show where the repair was done.
export const MAX_ACCURACY = 1000;
export const MAX_CLAIM = 100000;

// What the driver gets for it: the office's amount once checked, his own until then, 0 if refused.
export const claimValue = (c) => (c.status === "rejected" ? 0 : c.approved_amount ?? c.amount);
export const tripDone = (status) => status === "Delivered" || status === "Paid";
export const mapLink = (c) => `https://www.google.com/maps?q=${c.lat},${c.lng}`;
