import Guard from "@/components/Guard";
import AddExpense from "@/views/AddExpense";

// No role list: other logins see "Only the Office can add payment proofs" (a share can reach any login).
export default function Page() {
  return (
    <Guard bare>
      <AddExpense />
    </Guard>
  );
}
