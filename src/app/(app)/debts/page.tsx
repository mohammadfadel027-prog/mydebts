import type { Metadata } from "next";
import { DebtsView } from "./DebtsView";

export const metadata: Metadata = { title: "Debts" };

export default function DebtsPage() {
  return <DebtsView />;
}
