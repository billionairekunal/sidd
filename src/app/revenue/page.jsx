import Guard from "@/components/Guard";
import Revenue from "@/views/Revenue";

export default function Page() {
  return (
    <Guard roles={["owner", "dispatcher"]}>
      <Revenue />
    </Guard>
  );
}
