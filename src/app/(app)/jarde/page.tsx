import type { Metadata } from "next";
import { JardeView } from "./JardeView";

export const metadata: Metadata = { title: "Jarde" };

export default function JardePage() {
  return <JardeView />;
}
