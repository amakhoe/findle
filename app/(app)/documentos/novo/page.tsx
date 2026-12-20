import { Suspense } from "react";
import { requireInstitution } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { FormularioDocumento } from "./formulario";

export default function Page() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Novo documento</h1>
      <Suspense fallback={<p>A carregar…</p>}>
        <Conteudo />
      </Suspense>
    </div>
  );
}

async function Conteudo() {
  await requireInstitution();
  const supabase = await createServerSupabase();
  const [series, clientes, taxas, emitidos] = await Promise.all([
    supabase.from("document_series").select("id, doc_type, code").eq("active", true).order("doc_type"),
    supabase.from("customers").select("id, name, tax_id").order("name"),
    supabase.from("taxes").select("code, rate, exemption_reason").eq("active", true).order("rate", { ascending: false }),
    supabase
      .from("documents")
      .select("id, full_number")
      .eq("status", "issued")
      .in("doc_type", ["FT", "FR"])
      .order("issued_at", { ascending: false })
      .limit(200),
  ]);

  if (!series.data?.length) {
    return <p>Crie primeiro uma série de documentos na página Instituição.</p>;
  }
  return (
    <FormularioDocumento
      series={series.data}
      clientes={clientes.data ?? []}
      taxas={taxas.data ?? []}
      origens={emitidos.data ?? []}
    />
  );
}
