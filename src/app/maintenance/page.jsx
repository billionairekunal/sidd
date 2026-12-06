import Guard from "@/components/Guard";
import Maintenance from "@/views/Maintenance";

export default function Page() {
  return (
    <Guard roles={["owner", "dispatcher"]}>
      <Maintenance />
    </Guard>
  );
}
