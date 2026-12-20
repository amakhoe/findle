import "server-only";
import { auth } from "@clerk/nextjs/server";
import { createClient } from "@supabase/supabase-js";

/**
 * Cliente Supabase do lado do servidor, autenticado com o token de sessão do
 * Clerk do utilizador atual. O Supabase valida o token (Third-Party Auth) e o
 * RLS usa a organização ativa (claim "o.id") para isolar cada instituição.
 *
 * Nunca use aqui a chave service_role: ela ignora o RLS.
 */
export async function createServerSupabase() {
  const { getToken } = await auth();
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { accessToken: async () => (await getToken()) ?? null },
  );
}
