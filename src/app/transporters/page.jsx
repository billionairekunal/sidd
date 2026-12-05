import Guard from "@/components/Guard";
import Transporters from "@/views/Transporters";

export default function Page() {
  return (
    <Guard roles={["owner", "dispatcher"]}>
      <Transporters />
    </Guard>
  );
}
