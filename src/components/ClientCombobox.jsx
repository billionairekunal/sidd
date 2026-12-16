"use client";

import { useId, useMemo, useState } from "react";
import { Building2, CircleCheck, Plus } from "lucide-react";

function matchesOf(clients, query) {
  const list = query
    ? clients.filter((c) => c.name.toLowerCase().includes(query) || c.gstin?.toLowerCase().includes(query))
    : clients;
  // Kalyani (main client) always at the top; the rest keep their order.
  const isTop = (c) => /kalyani/i.test(c.name);
  return [...list.filter(isTop), ...list.filter((c) => !isTop(c))];
}

/**
 * One field for the consignor: type any name, or pick a saved client from the
 * suggestions (picking also fills the address via onPick).
 */
export default function ClientCombobox({ value, onChange, onPick, clients, required }) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const [typed, setTyped] = useState(false); // false = just tapped: show every client, not only the one filled in

  const name = value.trim().toLowerCase();
  const query = typed ? name : "";
  const matches = useMemo(() => matchesOf(clients, query), [clients, query]);
  const exact = clients.find((c) => c.name.toLowerCase() === name);
  const showNewRow = name && !exact;
  const rowCount = matches.length + (showNewRow ? 1 : 0);

  function pick(client) {
    onPick(client);
    setOpen(false);
  }

  function onKeyDown(e) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, rowCount - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && open && rowCount) {
      e.preventDefault(); // don't submit the LR form while choosing
      if (active < matches.length) pick(matches[active]);
      else setOpen(false);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div className="relative">
      <div className="relative">
        <input
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          className={`input ${exact ? "pr-32" : ""}`}
          placeholder="Type name or pick saved client"
          value={value}
          required={required}
          onChange={(e) => {
            onChange(e.target.value);
            setTyped(true);
            setOpen(true);
            setActive(0);
          }}
          onFocus={(e) => {
            setTyped(false);
            setOpen(true);
            // Enter keeps what is filled in; typing replaces it.
            const all = matchesOf(clients, "");
            setActive(!name ? 0 : exact ? all.indexOf(exact) : all.length);
            e.target.select();
          }}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
        />
        {exact && (
          <span className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 rounded-full bg-[#dcf7e5] text-[#14672f] text-[12px] font-semibold px-2.5 py-1.5 pointer-events-none">
            <CircleCheck className="w-4 h-4 [&_circle]:fill-[#15803d] [&_circle]:stroke-[#15803d] [&_path]:stroke-white" strokeWidth={2.4} /> Saved client
          </span>
        )}
      </div>

      {open && rowCount > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-20 mt-1 w-full max-h-64 overflow-y-auto rounded-md border border-hairline bg-white shadow-lg py-1"
        >
          {matches.map((c, i) => (
            <li
              key={c.id}
              role="option"
              aria-selected={i === active}
              // mousedown (not click) so the input's blur doesn't close the list first
              onMouseDown={(e) => {
                e.preventDefault();
                pick(c);
              }}
              onMouseEnter={() => setActive(i)}
              className={`flex items-start gap-2.5 px-3 py-2.5 cursor-pointer ${i === active ? "bg-primary-container" : ""}`}
            >
              <Building2 className="w-4 h-4 mt-0.5 text-primary shrink-0" />
              <span className="min-w-0">
                <span className="block text-[13.5px] font-semibold text-ink-secondary truncate">{c.name}</span>
                {c.address && <span className="block text-[12px] text-ink-mute truncate">{c.address}</span>}
              </span>
            </li>
          ))}
          {showNewRow && (
            <li
              role="option"
              aria-selected={active === matches.length}
              onMouseDown={(e) => {
                e.preventDefault();
                setOpen(false);
              }}
              onMouseEnter={() => setActive(matches.length)}
              className={`flex items-center gap-2.5 px-3 py-2.5 cursor-pointer border-t border-hairline text-[13px] text-ink-secondary ${
                active === matches.length ? "bg-primary-container" : ""
              }`}
            >
              <Plus className="w-4 h-4 text-primary shrink-0" />
              <span className="truncate">
                Use “<b>{value.trim()}</b>” as a new consignor
              </span>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
