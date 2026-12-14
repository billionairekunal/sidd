import Guard from "@/components/Guard";
import TruckBooking from "@/views/TruckBooking";

export default function Page() {
  return (
    <Guard roles={["owner", "dispatcher", "creator"]}>
      <TruckBooking />
    </Guard>
  );
}
