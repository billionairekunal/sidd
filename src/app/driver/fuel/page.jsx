import Guard from "@/components/Guard";
import DriverFuel from "@/views/DriverFuel";

export default function Page() {
  return (
    <Guard roles={["driver"]}>
      <DriverFuel />
    </Guard>
  );
}
