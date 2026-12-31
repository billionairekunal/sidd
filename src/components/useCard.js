"use client";

import { useEffect, useRef } from "react";
import { cardNames, onCard } from "../lib/billing";

/**
 * New LR forms: From / To are the rate card's names while a route is picked; the place read or typed there before moves to
 * the small place boxes (fromPlace / toPlace). Without the route they go back to what they were.
 * r = the picked rate card route or null. typing = the cursor is in From or To: wait until it leaves.
 * Returns a ref: the card (or hired trip) names standing in From / To now, or null.
 */
export default function useCard({ form, setForm, hand, r, typing }) {
  const card = useRef(null);
  useEffect(() => {
    if (typing) return;
    const now = { fromLocation: form.fromLocation, toLocation: form.toLocation };
    const same = (a) => a.fromLocation === now.fromLocation && a.toLocation === now.toLocation;
    const old = card.current;
    if (r) {
      const names = cardNames(r);
      if (same(names) && old) return;
      card.current = { ...names, was: old && same(old) ? old.was : now, under: old?.trip ? old : old?.under };
      setForm((f) => ({ ...f, ...onCard(f, r, old) }));
    } else if (old?.under) {
      // a hired trip's own names come back
      card.current = old.under;
      if (same(old)) setForm((f) => ({ ...f, fromLocation: old.under.fromLocation, toLocation: old.under.toLocation }));
    } else if (old && !old.trip) {
      card.current = null;
      ["fromLocation", "toLocation"].forEach((k) => hand.current.delete(k));
      if (same(old)) setForm((f) => ({ ...f, fromLocation: f.fromPlace || old.was.fromLocation, toLocation: f.toPlace || old.was.toLocation }));
      setForm((f) => ({ ...f, fromPlace: "", toPlace: "" }));
    }
  }, [typing, r, form.fromLocation, form.toLocation]);
  return card;
}
