import Link from "next/link";
import { Show, SignInButton, SignUpButton } from "@clerk/nextjs";
import { Suspense } from "react";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 px-6 py-24">
      <h1 className="text-4xl font-semibold tracking-tight">Findle</h1>
      <p className="text-lg text-zinc-600 dark:text-zinc-400">
        Faturação, finanças internas e relatórios para a sua instituição. Cada instituição vê
        apenas os seus próprios documentos.
      </p>
      <div className="flex gap-3">
        <Suspense>
          <Show when="signed-out">
            <SignInButton>
              <button className="rounded-md bg-foreground px-4 py-2 text-background">Entrar</button>
            </SignInButton>
            <SignUpButton>
              <button className="rounded-md border px-4 py-2">Criar conta</button>
            </SignUpButton>
          </Show>
          <Show when="signed-in">
            <Link href="/painel" className="rounded-md bg-foreground px-4 py-2 text-background">
              Abrir o painel
            </Link>
          </Show>
        </Suspense>
      </div>
    </main>
  );
}
