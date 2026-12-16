import Guard from "@/components/Guard";
import LRChange from "@/views/LRChange";

export default function Page() {
  return (
    <Guard roles={["owner", "dispatcher", "creator"]}>
      <LRChange />
    </Guard>
  );
}
