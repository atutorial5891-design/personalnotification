"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

export function AppNav() {
  const pathname = usePathname();
  const router = useRouter();

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  return (
    <nav className="bottom-nav" aria-label="Dashboard">
      <Link href="/notifications/new" className={pathname === "/notifications/new" ? "active" : ""}>
        Add
      </Link>
      <Link
        href="/notifications"
        className={
          pathname === "/notifications" ||
          (pathname.startsWith("/notifications/") && pathname !== "/notifications/new")
            ? "active"
            : ""
        }
      >
        List
      </Link>
      <button type="button" onClick={logout}>
        Logout
      </button>
    </nav>
  );
}
