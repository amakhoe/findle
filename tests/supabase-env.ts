// Simula, sobre PGlite (Postgres em WebAssembly), o que o Supabase tem e a
// migração usa: os papéis anon/authenticated e auth.jwt(), que lê as claims
// do token tal como o PostgREST as deixa em request.jwt.claims.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";

const MIGRATIONS = join(import.meta.dirname, "..", "supabase", "migrations");

export type Claims = Record<string, unknown> | null;

export async function createDatabase() {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    grant usage on schema auth to anon, authenticated;
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
    $$;
    grant usage on schema public to anon, authenticated;
  `);
  // ficheiros que só fazem sentido no Supabase real (Storage) são ignorados
  const files = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql") && !f.includes("storage"))
    .sort();
  for (const f of files) await db.exec(readFileSync(join(MIGRATIONS, f), "utf8"));

  /** Corre `fn` como um pedido do PostgREST com este token. */
  async function as<T>(claims: Claims, fn: (q: typeof db.query) => Promise<T>) {
    const role = claims ? "authenticated" : "anon";
    return db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify(claims ?? {}),
      ]);
      await tx.exec(`set local role ${role}`);
      return fn(tx.query.bind(tx) as typeof db.query);
    });
  }

  return { db, as };
}

/** Token de sessão do Clerk (formato v2) para um utilizador numa organização. */
export function clerkToken(userId: string, orgId: string | null, role = "admin") {
  return {
    sub: userId,
    role: "authenticated",
    iss: "https://exemplo.clerk.accounts.dev",
    v: 2,
    ...(orgId ? { o: { id: orgId, rol: role, slg: orgId } } : {}),
  };
}
