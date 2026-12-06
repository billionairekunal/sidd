import Guard from "@/components/Guard";
import DriverHome from "@/views/DriverHome";

export default function Page() {
  return (
    <Guard roles={["driver"]}>
      <DriverHome />
    </Guard>
  );
}
