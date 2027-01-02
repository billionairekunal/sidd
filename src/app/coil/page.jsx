import Guard from "@/components/Guard";
import CoilTrucks from "@/views/CoilTrucks";

export default function Page() {
  return (
    <Guard roles={["owner", "dispatcher"]}>
      <CoilTrucks />
    </Guard>
  );
}
