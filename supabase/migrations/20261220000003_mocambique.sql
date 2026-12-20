-- =============================================================================
-- Adaptação a Moçambique
--   * Metical (MZN) e país MZ por omissão
--   * NUIT da instituição obrigatório e validado (9 dígitos)
--   * Dados do emissor copiados para o documento no momento da emissão
--     (a factura não muda se a instituição alterar o perfil depois)
--   * Impostos padrão: IVA 16% (taxa normal) e 5% (taxa reduzida)
-- =============================================================================

alter table public.institutions alter column country  set default 'MZ';
alter table public.institutions alter column currency set default 'MZN';
alter table public.documents    alter column currency set default 'MZN';

-- NUIT: Número Único de Identificação Tributária (9 dígitos)
alter table public.institutions
  add constraint institutions_nuit_valido
  check (country <> 'MZ' or tax_id ~ '^[0-9]{9}$');

alter table public.documents
  add column issuer_name     text,
  add column issuer_tax_id   text,
  add column issuer_address  text;

-- Emissão: exige o perfil fiscal completo e copia os dados do emissor.
-- Mantém toda a lógica da versão anterior.
create or replace function public.issue_document(p_document_id uuid)
returns public.documents
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    text := private.org_id();
  v_inst   public.institutions;
  v_doc    public.documents;
  v_series public.document_series;
  v_lines  int;
  v_number text;
  v_hash   text;
begin
  if v_org is null then
    raise exception 'Sem instituição ativa' using errcode = '42501';
  end if;
  if not private.can_write_finance() then
    raise exception 'Sem permissão para emitir documentos' using errcode = '42501';
  end if;

  select * into v_inst from public.institutions where org_id = v_org;
  if not found or v_inst.address is null then
    raise exception 'Preencha os dados fiscais da instituição (denominação, NUIT e morada)'
      using errcode = '22023';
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

  v_number := v_doc.doc_type || ' ' || v_series.code || '/' || v_series.next_number;

  -- cadeia de hash: cada documento depende do anterior da mesma série
  v_hash := encode(sha256(convert_to(concat_ws(';',
              v_doc.issue_date::text,
              now()::text,
              v_number,
              v_inst.tax_id,
              coalesce(v_doc.customer_tax_id, ''),
              v_doc.gross_total::text,
              coalesce(v_series.last_hash, '')), 'UTF8')), 'hex');

  update public.documents
     set status         = 'issued',
         number         = v_series.next_number,
         full_number    = v_number,
         hash           = v_hash,
         previous_hash  = v_series.last_hash,
         issuer_name    = v_inst.legal_name,
         issuer_tax_id  = v_inst.tax_id,
         issuer_address = concat_ws(', ', v_inst.address, v_inst.city),
         currency       = v_inst.currency,
         issued_at      = now(),
         issued_by      = private.user_id(),
         updated_at     = now()
   where id = v_doc.id
  returning * into v_doc;

  update public.document_series
     set next_number = next_number + 1,
         last_hash   = v_hash
   where id = v_series.id;

  return v_doc;
end $$;

-- Carrega as taxas de IVA de Moçambique na instituição ativa (só admin).
-- Isenções não são criadas aqui: cada uma precisa da disposição legal do CIVA
-- que a fundamenta, e o administrador acrescenta-as em Instituição → Impostos.
create or replace function public.load_mozambique_taxes()
returns setof public.taxes
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not private.has_role('org:admin') then
    raise exception 'Só administradores podem configurar impostos' using errcode = '42501';
  end if;

  return query
  insert into public.taxes (code, description, rate)
  values ('IVA16', 'IVA — taxa normal', 16),
         ('IVA5',  'IVA — taxa reduzida', 5)
  on conflict (org_id, code) do nothing
  returning *;
end $$;

revoke all on function public.load_mozambique_taxes() from public, anon;
grant execute on function public.load_mozambique_taxes() to authenticated;
