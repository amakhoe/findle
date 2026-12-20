export function kz(valor: number | string | null | undefined, moeda = "AOA") {
  return new Intl.NumberFormat("pt-AO", { style: "currency", currency: moeda }).format(Number(valor ?? 0));
}

export const tiposDocumento: Record<string, string> = {
  FT: "Fatura",
  FR: "Fatura-recibo",
  RC: "Recibo",
  NC: "Nota de crédito",
  ND: "Nota de débito",
  PP: "Pró-forma",
};

export const estados: Record<string, string> = {
  draft: "Rascunho",
  issued: "Emitido",
  cancelled: "Anulado",
};
