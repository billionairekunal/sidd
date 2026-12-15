import Guard from "@/components/Guard";
import Logins from "@/views/Logins";

export default function Page() {
  return (
    <Guard roles={["owner", "dispatcher"]}>
      <Logins />
    </Guard>
  );
}
