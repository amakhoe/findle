import "server-only";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

export type Papel = "org:admin" | "org:contabilista" | "org:member";

/**
 * Exige sessão iniciada e uma instituição (organização Clerk) ativa.
 * Devolve o org_id a partir da sessão — nunca de dados enviados pelo cliente.
 */
export async function requireInstitution() {
  const session = await auth.protect();
  if (!session.orgId) redirect("/selecionar-instituicao");
  return {
    userId: session.userId,
    orgId: session.orgId,
    orgSlug: session.orgSlug,
    papel: session.orgRole as Papel,
    podeEmitir: session.has({ role: "org:admin" }) || session.has({ role: "org:contabilista" }),
    eAdmin: session.has({ role: "org:admin" }),
  };
}
