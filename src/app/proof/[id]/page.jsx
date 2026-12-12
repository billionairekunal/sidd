import Guard from "@/components/Guard";
import ProofSend from "@/views/ProofSend";

export default async function Page({ params }) {
  const { id } = await params;
  return (
    <Guard roles={["owner", "dispatcher"]} bare>
      <ProofSend id={id} />
    </Guard>
  );
}
