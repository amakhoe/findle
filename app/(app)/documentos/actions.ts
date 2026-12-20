"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireInstitution } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";

export type Estado = { erro?: string; ok?: string } | undefined;

export type LinhaInput = {
  description: string;
  quantity: number;
  unit_price: number;
  discount_pct: number;
  tax_rate: number;
  exemption_reason?: string;
};

export type RascunhoInput = {
  series_id: string;
  customer_id: string | null;
  issue_date: string;
  due_date?: string | null;
  notes?: string;
  source_document_id?: string | null;
  lines: LinhaInput[];
};

// O org_id nunca vem do cliente: a base de dados preenche-o a partir do token
// (default private.org_id()) e o RLS recusa qualquer outro valor.
export async function criarRascunho(input: RascunhoInput): Promise<Estado> {
  await requireInstitution();
  if (!input.lines.length) return { erro: "Adicione pelo menos uma linha." };

  const supabase = await createServerSupabase();

  let cliente: { name: string; tax_id: string | null; address: string | null } | null = null;
  if (input.customer_id) {
    const { data } = await supabase
      .from("customers")
      .select("name, tax_id, address")
      .eq("id", input.customer_id)
      .single();
    if (!data) return { erro: "Cliente não encontrado." };
    cliente = data;
  }

  const { data: doc, error } = await supabase
    .from("documents")
    .insert({
      series_id: input.series_id,
      customer_id: input.customer_id,
      customer_name: cliente?.name ?? null,
      customer_tax_id: cliente?.tax_id ?? null,
      customer_address: cliente?.address ?? null,
      issue_date: input.issue_date,
      due_date: input.due_date || null,
      notes: input.notes || null,
      source_document_id: input.source_document_id || null,
    })
    .select("id")
    .single();
  if (error || !doc) return { erro: error?.message ?? "Não foi possível criar o documento." };

  const { error: erroLinhas } = await supabase.from("document_lines").insert(
    input.lines.map((l, i) => ({
      document_id: doc.id,
      position: i + 1,
      description: l.description,
      quantity: l.quantity,
      unit_price: l.unit_price,
      discount_pct: l.discount_pct,
      tax_rate: l.tax_rate,
      exemption_reason: l.tax_rate > 0 ? null : l.exemption_reason || null,
    })),
  );
  if (erroLinhas) {
    await supabase.from("documents").delete().eq("id", doc.id);
    return { erro: erroLinhas.message };
  }

  revalidatePath("/documentos");
  redirect("/documentos");
}

export async function emitirDocumento(_: Estado, form: FormData): Promise<Estado> {
  const { podeEmitir } = await requireInstitution();
  if (!podeEmitir) return { erro: "Sem permissão para emitir documentos." };

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .rpc("issue_document", { p_document_id: String(form.get("id")) })
    .single<{ full_number: string }>();
  if (error) return { erro: error.message };

  revalidatePath("/documentos");
  return { ok: `Emitido: ${data.full_number}` };
}

export async function anularDocumento(_: Estado, form: FormData): Promise<Estado> {
  const { eAdmin } = await requireInstitution();
  if (!eAdmin) return { erro: "Só administradores podem anular documentos." };

  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("cancel_document", {
    p_document_id: String(form.get("id")),
    p_reason: String(form.get("motivo") ?? ""),
  });
  if (error) return { erro: error.message };

  revalidatePath("/documentos");
  return { ok: "Documento anulado." };
}
