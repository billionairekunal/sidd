import { Manrope } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/lib/AuthContext";
import InstallPrompt from "@/components/InstallPrompt";

const sans = Manrope({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const metadata = {
  title: "Siddheshwer Transport — Transport ERP",
  icons: { icon: "/favicon.svg", apple: "/apple-icon.png" },
  appleWebApp: { capable: true, title: "Siddheshwer", statusBarStyle: "default" },
};

export const viewport = { themeColor: "#000000" };

// Chrome fires "can be installed" very early, often before React is ready: keep it for InstallPrompt.
const CATCH_INSTALL = `window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__installEvt=e;window.dispatchEvent(new Event("pwa-installable"))});`;

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={sans.variable}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: CATCH_INSTALL }} />
      </head>
      <body>
        <AuthProvider>{children}</AuthProvider>
        <InstallPrompt />
      </body>
    </html>
  );
}
