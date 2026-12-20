"use client";

import { useState, useTransition } from "react";
import { mt, tiposDocumento } from "@/lib/format";
import { criarRascunho, type LinhaInput } from "../actions";

type Props = {
  series: { id: string; doc_type: string; code: string }[];
  clientes: { id: string; name: string; tax_id: string | null }[];
  taxas: { code: string; rate: number; exemption_reason: string | null }[];
  origens: { id: string; full_number: string }[];
};

const novaLinha = (taxa = 16): LinhaInput => ({
  description: "",
  quantity: 1,
  unit_price: 0,
  discount_pct: 0,
  tax_rate: taxa,
});

export function FormularioDocumento({ series, clientes, taxas, origens }: Props) {
  const taxaPadrao = Number(taxas[0]?.rate ?? 16);
  const [serie, setSerie] = useState(series[0].id);
  const [cliente, setCliente] = useState("");
  const [data, setData] = useState(new Date().toISOString().slice(0, 10));
  const [origem, setOrigem] = useState("");
  const [linhas, setLinhas] = useState<LinhaInput[]>([novaLinha(taxaPadrao)]);
  const [erro, setErro] = useState<string>();
  const [pendente, startTransition] = useTransition();

  const tipo = series.find((s) => s.id === serie)?.doc_type;
  const precisaOrigem = tipo === "NC" || tipo === "ND" || tipo === "RC";
  const total = linhas.reduce((t, l) => {
    const liquido = l.quantity * l.unit_price * (1 - l.discount_pct / 100);
    return t + liquido * (1 + l.tax_rate / 100);
  }, 0);

  const alterar = (i: number, campo: keyof LinhaInput, valor: string) =>
    setLinhas((ls) =>
      ls.map((l, j) =>
        j === i ? { ...l, [campo]: campo === "description" || campo === "exemption_reason" ? valor : Number(valor) } : l,
      ),
    );

  function guardar() {
    setErro(undefined);
    startTransition(async () => {
      const r = await criarRascunho({
        series_id: serie,
        customer_id: cliente || null,
        issue_date: data,
        source_document_id: precisaOrigem ? origem || null : null,
        lines: linhas.filter((l) => l.description.trim()),
      });
      if (r?.erro) setErro(r.erro);
    });
  }

  const campo = "rounded border px-2 py-1";
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <label className="flex flex-col gap-1 text-sm">Série
          <select className={campo} value={serie} onChange={(e) => setSerie(e.target.value)}>
            {series.map((s) => (
              <option key={s.id} value={s.id}>{tiposDocumento[s.doc_type]} — {s.code}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">Cliente
          <select className={campo} value={cliente} onChange={(e) => setCliente(e.target.value)}>
            <option value="">Consumidor final</option>
            {clientes.map((c) => (
              <option key={c.id} value={c.id}>{c.name}{c.tax_id ? ` (${c.tax_id})` : ""}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">Data
          <input type="date" className={campo} value={data} onChange={(e) => setData(e.target.value)} />
        </label>
        {precisaOrigem && (
          <label className="flex flex-col gap-1 text-sm">Documento de origem
            <select className={campo} value={origem} onChange={(e) => setOrigem(e.target.value)}>
              <option value="">—</option>
              {origens.map((o) => <option key={o.id} value={o.id}>{o.full_number}</option>)}
            </select>
          </label>
        )}
      </div>

      <table className="w-full text-sm">
        <thead className="text-left text-zinc-500">
          <tr><th>Descrição</th><th>Qtd.</th><th>Preço</th><th>Desc. %</th><th>Imposto</th><th /></tr>
        </thead>
        <tbody>
          {linhas.map((l, i) => (
            <tr key={i}>
              <td><input className={`${campo} w-full`} value={l.description} onChange={(e) => alterar(i, "description", e.target.value)} /></td>
              <td><input type="number" min="0" step="any" className={`${campo} w-20`} value={l.quantity} onChange={(e) => alterar(i, "quantity", e.target.value)} /></td>
              <td><input type="number" min="0" step="0.01" className={`${campo} w-28`} value={l.unit_price} onChange={(e) => alterar(i, "unit_price", e.target.value)} /></td>
              <td><input type="number" min="0" max="100" className={`${campo} w-16`} value={l.discount_pct} onChange={(e) => alterar(i, "discount_pct", e.target.value)} /></td>
              <td>
                <select
                  className={campo}
                  value={l.tax_rate}
                  onChange={(e) => {
                    const t = taxas.find((x) => Number(x.rate) === Number(e.target.value));
                    alterar(i, "tax_rate", e.target.value);
                    alterar(i, "exemption_reason", t?.exemption_reason ?? "");
                  }}
                >
                  {(taxas.length ? taxas : [{ code: "IVA16", rate: 16, exemption_reason: null }]).map((t) => (
                    <option key={t.code} value={t.rate}>{t.code} ({t.rate}%)</option>
                  ))}
                </select>
              </td>
              <td><button type="button" className="text-red-600" onClick={() => setLinhas((ls) => ls.filter((_, j) => j !== i))}>×</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className="self-start text-sm underline" onClick={() => setLinhas((ls) => [...ls, novaLinha(taxaPadrao)])}>
        + Adicionar linha
      </button>

      <div className="flex items-center justify-between border-t pt-4">
        <span className="text-lg font-semibold">Total: {mt(total)}</span>
        <button onClick={guardar} disabled={pendente} className="rounded-md bg-foreground px-4 py-2 text-background">
          {pendente ? "A guardar…" : "Guardar rascunho"}
        </button>
      </div>
      {erro && <p className="text-red-600">{erro}</p>}
    </div>
  );
}
