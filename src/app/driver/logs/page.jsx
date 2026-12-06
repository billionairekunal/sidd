import Guard from "@/components/Guard";
import DriverLogs from "@/views/DriverLogs";

export default function Page() {
  return (
    <Guard roles={["driver"]}>
      <DriverLogs />
    </Guard>
  );
}
