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

### PDF da factura

`GET /documentos/<id>/pdf` (ligação "PDF" na lista de documentos) gera o PDF
no servidor. O documento é lido com o token do utilizador, por isso o RLS
devolve 404 para documentos de outra instituição. Contém: emissor e NUIT,
cliente e NUIT, tipo e número, datas, linhas, taxa de IVA por linha, motivo de
isenção, resumo do IVA por taxa, totais em MZN e código de integridade. Os
rascunhos levam a marca "RASCUNHO — sem valor fiscal"; os anulados, "ANULADO" e
o motivo. Os documentos emitidos usam os dados do emissor guardados na emissão.

### Moçambique

- Metical (MZN), NUIT da instituição validado (9 dígitos) e obrigatório para emitir.
- Nome, NUIT e morada do emissor e do cliente ficam copiados no documento emitido.
- **Instituição → Impostos → "Carregar IVA de Moçambique"** cria IVA 16% (taxa
  normal) e 5% (taxa reduzida). As isenções são acrescentadas à mão, com o
  artigo do CIVA aplicável.

> **Ainda não está feito, por depender de regulamentação da AT:**
> - O envio mensal das facturas pelo e-Declaração (Aviso n.º 40/AT/DGI/2025)
>   exige um ficheiro gerado por software **certificado pela AT**. O formato
>   desse ficheiro (SAF-T MZ) e o processo de certificação ainda não estavam
>   publicados nas fontes consultadas. Contacto da AT para certificação:
>   efacturacao@at.gov.mz.
> - A Lei n.º 10/2025 alterou o Código do IVA para a comunicação das facturas
>   à AT; o regulamento ainda não estava publicado nas fontes consultadas.
>
> A cadeia de hash SHA-256 garante a integridade interna, mas não substitui a
> assinatura que a certificação venha a exigir. Confirme com a AT e com o
> Boletim da República antes de usar em produção.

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

## Testes

```bash
npm test
```

`npm run test:db` testa o isolamento e a integridade na base de dados;
`npm run test:pdf` gera PDFs de exemplo em `tests/out/` e verifica o conteúdo
(precisa do `pdftotext`, do pacote poppler-utils, para verificar o texto).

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
