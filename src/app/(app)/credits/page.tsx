import type { Metadata } from "next";
import { CreditsView } from "./CreditsView";

export const metadata: Metadata = { title: "Telecom Credits" };

export default function CreditsPage() {
  return <CreditsView />;
}
