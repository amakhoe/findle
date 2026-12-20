import { requireInstitution } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { renderFactura } from "@/lib/pdf/render";
import type { DadosFactura } from "@/lib/pdf/factura";

// GET /documentos/<id>/pdf
// O documento é lido com o token do utilizador: o RLS só o devolve se for da
// instituição ativa. Para qualquer outro id a resposta é 404, sem revelar se
// o documento existe noutra instituição.
export async function GET(_req: Request, ctx: RouteContext<"/documentos/[id]/pdf">) {
  await requireInstitution();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Não encontrado", { status: 404 });

  const supabase = await createServerSupabase();
  const { data: doc } = await supabase.from("documents").select("*").eq("id", id).maybeSingle();
  if (!doc) return new Response("Não encontrado", { status: 404 });

  const [linhas, origem, inst] = await Promise.all([
    supabase
      .from("document_lines")
      .select("description, quantity, unit_price, discount_pct, tax_rate, exemption_reason, net_amount, tax_amount")
      .eq("document_id", id)
      .order("position"),
    doc.source_document_id
      ? supabase.from("documents").select("full_number").eq("id", doc.source_document_id).maybeSingle()
      : Promise.resolve({ data: null }),
    // documentos emitidos usam a cópia do emissor guardada na emissão;
    // rascunhos usam o perfil atual da instituição
    doc.status === "draft"
      ? supabase.from("institutions").select("legal_name, tax_id, address, city, email, phone").maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const emissor: DadosFactura["emissor"] =
    doc.status === "draft"
      ? {
          nome: inst.data?.legal_name ?? "Instituição sem dados fiscais",
          nuit: inst.data?.tax_id ?? "—",
          morada: [inst.data?.address, inst.data?.city].filter(Boolean).join(", ") || null,
          email: inst.data?.email,
          telefone: inst.data?.phone,
        }
      : { nome: doc.issuer_name, nuit: doc.issuer_tax_id, morada: doc.issuer_address };

  const pdf = await renderFactura({
    documento: { ...doc, source_full_number: origem.data?.full_number ?? null },
    emissor,
    linhas: linhas.data ?? [],
  });

  const nome = (doc.full_number ?? `rascunho-${id.slice(0, 8)}`).replace(/[^\w.-]+/g, "_");
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${nome}.pdf"`,
      // contém dados fiscais de uma instituição: nunca em caches partilhadas
      "Cache-Control": "private, no-store",
    },
  });
}
