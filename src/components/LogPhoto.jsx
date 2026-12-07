"use client";

import { useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import { api } from "../lib/api";
import { Modal } from "../views/Fleet";

// "Photo" button of a driver's entry. The picture loads only when tapped, so lists stay small and fast.
// kind: km | fuel | maintenance | claim | claim_receipt
export default function LogPhoto({ kind, id, label = "Photo" }) {
  const [open, setOpen] = useState(false);
  const [photo, setPhoto] = useState(null);
  const [error, setError] = useState("");

  function show() {
    setOpen(true);
    setError("");
    if (!photo) api.driver.photo(kind, id).then((d) => setPhoto(d.photo)).catch((e) => setError(e.message));
  }

  return (
    <>
      <button onClick={show} className="h-10 px-3 rounded-lg border border-hairline text-primary text-[12.5px] font-semibold flex items-center gap-1.5 shrink-0">
        <ImageIcon className="w-4 h-4" /> {label}
      </button>
      {open && (
        <Modal title={label} onClose={() => setOpen(false)}>
          {photo ? <img src={photo} alt="Uploaded photo" className="w-full rounded-md" /> : <p className="text-ink-mute text-sm py-6 text-center">{error || "Loading…"}</p>}
        </Modal>
      )}
    </>
  );
}
