// Testes de isolamento entre instituições e de integridade fiscal.
// Correr: npm run test:db
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { clerkToken, createDatabase } from "./supabase-env.ts";

const A = "org_instituicao_a";
const B = "org_instituicao_b";
const adminA = clerkToken("user_admin_a", A, "admin");
const contabA = clerkToken("user_contab_a", A, "contabilista");
const membroA = clerkToken("user_membro_a", A, "member");
const adminB = clerkToken("user_admin_b", B, "admin");
const semOrg = clerkToken("user_sem_org", null);

let env: Awaited<ReturnType<typeof createDatabase>>;
const ids: Record<string, string> = {};

async function rejects(p: Promise<unknown>, pattern: RegExp) {
  await assert.rejects(p, (e: Error) => {
    assert.match(e.message, pattern);
    return true;
  });
}

/** Cria a configuração mínima de uma instituição e devolve os ids. */
async function seed(token: typeof adminA, prefix: string) {
  return env.as(token, async (q) => {
    await q(`insert into institutions (legal_name, tax_id, address, city) values ($1, $2, $3, 'Maputo')`, [
      `Instituição ${prefix}`,
      prefix === "A" ? "400000001" : "400000002",
      `Av. 24 de Julho, ${prefix}`,
    ]);
    const serie = await q<{ id: string }>(
      `insert into document_series (doc_type, code, year) values ('FT', '2026', 2026) returning id`,
    );
    const serieNC = await q<{ id: string }>(
      `insert into document_series (doc_type, code, year) values ('NC', '2026', 2026) returning id`,
    );
    const cliente = await q<{ id: string }>(
      `insert into customers (name, tax_id) values ($1, $2) returning id`,
      [`Cliente de ${prefix}`, `NIF-C-${prefix}`],
    );
    const conta = await q<{ id: string }>(
      `insert into accounts (name, kind) values ('Caixa', 'cash') returning id`,
    );
    return {
      serie: serie.rows[0].id,
      serieNC: serieNC.rows[0].id,
      cliente: cliente.rows[0].id,
      conta: conta.rows[0].id,
    };
  });
}

async function draft(token: typeof adminA, serie: string, cliente: string, total = 1000) {
  return env.as(token, async (q) => {
    const doc = await q<{ id: string }>(
      `insert into documents (series_id, customer_id, customer_name)
       values ($1, $2, 'Cliente') returning id`,
      [serie, cliente],
    );
    await q(
      `insert into document_lines (document_id, description, quantity, unit_price, tax_rate)
       values ($1, 'Serviço', 1, $2, 14)`,
      [doc.rows[0].id, total],
    );
    return doc.rows[0].id;
  });
}

before(async () => {
  env = await createDatabase();
  const a = await seed(adminA, "A");
  const b = await seed(adminB, "B");
  Object.assign(ids, {
    serieA: a.serie, serieNCA: a.serieNC, clienteA: a.cliente, contaA: a.conta,
    serieB: b.serie, clienteB: b.cliente, contaB: b.conta,
  });
});

describe("isolamento entre instituições", () => {
  test("cada instituição só vê os seus próprios registos", async () => {
    const nomesA = await env.as(membroA, (q) => q<{ name: string }>("select name from customers"));
    const nomesB = await env.as(adminB, (q) => q<{ name: string }>("select name from customers"));
    assert.deepEqual(nomesA.rows.map((r) => r.name), ["Cliente de A"]);
    assert.deepEqual(nomesB.rows.map((r) => r.name), ["Cliente de B"]);

    const inst = await env.as(adminB, (q) => q<{ org_id: string }>("select org_id from institutions"));
    assert.deepEqual(inst.rows.map((r) => r.org_id), [B]);
  });

  test("não lê um registo de outra instituição nem pelo id", async () => {
    const r = await env.as(adminB, (q) =>
      q("select * from customers where id = $1", [ids.clienteA]),
    );
    assert.equal(r.rows.length, 0);
  });

  test("não insere dados em nome de outra instituição", async () => {
    await rejects(
      env.as(adminB, (q) =>
        q("insert into customers (org_id, name) values ($1, 'Intruso')", [A]),
      ),
      /row-level security/,
    );
  });

  test("não altera nem apaga dados de outra instituição", async () => {
    const upd = await env.as(adminB, (q) =>
      q("update customers set name = 'Alterado' where id = $1", [ids.clienteA]),
    );
    const del = await env.as(adminB, (q) => q("delete from customers where id = $1", [ids.clienteA]));
    assert.equal(upd.affectedRows, 0);
    assert.equal(del.affectedRows, 0);
    const r = await env.as(adminA, (q) => q<{ name: string }>("select name from customers"));
    assert.equal(r.rows[0].name, "Cliente de A");
  });

  test("não transfere um registo para outra instituição", async () => {
    await rejects(
      env.as(adminA, (q) => q("update customers set org_id = $1 where id = $2", [B, ids.clienteA])),
      /row-level security|org_id não pode ser alterado/,
    );
  });

  test("não usa o cliente, a série ou a conta de outra instituição", async () => {
    await rejects(
      env.as(adminB, (q) =>
        q("insert into documents (series_id, customer_id) values ($1, $2)", [ids.serieB, ids.clienteA]),
      ),
      /foreign key/,
    );
    await rejects(
      env.as(adminB, (q) => q("insert into documents (series_id) values ($1)", [ids.serieA])),
      /Série inexistente|row-level security/,
    );
    await rejects(
      env.as(adminB, (q) =>
        q(
          "insert into transactions (account_id, kind, amount, description) values ($1, 'income', 10, 'x')",
          [ids.contaA],
        ),
      ),
      /foreign key/,
    );
  });

  test("não emite nem anula documentos de outra instituição", async () => {
    const doc = await draft(adminA, ids.serieA, ids.clienteA);
    await rejects(
      env.as(adminB, (q) => q("select issue_document($1)", [doc])),
      /Documento não encontrado/,
    );
    await env.as(adminA, (q) => q("select issue_document($1)", [doc]));
    await rejects(
      env.as(adminB, (q) => q("select cancel_document($1, 'teste')", [doc])),
      /não encontrado/,
    );
  });

  test("relatórios somam apenas a própria instituição", async () => {
    const docB = await draft(adminB, ids.serieB, ids.clienteB, 500);
    await env.as(adminB, (q) => q("select issue_document($1)", [docB]));

    const hoje = new Date().toISOString().slice(0, 10);
    const rel = await env.as(adminB, (q) =>
      q<{ gross_total: string }>("select * from report_sales($1, $1, 'month')", [hoje]),
    );
    assert.equal(rel.rows.length, 1);
    assert.equal(Number(rel.rows[0].gross_total), 570); // 500 + IVA 14%
  });

  test("sem organização ativa não vê nem cria nada", async () => {
    const r = await env.as(semOrg, (q) => q("select * from documents"));
    assert.equal(r.rows.length, 0);
    await rejects(
      env.as(semOrg, (q) => q("insert into customers (name) values ('x')")),
      /row-level security|null value/,
    );
  });

  test("pedidos anónimos são recusados", async () => {
    await rejects(env.as(null, (q) => q("select * from customers")), /permission denied/);
    await rejects(
      env.as(null, (q) => q("select * from report_sales(current_date, current_date)")),
      /permission denied for function/,
    );
    await rejects(env.as(null, (q) => q("select issue_document(gen_random_uuid())")), /permission denied for function/);
  });

  test("aceita também o formato v1 do token do Clerk", async () => {
    const v1 = { sub: "user_admin_a", role: "authenticated", org_id: A, org_role: "org:admin" };
    const r = await env.as(v1, (q) => q<{ name: string }>("select name from customers"));
    assert.deepEqual(r.rows.map((x) => x.name), ["Cliente de A"]);
  });
});

describe("papéis dentro da instituição", () => {
  test("membro lê, cria rascunhos, mas não emite nem mexe em cadastros", async () => {
    await rejects(
      env.as(membroA, (q) => q("insert into customers (name) values ('x')")),
      /row-level security/,
    );
    const doc = await draft(membroA, ids.serieA, ids.clienteA);
    await rejects(
      env.as(membroA, (q) => q("select issue_document($1)", [doc])),
      /Sem permissão/,
    );
  });

  test("contabilista emite, mas só o administrador anula", async () => {
    const doc = await draft(contabA, ids.serieA, ids.clienteA);
    await env.as(contabA, (q) => q("select issue_document($1)", [doc]));
    await rejects(
      env.as(contabA, (q) => q("select cancel_document($1, 'erro')", [doc])),
      /Só administradores/,
    );
  });

  test("ninguém altera estado, número ou totais diretamente", async () => {
    const doc = await draft(adminA, ids.serieA, ids.clienteA);
    await rejects(
      env.as(adminA, (q) => q("update documents set status = 'issued', number = 999 where id = $1", [doc])),
      /permission denied/,
    );
    await rejects(
      env.as(adminA, (q) => q("update documents set gross_total = 1 where id = $1", [doc])),
      /permission denied/,
    );
  });

  test("só administradores leem a auditoria, e só a da sua instituição", async () => {
    const membro = await env.as(membroA, (q) => q("select * from audit_log"));
    assert.equal(membro.rows.length, 0);
    const admin = await env.as(adminA, (q) => q<{ org_id: string }>("select distinct org_id from audit_log"));
    assert.deepEqual(admin.rows.map((r) => r.org_id), [A]);
    await rejects(env.as(adminA, (q) => q("delete from audit_log")), /permission denied/);
  });
});

describe("integridade dos documentos fiscais", () => {
  test("numeração sequencial por série e cadeia de hash", async () => {
    const d1 = await draft(adminA, ids.serieA, ids.clienteA);
    const d2 = await draft(adminA, ids.serieA, ids.clienteA);
    const r1 = await env.as(adminA, (q) =>
      q<{ number: number; hash: string; full_number: string }>("select * from issue_document($1)", [d1]),
    );
    const r2 = await env.as(adminA, (q) =>
      q<{ number: number; previous_hash: string }>("select * from issue_document($1)", [d2]),
    );
    assert.equal(r2.rows[0].number, r1.rows[0].number + 1);
    assert.equal(r2.rows[0].previous_hash, r1.rows[0].hash);
    assert.match(r1.rows[0].full_number, /^FT 2026\/\d+$/);

    // numeração da instituição B é independente
    const b = await env.as(adminB, (q) => q<{ number: number }>("select number from documents where status = 'issued'"));
    assert.deepEqual(b.rows.map((r) => r.number), [1]);
  });

  test("totais calculados a partir das linhas", async () => {
    const doc = await draft(adminA, ids.serieA, ids.clienteA, 2000);
    const r = await env.as(adminA, (q) =>
      q<{ net_total: string; tax_total: string; gross_total: string }>(
        "select net_total, tax_total, gross_total from documents where id = $1",
        [doc],
      ),
    );
    assert.deepEqual(
      [r.rows[0].net_total, r.rows[0].tax_total, r.rows[0].gross_total].map(Number),
      [2000, 280, 2280],
    );
  });

  test("documento emitido é imutável e não pode ser apagado", async () => {
    const doc = await draft(adminA, ids.serieA, ids.clienteA);
    await env.as(adminA, (q) => q("select issue_document($1)", [doc]));

    const upd = await env.as(adminA, (q) => q("update documents set notes = 'x' where id = $1", [doc]));
    const del = await env.as(adminA, (q) => q("delete from documents where id = $1", [doc]));
    assert.equal(upd.affectedRows, 0);
    assert.equal(del.affectedRows, 0);
    await rejects(
      env.as(adminA, (q) =>
        q("insert into document_lines (document_id, description, quantity, unit_price, tax_rate) values ($1, 'x', 1, 1, 14)", [doc]),
      ),
      /não podem ser alteradas|row-level security/,
    );
    await rejects(
      env.as(adminA, (q) => q("select issue_document($1)", [doc])),
      /já foi emitido/,
    );
  });

  test("a imutabilidade vale até para o service_role", async () => {
    const doc = await draft(adminA, ids.serieA, ids.clienteA);
    await env.as(adminA, (q) => q("select issue_document($1)", [doc]));
    await rejects(
      env.db.query("update documents set gross_total = 0 where id = $1", [doc]),
      /não pode ser alterado/,
    );
    await rejects(env.db.query("delete from documents where id = $1", [doc]), /não pode ser apagado/);
  });

  test("anulação exige motivo e fica definitiva", async () => {
    const doc = await draft(adminA, ids.serieA, ids.clienteA);
    await env.as(adminA, (q) => q("select issue_document($1)", [doc]));
    await rejects(env.as(adminA, (q) => q("select cancel_document($1, '  ')", [doc])), /motivo/);
    const r = await env.as(adminA, (q) =>
      q<{ status: string }>("select status from cancel_document($1, 'Erro no valor')", [doc]),
    );
    assert.equal(r.rows[0].status, "cancelled");
    await rejects(
      env.db.query("update documents set status = 'issued' where id = $1", [doc]),
      /anulado/,
    );
  });

  test("nota de crédito exige documento de origem e abate nos relatórios", async () => {
    const ft = await draft(adminA, ids.serieA, ids.clienteA, 100);
    await env.as(adminA, (q) => q("select issue_document($1)", [ft]));
    const nc = await draft(adminA, ids.serieNCA, ids.clienteA, 100);
    await rejects(env.as(adminA, (q) => q("select issue_document($1)", [nc])), /documento de origem/);
    await env.as(adminA, (q) => q("update documents set source_document_id = $1 where id = $2", [ft, nc]));
    const r = await env.as(adminA, (q) => q<{ doc_type: string }>("select * from issue_document($1)", [nc]));
    assert.equal(r.rows[0].doc_type, "NC");

    const hoje = new Date().toISOString().slice(0, 10);
    const rel = await env.as(adminA, (q) =>
      q<{ credit_notes: string }>("select * from report_sales($1, $1, 'day')", [hoje]),
    );
    assert.equal(Number(rel.rows[0].credit_notes), 114);
  });
});

describe("Moçambique", () => {
  test("instituição usa MZN e NUIT de 9 dígitos", async () => {
    const r = await env.as(adminA, (q) =>
      q<{ country: string; currency: string }>("select country, currency from institutions"),
    );
    assert.deepEqual(r.rows[0], { country: "MZ", currency: "MZN" });
    await rejects(
      env.as(adminA, (q) => q("update institutions set tax_id = '12345'")),
      /institutions_nuit_valido/,
    );
  });

  test("emissão copia os dados do emissor e a moeda para o documento", async () => {
    const doc = await draft(adminA, ids.serieA, ids.clienteA);
    const r = await env.as(adminA, (q) =>
      q<{ issuer_name: string; issuer_tax_id: string; issuer_address: string; currency: string }>(
        "select * from issue_document($1)",
        [doc],
      ),
    );
    assert.equal(r.rows[0].issuer_name, "Instituição A");
    assert.equal(r.rows[0].issuer_tax_id, "400000001");
    assert.equal(r.rows[0].issuer_address, "Av. 24 de Julho, A, Maputo");
    assert.equal(r.rows[0].currency, "MZN");
  });

  test("não emite sem o perfil fiscal da instituição", async () => {
    const C = clerkToken("user_admin_c", "org_instituicao_c", "admin");
    const doc = await env.as(C, async (q) => {
      const s = await q<{ id: string }>(
        "insert into document_series (doc_type, code, year) values ('FR', '2026', 2026) returning id",
      );
      const d = await q<{ id: string }>("insert into documents (series_id, customer_name) values ($1, 'X') returning id", [s.rows[0].id]);
      await q(
        "insert into document_lines (document_id, description, quantity, unit_price, tax_rate) values ($1, 'x', 1, 10, 16)",
        [d.rows[0].id],
      );
      return d.rows[0].id;
    });
    await rejects(env.as(C, (q) => q("select issue_document($1)", [doc])), /dados fiscais/);
  });

  test("taxas de IVA carregadas só na instituição ativa e só por admin", async () => {
    await rejects(env.as(membroA, (q) => q("select * from load_mozambique_taxes()")), /Só administradores/);
    const r = await env.as(adminA, (q) => q<{ code: string; rate: string }>("select code, rate from load_mozambique_taxes()"));
    assert.deepEqual(r.rows.map((t) => [t.code, Number(t.rate)]), [["IVA16", 16], ["IVA5", 5]]);
    // repetir não duplica
    const again = await env.as(adminA, (q) => q("select * from load_mozambique_taxes()"));
    assert.equal(again.rows.length, 0);
    const b = await env.as(adminB, (q) => q("select * from taxes"));
    assert.equal(b.rows.length, 0);
  });
});
