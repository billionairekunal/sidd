"use client";

import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";

// The app opens without internet too (public/sw.js), so say clearly that nothing can be saved then.
export default function OfflineBar() {
  const [off, setOff] = useState(false);
  useEffect(() => {
    const look = () => setOff(!navigator.onLine);
    look();
    window.addEventListener("online", look);
    window.addEventListener("offline", look);
    return () => {
      window.removeEventListener("online", look);
      window.removeEventListener("offline", look);
    };
  }, []);
  if (!off) return null;
  return (
    <p role="status" className="print:hidden fixed left-1/2 -translate-x-1/2 bottom-[calc(112px+env(safe-area-inset-bottom))] md:bottom-6 z-[70] pointer-events-none whitespace-nowrap rounded-[999px] bg-[#b45309] text-white text-[13px] font-semibold h-10 px-4 flex items-center gap-2 shadow-lg">
      <WifiOff className="w-4 h-4 shrink-0" /> No internet. You can look, but not save.
    </p>
  );
}
