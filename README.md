# Findle

SaaS de gestão financeira para instituições: emissão de documentos fiscais,
finanças internas, gestão de utilizadores e relatórios diários, semanais e
mensais. Next.js 16 · Clerk · Supabase.

## Como cada instituição fica isolada

```
Browser ──► Next.js (Clerk: sessão + instituição ativa)
                │  token de sessão do Clerk (JWT, claim "o.id" = org_...)
                ▼
            Supabase (Third-Party Auth valida o JWT)
                │
                ▼
            Postgres RLS: org_id = organização do token
```

1. **Instituição = Organização do Clerk.** O utilizador escolhe a instituição
   ativa no `OrganizationSwitcher`; o Clerk põe o id e o papel no token.
2. **Supabase confia no token do Clerk** (integração Third-Party Auth). Não há
   segredo JWT partilhado nem template JWT (método antigo, descontinuado).
3. **Todas as tabelas têm `org_id`** e uma política RLS *restritiva*
   `isolamento_instituicao` (`org_id = org do token`). Por ser restritiva, é
   aplicada mesmo que alguém acrescente mais tarde uma política permissiva
   descuidada.
4. **Chaves estrangeiras compostas `(id, org_id)`**: um documento da
   instituição B não pode apontar para um cliente, uma série ou uma conta da A,
   nem conhecendo o UUID.
5. **O `org_id` nunca vem do cliente**: a base de dados preenche-o a partir do
   token e recusa qualquer outro valor; depois de criado, não pode mudar.
6. **A aplicação só usa a chave publicável do Supabase.** A chave `service_role`
   ignora o RLS: não a use em pedidos de utilizadores.

### Papéis

| Papel Clerk          | Pode                                                        |
|----------------------|-------------------------------------------------------------|
| `org:admin`          | tudo; dados fiscais, séries, impostos, anular, auditoria    |
| `org:contabilista`   | clientes, produtos, finanças, emitir documentos             |
| `org:member`         | ler e criar rascunhos                                        |

As regras são aplicadas na base de dados (RLS e funções), não só na interface.

### Documentos fiscais

- Tipos: FT, FR, RC, NC, ND, PP; uma ou mais séries por tipo.
- Emissão por `issue_document()`: numeração sequencial sem lacunas por série
  (com bloqueio para pedidos simultâneos) e cadeia de hash SHA-256 (cada
  documento guarda o hash do anterior).
- Documento emitido é imutável e não se apaga, nem com a `service_role`; a
  correção faz-se por nota de crédito ou anulação (só admin, com motivo).
- Totais calculados na base de dados a partir das linhas.
- Todas as alterações ficam no `audit_log` (só acréscimo).

> A cadeia SHA-256 garante integridade, mas **não substitui a certificação do
> software** junto da autoridade tributária (ex.: assinatura RSA e SAF-T exigidos
> pela AGT em Angola ou pela AT em Portugal). Esse passo depende do país.

## Configuração

### 1. Clerk

1. Crie uma aplicação em <https://dashboard.clerk.com>.
2. **Organizations → Settings**: ative as Organizations com *Membership
   required* (todos os utilizadores pertencem a uma instituição).
3. **Organizations → Roles & Permissions**: crie o papel `contabilista`
   (chave `org:contabilista`).
4. Abra <https://dashboard.clerk.com/setup/supabase> e ative a integração com o
   Supabase (acrescenta a claim `role: authenticated` ao token de sessão).

### 2. Supabase

1. Crie um projeto.
2. **Authentication → Sign In / Providers → Third-Party Auth → Add provider →
   Clerk**, com o domínio da sua instância Clerk.
3. Aplique as migrações de `supabase/migrations/` (pela ordem):
   ```bash
   npx supabase link --project-ref <ref>
   ```
   ```bash
   npx supabase db push
   ```

### 3. Aplicação

```bash
cp .env.example .env.local
```

Preencha `.env.local` e arranque:

```bash
npm run dev
```

Primeiro uso: registe-se, crie a instituição, preencha **Instituição → Dados
fiscais**, crie uma série (ex.: FT 2026) e um imposto, adicione um cliente e
emita a primeira fatura.

## Testes de isolamento

```bash
npm run test:db
```

Corre a migração num Postgres em memória (PGlite) e verifica, entre outros:
uma instituição não lê, altera, apaga, referencia, emite nem anula dados de
outra; relatórios só somam a própria instituição; pedidos anónimos e sem
instituição ativa são recusados; numeração e imutabilidade dos documentos.

## Estrutura

```
proxy.ts                         sessão Clerk em todos os pedidos
lib/auth.ts                      requireInstitution(): sessão + instituição ativa
lib/supabase/server.ts           cliente Supabase com o token do Clerk
supabase/migrations/             esquema, RLS, emissão, relatórios, storage
app/(app)/painel                 resumo do mês
app/(app)/documentos             lista, novo, emitir, anular
app/(app)/clientes               clientes
app/(app)/relatorios             diário / semanal / mensal
app/(app)/instituicao            dados fiscais, séries, impostos
app/(app)/utilizadores           convites e papéis (Clerk)
tests/                           testes de RLS
```
