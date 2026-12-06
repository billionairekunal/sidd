import Guard from "@/components/Guard";
import DriverMaint from "@/views/DriverMaint";

export default function Page() {
  return (
    <Guard roles={["driver"]}>
      <DriverMaint />
    </Guard>
  );
}
