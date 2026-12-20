export function mt(valor: number | string | null | undefined, moeda = "MZN") {
  return new Intl.NumberFormat("pt-MZ", { style: "currency", currency: moeda }).format(Number(valor ?? 0));
}

export const tiposDocumento: Record<string, string> = {
  FT: "Factura",
  FR: "Factura-recibo",
  RC: "Recibo",
  NC: "Nota de crédito",
  ND: "Nota de débito",
  PP: "Factura pró-forma",
};

export const estados: Record<string, string> = {
  draft: "Rascunho",
  issued: "Emitido",
  cancelled: "Anulado",
};
