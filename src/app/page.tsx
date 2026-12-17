import { Suspense } from "react";
import { Landing } from "@/components/Landing";

export default function HomePage() {
  return (
    <Suspense fallback={<main className="app-shell">Loading...</main>}>
      <Landing />
    </Suspense>
  );
}
