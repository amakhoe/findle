import { OrganizationProfile } from "@clerk/nextjs";
import { Suspense } from "react";

// Convites, papéis (admin, contabilista, membro) e remoção de utilizadores são
// geridos pelo Clerk. Só administradores da instituição podem alterá-los.
export default function Page() {
  return (
    <Suspense>
      <OrganizationProfile path="/utilizadores" routing="path" />
    </Suspense>
  );
}
