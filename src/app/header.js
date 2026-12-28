import Link from "next/link";

const LINKS = [
  ["/", "Status"],
  ["/shots", "Screenshot"],
  ["/pengaturan", "Pengaturan"],
];

export default function Header({ title, path }) {
  return (
    <header>
      <h1>{title}</h1>
      <nav>
        {LINKS.map(([href, label]) => (
          <Link key={href} href={href} aria-current={href === path ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
