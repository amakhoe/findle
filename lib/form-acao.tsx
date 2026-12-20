"use client";

import { useActionState, type ReactNode } from "react";
import type { Estado } from "@/app/(app)/documentos/actions";

/** Formulário ligado a uma Server Action, com mensagem de erro/sucesso. */
export function FormAcao({
  acao,
  children,
  botao,
}: {
  acao: (estado: Estado, form: FormData) => Promise<Estado>;
  children: ReactNode;
  botao: string;
}) {
  const [estado, executar, pendente] = useActionState(acao, undefined);
  return (
    <form action={executar} className="flex flex-wrap items-end gap-3 text-sm">
      {children}
      <button disabled={pendente} className="rounded-md bg-foreground px-3 py-1.5 text-background">
        {pendente ? "A guardar…" : botao}
      </button>
      {estado?.erro && <p className="w-full text-red-600">{estado.erro}</p>}
      {estado?.ok && <p className="w-full text-green-700">{estado.ok}</p>}
    </form>
  );
}

export function Campo({ label, ...props }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex flex-col gap-1">
      {label}
      <input {...props} className="rounded border px-2 py-1" />
    </label>
  );
}
