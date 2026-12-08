import Guard from "@/components/Guard";
import Attendance from "@/views/Attendance";

export default function Page() {
  return (
    <Guard roles={["owner", "dispatcher"]}>
      <Attendance />
    </Guard>
  );
}
