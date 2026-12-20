import { OrganizationList } from "@clerk/nextjs";
import { Suspense } from "react";

// Mostrado a quem tem sessão iniciada mas nenhuma instituição ativa.
export default function Page() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-6">
      <h1 className="text-xl font-semibold">Escolha ou crie a sua instituição</h1>
      <Suspense>
        <OrganizationList
          hidePersonal
          afterSelectOrganizationUrl="/painel"
          afterCreateOrganizationUrl="/instituicao"
        />
      </Suspense>
    </main>
  );
}
