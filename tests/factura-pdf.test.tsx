// Gera PDFs de exemplo e verifica o conteúdo obrigatório de uma factura em
// Moçambique: emissor e NUIT, cliente e NUIT, número, data, linhas, taxa e
// valor do IVA, totais.
// Correr: npm run test:pdf   (guarda os PDFs em tests/out/ para ver à mão)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { DadosFactura } from "../lib/pdf/factura.tsx";
import { resumoImposto } from "../lib/pdf/factura.tsx";
import { renderFactura } from "../lib/pdf/render.tsx";

const OUT = join(import.meta.dirname, "out");
mkdirSync(OUT, { recursive: true });

function texto(pdf: Buffer, nome: string) {
  const ficheiro = join(OUT, `${nome}.pdf`);
  writeFileSync(ficheiro, pdf);
  try {
    return execFileSync("pdftotext", ["-layout", ficheiro, "-"], { encoding: "utf8" });
  } catch {
    return null; // pdftotext não instalado: só se valida o cabeçalho
  }
}

/** Texto em ordem de conteúdo: inclui a marca de água rodada. */
function bruto(nome: string) {
  return execFileSync("pdftotext", ["-raw", join(OUT, `${nome}.pdf`), "-"], { encoding: "utf8" });
}

const linha = (description: string, quantity: number, unit_price: number, tax_rate: number, exemption_reason: string | null = null) => {
  const net = Math.round(quantity * unit_price * 100) / 100;
  return {
    description, quantity, unit_price, discount_pct: 0, tax_rate, exemption_reason,
    net_amount: net, tax_amount: Math.round(net * tax_rate) / 100,
  };
};

const base: DadosFactura = {
  emissor: { nome: "Serviços Exemplo, Lda.", nuit: "400000001", morada: "Av. 24 de Julho, 100, Maputo", telefone: "+258 84 000 0000" },
  documento: {
    doc_type: "FT", status: "issued", full_number: "FT 2026/15", issue_date: "2026-12-20", due_date: "2027-01-19",
    currency: "MZN", net_total: 0, tax_total: 0, gross_total: 0, notes: "Pagamento por transferência.",
    hash: "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f9c",
    cancel_reason: null, customer_name: "Cliente Exemplo, SA", customer_tax_id: "400000099",
    customer_address: "Rua da Resistência, 5, Matola",
  },
  linhas: [
    linha("Consultoria financeira — Dezembro", 10, 2500, 16),
    linha("Serviço médico em clínica privada", 2, 1500, 5),
    linha("Formação profissional", 1, 4000, 0, "Art. X do CIVA (exemplo)"),
  ],
};
const totais = (l: DadosFactura["linhas"]) => {
  const net = l.reduce((t, x) => t + Number(x.net_amount), 0);
  const tax = l.reduce((t, x) => t + Number(x.tax_amount), 0);
  return { net_total: net, tax_total: tax, gross_total: net + tax };
};
Object.assign(base.documento, totais(base.linhas));

test("factura emitida tem todos os elementos obrigatórios", async () => {
  const pdf = await renderFactura(base);
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
  const t = texto(pdf, "factura-emitida");
  if (!t) return;
  for (const esperado of [
    "Serviços Exemplo, Lda.", "NUIT: 400000001", "Av. 24 de Julho, 100, Maputo",
    "Cliente Exemplo, SA", "NUIT: 400000099",
    "Factura", "FT 2026/15", "20/12/2026", "19/01/2027",
    "Consultoria financeira", "16%", "5%", "Isento",
    "RESUMO DO IVA", "Total sem IVA", "Total IVA", "Total a pagar",
    "Processado por computador", "A1B2-8F9C",
  ]) {
    assert.ok(t.includes(esperado), `falta "${esperado}" no PDF`);
  }
  // 25 000 + 3 000 + 4 000 = 32 000 sem IVA; IVA 4 000 + 150 = 4 150
  assert.match(t, /32\s000,00 MZN/);
  assert.match(t, /4\s150,00 MZN/);
  assert.match(t, /36\s150,00 MZN/);
  assert.match(t, /2\s500,00/); // preço unitário com casas decimais e agrupado
  assert.ok(!bruto("factura-emitida").includes("RASCUNHO"));
});

test("rascunho e documento anulado ficam marcados", async () => {
  const rascunho = texto(
    await renderFactura({ ...base, documento: { ...base.documento, status: "draft", full_number: null, hash: null } }),
    "factura-rascunho",
  );
  if (rascunho) {
    assert.ok(bruto("factura-rascunho").includes("RASCUNHO"));
    assert.ok(rascunho.includes("Sem número (rascunho)"));
    assert.ok(rascunho.includes("sem valor fiscal"));
    assert.ok(!rascunho.includes("Processado por computador"));
  }
  const anulado = texto(
    await renderFactura({ ...base, documento: { ...base.documento, status: "cancelled", cancel_reason: "Erro no valor" } }),
    "factura-anulada",
  );
  if (anulado) {
    assert.ok(bruto("factura-anulada").includes("ANULADO"));
    assert.ok(anulado.includes("Motivo: Erro no valor"));
  }
});

test("nota de crédito mostra o documento de origem", async () => {
  const t = texto(
    await renderFactura({
      ...base,
      documento: { ...base.documento, doc_type: "NC", full_number: "NC 2026/1", source_full_number: "FT 2026/15" },
    }),
    "nota-credito",
  );
  if (!t) return;
  assert.ok(t.includes("Nota de crédito"));
  assert.ok(t.includes("DOCUMENTO DE ORIGEM"));
  assert.ok(t.includes("FT 2026/15"));
});

test("muitas linhas passam para várias páginas com numeração", async () => {
  const linhas = Array.from({ length: 60 }, (_, i) => linha(`Artigo ${i + 1}`, 1, 100, 16));
  const t = texto(
    await renderFactura({ ...base, linhas, documento: { ...base.documento, ...totais(linhas) } }),
    "factura-longa",
  );
  if (!t) return;
  assert.ok(t.includes("Página 1 de 2") || t.includes("Página 1 de 3"));
  assert.ok(t.includes("Artigo 60"));
});

test("resumo do IVA agrupa por taxa", () => {
  const r = resumoImposto(base.linhas);
  assert.deepEqual(
    r.map((x) => [x.taxa, x.base, x.imposto]),
    [[16, 25000, 4000], [5, 3000, 150], [0, 4000, 0]],
  );
});
