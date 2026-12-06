import Guard from "@/components/Guard";
import DriverTrips from "@/views/DriverTrips";

export default function Page() {
  return (
    <Guard roles={["driver"]}>
      <DriverTrips />
    </Guard>
  );
}
