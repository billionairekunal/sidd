import Guard from "@/components/Guard";
import Diesel from "@/views/Diesel";

export default function Page() {
  return (
    <Guard roles={["owner", "dispatcher"]}>
      <Diesel />
    </Guard>
  );
}
