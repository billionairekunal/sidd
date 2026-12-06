import Guard from "@/components/Guard";
import DriverKm from "@/views/DriverKm";

export default function Page() {
  return (
    <Guard roles={["driver"]}>
      <DriverKm />
    </Guard>
  );
}
