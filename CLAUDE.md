# sisgo — notas para o Claude

Sistema Next.js 15 + Supabase para gestão da JOCUM (multi-tenant via
`[slug]`). Tabelas principais de inscrições: `school_interest_forms`
(pré-inscrição) e `school_applications` (formulário completo,
`form_data` jsonb).

## Migrations do banco

Nunca aplique migration à mão (SQL Editor/psql). Use sempre:

```bash
npm run db:migrate                 # status: o que falta (não grava nada)
npm run db:migrate -- --apply      # aplica as pendentes em ordem e registra
```

O script (`scripts/db-migrate.mjs`) roda no `DATABASE_URL` do `.env.local`
(produção), cada migration numa transação junto com o registro em
`supabase_migrations.schema_migrations`. Rode `--apply` depois de todo
`git pull` que traga migration nova e logo após criar uma. Número de arquivo
tem que ser único (`<número>_<nome>.sql`; sub-versão tipo `0851_` se
precisar encaixar). Se o script parar dizendo que os objetos "já existem",
alguém aplicou à mão: confira no banco e registre com
`npm run db:migrate -- --mark-applied=<versão>`.

### Nunca criar uma segunda FK entre duas tabelas já ligadas

Com duas chaves estrangeiras entre as mesmas tabelas (em qualquer direção), a
API do Supabase recusa **toda** consulta que busca uma dentro da outra
(`school_classes` com `schools(...)`): "more than one relationship was found".
O type-check não pega, e telas que ignoram o `error` só aparecem vazias.
Aconteceu com a migration 199 (`schools.event_class_id`), corrigida na 204.

- Antes de criar uma FK, veja se as tabelas já têm ligação:
  `select conname, conrelid::regclass, confrelid::regclass from pg_constraint
  where contype = 'f' and 'public.<tabela>'::regclass in (conrelid, confrelid);`
- Se já têm: coluna `uuid` sem FK + gatilho de limpeza (modelo: migration 204).
- Depois de todo `--apply` que crie FK, teste pela API (supabase-js) uma
  consulta que junte as duas tabelas e confira o `error`, não só o `data`.

### Privacidade: tabela com dado pessoal nunca fica aberta

A chave pública do banco vai no navegador: política com `using (true)`, tabela
sem RLS ou "qualquer um da organização" entrega os dados a quem chamar a API
direto, mesmo que nenhuma tela mostre. Aconteceu com `school_applications`
(corrigido na 214).

- Tabela nova: `enable row level security` na mesma migration. Se só o servidor
  (`createAdminClient`) usa, nenhuma política.
- Formulário por link (token) lê e grava pelo servidor, nunca por política
  para `anon`.
- Página dentro de `/ministerios/[id]`, `/escolas/[id]` ou `/pessoas/[personId]`:
  chame `requireMinistryAccess`, `requireSchoolAccess`, `requireClassAccess` ou
  `requireProfileAccess` (`src/lib/auth/page-access.ts`) antes da primeira
  consulta. Só o layout barrar não basta: a página já mandou os dados.

## Importar inscrições de formulários externos (Google Forms etc.)

Se o usuário pedir para importar um `.xlsx`/`.csv` de respostas de um
formulário externo (Google Forms) para dentro do sistema, use:

```bash
node scripts/import-applications/run.mjs <arquivo> --org=<slug-da-organizacao>
```

Leia **`scripts/import-applications/README.md`** antes — explica o
fluxo (dry run → revisar avisos → `--confirm`), como resolver
escola/turma, e como adicionar mapeamento para um formulário novo que
ainda não seja reconhecido.

## Botões de salvar/aplicar/enviar: sempre com estado de carregamento

Todo botão que dispara uma ação (salvar, aplicar, enviar, aprovar, excluir…)
tem que mostrar que está processando — nada de clique sem resposta até o
redirect chegar. Em `<form action={...}>` use
`SubmitButton` (`src/components/ui/SubmitButton.tsx`) no lugar de
`<button type="submit">`: ele bloqueia os botões do form enquanto a action
roda e troca o texto só do botão clicado ("Salvar" → "Salvando…", ícone →
spinner; `pendingText` sobrescreve). Confirmação antes de enviar:
`ConfirmSubmitButton`. Botão de clique com `useTransition`: use o `isPending`
no `disabled` e no texto. O botão precisa estar DENTRO do `<form>` (com
`form="id"` de fora, o React não informa o "processando").

## Princípios de tela (aprovados em 2026-12-24)

Valem para toda tela nova ou alterada. O guia completo (molde das unidades,
áreas com abas, peças prontas, medição) está no `SYSTEM_ARCHITECTURE.md`,
seção 1-ter. O estudo que fundamenta cada um (pesquisa, fontes, aplicação por
área) está em https://claude.ai/artifact/5fku8PBA9SwhzZx4T9pRkm.

1. **Um lugar certo para cada coisa.** Uma tela por finalidade; vários links
   podem levar até ela. Antes de criar tela, procure a que já faz aquilo; ao
   juntar duas, redirecione a rota antiga.
2. **O contexto vai junto.** Quem chega de dentro de uma unidade/turma vê só
   o dela, com etiqueta para ver tudo (`/inscricoes?unidade=escola:<id>`,
   `?unidade=ministerio:<id>`, `?turma=<id>`).
3. **"Você está aqui".** Aba certa marcada (`WorkspaceTabBar`, sub-abas com
   `variant="sub"`), nome da unidade no topo, "voltar" para onde a pessoa
   estava.
4. **Operar antes de configurar.** O trabalho do dia a dia na frente;
   configuração na última aba.
5. **Menu por papel.** Cada papel vê suas tarefas; nada some, fica guardado
   em abas ou "ver mais" (tela que vira aba continua na busca de telas).
   Cozinha, Solicitações e Financeiro já são áreas com abas
   (`src/lib/areaTabs.ts`, decisão de 2026-12-24); o resto do menu lateral só
   muda depois do teste de navegação (`/[slug]/avaliacao/navegacao`).
6. **O nome que quem usa usa.** Palavras do dia a dia, verbo nos botões, a
   mesma palavra para a mesma coisa (turma × edição de evento: `participantNoun`).
7. **Tela vazia que explica.** Por que está vazia e o próximo passo, com link.
8. **Mesmo molde para unidades.** Escola, ministério, evento, turma e pessoa:
   mesmo cabeçalho, abas na ordem Geral → trabalho → pessoas → configurações
   (turma/evento: `src/lib/classTabs.ts`).
9. **Uma ação principal por tela.** Um botão principal; destrutivo só com
   modal; todo botão com estado de processando (seção acima).
10. **Acessível e rápido.** Contraste ≥ 4,5:1, alvo de toque ≥ 24 px (44 px
    nos botões principais no celular), ação principal ao alcance do polegar,
    topo da tela primeiro.

Peças prontas para seguir os princípios (use em vez de recriar):
- Trilha "você está aqui" e "voltar": o `Header` monta sozinho a partir do
  endereço (`src/lib/navTrail.ts` — tela nova com subtelas entra no mapa, com o
  mesmo nome do menu); `trail={[...]}` para sobrescrever. O "voltar" leva para onde a pessoa estava
  (`src/lib/backStack.ts`); `backHref` só vale para quem abriu a tela direto.
  Tela sem `Header`: `BackLink`, nunca link fixo.
- Filtro de unidade numa lista geral: `ScopeChip` (`src/components/ui/`), com
  `?unidade=escola:<id>|ministerio:<id>` (Inscrições e Reservas já aceitam).
- Tela vazia: `EmptyState` (motivo + próximo passo; `compact` dentro de cartão).
- Área com abas (Cozinha, Solicitações, Financeiro): `layout.tsx` da área
  com `Header` + `WorkspaceTabBar` e as abas em `src/lib/areaTabs.ts` — a tela
  da aba não desenha `Header` próprio.
- Liderança de escola/ministério: só no bloco "Liderança" do Quadro de
  Obreiros; outras telas mostram quem lidera e levam até lá
  (`/equipe?lider=<personId>` já abre o "Definir líder" com a pessoa).
- Destrutivo: `ConfirmSubmitButton` (aceita `formAction` para excluir de dentro
  de um form de edição — nunca form dentro de form).
- Contraste: o `gray-400` do tema já passa 4,5:1 no branco; texto secundário
  sobre fundo escuro (menu, topo, login) usa `text-dark-muted`.

Medição de uso (sem dados pessoais): contagem de telas abertas por grupo de
papel (`screen_view_counts`), questionário SUS trimestral dos líderes e teste
de navegação — resultados em Configurações → Uso do sistema.
