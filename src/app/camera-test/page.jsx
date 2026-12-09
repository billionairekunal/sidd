"use client";

import Guard from "@/components/Guard";
import CameraTest from "@/views/CameraTest";

export default function Page() {
  return (
    <Guard roles={["owner", "dispatcher", "creator", "transporter"]}>
      <CameraTest />
    </Guard>
  );
}
