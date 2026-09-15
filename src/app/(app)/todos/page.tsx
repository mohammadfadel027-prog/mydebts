import type { Metadata } from "next";
import { TodosView } from "./TodosView";

export const metadata: Metadata = { title: "To-Do" };

export default function TodosPage() {
  return <TodosView />;
}
