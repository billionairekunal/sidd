"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import {
  LayoutDashboard,
  FilePlus2,
  Truck,
  Wallet,
  Settings,
  ClipboardList,
  PackageCheck,
  ClipboardCheck,
  Search,
  LogOut,
  Menu,
  X,
  CalendarClock,
  Receipt,
  FileStack,
  HandCoins,
  IndianRupee,
  Users,
  Handshake,
  Plus,
  Wrench,
  Fuel,
  MapPin,
  Milestone,
  Route,
  UserCheck,
  BadgeCheck,
  CalendarPlus,
  KeyRound,
  CalendarDays,
  History,
  House,
  Disc3,
} from "lucide-react";
import BrandLogo from "./BrandLogo";
import { useAuth } from "../lib/AuthContext";
import { api, warm } from "../lib/api";

// Once per visit: quietly fetch what New LR needs, so it opens ready (one trip, saved on the phone).
let warmed = false;

// `match(pathname)` decides the active item; default is exact match.
const NAV_BY_ROLE = {
  office: [
    {
      section: "Main",
      items: [
        { to: "/", label: "Dashboard", icon: LayoutDashboard },
        { to: "/in-transit", label: "In-Transit & Approvals", icon: BadgeCheck },
        { to: "/live-map", label: "Live Map", icon: MapPin },
        { to: "/trip-report", label: "Trip Report", icon: Route },
      ],
    },
    {
      section: "Dispatch",
      items: [
        { to: "/lrs/new", label: "New Lorry Receipt", icon: FilePlus2 },
        { to: "/bookings", label: "Truck Booking", icon: CalendarPlus },
        { to: "/coil", label: "Coil Trucks", icon: Disc3 },
        {
          to: "/lrs",
          label: "LR History",
          icon: Truck,
          match: (p) => p === "/lrs" || (p.startsWith("/lrs/") && p !== "/lrs/new"),
        },
      ],
    },
    { section: "Fleet", items: [{ to: "/fleet", label: "Fleet & Renewals", icon: CalendarClock }, { to: "/maintenance", label: "Maintenance", icon: Wrench }, { to: "/diesel", label: "Diesel & Trip List", icon: Fuel }] },
    {
      section: "Finance",
      items: [
        { to: "/billing", label: "Billing", icon: FileStack },
        { to: "/revenue", label: "Revenue", icon: IndianRupee },
        { to: "/payments", label: "Payments", icon: Wallet },
        { to: "/payouts", label: "Salaries & Trips", icon: HandCoins },
        { to: "/expenses", label: "Expenses", icon: Receipt },
      ],
    },
    {
      section: "Staff",
      items: [
        { to: "/attendance", label: "Attendance", icon: UserCheck },
        { to: "/my-attendance", label: "My Attendance", icon: ClipboardCheck, role: "dispatcher" },
      ],
    },
    {
      section: "Masters",
      items: [
        { to: "/employees", label: "Employees", icon: Users },
        { to: "/transporters", label: "Transporters", icon: Handshake },
        { to: "/logins", label: "Logins & Passwords", icon: KeyRound },
        { to: "/settings", label: "Clients", icon: Settings },
      ],
    },
  ],
  // LR Creator: create LRs and look up past ones — nothing else.
  creator: [
    {
      section: "Lorry Receipts",
      items: [
        { to: "/lrs/new", label: "New Lorry Receipt", icon: FilePlus2 },
        { to: "/bookings", label: "Truck Booking", icon: CalendarPlus, role: "creator" },
        { to: "/lrs", label: "LR History", icon: Truck, match: (p) => p === "/lrs" || (p.startsWith("/lrs/") && p !== "/lrs/new") },
      ],
    },
  ],
  receiver: [
    {
      section: "Receiving",
      items: [
        { to: "/delivery", label: "Incoming Deliveries", icon: PackageCheck },
        { to: "/delivery/log", label: "Delivery Log", icon: ClipboardList },
        {
          to: "/inspections",
          label: "Inspections",
          icon: ClipboardCheck,
          match: (p) => p === "/inspections" || p.startsWith("/inspections/"),
        },
      ],
    },
    { section: "Finance", items: [{ to: "/reconciliation", label: "Reconciliation", icon: Wallet }] },
  ],
  driver: [
    {
      section: "Work",
      items: [
        { to: "/driver", label: "Home", icon: LayoutDashboard },
        { to: "/driver/trips", label: "My Trips", icon: Truck },
        { to: "/driver/salary", label: "My Salary", icon: Wallet },
        { to: "/driver/logs", label: "History", icon: ClipboardList },
        { to: "/driver/km-history", label: "KM History", icon: Milestone },
      ],
    },
    {
      section: "Upload",
      items: [
        { to: "/driver/fuel", label: "Fuel Receipt", icon: Fuel },
        { to: "/driver/maintenance", label: "Maintenance", icon: Wrench },
        { to: "/driver/km", label: "KM Reading", icon: Milestone },
      ],
    },
  ],
};

// Office staff with an attendance-only login.
NAV_BY_ROLE.staff = [{ section: "Work", items: [{ to: "/my-attendance", label: "My Attendance", icon: UserCheck }] }];
NAV_BY_ROLE.transporter = NAV_BY_ROLE.creator; // a transporter's login: its own LRs only
NAV_BY_ROLE.om = NAV_BY_ROLE.creator; // Om Logistic login: its desk's LRs only
NAV_BY_ROLE.coil = NAV_BY_ROLE.creator; // a coil truck's login: its own LRs only

const ROLE_LABEL = {
  coil: "Coil Truck",
  transporter: "Transporter",
  creator: "LR Creator",
  om: "Om Logistic",
  owner: "Office Admin",
  dispatcher: "Office Staff",
  receiver: "Receiving / Warehouse",
  driver: "Driver",
  staff: "Office Staff",
};

const Logo = () => <BrandLogo size={34} />;

// Bottom tab bar on phones: each role's most-used screens (everything else is in the ☰ drawer).
// `fab` = the raised round button in the middle (Office: Add Expense).
const BOTTOM_TABS = {
  office: [
    { to: "/", label: "Home", icon: LayoutDashboard },
    { to: "/lrs/new", label: "New LR", icon: FilePlus2 },
    { to: "/expenses/add", label: "Expense", icon: Plus, fab: true },
    { to: "/lrs", label: "History", icon: Truck, match: (p) => p === "/lrs" || (p.startsWith("/lrs/") && p !== "/lrs/new") },
    { to: "/expenses", label: "Expenses", icon: Receipt },
  ],
  creator: [
    { to: "/lrs/new", label: "New LR", icon: House, solid: true },
    { to: "/bookings", label: "Booking", icon: CalendarDays },
    { to: "/lrs", label: "History", icon: History, match: (p) => p === "/lrs" || (p.startsWith("/lrs/") && p !== "/lrs/new") },
  ],
  transporter: [
    { to: "/lrs/new", label: "New LR", icon: FilePlus2 },
    { to: "/lrs", label: "History", icon: Truck, match: (p) => p === "/lrs" || (p.startsWith("/lrs/") && p !== "/lrs/new") },
  ],
  receiver: [
    { to: "/delivery", label: "Incoming", icon: PackageCheck },
    { to: "/delivery/log", label: "Log", icon: ClipboardList },
    { to: "/inspections", label: "Inspections", icon: ClipboardCheck, match: (p) => p.startsWith("/inspections") },
    { to: "/reconciliation", label: "Payments", icon: Wallet },
  ],
  staff: [{ to: "/my-attendance", label: "Attendance", icon: UserCheck }],
  driver: [
    { to: "/driver", label: "Home", icon: LayoutDashboard },
    { to: "/driver/trips", label: "Trips", icon: Truck },
    { to: "/driver/salary", label: "Salary", icon: Wallet },
    { to: "/driver/logs", label: "History", icon: ClipboardList },
  ],
};
BOTTOM_TABS.om = BOTTOM_TABS.creator.filter((t) => t.to !== "/bookings");
BOTTOM_TABS.coil = BOTTOM_TABS.om;

export default function Layout({ children }) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const searchRef = useRef(null);
  const [search, setSearch] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);

  const isOffice = user?.role === "owner" || user?.role === "dispatcher";
  const roleKey = isOffice ? "office" : user?.role;
  const canSearch = isOffice || ["creator", "transporter", "om", "coil"].includes(user?.role);
  // The blue look: everything in the LR Creator login, and the New LR, Truck Booking and Coil Trucks screens for Office.
  const blue = ["creator", "om", "coil"].includes(user?.role) || (isOffice && ["/lrs/new", "/bookings", "/coil"].includes(pathname));
  const groups = NAV_BY_ROLE[roleKey] || NAV_BY_ROLE.office;
  const bottomTabs = BOTTOM_TABS[roleKey] || BOTTOM_TABS.office;
  const isActive = (item) => (item.match ? item.match(pathname) : pathname === item.to);

  // Close the phone drawer whenever the page changes.
  useEffect(() => setDrawerOpen(false), [pathname]);

  useEffect(() => {
    if (warmed || !(isOffice || user?.role === "creator")) return;
    const t = setTimeout(() => {
      warmed = true;
      warm(() => api.vehicles.list());
      warm(() => api.clients.list());
      warm(() => api.bookings.open());
      warm(() => api.lrs.crew());
    }, 1500);
    return () => clearTimeout(t);
  }, [isOffice, user?.role]);

  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape") setDrawerOpen(false);
      // Ctrl/Cmd+K focuses the LR search, as in the reference design.
      if (canSearch && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canSearch]);

  function handleSearch(e) {
    e.preventDefault();
    if (search.trim()) router.push(`/lrs?search=${encodeURIComponent(search.trim())}`);
  }

  // Shared by the desktop sidebar and the phone drawer.
  const sidebar = (
    <>
      <div className="flex items-center gap-2.5 px-4 pt-4 pb-3">
        <Logo />
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-bold text-ink-secondary leading-tight truncate">Siddheshwar Transport</p>
          <p className="text-[10.5px] text-ink-mute font-medium">Transport ERP</p>
        </div>
        <button
          onClick={() => setDrawerOpen(false)}
          aria-label="Close menu"
          className="md:hidden w-9 h-9 -mr-1 flex items-center justify-center rounded-md text-[#5b6f7d] hover:bg-white"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {canSearch && (
        <form onSubmit={handleSearch} className="px-3 pb-3">
          <label className="flex items-center gap-2 h-10 md:h-9 px-2.5 rounded-md bg-white border border-[#d7e1e7] focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15 transition">
            <Search className="w-4 h-4 text-ink-mute shrink-0" />
            <input
              ref={searchRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="LR or truck no."
              enterKeyHint="search"
              className="flex-1 min-w-0 bg-transparent text-[14px] md:text-[13px] placeholder:text-ink-mute focus:outline-none"
            />
            <kbd className="hidden md:inline text-[10px] font-mono text-ink-mute bg-surface-container border border-hairline rounded px-1.5 py-0.5">
              Ctrl+K
            </kbd>
          </label>
        </form>
      )}

      <div className="mx-3 border-t border-[#d7e1e7]" />

      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
        {groups.map((group) => (
          <div key={group.section}>
            <p className="px-2.5 mb-1 text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#7a8b98]">
              {group.section}
            </p>
            <ul className="space-y-0.5">
              {group.items.filter((item) => !item.role || item.role === user?.role).map((item) => {
                const { to, label, icon: Icon } = item;
                const active = isActive(item);
                return (
                  <li key={to}>
                    <Link
                      href={to}
                      className={`flex items-center gap-2.5 h-11 md:h-9 px-2.5 rounded-md text-[14px] md:text-[13.5px] transition-colors ${
                        active ? `${blue ? "bg-[#d5e3ff]" : "bg-[#cfe5ed]"} text-ink-secondary font-semibold` : "text-[#34495a] hover:bg-white/70"
                      }`}
                    >
                      <Icon
                        className={`w-[18px] h-[18px] shrink-0 ${active ? "text-primary" : "text-[#6b7f8d]"}`}
                        strokeWidth={1.8}
                      />
                      <span className="truncate">{label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      <div className="border-t border-[#d7e1e7] px-3 py-3 flex items-center gap-2.5 pb-[max(12px,env(safe-area-inset-bottom))]">
        <div className="w-8 h-8 rounded-md bg-primary text-white flex items-center justify-center text-[13px] font-bold shrink-0">
          {user?.name?.[0] || "U"}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-semibold text-ink-secondary truncate">{user?.name}</p>
          <p className="text-[10.5px] text-ink-mute truncate flex items-center gap-1">
            {user?.role === "receiver" && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" title="On shift" />}
            {ROLE_LABEL[user?.role] || user?.role} · {user?.employeeId}
          </p>
        </div>
        <button
          onClick={logout}
          title="Log out"
          aria-label="Log out"
          className="w-9 h-9 md:w-8 md:h-8 flex items-center justify-center rounded-md text-[#5b6f7d] hover:bg-white hover:text-error transition-colors"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </>
  );

  return (
    <div data-theme={blue ? "blue" : undefined} className="flex h-[100dvh] overflow-hidden bg-canvas-soft font-sans text-on-surface">
      {/* Desktop sidebar */}
      <nav className={`hidden md:flex flex-col h-full w-[248px] fixed left-0 top-0 z-40 border-r border-[#dbe5ea] bg-gradient-to-b ${blue ? "from-[#f3f7ff] to-[#e2ecff]" : "from-[#eef5f8] to-[#e3edf2]"}`}>
        {sidebar}
      </nav>

      {/* Phone drawer */}
      <div
        className={`md:hidden fixed inset-0 z-50 transition ${drawerOpen ? "visible" : "invisible pointer-events-none"}`}
        aria-hidden={!drawerOpen}
      >
        <div
          onClick={() => setDrawerOpen(false)}
          className={`absolute inset-0 bg-[#0f2a35]/40 backdrop-blur-[2px] transition-opacity duration-200 ${
            drawerOpen ? "opacity-100" : "opacity-0"
          }`}
        />
        <nav
          className={`absolute left-0 top-0 h-full w-[84%] max-w-[300px] flex flex-col bg-gradient-to-b ${blue ? "from-[#f3f7ff] to-[#e2ecff]" : "from-[#eef5f8] to-[#e3edf2]"} shadow-2xl transition-transform duration-200 ease-out ${
            drawerOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          {drawerOpen && sidebar}
        </nav>
      </div>

      <div className="flex-1 min-w-0 flex flex-col md:ml-[248px] h-full">
        {/* Phone top bar */}
        <header className="md:hidden sticky top-0 z-30 h-14 shrink-0 flex items-center gap-2 px-2 bg-white/95 backdrop-blur border-b border-hairline pt-[env(safe-area-inset-top)]">
          <button
            onClick={() => setDrawerOpen(true)}
            aria-label="Open menu"
            className="w-10 h-10 flex items-center justify-center rounded-md text-ink-secondary active:bg-surface-container"
          >
            <Menu className="w-5 h-5" />
          </button>
          <Logo />
          <p className="flex-1 min-w-0 text-[15px] font-bold text-ink-secondary truncate">Siddheshwar Transport</p>
          <div className="w-8 h-8 mr-1 rounded-md bg-primary text-white flex items-center justify-center text-[13px] font-bold shrink-0">
            {user?.name?.[0] || "U"}
          </div>
        </header>

        <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden bg-canvas-soft pb-[calc(96px+env(safe-area-inset-bottom))] md:pb-0">
          {children}
        </main>

        {/* Phone bottom tabs: a white floating bar; the open tab gets a filled teal pill. Office has the round ＋ (Add Expense) in the middle. */}
        <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 px-3 pb-[max(10px,env(safe-area-inset-bottom))] pointer-events-none">
          <ul className={`pointer-events-auto relative flex h-[68px] ${blue ? "p-1.5 gap-1" : "px-1"} rounded-[24px] bg-white/95 backdrop-blur border border-[#dfe8ec] shadow-[0_10px_30px_-10px_rgba(15,42,53,0.35)]`}>
            {bottomTabs.map((item) => {
              const { to, label, icon: Icon, fab } = item;
              const active = isActive(item);
              if (fab) {
                return (
                  <li key={to} className="flex-1 flex justify-center">
                    <Link href={to} aria-label="Add expense" className="relative -mt-5 flex flex-col items-center gap-0.5">
                      <span className="w-[58px] h-[58px] rounded-[999px] bg-gradient-to-br from-[#1aa3b8] to-[#0e6a83] text-white flex items-center justify-center ring-[5px] ring-white shadow-[0_8px_18px_-4px_rgba(19,130,159,0.7)] active:scale-95 transition-transform">
                        <Icon className="w-7 h-7" strokeWidth={2.6} />
                      </span>
                      <span className="text-[11px] font-bold text-primary">{label}</span>
                    </Link>
                  </li>
                );
              }
              return (
                <li key={to} className="flex-1 min-w-0">
                  <Link
                    href={to}
                    aria-current={active ? "page" : undefined}
                    className={`h-full flex flex-col items-center justify-center ${blue ? "gap-0.5 text-[12px] rounded-[20px]" : "gap-1 text-[11px]"} transition active:scale-95 ${blue && active ? "bg-primary-container" : ""} ${
                      active ? "text-primary font-bold" : "text-[#64748b] font-semibold"
                    }`}
                  >
                    <span className={`h-8 w-14 rounded-[999px] flex items-center justify-center transition-colors ${active && !blue ? "bg-primary text-white shadow-[0_4px_10px_-3px_rgba(19,130,159,0.7)]" : ""}`}>
                      <Icon className={blue ? "w-6 h-6" : "w-[21px] h-[21px]"} strokeWidth={active ? 2.4 : 1.9} fill={active && item.solid ? "currentColor" : "none"} />
                    </span>
                    <span className="truncate max-w-full px-0.5">{label}</span>
                  </Link>
                </li>
              );
            })}
            {!bottomTabs.some((t) => t.fab) && (
              <li className="flex-1 min-w-0">
                <button
                  onClick={() => setDrawerOpen(true)}
                  className="w-full h-full flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-[#64748b] active:scale-95 transition"
                >
                  <span className="h-8 w-14 rounded-[999px] flex items-center justify-center">
                    <Menu className="w-[21px] h-[21px]" strokeWidth={1.9} />
                  </span>
                  More
                </button>
              </li>
            )}
          </ul>
        </nav>
      </div>
    </div>
  );
}
