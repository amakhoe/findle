import { renderToBuffer } from "@react-pdf/renderer";
import { Factura, type DadosFactura } from "./factura.tsx";

export function renderFactura(dados: DadosFactura) {
  return renderToBuffer(<Factura {...dados} />);
}
