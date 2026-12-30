import Guard from "@/components/Guard";
import LiveMap from "@/views/LiveMap";

export default function Page() {
  return (
    <Guard roles={["owner", "dispatcher"]}>
      <LiveMap />
    </Guard>
  );
}
