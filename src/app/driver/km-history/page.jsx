import Guard from "@/components/Guard";
import DriverKmHistory from "@/views/DriverKmHistory";

export default function Page() {
  return (
    <Guard roles={["driver"]}>
      <DriverKmHistory />
    </Guard>
  );
}
