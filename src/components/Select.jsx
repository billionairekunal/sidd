"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";

const plain = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * Styled dropdown that never grows wider than its field (native <select> popups
 * do on narrow screens). options: [{ value, label, hint?, icon?, count?, top?, disabled? }] (icon: a small node shown before the label,
 * count: a number at the right end, top: hidden while something is typed in the search box).
 * size: sm (tables) / md / lg (big filter boxes).
 * find: placeholder of a search box on top of the list (truck lists): matches the label, spaces and dashes don't matter.
 * none: what it says when nothing matches. findAll(typed, matches): one more option on top when 2 or more match.
 */
export default function Select({ value, onChange, options, placeholder = "Select…", size = "md", className = "", icon = null, find = "", none = "No truck with this number in this list", findAll }) {
  const listId = useId();
  const rootRef = useRef(null);
  const listRef = useRef(null);
  const [open, setOpen] = useState(false);
  const selectedIndex = options.findIndex((o) => String(o.value) === String(value));
  const [active, setActive] = useState(Math.max(0, selectedIndex));
  const selected = options[selectedIndex];
  const [q, setQ] = useState("");
  let shown = options;
  if (find && plain(q)) {
    shown = options.filter((o) => !o.top && plain(o.label).includes(plain(q)));
    if (findAll && shown.length > 1) shown = [findAll(q.trim(), shown), ...shown];
  }

  // Close when tapping/clicking anywhere else.
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => !rootRef.current?.contains(e.target) && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // Keep the highlighted option in view.
  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  // The list floats (position: fixed) so scrolling tables / cards can't clip it.
  // Page scroll or resize would detach it from the box, so close it then.
  const [pos, setPos] = useState(null);
  useEffect(() => {
    // A list with a search box hangs under its field instead: the phone's keyboard scrolls and resizes the page.
    if (!open || find) return;
    const close = (e) => !listRef.current?.contains(e.target) && setOpen(false);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open, find]);

  function openList() {
    setQ("");
    const r = rootRef.current.getBoundingClientRect();
    const LIST_MAX = 288; // matches max-h-72
    const below = window.innerHeight - r.bottom;
    const up = below < Math.min(LIST_MAX, options.length * 44 + 8) && r.top > below;
    const width = Math.max(r.width, size === "lg" ? 230 : 176);
    setPos({
      left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
      width,
      ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
      maxHeight: Math.min(LIST_MAX, (up ? r.top : below) - 12),
    });
    setActive(Math.max(0, selectedIndex));
    setOpen(true);
  }

  function choose(opt) {
    if (!opt || opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
  }

  function onKeyDown(e) {
    if (!open && ["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
      e.preventDefault();
      openList();
    } else if (open && e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, shown.length - 1));
    } else if (open && e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (open && (e.key === "Enter" || (e.key === " " && e.target.tagName !== "INPUT"))) {
      e.preventDefault();
      choose(shown[active]);
    } else if (e.key === "Escape" || e.key === "Tab") {
      setOpen(false);
    }
  }

  const inPlace = "absolute left-0 top-full mt-1 z-40 w-full min-w-[230px]";
  const sm = size === "sm";
  const lg = size === "lg";

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
        className={`w-full flex items-center gap-2 text-left border bg-white transition focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary ${
          open ? "border-primary ring-2 ring-primary/20" : "border-hairline"
        } ${sm ? "h-9 px-2.5 rounded-md text-[13px]" : lg ? "h-[52px] px-3 rounded-[14px] text-[15px] font-semibold shadow-[0_1px_2px_rgb(8_22_78/0.06)]" : "min-h-[42px] px-md py-sm rounded-lg text-sm"}`}
      >
        {selected?.icon || icon}
        <span className="flex-1 min-w-0 truncate">
          {selected ? (
            <>
              <span className="text-ink-secondary">{selected.label}</span>
              {selected.hint && !sm && <span className="text-ink-mute"> · {selected.hint}</span>}
            </>
          ) : (
            <span className="text-ink-mute">{placeholder}</span>
          )}
        </span>
        <ChevronDown className={`w-4 h-4 text-ink-mute shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && pos && (
        <div
          style={find ? undefined : { position: "fixed", ...pos }}
          className={`${find ? inPlace : "z-[60]"} flex flex-col rounded-lg border border-hairline bg-white shadow-lg overflow-hidden text-left whitespace-normal`}
        >
        {find && (
          <div className="flex items-center gap-2 h-12 px-3 border-b border-hairline shrink-0" onClick={(e) => e.preventDefault()}>
            <Search className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
            <input
              autoFocus={matchMedia("(pointer: fine)").matches}
              value={q}
              onChange={(e) => (setQ(e.target.value), setActive(0))}
              onKeyDown={onKeyDown}
              placeholder={find}
              aria-label={find}
              autoComplete="off"
              enterKeyHint="done"
              className="flex-1 min-w-0 bg-transparent text-[16px] text-ink-secondary focus:outline-none"
            />
          </div>
        )}
        <ul id={listId} ref={listRef} role="listbox" className={`overflow-y-auto py-1 ${find ? "max-h-72" : ""}`}>
          {!shown.length && <li className="px-3 py-3 text-[14px] text-ink-mute">{none}</li>}
          {shown.map((opt, i) => {
            const isSelected = opt === selected;
            return (
              <li
                key={String(opt.value)}
                role="option"
                aria-selected={isSelected}
                aria-disabled={opt.disabled || undefined}
                onClick={(e) => {
                  e.preventDefault(); // inside a <label>, a click would otherwise re-toggle the button
                  choose(opt);
                }}
                onMouseEnter={() => setActive(i)}
                className={`flex items-center gap-2 px-3 ${opt.disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"} ${sm ? "py-2" : lg ? "py-3" : "py-2.5"} ${
                  i === active ? "bg-primary-container" : ""
                }`}
              >
                {opt.icon}
                <span className="min-w-0 flex-1">
                  <span className={`block truncate ${lg ? "text-[15px]" : "text-[13.5px]"} ${isSelected ? "font-semibold text-primary" : "text-ink-secondary"}`}>
                    {opt.label}
                  </span>
                  {opt.hint && <span className="block truncate text-[12px] text-ink-mute">{opt.hint}</span>}
                </span>
                {opt.count != null && <span className="shrink-0 rounded-full bg-surface-container px-2.5 py-0.5 text-[13px] font-bold text-ink-secondary">{opt.count}</span>}
                {isSelected && <Check className="w-4 h-4 text-primary shrink-0" strokeWidth={2.5} />}
              </li>
            );
          })}
        </ul>
        </div>
      )}
    </div>
  );
}
