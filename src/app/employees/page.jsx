import Guard from "@/components/Guard";
import Employees from "@/views/Employees";

export default function Page() {
  return (
    <Guard roles={["owner", "dispatcher"]}>
      <Employees />
    </Guard>
  );
}
