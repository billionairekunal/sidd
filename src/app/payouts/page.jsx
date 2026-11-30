import Guard from "@/components/Guard";
import Payroll from "@/views/Payroll";

export default function Page() {
  return (
    <Guard roles={["owner", "dispatcher"]}>
      <Payroll />
    </Guard>
  );
}
