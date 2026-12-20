-- =============================================================================
-- Findle — base multi-instituição (multi-tenant)
--
-- Modelo de segurança
--   * Cada instituição é uma Organização do Clerk. O seu id (org_...) é o
--     "tenant id" e vive na coluna org_id de TODAS as tabelas de negócio.
--   * O Supabase valida o token de sessão do Clerk (Third-Party Auth). O token
--     traz a organização ativa e o papel do utilizador nela:
--        v2: {"o": {"id": "org_...", "rol": "admin", ...}}
--        v1: {"org_id": "org_...", "org_role": "org:admin"}
--   * Cada tabela tem uma política RESTRICTIVE "isolamento_instituicao" que
--     exige org_id = organização do token. Uma política restritiva é sempre
--     aplicada (AND) por cima das permissivas: mesmo que no futuro alguém crie
--     uma política permissiva descuidada, uma instituição continua sem ver os
--     dados de outra.
--   * Chaves estrangeiras compostas (id, org_id) impedem que uma linha de uma
--     instituição aponte para um cliente/documento/conta de outra.
--   * Documentos emitidos são imutáveis; a numeração é sequencial, sem
--     lacunas, por série; cada documento emitido encadeia o hash do anterior.
--
-- Papéis (Clerk → base de dados)
--   org:admin        tudo, incluindo configuração e auditoria
--   org:contabilista emite documentos e gere finanças (papel personalizado)
--   org:member       leitura e criação de rascunhos
-- =============================================================================

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- -----------------------------------------------------------------------------
-- Funções auxiliares que leem o JWT do Clerk
-- -----------------------------------------------------------------------------

create or replace function private.org_id()
returns text
language sql stable
set search_path = ''
as $$
  select nullif(coalesce(auth.jwt() -> 'o' ->> 'id', auth.jwt() ->> 'org_id'), '')
$$;

create or replace function private.user_id()
returns text
language sql stable
set search_path = ''
as $$
  select nullif(auth.jwt() ->> 'sub', '')
$$;

-- Papel normalizado para o formato "org:<papel>"
create or replace function private.org_role()
returns text
language sql stable
set search_path = ''
as $$
  select coalesce(
    'org:' || nullif(auth.jwt() -> 'o' ->> 'rol', ''),
    nullif(auth.jwt() ->> 'org_role', '')
  )
$$;

create or replace function private.has_role(variadic roles text[])
returns boolean
language sql stable
set search_path = ''
as $$
  select coalesce(private.org_role() = any (roles), false)
$$;

create or replace function private.can_write_finance()
returns boolean
language sql stable
set search_path = ''
as $$
  select private.has_role('org:admin', 'org:contabilista')
$$;

-- -----------------------------------------------------------------------------
-- Instituição (perfil fiscal do tenant)
-- -----------------------------------------------------------------------------

create table public.institutions (
  org_id        text primary key default private.org_id(),
  legal_name    text not null,
  trade_name    text,
  tax_id        text not null,              -- NIF
  address       text,
  city          text,
  country       char(2) not null default 'AO',
  currency      char(3) not null default 'AOA',
  email         text,
  phone         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Cadastros
-- -----------------------------------------------------------------------------

create table public.customers (
  id          uuid primary key default gen_random_uuid(),
  org_id      text not null default private.org_id(),
  name        text not null,
  tax_id      text,                         -- NIF do cliente (opcional: consumidor final)
  email       text,
  phone       text,
  address     text,
  created_by  text not null default private.user_id(),
  created_at  timestamptz not null default now(),
  unique (id, org_id)
);
create index on public.customers (org_id, name);

create table public.taxes (
  id               uuid primary key default gen_random_uuid(),
  org_id           text not null default private.org_id(),
  code             text not null,           -- ex.: IVA14, IVA7, ISE
  description      text not null,
  rate             numeric(5,2) not null check (rate >= 0 and rate <= 100),
  exemption_reason text,                    -- obrigatório quando rate = 0
  active           boolean not null default true,
  unique (id, org_id),
  unique (org_id, code),
  check (rate > 0 or exemption_reason is not null)
);

create table public.products (
  id          uuid primary key default gen_random_uuid(),
  org_id      text not null default private.org_id(),
  code        text not null,
  name        text not null,
  kind        text not null default 'service' check (kind in ('product', 'service')),
  unit_price  numeric(18,2) not null default 0 check (unit_price >= 0),
  tax_id      uuid,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (id, org_id),
  unique (org_id, code),
  foreign key (tax_id, org_id) references public.taxes (id, org_id)
);

-- -----------------------------------------------------------------------------
-- Documentos fiscais
-- -----------------------------------------------------------------------------

-- FT fatura · FR fatura-recibo · RC recibo · NC nota de crédito
-- ND nota de débito · PP fatura pró-forma
create table public.document_series (
  id           uuid primary key default gen_random_uuid(),
  org_id       text not null default private.org_id(),
  doc_type     text not null check (doc_type in ('FT', 'FR', 'RC', 'NC', 'ND', 'PP')),
  code         text not null,               -- ex.: "2026" → FT 2026/1
  year         int  not null,
  next_number  int  not null default 1 check (next_number > 0),
  last_hash    text,                        -- hash do último documento emitido
  active       boolean not null default true,
  unique (id, org_id),
  unique (org_id, doc_type, code)
);

create table public.documents (
  id                  uuid primary key default gen_random_uuid(),
  org_id              text not null default private.org_id(),
  series_id           uuid not null,
  doc_type            text not null,
  status              text not null default 'draft'
                        check (status in ('draft', 'issued', 'cancelled')),
  number              int,
  full_number         text,                 -- ex.: "FT 2026/15"
  issue_date          date not null default current_date,
  due_date            date,
  customer_id         uuid,
  -- cópia dos dados do cliente no momento da emissão (o documento não muda
  -- se o cadastro do cliente for alterado depois)
  customer_name       text,
  customer_tax_id     text,
  customer_address    text,
  currency            char(3) not null default 'AOA',
  net_total           numeric(18,2) not null default 0,
  tax_total           numeric(18,2) not null default 0,
  gross_total         numeric(18,2) not null default 0,
  notes               text,
  source_document_id  uuid,                 -- NC/ND/RC referem o documento de origem
  hash                text,
  previous_hash       text,
  issued_at           timestamptz,
  issued_by           text,
  cancelled_at        timestamptz,
  cancelled_by        text,
  cancel_reason       text,
  created_by          text not null default private.user_id(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (id, org_id),
  unique (org_id, series_id, number),
  foreign key (series_id, org_id)          references public.document_series (id, org_id),
  foreign key (customer_id, org_id)        references public.customers (id, org_id),
  foreign key (source_document_id, org_id) references public.documents (id, org_id),
  check (status = 'draft' or (number is not null and hash is not null)),
  check (status <> 'cancelled' or cancel_reason is not null)
);
create index on public.documents (org_id, issue_date desc);
create index on public.documents (org_id, status);

create table public.document_lines (
  id            uuid primary key default gen_random_uuid(),
  org_id        text not null default private.org_id(),
  document_id   uuid not null,
  position      int  not null default 1,
  product_id    uuid,
  description   text not null,
  quantity      numeric(18,3) not null check (quantity > 0),
  unit_price    numeric(18,2) not null check (unit_price >= 0),
  discount_pct  numeric(5,2)  not null default 0 check (discount_pct between 0 and 100),
  tax_rate      numeric(5,2)  not null default 0 check (tax_rate between 0 and 100),
  exemption_reason text,
  net_amount    numeric(18,2) generated always as
                  (round(quantity * unit_price * (1 - discount_pct / 100), 2)) stored,
  tax_amount    numeric(18,2) generated always as
                  (round(round(quantity * unit_price * (1 - discount_pct / 100), 2) * tax_rate / 100, 2)) stored,
  foreign key (document_id, org_id) references public.documents (id, org_id) on delete cascade,
  foreign key (product_id, org_id)  references public.products (id, org_id),
  check (tax_rate > 0 or exemption_reason is not null)
);
create index on public.document_lines (document_id);

-- -----------------------------------------------------------------------------
-- Finanças internas
-- -----------------------------------------------------------------------------

create table public.accounts (
  id               uuid primary key default gen_random_uuid(),
  org_id           text not null default private.org_id(),
  name             text not null,           -- ex.: "Caixa", "BAI 0001"
  kind             text not null default 'bank' check (kind in ('cash', 'bank', 'mobile')),
  iban             text,
  opening_balance  numeric(18,2) not null default 0,
  active           boolean not null default true,
  unique (id, org_id)
);

create table public.categories (
  id      uuid primary key default gen_random_uuid(),
  org_id  text not null default private.org_id(),
  name    text not null,
  kind    text not null check (kind in ('income', 'expense')),
  unique (id, org_id),
  unique (org_id, kind, name)
);

create table public.transactions (
  id           uuid primary key default gen_random_uuid(),
  org_id       text not null default private.org_id(),
  account_id   uuid not null,
  category_id  uuid,
  document_id  uuid,                        -- liga um recebimento à fatura
  kind         text not null check (kind in ('income', 'expense')),
  amount       numeric(18,2) not null check (amount > 0),
  occurred_on  date not null default current_date,
  description  text not null,
  reference    text,
  created_by   text not null default private.user_id(),
  created_at   timestamptz not null default now(),
  foreign key (account_id, org_id)  references public.accounts (id, org_id),
  foreign key (category_id, org_id) references public.categories (id, org_id),
  foreign key (document_id, org_id) references public.documents (id, org_id)
);
create index on public.transactions (org_id, occurred_on desc);

-- -----------------------------------------------------------------------------
-- Auditoria (só de acréscimo; preenchida por triggers)
-- -----------------------------------------------------------------------------

create table public.audit_log (
  id          bigint generated always as identity primary key,
  org_id      text not null,
  user_id     text,
  table_name  text not null,
  row_id      text,
  action      text not null,
  old_data    jsonb,
  new_data    jsonb,
  at          timestamptz not null default now()
);
create index on public.audit_log (org_id, at desc);

-- =============================================================================
-- Privilégios
--   anon: nada. authenticated: só o que as políticas abaixo permitem.
--   Colunas controladas pelo sistema (número, estado, hash, totais) não
--   podem ser alteradas diretamente: só pelas funções de emissão/anulação.
-- =============================================================================

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
-- tabelas criadas no futuro também não ficam abertas ao anon por omissão
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on functions from anon;

grant select, insert, update on public.institutions to authenticated;
grant select, insert, update, delete on public.customers, public.taxes, public.products,
  public.accounts, public.categories, public.transactions to authenticated;
grant select, insert, update on public.document_series to authenticated;

grant select, delete on public.documents to authenticated;
grant insert (org_id, series_id, issue_date, due_date, customer_id, customer_name,
  customer_tax_id, customer_address, currency, notes, source_document_id)
  on public.documents to authenticated;
grant update (issue_date, due_date, customer_id, customer_name, customer_tax_id,
  customer_address, currency, notes, source_document_id)
  on public.documents to authenticated;

grant select, insert, update, delete on public.document_lines to authenticated;
grant select on public.audit_log to authenticated;

-- =============================================================================
-- Row Level Security
-- =============================================================================

do $$
declare
  t text;
begin
  foreach t in array array[
    'institutions', 'customers', 'taxes', 'products', 'document_series',
    'documents', 'document_lines', 'accounts', 'categories', 'transactions',
    'audit_log'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    -- Barreira principal: nunca se vê nem se escreve fora da própria instituição.
    execute format($p$
      create policy isolamento_instituicao on public.%I
        as restrictive
        for all
        to authenticated
        using (org_id = (select private.org_id()))
        with check (org_id = (select private.org_id()))
    $p$, t);
  end loop;
end $$;

-- Leitura: qualquer membro da instituição ativa
create policy membros_leem on public.institutions     for select to authenticated using (true);
create policy membros_leem on public.customers        for select to authenticated using (true);
create policy membros_leem on public.taxes            for select to authenticated using (true);
create policy membros_leem on public.products         for select to authenticated using (true);
create policy membros_leem on public.document_series  for select to authenticated using (true);
create policy membros_leem on public.documents        for select to authenticated using (true);
create policy membros_leem on public.document_lines   for select to authenticated using (true);
create policy membros_leem on public.accounts         for select to authenticated using (true);
create policy membros_leem on public.categories       for select to authenticated using (true);
create policy membros_leem on public.transactions     for select to authenticated using (true);
create policy admins_leem  on public.audit_log        for select to authenticated
  using ((select private.has_role('org:admin')));

-- Perfil da instituição e configuração fiscal: só administradores
create policy admins_criam on public.institutions for insert to authenticated
  with check ((select private.has_role('org:admin')));
create policy admins_alteram on public.institutions for update to authenticated
  using ((select private.has_role('org:admin')));
create policy admins_escrevem on public.taxes for all to authenticated
  using ((select private.has_role('org:admin')))
  with check ((select private.has_role('org:admin')));
create policy admins_criam on public.document_series for insert to authenticated
  with check ((select private.has_role('org:admin')));
create policy admins_alteram on public.document_series for update to authenticated
  using ((select private.has_role('org:admin')));

-- Cadastros e finanças: administradores e contabilistas
create policy financeiro_escreve on public.customers    for all to authenticated
  using ((select private.can_write_finance())) with check ((select private.can_write_finance()));
create policy financeiro_escreve on public.products     for all to authenticated
  using ((select private.can_write_finance())) with check ((select private.can_write_finance()));
create policy financeiro_escreve on public.accounts     for all to authenticated
  using ((select private.can_write_finance())) with check ((select private.can_write_finance()));
create policy financeiro_escreve on public.categories   for all to authenticated
  using ((select private.can_write_finance())) with check ((select private.can_write_finance()));
create policy financeiro_escreve on public.transactions for all to authenticated
  using ((select private.can_write_finance())) with check ((select private.can_write_finance()));

-- Documentos: qualquer membro cria/edita rascunhos; só rascunhos são editáveis
create policy membros_criam_rascunhos on public.documents for insert to authenticated
  with check (status = 'draft');
create policy rascunhos_editaveis on public.documents for update to authenticated
  using (status = 'draft') with check (status = 'draft');
create policy rascunhos_apagaveis on public.documents for delete to authenticated
  using (status = 'draft');

create policy linhas_de_rascunho on public.document_lines for all to authenticated
  using (exists (
    select 1 from public.documents d
    where d.id = document_id and d.org_id = document_lines.org_id and d.status = 'draft'))
  with check (exists (
    select 1 from public.documents d
    where d.id = document_id and d.org_id = document_lines.org_id and d.status = 'draft'));

-- =============================================================================
-- Triggers de integridade
-- =============================================================================

-- org_id nunca muda depois de criado
create or replace function private.lock_org_id()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.org_id is distinct from old.org_id then
    raise exception 'org_id não pode ser alterado' using errcode = '42501';
  end if;
  return new;
end $$;

-- Documentos emitidos/anulados são imutáveis (defesa extra, além das políticas,
-- que também se aplica a funções SECURITY DEFINER e ao service_role)
create or replace function private.protect_issued_document()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'Documento % já emitido: não pode ser apagado', old.full_number
        using errcode = '42501';
    end if;
    return old;
  end if;

  if old.status = 'cancelled' then
    raise exception 'Documento % anulado: não pode ser alterado', old.full_number
      using errcode = '42501';
  end if;

  if old.status = 'issued' then
    -- única transição permitida: emitido → anulado, sem tocar no conteúdo
    if new.status <> 'cancelled'
       or (to_jsonb(new) - array['status','cancelled_at','cancelled_by','cancel_reason','updated_at'])
          is distinct from
          (to_jsonb(old) - array['status','cancelled_at','cancelled_by','cancel_reason','updated_at'])
    then
      raise exception 'Documento % já emitido: não pode ser alterado (emita uma nota de crédito)',
        old.full_number using errcode = '42501';
    end if;
  end if;

  new.updated_at := now();
  return new;
end $$;

create or replace function private.protect_issued_lines()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  select status into v_status
  from public.documents
  where id = coalesce(new.document_id, old.document_id);

  if v_status is not null and v_status <> 'draft' then
    raise exception 'As linhas de um documento emitido não podem ser alteradas'
      using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;

-- Recalcula os totais do documento a partir das linhas
create or replace function private.recalc_document_totals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc uuid := coalesce(new.document_id, old.document_id);
begin
  update public.documents d
     set net_total   = coalesce(s.net, 0),
         tax_total   = coalesce(s.tax, 0),
         gross_total = coalesce(s.net, 0) + coalesce(s.tax, 0)
    from (select sum(net_amount) as net, sum(tax_amount) as tax
            from public.document_lines where document_id = v_doc) s
   where d.id = v_doc and d.status = 'draft';
  return null;
end $$;

-- Auditoria genérica
create or replace function private.audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_log (org_id, user_id, table_name, row_id, action, old_data, new_data)
  values (
    coalesce(new.org_id, old.org_id),
    private.user_id(),
    tg_table_name,
    coalesce(to_jsonb(new) ->> 'id', to_jsonb(old) ->> 'id', to_jsonb(new) ->> 'org_id'),
    tg_op,
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  );
  return null;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'institutions', 'customers', 'taxes', 'products', 'document_series',
    'documents', 'document_lines', 'accounts', 'categories', 'transactions'
  ] loop
    execute format(
      'create trigger lock_org_id before update on public.%I
         for each row execute function private.lock_org_id()', t);
    execute format(
      'create trigger audit after insert or update or delete on public.%I
         for each row execute function private.audit()', t);
  end loop;
end $$;

create trigger protect_issued before update or delete on public.documents
  for each row execute function private.protect_issued_document();
create trigger protect_issued_lines before insert or update or delete on public.document_lines
  for each row execute function private.protect_issued_lines();
create trigger recalc_totals after insert or update or delete on public.document_lines
  for each row execute function private.recalc_document_totals();

-- O registo de auditoria não se altera nem se apaga
create or replace function private.audit_is_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'O registo de auditoria não pode ser alterado' using errcode = '42501';
end $$;

create trigger append_only before update or delete on public.audit_log
  for each row execute function private.audit_is_append_only();

-- =============================================================================
-- Emissão e anulação (RPC: supabase.rpc('issue_document', { p_document_id }))
-- =============================================================================

create or replace function public.issue_document(p_document_id uuid)
returns public.documents
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    text := private.org_id();
  v_doc    public.documents;
  v_series public.document_series;
  v_lines  int;
  v_hash   text;
begin
  if v_org is null then
    raise exception 'Sem instituição ativa' using errcode = '42501';
  end if;
  if not private.can_write_finance() then
    raise exception 'Sem permissão para emitir documentos' using errcode = '42501';
  end if;

  -- o filtro por org_id é obrigatório: esta função ignora o RLS
  select * into v_doc
    from public.documents
   where id = p_document_id and org_id = v_org
   for update;

  if not found then
    raise exception 'Documento não encontrado' using errcode = 'P0002';
  end if;
  if v_doc.status <> 'draft' then
    raise exception 'Documento % já foi emitido', v_doc.full_number using errcode = '22023';
  end if;

  select count(*) into v_lines from public.document_lines where document_id = v_doc.id;
  if v_lines = 0 then
    raise exception 'O documento não tem linhas' using errcode = '22023';
  end if;
  if v_doc.doc_type in ('FT', 'FR', 'NC', 'ND') and v_doc.customer_name is null then
    raise exception 'Indique o cliente' using errcode = '22023';
  end if;
  if v_doc.doc_type in ('NC', 'ND', 'RC') and v_doc.source_document_id is null then
    raise exception 'Indique o documento de origem' using errcode = '22023';
  end if;

  -- bloqueia a série: dois pedidos em simultâneo nunca recebem o mesmo número
  select * into v_series
    from public.document_series
   where id = v_doc.series_id and org_id = v_org
   for update;

  if not v_series.active then
    raise exception 'Série % inativa', v_series.code using errcode = '22023';
  end if;

  -- cadeia de hash: cada documento depende do anterior da mesma série
  v_hash := encode(sha256(convert_to(concat_ws(';',
              v_doc.issue_date::text,
              now()::text,
              v_doc.doc_type || ' ' || v_series.code || '/' || v_series.next_number,
              v_doc.gross_total::text,
              coalesce(v_series.last_hash, '')), 'UTF8')), 'hex');

  update public.documents
     set status        = 'issued',
         number        = v_series.next_number,
         full_number   = v_doc.doc_type || ' ' || v_series.code || '/' || v_series.next_number,
         hash          = v_hash,
         previous_hash = v_series.last_hash,
         issued_at     = now(),
         issued_by     = private.user_id(),
         updated_at    = now()
   where id = v_doc.id
  returning * into v_doc;

  update public.document_series
     set next_number = next_number + 1,
         last_hash   = v_hash
   where id = v_series.id;

  return v_doc;
end $$;

create or replace function public.cancel_document(p_document_id uuid, p_reason text)
returns public.documents
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org text := private.org_id();
  v_doc public.documents;
begin
  if v_org is null then
    raise exception 'Sem instituição ativa' using errcode = '42501';
  end if;
  if not private.has_role('org:admin') then
    raise exception 'Só administradores podem anular documentos' using errcode = '42501';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Indique o motivo da anulação' using errcode = '22023';
  end if;

  update public.documents
     set status        = 'cancelled',
         cancelled_at  = now(),
         cancelled_by  = private.user_id(),
         cancel_reason = p_reason
   where id = p_document_id and org_id = v_org and status = 'issued'
  returning * into v_doc;

  if not found then
    raise exception 'Documento emitido não encontrado' using errcode = 'P0002';
  end if;
  return v_doc;
end $$;

-- Na criação de um documento, o tipo vem da série (impede FT numa série de NC)
create or replace function private.document_type_from_series()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select doc_type into new.doc_type
    from public.document_series
   where id = new.series_id and org_id = new.org_id;
  if new.doc_type is null then
    raise exception 'Série inexistente' using errcode = '23503';
  end if;
  return new;
end $$;

create trigger doc_type_from_series before insert on public.documents
  for each row execute function private.document_type_from_series();

revoke all on function public.issue_document(uuid) from public, anon;
revoke all on function public.cancel_document(uuid, text) from public, anon;
grant execute on function public.issue_document(uuid) to authenticated;
grant execute on function public.cancel_document(uuid, text) to authenticated;

-- =============================================================================
-- Relatórios (SECURITY INVOKER: o RLS aplica-se, cada instituição só soma
-- os seus próprios dados)
-- =============================================================================

create or replace function public.report_sales(
  p_from date,
  p_to date,
  p_period text default 'day'          -- 'day' | 'week' | 'month'
)
returns table (
  period       date,
  documents    bigint,
  net_total    numeric,
  tax_total    numeric,
  gross_total  numeric,
  credit_notes numeric
)
language sql stable
security invoker
set search_path = ''
as $$
  select date_trunc(p_period, d.issue_date)::date as period,
         count(*) filter (where d.doc_type in ('FT', 'FR')),
         coalesce(sum(case when d.doc_type = 'NC' then -d.net_total   else d.net_total   end), 0),
         coalesce(sum(case when d.doc_type = 'NC' then -d.tax_total   else d.tax_total   end), 0),
         coalesce(sum(case when d.doc_type = 'NC' then -d.gross_total else d.gross_total end), 0),
         coalesce(sum(d.gross_total) filter (where d.doc_type = 'NC'), 0)
    from public.documents d
   where d.status = 'issued'
     and d.doc_type in ('FT', 'FR', 'NC', 'ND')
     and d.issue_date between p_from and p_to
     and p_period in ('day', 'week', 'month')
   group by 1
   order by 1
$$;

create or replace function public.report_cashflow(
  p_from date,
  p_to date,
  p_period text default 'day'
)
returns table (
  period   date,
  income   numeric,
  expense  numeric,
  balance  numeric
)
language sql stable
security invoker
set search_path = ''
as $$
  select date_trunc(p_period, t.occurred_on)::date as period,
         coalesce(sum(t.amount) filter (where t.kind = 'income'), 0),
         coalesce(sum(t.amount) filter (where t.kind = 'expense'), 0),
         coalesce(sum(case when t.kind = 'income' then t.amount else -t.amount end), 0)
    from public.transactions t
   where t.occurred_on between p_from and p_to
     and p_period in ('day', 'week', 'month')
   group by 1
   order by 1
$$;

grant execute on function public.report_sales(date, date, text) to authenticated;
grant execute on function public.report_cashflow(date, date, text) to authenticated;
revoke execute on function public.report_sales(date, date, text) from anon;
revoke execute on function public.report_cashflow(date, date, text) from anon;
