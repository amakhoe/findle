import { Suspense } from "react";
import { requireInstitution } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { tiposDocumento } from "@/lib/format";
import { Campo, FormAcao } from "@/lib/form-acao";
import { carregarTaxasMocambique, criarImposto, criarSerie, guardarInstituicao } from "./actions";

export default function Page() {
  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-2xl font-semibold">Instituição</h1>
      <Suspense fallback={<p>A carregar…</p>}>
        <Conteudo />
      </Suspense>
    </div>
  );
}

async function Conteudo() {
  const { eAdmin } = await requireInstitution();
  const supabase = await createServerSupabase();
  const [inst, series, taxas] = await Promise.all([
    supabase.from("institutions").select("*").maybeSingle(),
    supabase.from("document_series").select("*").order("doc_type"),
    supabase.from("taxes").select("*").order("code"),
  ]);
  const i = inst.data;

  return (
    <>
      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">Dados fiscais</h2>
        {!i && <p className="text-sm text-amber-700">Preencha os dados fiscais antes de emitir documentos.</p>}
        {eAdmin ? (
          <FormAcao acao={guardarInstituicao} botao="Guardar">
            <Campo label="Denominação social" name="legal_name" required defaultValue={i?.legal_name} />
            <Campo label="Nome comercial" name="trade_name" defaultValue={i?.trade_name ?? ""} />
            <Campo label="NUIT" name="tax_id" required pattern="[0-9]{9}" title="9 dígitos" defaultValue={i?.tax_id} />
            <Campo label="Morada" name="address" required defaultValue={i?.address ?? ""} />
            <Campo label="Cidade" name="city" defaultValue={i?.city ?? ""} />
            <Campo label="Email" name="email" type="email" defaultValue={i?.email ?? ""} />
            <Campo label="Telefone" name="phone" defaultValue={i?.phone ?? ""} />
          </FormAcao>
        ) : (
          <p className="text-sm">{i?.legal_name} — NUIT {i?.tax_id}</p>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">Séries de documentos</h2>
        <ul className="text-sm">
          {series.data?.map((s) => (
            <li key={s.id}>
              {tiposDocumento[s.doc_type]} {s.code} — próximo número {s.next_number}
              {!s.active && " (inativa)"}
            </li>
          ))}
        </ul>
        {eAdmin && (
          <FormAcao acao={criarSerie} botao="Criar série">
            <label className="flex flex-col gap-1">Tipo
              <select name="doc_type" className="rounded border px-2 py-1">
                {Object.entries(tiposDocumento).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <Campo label="Código" name="code" placeholder={String(new Date().getFullYear())} />
            <Campo label="Ano" name="year" type="number" defaultValue={new Date().getFullYear()} />
          </FormAcao>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">Impostos</h2>
        <ul className="text-sm">
          {taxas.data?.map((t) => (
            <li key={t.id}>{t.code} — {t.description} ({t.rate}%){t.exemption_reason && ` · ${t.exemption_reason}`}</li>
          ))}
        </ul>
        {eAdmin && (
          <FormAcao acao={carregarTaxasMocambique} botao="Carregar IVA de Moçambique (16% e 5%)">
            <span className="text-zinc-500">Isenções: acrescente-as abaixo com o artigo do CIVA aplicável.</span>
          </FormAcao>
        )}
        {eAdmin && (
          <FormAcao acao={criarImposto} botao="Adicionar imposto">
            <Campo label="Código" name="code" required placeholder="IVA16" />
            <Campo label="Descrição" name="description" required placeholder="IVA taxa geral" />
            <Campo label="Taxa %" name="rate" type="number" step="0.01" required />
            <Campo label="Motivo de isenção (se 0%)" name="exemption_reason" />
          </FormAcao>
        )}
      </section>
    </>
  );
}
