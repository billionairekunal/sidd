import Guard from "@/components/Guard";
import DriverSalary from "@/views/DriverSalary";

export default function Page() {
  return (
    <Guard roles={["driver"]}>
      <DriverSalary />
    </Guard>
  );
}
