"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** Header menu; marks the page you are on (aria-current) so it is visible and announced. */
export function NavLinks({ nav }: { nav: { href: string; label: string }[] }) {
  const path = usePathname();
  return nav.map((n) => (
    <Link key={n.href} href={n.href} aria-current={path === n.href ? "page" : undefined}
      className="rounded-md px-2.5 py-1 text-muted hover:bg-accent-soft hover:text-accent aria-[current=page]:bg-accent-soft aria-[current=page]:font-medium aria-[current=page]:text-accent">
      {n.label}
    </Link>
  ));
}
