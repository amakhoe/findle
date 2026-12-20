import { Suspense } from "react";
import { requireInstitution } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { Campo, FormAcao } from "@/lib/form-acao";
import { criarCliente } from "../instituicao/actions";

export default function Page() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Clientes</h1>
      <Suspense fallback={<p>A carregar…</p>}>
        <Conteudo />
      </Suspense>
    </div>
  );
}

async function Conteudo() {
  const { podeEmitir } = await requireInstitution();
  const supabase = await createServerSupabase();
  const { data } = await supabase.from("customers").select("id, name, tax_id, email, phone").order("name");

  return (
    <>
      {podeEmitir && (
        <FormAcao acao={criarCliente} botao="Adicionar cliente">
          <Campo label="Nome" name="name" required />
          <Campo label="NUIT" name="tax_id" />
          <Campo label="Email" name="email" type="email" />
          <Campo label="Telefone" name="phone" />
          <Campo label="Morada" name="address" />
        </FormAcao>
      )}
      <table className="w-full text-sm">
        <thead className="text-left text-zinc-500">
          <tr><th className="py-2">Nome</th><th>NUIT</th><th>Email</th><th>Telefone</th></tr>
        </thead>
        <tbody>
          {data?.map((c) => (
            <tr key={c.id} className="border-t">
              <td className="py-2">{c.name}</td><td>{c.tax_id}</td><td>{c.email}</td><td>{c.phone}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
