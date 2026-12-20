import Link from "next/link";
import { Suspense } from "react";
import { requireInstitution } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { estados, mt, tiposDocumento } from "@/lib/format";
import { Anular, Emitir } from "./acoes";

export default function Page() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Documentos</h1>
        <Link href="/documentos/novo" className="rounded-md bg-foreground px-3 py-2 text-sm text-background">
          Novo documento
        </Link>
      </div>
      <Suspense fallback={<p>A carregar…</p>}>
        <Lista />
      </Suspense>
    </div>
  );
}

async function Lista() {
  const { podeEmitir, eAdmin } = await requireInstitution();
  const supabase = await createServerSupabase();
  // Sem filtro por org_id: o RLS já só devolve os documentos da instituição ativa.
  const { data, error } = await supabase
    .from("documents")
    .select("id, doc_type, status, full_number, issue_date, customer_name, gross_total, currency")
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) return <p className="text-red-600">{error.message}</p>;
  if (!data.length) return <p className="text-zinc-500">Ainda não há documentos.</p>;

  return (
    <table className="w-full text-sm">
      <thead className="text-left text-zinc-500">
        <tr>
          <th className="py-2">Número</th><th>Tipo</th><th>Data</th><th>Cliente</th>
          <th className="text-right">Total</th><th>Estado</th><th />
        </tr>
      </thead>
      <tbody>
        {data.map((d) => (
          <tr key={d.id} className="border-t">
            <td className="py-2 font-mono">{d.full_number ?? "—"}</td>
            <td>{tiposDocumento[d.doc_type]}</td>
            <td>{d.issue_date}</td>
            <td>{d.customer_name ?? "Consumidor final"}</td>
            <td className="text-right">{mt(d.gross_total, d.currency)}</td>
            <td>{estados[d.status]}</td>
            <td className="flex items-center justify-end gap-2 py-2">
              <a href={`/documentos/${d.id}/pdf`} target="_blank" rel="noopener" className="text-xs underline">
                PDF
              </a>
              {d.status === "draft" && podeEmitir && <Emitir id={d.id} />}
              {d.status === "issued" && eAdmin && <Anular id={d.id} />}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
