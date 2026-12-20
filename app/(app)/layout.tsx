import Link from "next/link";
import { OrganizationSwitcher, UserButton } from "@clerk/nextjs";
import { Suspense } from "react";

const links = [
  { href: "/painel", label: "Painel" },
  { href: "/documentos", label: "Documentos" },
  { href: "/clientes", label: "Clientes" },
  { href: "/relatorios", label: "Relatórios" },
  { href: "/instituicao", label: "Instituição" },
  { href: "/utilizadores", label: "Utilizadores" },
];

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="flex items-center gap-6 border-b px-6 py-3">
        <Link href="/painel" className="font-semibold">Findle</Link>
        <nav className="flex gap-4 text-sm">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="text-zinc-600 hover:text-foreground dark:text-zinc-400">
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <Suspense>
            {/* Trocar de instituição muda o token e, com ele, os dados visíveis */}
            <OrganizationSwitcher
              hidePersonal
              afterSelectOrganizationUrl="/painel"
              afterCreateOrganizationUrl="/instituicao"
            />
            <UserButton />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">{children}</main>
    </div>
  );
}
