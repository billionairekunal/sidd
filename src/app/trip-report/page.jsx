import Guard from "@/components/Guard";
import TripReport from "@/views/TripReport";

export default function Page() {
  return (
    <Guard roles={["owner", "dispatcher"]}>
      <TripReport />
    </Guard>
  );
}
