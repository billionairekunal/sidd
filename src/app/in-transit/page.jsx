import Guard from "@/components/Guard";
import InTransit from "@/views/InTransit";

export default function Page() {
  return (
    <Guard roles={["owner", "dispatcher"]}>
      <InTransit />
    </Guard>
  );
}
