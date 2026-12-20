import { Suspense } from "react";
import { requireInstitution } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { mt } from "@/lib/format";

export default function Page() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Painel</h1>
      <Suspense fallback={<p>A carregar…</p>}>
        <Resumo />
      </Suspense>
    </div>
  );
}

async function Resumo() {
  await requireInstitution();
  const supabase = await createServerSupabase();
  const hoje = new Date();
  const inicioMes = new Date(hoje.getFullYear(), hoje.getMonth(), 1).toISOString().slice(0, 10);
  const fim = hoje.toISOString().slice(0, 10);

  const [vendas, caixa, rascunhos] = await Promise.all([
    supabase.rpc("report_sales", { p_from: inicioMes, p_to: fim, p_period: "month" }),
    supabase.rpc("report_cashflow", { p_from: inicioMes, p_to: fim, p_period: "month" }),
    supabase.from("documents").select("id", { count: "exact", head: true }).eq("status", "draft"),
  ]);

  const v = (vendas.data as { gross_total: number; documents: number }[] | null)?.[0];
  const c = (caixa.data as { income: number; expense: number; balance: number }[] | null)?.[0];

  const cartoes = [
    { titulo: "Faturado este mês", valor: mt(v?.gross_total) },
    { titulo: "Documentos emitidos", valor: String(v?.documents ?? 0) },
    { titulo: "Entradas", valor: mt(c?.income) },
    { titulo: "Saídas", valor: mt(c?.expense) },
    { titulo: "Saldo do mês", valor: mt(c?.balance) },
    { titulo: "Rascunhos por emitir", valor: String(rascunhos.count ?? 0) },
  ];

  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
      {cartoes.map((k) => (
        <div key={k.titulo} className="rounded-lg border p-4">
          <div className="text-sm text-zinc-500">{k.titulo}</div>
          <div className="mt-1 text-2xl font-semibold">{k.valor}</div>
        </div>
      ))}
    </div>
  );
}
