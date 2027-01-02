"use client";

import Guard from "@/components/Guard";
import NewLR from "@/views/NewLR";
import OmLR from "@/views/OmLR";
import CoilLR from "@/views/CoilLR";
import OfficeHeader from "@/components/OfficeHeader";
import TransporterLR from "@/views/TransporterLR";
import { useAuth } from "@/lib/AuthContext";

export default function Page() {
  const { user } = useAuth();
  return (
    <Guard roles={["owner", "dispatcher", "creator", "transporter", "om", "coil"]}>
      {user?.role === "transporter" ? <TransporterLR /> : user?.role === "om" ? <OmLR /> : user?.role === "coil" ? <div className="flex-1 flex flex-col"><OfficeHeader /><div className="p-lg md:p-xxl"><CoilLR /></div></div> : <NewLR />}
    </Guard>
  );
}
