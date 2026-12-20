import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { estados, tiposDocumento } from "../format.ts";

export type DadosFactura = {
  documento: {
    doc_type: string;
    status: "draft" | "issued" | "cancelled";
    full_number: string | null;
    issue_date: string;
    due_date: string | null;
    currency: string;
    net_total: number | string;
    tax_total: number | string;
    gross_total: number | string;
    notes: string | null;
    hash: string | null;
    cancel_reason: string | null;
    customer_name: string | null;
    customer_tax_id: string | null;
    customer_address: string | null;
    source_full_number?: string | null;
  };
  emissor: {
    nome: string;
    nuit: string;
    morada: string | null;
    email?: string | null;
    telefone?: string | null;
  };
  linhas: {
    description: string;
    quantity: number | string;
    unit_price: number | string;
    discount_pct: number | string;
    tax_rate: number | string;
    exemption_reason: string | null;
    net_amount: number | string;
    tax_amount: number | string;
  }[];
};

const n = (v: number | string | null | undefined) => Number(v ?? 0);

// Agrupamento sempre ativo (1 500,00 e não 1500,00) e moeda pelo código (MZN)
function numero(v: number | string, casas = 2, minimo = casas) {
  return new Intl.NumberFormat("pt-MZ", {
    minimumFractionDigits: minimo,
    maximumFractionDigits: casas,
    useGrouping: "always",
  }).format(n(v));
}

function dinheiro(v: number | string, moeda: string) {
  return `${numero(v)} ${moeda}`;
}

function percentagem(v: number | string) {
  return `${numero(v, 2, 0)}%`;
}

function data(iso: string | null) {
  if (!iso) return "—";
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
}

/** Resumo do imposto por taxa (ex.: base e IVA a 16%, base e IVA a 5%, isentos). */
export function resumoImposto(linhas: DadosFactura["linhas"]) {
  const porTaxa = new Map<string, { taxa: number; motivo: string | null; base: number; imposto: number }>();
  for (const l of linhas) {
    const taxa = n(l.tax_rate);
    const chave = `${taxa}|${taxa === 0 ? (l.exemption_reason ?? "") : ""}`;
    const atual = porTaxa.get(chave) ?? { taxa, motivo: taxa === 0 ? l.exemption_reason : null, base: 0, imposto: 0 };
    atual.base += n(l.net_amount);
    atual.imposto += n(l.tax_amount);
    porTaxa.set(chave, atual);
  }
  return [...porTaxa.values()].sort((a, b) => b.taxa - a.taxa);
}

const s = StyleSheet.create({
  pagina: { padding: 36, fontSize: 9, fontFamily: "Helvetica", color: "#111" },
  linha: { flexDirection: "row" },
  entre: { flexDirection: "row", justifyContent: "space-between" },
  emissorNome: { fontSize: 14, fontFamily: "Helvetica-Bold", marginBottom: 2 },
  cinza: { color: "#555" },
  titulo: { fontSize: 16, fontFamily: "Helvetica-Bold", textAlign: "right" },
  caixa: { border: "1pt solid #ccc", padding: 8, borderRadius: 3 },
  rotulo: { fontSize: 7, color: "#666", textTransform: "uppercase", marginBottom: 2 },
  negrito: { fontFamily: "Helvetica-Bold" },
  tabelaCab: {
    flexDirection: "row",
    backgroundColor: "#f0f0f0",
    borderBottom: "1pt solid #999",
    paddingVertical: 4,
    fontFamily: "Helvetica-Bold",
    fontSize: 8,
  },
  tabelaLinha: { flexDirection: "row", borderBottom: "0.5pt solid #ddd", paddingVertical: 4 },
  cDesc: { flex: 4, paddingHorizontal: 4 },
  cQtd: { flex: 1, textAlign: "right", paddingHorizontal: 4 },
  cPreco: { flex: 1.6, textAlign: "right", paddingHorizontal: 4 },
  cDescPct: { flex: 0.9, textAlign: "right", paddingHorizontal: 4 },
  cIva: { flex: 0.9, textAlign: "right", paddingHorizontal: 4 },
  cTotal: { flex: 1.8, textAlign: "right", paddingHorizontal: 4 },
  totalLinha: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  totalFinal: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderTop: "1pt solid #111",
    marginTop: 4,
    paddingTop: 4,
    fontSize: 11,
    fontFamily: "Helvetica-Bold",
  },
  marca: {
    position: "absolute",
    top: 330,
    left: 0,
    right: 0,
    textAlign: "center",
    fontSize: 60,
    color: "#d33",
    opacity: 0.15,
    transform: "rotate(-30deg)",
    fontFamily: "Helvetica-Bold",
  },
  rodape: {
    position: "absolute",
    bottom: 24,
    left: 36,
    right: 36,
    fontSize: 7,
    color: "#666",
    borderTop: "0.5pt solid #ccc",
    paddingTop: 4,
  },
});

export function Factura({ documento: d, emissor, linhas }: DadosFactura) {
  const tipo = tiposDocumento[d.doc_type] ?? d.doc_type;
  const resumo = resumoImposto(linhas);
  const marca =
    d.status === "draft" ? "RASCUNHO" : d.status === "cancelled" ? "ANULADO" : d.doc_type === "PP" ? "PRÓ-FORMA" : null;

  return (
    <Document title={`${tipo} ${d.full_number ?? "rascunho"}`} author={emissor.nome} language="pt-MZ">
      <Page size="A4" style={s.pagina}>
        {marca && <Text style={s.marca} fixed>{marca}</Text>}

        {/* Cabeçalho: emissor e identificação do documento */}
        <View style={[s.entre, { marginBottom: 18 }]}>
          <View style={{ maxWidth: "55%" }}>
            <Text style={s.emissorNome}>{emissor.nome}</Text>
            <Text>NUIT: {emissor.nuit}</Text>
            {emissor.morada && <Text style={s.cinza}>{emissor.morada}</Text>}
            {emissor.telefone && <Text style={s.cinza}>Tel.: {emissor.telefone}</Text>}
            {emissor.email && <Text style={s.cinza}>{emissor.email}</Text>}
          </View>
          <View>
            <Text style={s.titulo}>{tipo}</Text>
            <Text style={[s.negrito, { textAlign: "right", fontSize: 11 }]}>
              {d.full_number ?? "Sem número (rascunho)"}
            </Text>
            <Text style={{ textAlign: "right" }}>Original</Text>
          </View>
        </View>

        {/* Cliente e datas */}
        <View style={[s.linha, { gap: 10, marginBottom: 14 }]}>
          <View style={[s.caixa, { flex: 2 }]}>
            <Text style={s.rotulo}>Cliente</Text>
            <Text style={s.negrito}>{d.customer_name ?? "Consumidor final"}</Text>
            <Text>NUIT: {d.customer_tax_id ?? "—"}</Text>
            {d.customer_address && <Text style={s.cinza}>{d.customer_address}</Text>}
          </View>
          <View style={[s.caixa, { flex: 1 }]}>
            <Text style={s.rotulo}>Data de emissão</Text>
            <Text>{data(d.issue_date)}</Text>
            {d.due_date && (
              <>
                <Text style={[s.rotulo, { marginTop: 4 }]}>Vencimento</Text>
                <Text>{data(d.due_date)}</Text>
              </>
            )}
            {d.source_full_number && (
              <>
                <Text style={[s.rotulo, { marginTop: 4 }]}>Documento de origem</Text>
                <Text>{d.source_full_number}</Text>
              </>
            )}
            <Text style={[s.rotulo, { marginTop: 4 }]}>Moeda</Text>
            <Text>{d.currency}</Text>
          </View>
        </View>

        {/* Linhas */}
        <View style={s.tabelaCab} fixed>
          <Text style={s.cDesc}>Descrição</Text>
          <Text style={s.cQtd}>Qtd.</Text>
          <Text style={s.cPreco}>Preço unit.</Text>
          <Text style={s.cDescPct}>Desc.</Text>
          <Text style={s.cIva}>IVA</Text>
          <Text style={s.cTotal}>Valor s/ IVA</Text>
        </View>
        {linhas.map((l, i) => (
          <View key={i} style={s.tabelaLinha} wrap={false}>
            <View style={s.cDesc}>
              <Text>{l.description}</Text>
              {n(l.tax_rate) === 0 && l.exemption_reason && (
                <Text style={[s.cinza, { fontSize: 7 }]}>Isento: {l.exemption_reason}</Text>
              )}
            </View>
            <Text style={s.cQtd}>{numero(l.quantity, 3, 0)}</Text>
            <Text style={s.cPreco}>{numero(l.unit_price)}</Text>
            <Text style={s.cDescPct}>{n(l.discount_pct) ? percentagem(l.discount_pct) : "—"}</Text>
            <Text style={s.cIva}>{percentagem(l.tax_rate)}</Text>
            <Text style={s.cTotal}>{numero(l.net_amount)}</Text>
          </View>
        ))}

        {/* Resumo do IVA e totais */}
        <View style={[s.entre, { marginTop: 14 }]} wrap={false}>
          <View style={{ width: "50%" }}>
            <Text style={s.rotulo}>Resumo do IVA</Text>
            <View style={[s.tabelaCab, { fontSize: 7 }]}>
              <Text style={{ flex: 1, paddingHorizontal: 4 }}>Taxa</Text>
              <Text style={{ flex: 1.5, textAlign: "right", paddingHorizontal: 4 }}>Base</Text>
              <Text style={{ flex: 1.5, textAlign: "right", paddingHorizontal: 4 }}>IVA</Text>
            </View>
            {resumo.map((r) => (
              <View key={`${r.taxa}${r.motivo}`} style={s.tabelaLinha}>
                <Text style={{ flex: 1, paddingHorizontal: 4 }}>
                  {r.taxa === 0 ? "Isento" : percentagem(r.taxa)}
                </Text>
                <Text style={{ flex: 1.5, textAlign: "right", paddingHorizontal: 4 }}>{numero(r.base)}</Text>
                <Text style={{ flex: 1.5, textAlign: "right", paddingHorizontal: 4 }}>{numero(r.imposto)}</Text>
              </View>
            ))}
          </View>
          <View style={{ width: "40%" }}>
            <View style={s.totalLinha}>
              <Text>Total sem IVA</Text>
              <Text>{dinheiro(d.net_total, d.currency)}</Text>
            </View>
            <View style={s.totalLinha}>
              <Text>Total IVA</Text>
              <Text>{dinheiro(d.tax_total, d.currency)}</Text>
            </View>
            <View style={s.totalFinal}>
              <Text>Total a pagar</Text>
              <Text>{dinheiro(d.gross_total, d.currency)}</Text>
            </View>
          </View>
        </View>

        {d.notes && (
          <View style={{ marginTop: 14 }}>
            <Text style={s.rotulo}>Observações</Text>
            <Text>{d.notes}</Text>
          </View>
        )}
        {d.status === "cancelled" && (
          <Text style={{ marginTop: 10, color: "#b00" }}>
            Documento {estados.cancelled.toLowerCase()}. Motivo: {d.cancel_reason}
          </Text>
        )}
        {d.doc_type === "PP" && (
          <Text style={{ marginTop: 10 }}>Este documento não serve de factura.</Text>
        )}

        <View style={s.rodape} fixed>
          <View style={s.entre}>
            <Text>
              {d.status === "draft"
                ? "Rascunho — sem valor fiscal."
                : `Processado por computador · Código de integridade ${d.hash?.slice(0, 4).toUpperCase()}-${d.hash?.slice(-4).toUpperCase()}`}
            </Text>
            <Text render={({ pageNumber, totalPages }) => `Página ${pageNumber} de ${totalPages}`} />
          </View>
        </View>
      </Page>
    </Document>
  );
}
