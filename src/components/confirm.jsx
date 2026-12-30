"use client";

import { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { AlertTriangle } from "lucide-react";

// In-app replacement for window.confirm(). Some browsers and in-app webviews block native
// dialogs (confirm() then returns false at once), which made Delete buttons do nothing.
// Usage: if (!(await askConfirm("Delete this?"))) return;
// careful: Enter means Cancel. link: { href, label } opens in a new tab, the question stays.
export function askConfirm(message, { okLabel = "Delete", danger = true, careful = false, link = null } = {}) {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (answer) => {
      root.unmount();
      host.remove();
      resolve(answer);
    };
    root.render(<ConfirmDialog message={message} okLabel={okLabel} danger={danger} careful={careful} link={link} onAnswer={done} />);
  });
}

function ConfirmDialog({ message, okLabel, danger, careful, link, onAnswer }) {
  const okRef = useRef(null);
  useEffect(() => {
    okRef.current?.focus();
    const onKey = (e) => e.key === "Escape" && onAnswer(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onAnswer]);
  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-4" role="alertdialog" aria-modal="true" aria-label={message}>
      <div className="absolute inset-0 bg-[#0f2a35]/45 backdrop-blur-[2px]" onClick={() => onAnswer(false)} />
      <div className="relative w-full sm:max-w-sm bg-white rounded-t-xl sm:rounded-xl shadow-2xl p-5">
        <div className="flex gap-3">
          {danger && (
            <span className="w-10 h-10 shrink-0 rounded-[999px] bg-[#fef2f2] text-error flex items-center justify-center">
              <AlertTriangle className="w-5 h-5" />
            </span>
          )}
          <div className="pt-2">
            <p className={`${careful ? "text-[16px]" : "text-[14.5px]"} text-ink-secondary leading-snug`}>{message}</p>
            {link && (
              <a href={link.href} target="_blank" rel="noreferrer" className="inline-block mt-2 text-[15px] font-semibold text-primary underline">
                {link.label}
              </a>
            )}
          </div>
        </div>
        <div className="flex justify-end gap-2 mt-5">
          <button ref={careful ? okRef : null} onClick={() => onAnswer(false)} className="h-10 px-4 rounded-md border border-hairline text-[13.5px] font-semibold text-ink-secondary hover:bg-surface-container-low">
            Cancel
          </button>
          <button
            ref={careful ? null : okRef}
            onClick={() => onAnswer(true)}
            className={`h-10 px-4 rounded-md text-white text-[13.5px] font-semibold ${danger ? "bg-error hover:opacity-90" : "bg-primary hover:bg-primary-press"}`}
          >
            {okLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
