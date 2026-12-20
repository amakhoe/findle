import Link from "next/link";
import { Suspense } from "react";
import { requireInstitution } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { kz } from "@/lib/format";

const periodos = { dia: "day", semana: "week", mes: "month" } as const;
type Periodo = keyof typeof periodos;

function intervaloPadrao(p: Periodo) {
  const fim = new Date();
  const inicio = new Date(fim);
  if (p === "dia") inicio.setDate(fim.getDate() - 30);
  if (p === "semana") inicio.setDate(fim.getDate() - 7 * 12);
  if (p === "mes") inicio.setMonth(fim.getMonth() - 12, 1);
  return [inicio.toISOString().slice(0, 10), fim.toISOString().slice(0, 10)];
}

export default function Page({ searchParams }: PageProps<"/relatorios">) {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Relatórios</h1>
      <Suspense fallback={<p>A carregar…</p>}>
        <Relatorio searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Relatorio({ searchParams }: { searchParams: PageProps<"/relatorios">["searchParams"] }) {
  await requireInstitution();
  const sp = await searchParams;
  const periodo: Periodo = sp.periodo === "semana" || sp.periodo === "mes" ? sp.periodo : "dia";
  const [dePadrao, atePadrao] = intervaloPadrao(periodo);
  const de = typeof sp.de === "string" ? sp.de : dePadrao;
  const ate = typeof sp.ate === "string" ? sp.ate : atePadrao;

  const supabase = await createServerSupabase();
  const args = { p_from: de, p_to: ate, p_period: periodos[periodo] };
  const [vendas, caixa] = await Promise.all([
    supabase.rpc("report_sales", args),
    supabase.rpc("report_cashflow", args),
  ]);
  if (vendas.error || caixa.error) {
    return <p className="text-red-600">{vendas.error?.message ?? caixa.error?.message}</p>;
  }

  type Linha = { period: string; gross_total?: number; tax_total?: number; credit_notes?: number; income?: number; expense?: number; balance?: number };
  const porPeriodo = new Map<string, Linha>();
  for (const r of [...(vendas.data as Linha[]), ...(caixa.data as Linha[])]) {
    porPeriodo.set(r.period, { ...porPeriodo.get(r.period), ...r });
  }
  const linhas = [...porPeriodo.values()].sort((a, b) => a.period.localeCompare(b.period));

  return (
    <div className="flex flex-col gap-4">
      <form className="flex flex-wrap items-end gap-3 text-sm">
        <div className="flex gap-1">
          {(Object.keys(periodos) as Periodo[]).map((p) => (
            <Link
              key={p}
              href={`/relatorios?periodo=${p}`}
              className={`rounded border px-3 py-1 ${p === periodo ? "bg-foreground text-background" : ""}`}
            >
              {p === "dia" ? "Diário" : p === "semana" ? "Semanal" : "Mensal"}
            </Link>
          ))}
        </div>
        <input type="hidden" name="periodo" value={periodo} />
        <label className="flex flex-col">De<input type="date" name="de" defaultValue={de} className="rounded border px-2 py-1" /></label>
        <label className="flex flex-col">Até<input type="date" name="ate" defaultValue={ate} className="rounded border px-2 py-1" /></label>
        <button className="rounded border px-3 py-1">Aplicar</button>
      </form>

      <table className="w-full text-sm">
        <thead className="text-left text-zinc-500">
          <tr>
            <th className="py-2">Período</th>
            <th className="text-right">Faturado</th><th className="text-right">Imposto</th>
            <th className="text-right">Notas de crédito</th><th className="text-right">Entradas</th>
            <th className="text-right">Saídas</th><th className="text-right">Saldo</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={l.period} className="border-t">
              <td className="py-2">{l.period}</td>
              <td className="text-right">{kz(l.gross_total)}</td>
              <td className="text-right">{kz(l.tax_total)}</td>
              <td className="text-right">{kz(l.credit_notes)}</td>
              <td className="text-right">{kz(l.income)}</td>
              <td className="text-right">{kz(l.expense)}</td>
              <td className="text-right">{kz(l.balance)}</td>
            </tr>
          ))}
          {!linhas.length && (
            <tr><td colSpan={7} className="py-4 text-zinc-500">Sem movimentos neste intervalo.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
