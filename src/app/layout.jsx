import { Manrope } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/lib/AuthContext";
import InstallPrompt from "@/components/InstallPrompt";
import OfflineBar from "@/components/OfflineBar";
import VideoSender from "@/components/VideoSender";
// Real phones' load times (Vercel → project → Speed Insights; switch it on there once).
import { SpeedInsights } from "@vercel/speed-insights/next";

const sans = Manrope({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const metadata = {
  title: "Siddheshwar Transport — Transport ERP",
  icons: { icon: "/favicon.svg", apple: "/apple-icon.png" },
  appleWebApp: { capable: true, title: "Siddheshwar", statusBarStyle: "default" },
};

// Feels like an app: no pinch / double-tap zoom, no zoom into a tapped field, content under the notch handled by safe-area padding.
export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#000000",
};

// Chrome fires "can be installed" very early, often before React is ready: keep it for InstallPrompt.
// iPhone Safari ignores userScalable=false, so pinch gestures are stopped here too (not on the invoice).
const CATCH_INSTALL = `window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__installEvt=e;window.dispatchEvent(new Event("pwa-installable"))});
function zoomOk(){return location.pathname.endsWith("/invoice")}
document.addEventListener("gesturestart",function(e){if(!zoomOk())e.preventDefault()});
document.addEventListener("touchmove",function(e){if(e.touches.length>1&&!zoomOk())e.preventDefault()},{passive:false});`;

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={sans.variable}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: CATCH_INSTALL }} />
      </head>
      <body>
        <AuthProvider>{children}</AuthProvider>
        <InstallPrompt />
        <OfflineBar />
        <VideoSender />
        <SpeedInsights />
      </body>
    </html>
  );
}
