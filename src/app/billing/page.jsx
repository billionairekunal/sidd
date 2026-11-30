import Guard from "@/components/Guard";
import Billing from "@/views/Billing";

export default function Page() {
  return (
    <Guard roles={["owner", "dispatcher"]}>
      <Billing />
    </Guard>
  );
}
