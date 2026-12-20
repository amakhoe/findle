"use server";

import { revalidatePath } from "next/cache";
import { requireInstitution } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import type { Estado } from "../documentos/actions";

const texto = (f: FormData, k: string) => {
  const v = String(f.get(k) ?? "").trim();
  return v || null;
};

export async function guardarInstituicao(_: Estado, f: FormData): Promise<Estado> {
  const { eAdmin } = await requireInstitution();
  if (!eAdmin) return { erro: "Só administradores podem alterar a instituição." };
  const supabase = await createServerSupabase();
  // org_id é preenchido pela base de dados a partir do token
  const { error } = await supabase.from("institutions").upsert({
    legal_name: texto(f, "legal_name"),
    trade_name: texto(f, "trade_name"),
    tax_id: texto(f, "tax_id"),
    address: texto(f, "address"),
    city: texto(f, "city"),
    email: texto(f, "email"),
    phone: texto(f, "phone"),
  });
  if (error) return { erro: error.message };
  revalidatePath("/instituicao");
  return { ok: "Dados guardados." };
}

export async function criarSerie(_: Estado, f: FormData): Promise<Estado> {
  const { eAdmin } = await requireInstitution();
  if (!eAdmin) return { erro: "Só administradores podem criar séries." };
  const supabase = await createServerSupabase();
  const code = texto(f, "code") ?? String(new Date().getFullYear());
  const { error } = await supabase.from("document_series").insert({
    doc_type: texto(f, "doc_type"),
    code,
    year: Number(f.get("year") ?? new Date().getFullYear()),
  });
  if (error) return { erro: error.code === "23505" ? "Essa série já existe." : error.message };
  revalidatePath("/instituicao");
  return { ok: "Série criada." };
}

export async function criarImposto(_: Estado, f: FormData): Promise<Estado> {
  const { eAdmin } = await requireInstitution();
  if (!eAdmin) return { erro: "Só administradores podem configurar impostos." };
  const supabase = await createServerSupabase();
  const { error } = await supabase.from("taxes").insert({
    code: texto(f, "code"),
    description: texto(f, "description"),
    rate: Number(f.get("rate")),
    exemption_reason: texto(f, "exemption_reason"),
  });
  if (error) return { erro: error.message };
  revalidatePath("/instituicao");
  return { ok: "Imposto criado." };
}

export async function criarCliente(_: Estado, f: FormData): Promise<Estado> {
  const { podeEmitir } = await requireInstitution();
  if (!podeEmitir) return { erro: "Sem permissão para criar clientes." };
  const supabase = await createServerSupabase();
  const { error } = await supabase.from("customers").insert({
    name: texto(f, "name"),
    tax_id: texto(f, "tax_id"),
    email: texto(f, "email"),
    phone: texto(f, "phone"),
    address: texto(f, "address"),
  });
  if (error) return { erro: error.message };
  revalidatePath("/clientes");
  return { ok: "Cliente criado." };
}

export async function carregarTaxasMocambique(): Promise<Estado> {
  const { eAdmin } = await requireInstitution();
  if (!eAdmin) return { erro: "Só administradores podem configurar impostos." };
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("load_mozambique_taxes");
  if (error) return { erro: error.message };
  revalidatePath("/instituicao");
  return { ok: data?.length ? "IVA 16% e 5% adicionados." : "As taxas já estavam configuradas." };
}
