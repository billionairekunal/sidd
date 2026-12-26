"use client";

import { CircleDot, Droplets, Siren, Video } from "lucide-react";
import { claimLabel, claimValue } from "../lib/claims";
import { fmtDate } from "../lib/papers";
import { rupees } from "../lib/expenses";
import LogPhoto from "./LogPhoto";

export const CLAIM_ICON = { grease: Droplets, puncture: CircleDot, emergency: Siren };

export function claimState(c) {
  if (c.paid_on) return [`Paid on ${fmtDate(c.paid_on)}`, "text-emerald-700"];
  if (c.status === "approved") return ["Approved", "text-primary"];
  if (c.status === "rejected") return ["Not approved", "text-error"];
  return ["Waiting for office", "text-[#a16207]"];
}

// One spend, as the driver sees it.
export default function ClaimLine({ c, onCancel }) {
  const Icon = CLAIM_ICON[c.kind];
  const [state, tone] = claimState(c);
  const refused = c.status === "rejected";
  return (
    <li className="py-3 flex gap-3">
      <span className="w-10 h-10 rounded-xl bg-surface-container text-ink-mute flex items-center justify-center shrink-0">
        <Icon className="w-5 h-5" />
      </span>
      <div className="flex-1 min-w-0">
        <p className="flex justify-between gap-3 text-[14.5px] font-semibold text-ink-secondary">
          <span>{claimLabel(c.kind)}</span>
          <span className={refused ? "line-through text-ink-mute" : ""}>{rupees(refused ? c.amount : claimValue(c))}</span>
        </p>
        <p className="text-[12.5px] text-ink-mute">
          {fmtDate(c.spent_on)} · <span className={`font-semibold ${tone}`}>{state}</span>
        </p>
        {c.status === "approved" && c.approved_amount < c.amount && <p className="text-[12.5px] text-[#a16207]">You asked {rupees(c.amount)}</p>}
        {c.office_note && <p className="text-[12.5px] text-ink-mute">Office: {c.office_note}</p>}
        {c.note && <p className="text-[12.5px] text-ink-mute">{c.note}</p>}
        <div className="flex flex-wrap gap-2 mt-2">
          <LogPhoto kind="claim" id={c.id} />
          {c.has_receipt && <LogPhoto kind="claim_receipt" id={c.id} label="Receipt" />}
          {c.has_qr && <LogPhoto kind="claim_qr" id={c.id} label="Shop QR" />}
          {c.has_video && <span className="h-10 px-1 text-emerald-700 text-[12.5px] font-semibold flex items-center gap-1.5"><Video className="w-4 h-4" /> Video sent</span>}
          {onCancel && c.status === "pending" && (
            <button onClick={() => onCancel(c)} className="h-10 px-3 rounded-lg text-error text-[12.5px] font-semibold">
              Cancel
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
