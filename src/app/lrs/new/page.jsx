"use client";

import Guard from "@/components/Guard";
import NewLR from "@/views/NewLR";
import OmLR from "@/views/OmLR";
import TransporterLR from "@/views/TransporterLR";
import { useAuth } from "@/lib/AuthContext";

export default function Page() {
  const { user } = useAuth();
  return (
    <Guard roles={["owner", "dispatcher", "creator", "transporter", "om"]}>
      {user?.role === "transporter" ? <TransporterLR /> : user?.role === "om" ? <OmLR /> : <NewLR />}
    </Guard>
  );
}
