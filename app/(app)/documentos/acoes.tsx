"use client";

import { useActionState } from "react";
import { anularDocumento, emitirDocumento } from "./actions";

export function Emitir({ id }: { id: string }) {
  const [estado, acao, pendente] = useActionState(emitirDocumento, undefined);
  return (
    <form action={acao} className="inline-flex items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <button disabled={pendente} className="rounded bg-foreground px-2 py-1 text-xs text-background">
        {pendente ? "A emitir…" : "Emitir"}
      </button>
      {estado?.erro && <span className="text-xs text-red-600">{estado.erro}</span>}
    </form>
  );
}

export function Anular({ id }: { id: string }) {
  const [estado, acao, pendente] = useActionState(anularDocumento, undefined);
  return (
    <form action={acao} className="inline-flex items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input name="motivo" required placeholder="Motivo" className="w-28 rounded border px-1 py-0.5 text-xs" />
      <button disabled={pendente} className="rounded border px-2 py-1 text-xs">Anular</button>
      {estado?.erro && <span className="text-xs text-red-600">{estado.erro}</span>}
    </form>
  );
}
