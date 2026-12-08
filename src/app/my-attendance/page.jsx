import Guard from "@/components/Guard";
import MyAttendance from "@/views/MyAttendance";

export default function Page() {
  return (
    <Guard roles={["staff", "dispatcher"]}>
      <MyAttendance />
    </Guard>
  );
}
