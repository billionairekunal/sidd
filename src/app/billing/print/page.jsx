import { Suspense } from "react";
import Guard from "@/components/Guard";
import BillPrint from "@/views/BillPrint";

export default function Page() {
  return (
    <Guard roles={["owner", "dispatcher"]} bare>
      <Suspense>
        <BillPrint />
      </Suspense>
    </Guard>
  );
}
