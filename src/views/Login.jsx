"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Truck,
  FileText,
  PackageCheck,
  MapPin,
  Building2,
  Handshake,
  FilePlus2,
  IdCard,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  Check,
} from "lucide-react";
import { useAuth } from "../lib/AuthContext";
import BrandLogo from "../components/BrandLogo";

const MODES = {
  office: {
    label: "Office",
    hint: "Dashboard & billing",
    icon: Building2,
    idLabel: "Employee ID",
    placeholder: "Ex: EMP-4920",
    cta: "Sign in to Dashboard",
    demo: "EMP-4920 / dispatch123",
  },
  creator: {
    label: "LR Creator",
    hint: "Make lorry receipts",
    icon: FilePlus2,
    idLabel: "Employee ID",
    placeholder: "Ex: CRT-3001",
    cta: "Sign in to create LRs",
    demo: "CRT-3001 / create123",
  },
  transporter: {
    label: "Transporter",
    hint: "Your trucks & LRs",
    icon: Handshake,
    idLabel: "Login ID",
    placeholder: "Your login ID",
    cta: "Sign in to create LRs",
    demo: "",
  },
  receiver: {
    label: "Receiver",
    hint: "Deliveries & checks",
    icon: PackageCheck,
    idLabel: "Employee ID",
    placeholder: "Ex: REC-2001",
    cta: "Sign in to deliveries",
    demo: "REC-2001 / receive123",
  },
  driver: {
    label: "Driver",
    hint: "Trips, fuel & km",
    icon: Truck,
    idLabel: "Driver ID",
    placeholder: "Ex: DRV-1001",
    cta: "Sign in",
    demo: "DRV-1001 / drive123",
  },
};

const HOME_BY_ROLE = {
  creator: "/lrs/new",
  transporter: "/lrs/new",
  receiver: "/delivery",
};

const LAST_MODE = "login_mode"; // the phone opens on the role used last time

export default function Login() {
  const { login } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState("office");
  const [employeeId, setEmployeeId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem(LAST_MODE);
    if (MODES[saved]) setMode(saved);
  }, []);

  function pickMode(key) {
    setMode(key);
    setError("");
    localStorage.setItem(LAST_MODE, key);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const user = await login(employeeId, password);
      const next = new URLSearchParams(location.search).get("next");
      router.push(next?.startsWith("/") && !next.startsWith("//") ? next : HOME_BY_ROLE[user.role] || "/");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const active = MODES[mode];
  // 16px text: iPhone doesn't zoom into the field when it's tapped.
  const field =
    "w-full h-[52px] pl-11 pr-3 rounded-2xl border-2 border-[#dfe6eb] bg-[#f8fafb] text-[16px] font-semibold text-ink-secondary placeholder:font-normal placeholder:text-[#9aa7b2] focus:outline-none focus:bg-white focus:border-primary focus:ring-4 focus:ring-primary/10 transition";

  return (
    <div className="min-h-[100dvh] lg:grid lg:grid-cols-[1fr_1.1fr] bg-canvas-soft font-sans">
      {/* Brand panel (computer) */}
      <aside className="hidden lg:flex flex-col justify-between p-12 text-white bg-[#0f2a35] relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)",
            backgroundSize: "40px 40px",
          }}
        />
        <div className="relative flex items-center gap-3">
          <BrandLogo size={44} ring />
          <div>
            <p className="font-bold text-[16px] tracking-wide">SIDDHESHWER TRANSPORT</p>
            <p className="text-[12px] text-white/60">Fleet Owners &amp; Transport Contractors</p>
          </div>
        </div>

        <div className="relative max-w-md">
          <h1 className="text-[34px] leading-[1.15] font-bold tracking-tight">
            Every lorry receipt, dispatch and delivery — in one place.
          </h1>
          <ul className="mt-8 space-y-4 text-[14px] text-white/80">
            {[
              [FileText, "Create LRs and print freight invoices in seconds"],
              [Truck, "Track every vehicle from dispatch to delivery"],
              [PackageCheck, "Warehouse confirms delivery and payment"],
            ].map(([Icon, text]) => (
              <li key={text} className="flex items-center gap-3">
                <span className="w-8 h-8 rounded-md bg-white/10 flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4 text-[#7cc4d8]" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative flex items-center gap-2 text-[12px] text-white/50">
          <MapPin className="w-3.5 h-3.5" /> A/p. Kuruli, Tal. Khed, Dist. Pune – 410 501
        </p>
      </aside>

      <main className="relative flex flex-col lg:items-center lg:justify-center lg:px-6 lg:py-12">
        {/* Phone header */}
        <div className="lg:hidden relative overflow-hidden bg-gradient-to-br from-[#0b2029] via-[#0f3b4a] to-[#13829f] text-white px-6 pt-[max(28px,env(safe-area-inset-top))] pb-20">
          <div
            className="absolute inset-0 opacity-[0.08]"
            style={{
              backgroundImage:
                "linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)",
              backgroundSize: "28px 28px",
            }}
          />
          <div className="absolute -right-16 -top-16 w-56 h-56 rounded-[999px] bg-[#2dd4bf]/20 blur-3xl" />
          <Truck className="absolute -right-6 bottom-6 w-40 h-40 text-white/[0.06]" strokeWidth={1.2} />
          <div className="relative flex items-center gap-3">
            <BrandLogo size={46} ring />
            <div>
              <p className="font-extrabold text-[15px] tracking-wide">SIDDHESHWER TRANSPORT</p>
              <p className="text-[11.5px] text-white/60">Fleet Owners &amp; Transport Contractors</p>
            </div>
          </div>
          <h1 className="relative mt-7 text-[25px] leading-[1.2] font-extrabold tracking-tight">
            Lorry receipts, trips &amp; expenses — right on your phone.
          </h1>
        </div>

        {/* Sign-in card: overlaps the header on phones, plain on a computer */}
        <div className="relative -mt-12 lg:mt-0 mx-4 lg:mx-0 rounded-[28px] lg:rounded-none bg-white lg:bg-transparent shadow-[0_20px_50px_-20px_rgba(15,42,53,0.35)] lg:shadow-none p-5 lg:p-0 lg:w-full lg:max-w-[420px] anim-in">
          <h2 className="text-[22px] lg:text-[26px] font-extrabold text-ink-secondary tracking-tight">Welcome back</h2>
          <p className="text-[13.5px] text-ink-mute mt-0.5 mb-4">Pick who you are, then sign in.</p>

          <div className="grid grid-cols-2 gap-2.5 mb-5">
            {Object.entries(MODES).map(([key, m]) => {
              const Icon = m.icon;
              const on = mode === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => pickMode(key)}
                  aria-pressed={on}
                  className={`relative rounded-2xl border-2 p-3 text-left transition active:scale-[0.97] ${
                    on ? "border-primary bg-primary-container shadow-sm" : "border-[#e6ecf0] bg-white hover:border-primary/40"
                  }`}
                >
                  {on && (
                    <span className="absolute top-2.5 right-2.5 w-5 h-5 rounded-[999px] bg-primary text-white flex items-center justify-center">
                      <Check className="w-3 h-3" strokeWidth={3} />
                    </span>
                  )}
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center ${on ? "bg-primary text-white" : "bg-surface-container text-[#5b6b78]"}`}>
                    <Icon className="w-[18px] h-[18px]" />
                  </span>
                  <span className={`block mt-2 text-[14px] font-bold ${on ? "text-primary-deep" : "text-ink-secondary"}`}>{m.label}</span>
                  <span className="block text-[11.5px] text-ink-mute leading-snug">{m.hint}</span>
                </button>
              );
            })}
          </div>

          <form className="space-y-3.5" onSubmit={handleSubmit}>
            <div>
              <label className="block text-[12.5px] font-bold text-ink-secondary mb-1.5" htmlFor="employee-id">
                {active.idLabel}
              </label>
              <div className="relative">
                <IdCard className="w-[18px] h-[18px] text-ink-mute absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  id="employee-id"
                  className={field}
                  placeholder={active.placeholder}
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="next"
                />
              </div>
            </div>

            <div>
              <label className="block text-[12.5px] font-bold text-ink-secondary mb-1.5" htmlFor="password">
                Password
              </label>
              <div className="relative">
                <Lock className="w-[18px] h-[18px] text-ink-mute absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  className={`${field} pr-12`}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  enterKeyHint="go"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-xl text-ink-mute hover:text-primary"
                  onClick={() => setShowPassword((s) => !s)}
                >
                  {showPassword ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
                </button>
              </div>
            </div>

            {error && (
              <p className="text-[13px] font-medium text-[#b91c1c] bg-[#fdf2f2] border border-[#f8d4d4] rounded-xl px-3.5 py-2.5 anim-in">{error}</p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-[54px] !mt-5 rounded-2xl bg-gradient-to-r from-[#0f2a35] to-primary text-white text-[15.5px] font-bold flex items-center justify-center gap-2 shadow-lg shadow-primary/30 transition active:scale-[0.98] disabled:opacity-60"
            >
              {loading ? "Signing in…" : active.cta}
              {!loading && <ArrowRight className="w-5 h-5" />}
            </button>
          </form>

          <p className="mt-4 text-[12px] text-ink-mute text-center">
            {active.demo ? (
              <>Demo login: <span className="font-mono text-[#46525c]">{active.demo}</span></>
            ) : (
              "Your login ID and password are given by the Siddheshwer office."
            )}
          </p>
        </div>

        <p className="lg:hidden flex items-center justify-center gap-1.5 text-[11.5px] text-ink-mute mt-5 mb-[max(20px,env(safe-area-inset-bottom))]">
          <MapPin className="w-3.5 h-3.5" /> Kuruli, Khed, Pune
        </p>
      </main>
    </div>
  );
}
