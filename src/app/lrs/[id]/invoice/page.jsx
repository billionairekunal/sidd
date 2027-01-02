import Guard from "@/components/Guard";
import LRInvoice from "@/views/LRInvoice";

// The only page that may be pinch-zoomed (to read the small print on a phone).
export const viewport = { maximumScale: 5, userScalable: true };

export default function Page() {
  return (
    <Guard roles={["owner", "dispatcher", "creator", "transporter", "om", "coil"]} bare>
      <LRInvoice />
    </Guard>
  );
}
