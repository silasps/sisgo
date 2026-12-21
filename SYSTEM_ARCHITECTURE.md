# SISGO — Arquitetura do Sistema

**Atualizado:** 15 de dezembro de 2026 — ciclo de vida do vínculo do
obreiro (desligamento definitivo com cadastro só de consulta, afastamento e
desligamento temporário de até 3 meses com lembrete/vencimento por cron,
readmissão com dados recuperados e validação da liderança), busca de
pessoas tolerante a erro com nome e sobrenome, tela de erro com o símbolo
do SISGO e versículos na NAA, **histórico de movimentação** (aba Histórico
do perfil) e **passagens entre instituições pelo CPF** (com consentimento,
mostrando só instituição, vínculo, período e contato de referência).
Detalhes nas seções 5-bis e 5-ter. Também: **aluno da ETED pede para ser
obreiro** no fim da fase teórica, com parecer do líder da escola (5-quater), e
**balanço de fim de ano**: cada líder preenche o da sua unidade e a base vê os
totais por período e imprime (5-quinquies). Em 18/12: **desligamento por
link**: o DH manda um link pessoal (confirmado por CPF ou data de nascimento)
para a pessoa preencher o formulário e a entrevista de saída (5-bis). Em
21/12: **liderança definida no topo da aba Equipe**: qualquer obreiro vira
líder na hora e entra na equipe (5-sexies).

**Atualização anterior:** 10 de agosto de 2026 — sessão longa de correções de escopo/
permissão (empurrar usuário sem base + `pendente_alocacao`; acúmulo de
papéis no menu e em Hospedagem; líder de ETED vendo candidatos/inscrições
de escolas que não lidera; líder de escola/seminário com mais edição) e do
formulário de escola/seminário (informações de pagamento + comprovante
obrigatório antes do envio; toggles de campo da seção 5 que não faziam
nada; data/horário de saída/chegada; documento único obrigatório) e
**link único de matrícula pra Seminário** — pula só a pré-inscrição
(candidato vai direto pro formulário completo, nova rota
`/escola/{schoolSlug}/turma/{classId}/matricula`); a aprovação continua
manual, igual ETED (`enrollStudent`, botão "Aceitar aluno"). Detalhes nas
seções 4 e 5. **Nota:** a migration 114 tentou criar um papel `comunicacao` formal
por diagnóstico errado e foi revertida pela 115 no mesmo dia. **13 de
agosto:** Seção 1 passa a pedir Nome (era e-mail) e o e-mail migrou pra
Seção 5, ao lado do celular; upload de documentos (Seção 15, e também
Seções 03/10 do formulário de obreiro) tinha um bug antigo que descartava
o arquivo em vez de salvar — corrigido com buckets próprios
(`application-documents` migration 118, `staff-application-documents`
migration 119) igual ao comprovante de pagamento, com card de
visualização nas duas telas de inscrição; painel de Referências
(pastor/amigo) também corrigido pra não aparecer em escolas/seminários
que escondem essas seções do formulário; e "Histórico de recusas e
exclusões" em `/inscricoes` (que não tinha o mesmo escopo por
escola/ministério da lista principal) corrigido do mesmo jeito; e menu
lateral dos papéis restritos (hospitalidade/cozinha/manutenção/
obreiro_ministério/obreiro_eted/aluno/associado) passa a crescer
conforme a pessoa acumula novas funções, em vez de ficar travado na
lista fixa do papel principal.
**Produção:** https://www.sisgomission.com (Vercel)

---

## 1. Visão Geral

O SISGO é um sistema de gestão **multi-tenant** para bases missionárias da JOCUM e igrejas. Cada organização (base) vive sob um slug na URL (`/{slug}/...`) e tem seus próprios usuários, papéis, módulos e dados — isolados por Row Level Security no PostgreSQL.

---

## 1-bis. Princípios de comportamento e design

Base: pesquisa real de UX e psicologia comportamental (Doherty Threshold,
Nielsen Norman Group, Fogg Behavior Model B=MAP, heurísticas de Nielsen,
pesquisa de fricção em ferramenta corporativa), adaptada ao contexto do
SISGO — **ferramenta interna de gestão**, usada por obrigação por equipe de
base (secretaria, hospitalidade, DH, liderança), não um app de
consumo/doação. O objetivo não é prender atenção — é que ninguém tema abrir
a tela. Estudo completo, com fontes citadas e aplicação tela a tela:
["Dossiê SISGO"](https://claude.ai/code/artifact/bd1a668f-0b18-4e2e-a000-941f4aae44d9)
(irmão do "Dossiê GO Guide", mesmo padrão adotado lá). **Toda tela nova,
fluxo novo ou revisão de UX deve ser avaliada contra estes princípios antes
de ser dada como pronta:**

1. **Feedback tem que corresponder a trabalho de verdade — e o oposto é
   igualmente proibido: nenhuma ação de escrita pode ficar muda.** Nunca
   mostrar sinal de carregamento/progresso sem uma ação real acontecendo por
   trás (bug real: o `nextjs-toploader` disparava a barra verde de
   navegação ao clicar num botão de excluir dentro de um `<Link>` de card,
   sem nenhuma navegação de verdade ocorrendo — corrigido tirando a ação da
   árvore DOM do `<Link>`, nunca aninhando elemento clicável independente
   dentro dele). E nunca deixar um clique sem *nenhum* feedback enquanto o
   servidor processa (outro bug real, mesma origem: um botão com
   `disabled={pending}` só via `opacity-50` — sem trocar o texto — passava a
   sensação de tela travada, porque o `disabled`/dimming sozinho é sutil
   demais pra registrar como "algo está acontecendo"). Toda ação de escrita
   usa `usePendingAction` (`src/hooks/usePendingAction.ts`) ou `SubmitButton`
   (`src/components/ui/SubmitButton.tsx`, via `useFormStatus`) pra
   reconhecer o clique instantaneamente e manter o estado de "salvando…" até
   o servidor responder de verdade — nunca fechar modal/navegar antes da
   Server Action terminar. **`SubmitButton` já troca o texto do botão
   sozinho (`pendingText`, default `"Salvando…"`) — prefira ele pra qualquer
   botão dentro de `<form action={serverAction}>`.** Quando o botão não é um
   submit de formulário (ação disparada via `onClick` + `usePendingAction`
   direto), a troca de texto NÃO é automática — o call site precisa fazer
   `{pending ? 'Verbo-ando…' : 'Texto normal'}` manualmente; `disabled`/
   `opacity-50` sozinhos não contam como feedback suficiente pra este
   princípio. **Buscas independentes não esperam uma pela outra**: se uma
   tela/modal precisa de mais de uma consulta ao banco pra montar (ex.: KPIs
   + lista filtrada), cada uma dispara e atualiza seu próprio pedaço da UI
   assim que volta — nunca um único `Promise.all` que trava a tela inteira
   atrás da consulta mais lenta das duas (visto em `AllocationScreen`,
   `pendentes/ServiceRequestsPanel.tsx`: KPIs da hospitalidade e lista de
   quartos disponíveis são duas buscas separadas, cada uma com seu próprio
   estado de carregamento).
2. **Reduzir fricção é reduzir passos, não adicionar recurso.** Antes de
   adicionar um botão/confirmação/etapa nova, perguntar se um passo
   existente pode sumir. Aplicado: unificação de "marcar em análise" +
   "buscar quartos disponíveis" num clique só em Resolver Hospedagem;
   eliminação do fluxo de "confirmar disponibilidade sem alocar cama" (
   causava condição de corrida de dupla reserva).
3. **Consistência é confiança.** Um mesmo padrão de modal/confirmação em
   todo o sistema — sempre `Modal`/`ConfirmDialog`/`CascadeDeleteDialog`
   (ver seção 10, `createPortal` obrigatório), nunca `window.confirm()`
   nativo do navegador. Cards com ação rápida (editar/excluir) seguem o
   padrão "ação como irmã do `<Link>`, nunca descendente dele" (ver
   `BlockCard.tsx`/`FloorCard.tsx`/`RoomCard` em `hospedagem/`) — mesma
   razão do princípio 1.
4. **Cor carrega significado, não decoração.** Vocabulário de status já
   estabelecido no sistema (amarelo=pendente, azul=em análise,
   verde=resolvido, vermelho=rejeitado/urgente) deve ser reaproveitado, não
   reinventado por módulo — nova cor só entra se representar um estado que
   ainda não existe no vocabulário atual.
5. **Tarefa longa vira etapas curtas.** Se o formulário não cabe numa tela
   sem rolar, quebrar em seções com progresso visível (padrão já usado nas
   inscrições de aluno/obreiro — `PipelineStepper`); se já cabe, não
   fragmentar por fragmentar.
6. **Notificação/gatilho só quando acionável.** Todo alerta novo (push,
   badge, contador na sidebar) precisa, ao ser clicado, resolver uma tarefa
   real — nunca um número que só existe pra parecer que "tem algo
   acontecendo".

**Linha vermelha, sem exceção:** nunca fabricar progresso, contagem de vaga/
disponibilidade fictícia ou qualquer sinal visual de urgência que não
corresponda a dado real — SISGO gerencia gente de instituição missionária
(quarto, cama, aprovação, dado de menor de idade); confiança percebida como
manipulada quebra de um jeito difícil de reconstruir. Mesmo princípio já
adotado no `system.architecture.md` do projeto GO Guide.

---

## 2. Stack

| Camada | Tecnologia |
|---|---|
| Framework | Next.js 15.5 (App Router, React Server Components, Server Actions) |
| UI | React 19 · Tailwind CSS 3 · lucide-react · sonner (toasts) |
| Linguagem | TypeScript 5 |
| Banco / Auth / Storage | Supabase (PostgreSQL com RLS) |
| Mobile | Capacitor 8 (Android + iOS, push nativo, biometria) |
| Push | Firebase Admin (FCM) + tokens em `push_tokens` |
| E-mail | Brevo via API REST v3 (`fetch` direto, sem lib — não é SMTP/Nodemailer) |
| Pagamentos | Asaas · Mercado Pago · PagBank (PIX) — `src/lib/payments/` |
| IoT | Shelly Cloud Control API v2 (lavanderia) — `src/lib/laundry/` |
| QR / Códigos | qrcode (carteirinha digital) · barcode-detector (estoque) |
| Deploy | Vercel (deploy automático a cada push na `main`) |

---

## 3. Estrutura de Rotas

```
/                         → Landing; redireciona usuário logado ao painel certo
/login, /cadastro, /auth  → Autenticação (Supabase Auth, OAuth com callback)
/bases                    → Diretório público de bases
/superadmin/...           → Painel global (papel superadmin)
/supervisor/...           → Painel de supervisão de bases (supervisor_bases)

/[slug]                   → Página pública da base
/[slug]/(admin)/...       → Painel da base (requer sessão + papel na org)
/[slug]/escola/...        → Inscrições públicas de escolas
/[slug]/formulario*/...   → Formulários públicos (obreiros etc.)
/[slug]/carteirinha/...   → Verificação pública da carteirinha digital
/[slug]/lavanderia        → Painel público da lavanderia (QR code)
/[slug]/referencia, /servir, /verificar-email → Fluxos públicos diversos
/[slug]/imprimir-balanco  → Balanço do ano para imprimir/PDF (só gestão; fora do
                            layout do app, uma seção por página A4 deitada)

/api/public/[slug]/*      → API pública JSON (info, events, schools, stats)
                            com CORS — consumida pelo site institucional
                            (projeto jocumat-site, repositório separado)
/api/payments/*           → Webhooks e criação de cobranças
/api/push/*               → Registro e processamento de push
/api/cron/staff-leaves    → Cron diário (Vercel, 11h UTC ≈ 08h BRT, CRON_SECRET):
                            lembrete e vencimento de afastamento/desligamento temporário
                            e cobrança do balanço de fim de ano (seção 5-quinquies)
/api/auth/native-callback → Passthrough do OAuth nativo (deep link sisgo://)
```

### Módulos do painel `(admin)`

`dashboard` · `pessoas` · `obreiros` · `alunos` · `escolas` · `inscricoes` ·
`ministerios` (workspace com mural, equipe e calendário) · `calendario` ·
`comunicacao` (anúncios e eventos de base com audiência por papel — lider_base
e Ministério de Comunicação) · `presenca` · `pendentes` · `financeiro` ·
`caixa` · `minhas-contas` · `cozinha` · `refeicoes` · `reservas` ·
`manutencao` · `configuracoes` · `balanco` (balanço de fim de ano, gestão) ·
`conta` (perfil pessoal — nome, foto com recorte, senha, contas
conectadas — aberto a qualquer usuário logado, sem checagem de papel) ·
`minha-carteirinha` · `minha-lavanderia` (lavanderia como cliente, para
qualquer usuário logado) · `hospedagem` (quartos/camas, agenda, **lavanderia**)

---

## 4. Autenticação e Autorização

- **Sessão:** Supabase Auth com cookies via `@supabase/ssr`. O `middleware.ts`
  (→ `src/lib/supabase/middleware.ts`) valida/renova o JWT em toda requisição
  de página, limpa cookies de refresh token inválido e faz o roteamento por
  papel (superadmin → `/superadmin`, supervisor → `/supervisor`, demais →
  `/{slug}/pessoas`). **Exceção deliberada:** requisições de Server Action
  (`POST` com header `next-action`) pulam esse `getUser()` e retornam direto
  — cada Server Action já valida a própria sessão via `createClient()`
  (`src/lib/supabase/server.ts`); chamar o Supabase de novo no meio do
  middleware virava ponto único de falha (qualquer soluço de rede quebrava
  a Server Action inteira, cliente via "resposta do servidor interrompida").
  Esse bypass tem que vir **antes** de qualquer chamada de rede no
  middleware, não só antes do roteamento por papel.
- **OAuth mobile:** PKCE client-side + rota passthrough + deep link `sisgo://`
  (nunca server action para OAuth no app nativo).
- **Papéis (RBAC):** tabela `roles` + `organization_users` liga usuário↔org↔papel.
  Papéis principais: `superadmin`, `supervisor_bases`, `admin_base`, `lider_base`,
  `dh`, `hospitalidade`, `lider_eted`, entre outros. Helpers em
  `src/lib/auth/permissions.ts` (`isManagementRole`, `canSeeHospedagem`, ...).
- **Usuário sem base → `pendente_alocacao`:** `/superadmin/inscricoes`
  ("Inscrições Soltas") lista quem criou conta mas nunca ficou vinculado a
  nenhuma `organization_users`. O botão "→ Nome da Base"
  (`pushUserToBase` em `superadmin/inscricoes/actions.ts`) cria essa linha
  com o papel provisório `pendente_alocacao` (sem permissão nenhuma) +
  `people`/`staff_profiles` (área/função em branco) e enfileira o evento de
  notificação `staff_assigned` — o DH da base recebe um push pra definir
  área e função pelo Quadro de Obreiros (`/{slug}/obreiros`), onde a pessoa
  aparece destacada em âmbar e já com o formulário aberto até isso ser
  feito. **Antes disso o botão só navegava, sem vincular nada** — era um
  link decorativo; a atribuição de verdade não existia.
- **Notificações** (`notification_events` → `notification_logs`, processado
  por cron a cada minuto em `/api/push/process` → `processNotificationEvents`
  em `src/lib/notifications/process-events.ts`): destinatários vêm de
  `getRecipientUserIds` (`src/lib/notifications/recipients.ts`), que resolve
  gestão (`superadmin`/`admin_base`/`lider_base`/`dh`) e departamentos
  (`manutencao`/`hospitalidade`/`secretaria`) da organização.
  **`organization_users.role_id` é `uuid` (FK pra `roles.id`), não o nome do
  papel** — o filtro `.in('role_id', [...])` precisa primeiro resolver os
  nomes pra ids via `roles`; comparar direto com strings tipo `'dh'` nunca
  bate com nada e a notificação nunca chega a ninguém, silenciosamente (bug
  que existia desde a criação do arquivo — nenhum evento de gestão jamais
  notificou ninguém até ser corrigido).
- **Role preview:** administradores podem visualizar o sistema como outro papel
  (`src/lib/role-preview.ts`).
- **Acúmulo de papéis** — uma pessoa tem UM papel principal
  (`organization_users.role_id`, o que define "em que trilha" ela está:
  `lider_eted`, `dh`, `obreiro_ministerio` etc.), mas pode enxergar módulos
  extras de três formas que se somam, todas resolvidas por request (sem
  cache) em `getCurrentOrganizationRole`/`layout.tsx`:
  1. `organizations.role_accumulations` (jsonb `{papel: [papéis...]}`,
     configurável em `/{slug}/configuracoes`) — regra **da base inteira**,
     vale pra todo mundo com aquele papel principal.
  2. `organization_users.extra_roles` (array por pessoa) — "Funções
     adicionais" no Quadro de Obreiros, editado manualmente pelo DH.
  3. `ministries.linked_role` — um Ministério (`/{slug}/ministerios/nova`)
     pode ser "vinculado" a um papel do sistema (`hospitalidade`,
     `secretaria`, `dh`, `cozinha`, `manutencao`, `comunicacao`); qualquer
     `ministry_leaders`/`ministry_members` **ativo** daquele ministério
     ganha esse papel dinamicamente (`linkedRoles` em `layout.tsx`), sem
     precisar virar o papel principal de ninguém — dá pra ser líder de
     ETED (principal) e também estar no Ministério de Hospitalidade
     (linked_role) ao mesmo tempo.
  - `buildNav` (`src/app/[slug]/(admin)/layout.tsx`) monta o menu a partir
    de `[role, ...accumulatedRoles, ...extraRoles, ...linkedRoles]`. **Bug
    corrigido:** as ramificações de menu restrito (Hospitalidade, Cozinha,
    Manutenção, Obreiro de Ministério, Obreiro de Escola, Aluno/Associado)
    entravam checando esse conjunto todo (`is(role)`) em vez de só o papel
    principal — então quem acumulava, digamos, `hospitalidade` por um
    ministério vinculado caía inteiro no menu estreito de Hospitalidade e
    **perdia** o menu do próprio papel principal (Escolas, Inscrições...).
    Essas ramificações agora só entram por `role === '...'` (papel
    principal exato); o acesso acumulado continua sendo somado no menu
    completo pelas flags `show:` de cada item, que já usavam o conjunto
    certo.
  - **13 de agosto — a lista fixa dessas ramificações restritas não
    crescia com papéis acumulados:** o `pick(...)` de cada ramificação
    (Hospitalidade, Cozinha, Manutenção, Obreiro de Ministério, Obreiro de
    Escola, Aluno/Associado) filtra `all` só por href, ignorando o `show:`
    de cada item — então mesmo sendo o papel principal certo, se a pessoa
    acumulasse depois uma função nova (ex.: virar membro de um ministério
    com `linked_role`), o item que aquela função libera nunca entrava,
    porque não estava na lista fixa. **Confirmado em produção:** um
    obreiro de ministério (papel principal) que também é membro do
    Ministério "Comunicação" (`linked_role='comunicacao'`) nunca via o
    item "Comunicação" no menu, apesar de `is('comunicacao')` já dar
    `true` pra ele. Corrigido com `withAccumulatedExtras(narrow)` — soma
    ao final da lista fixa qualquer item de `all` cujo `show` seja `true`
    e que ainda não esteja nela; os itens amplos (Pessoas, Financeiro,
    Configurações) continuam de fora pra papel restrito puro porque seus
    `show:` dependem de `isManagement` (calculado só a partir do papel
    principal) ou de papéis específicos, não do acúmulo em si.
  - **Ministério com `linked_role` não sincronizava nada** — vira membro/
    líder de um ministério vinculado dava acesso ao módulo (via
    `linkedRoles`, dinâmico, ponto acima), mas quem ainda estava
    `pendente_alocacao` continuava aparecendo assim no Quadro de Obreiros/
    Pessoas, com área em branco. `addMember`
    (`ministerios/[id]/actions.ts`) agora promove esse caso específico —
    só quando o papel atual é o placeholder `pendente_alocacao` — pro
    papel vinculado, preenchendo `staff_profiles.area`/`role_title`; quem
    já tem um papel real não é tocado (o acesso extra já vem certo via
    `linkedRoles`). Essa promoção só acontece se existir uma linha em
    `roles` com esse nome — **não** existe pra `comunicacao` de propósito
    (ver "Comunicação da Base" abaixo); uma migration 114 tentou criar
    essa linha por engano (achou que era preciso pro módulo funcionar,
    quando na verdade já funcionava só com o texto em
    `ministries.linked_role`) e foi revertida pela 115, porque teria
    deixado `comunicacao` virar papel principal de quem está
    `pendente_alocacao` — o oposto do design ministério-escopado.
  - **`assignSchoolLeader`** (atribuir líder de escola/seminário,
    `escolas/[id]/actions.ts`) troca o papel principal pra `lider_eted`
    mas, até essa correção, nunca preenchia `staff_profiles.area` —
    ficava sem área no card e o seletor de área nascia vazio ao editar a
    função depois. Agora preenche área (nome da escola) + função
    ("Líder"), no mesmo padrão que `confirmTransferAsDH` já usava pra
    transferência entre ministérios.
  - **`getCurrentOrganizationRole`** (`src/lib/auth/org-role.ts`) agora
    também calcula `linkedRoles`/`allRoles` (mesmo cálculo de
    `ministry_leaders`/`ministry_members` → `ministries.linked_role` que
    antes só existia dentro de `layout.tsx`, duplicado pro menu). Motivo:
    as 5 páginas do módulo Hospedagem (`hospedagem`, `hospedagem/quartos`,
    `hospedagem/quartos/[roomId]`, `hospedagem/lavanderia`,
    `hospedagem/lavanderia/historico`) tinham cada uma sua própria query
    ad-hoc em `organization_users` + `canSeeHospedagem(role)` só com o
    papel principal — então o item "Hospedagem" já aparecia certo no menu
    pra quem tinha o papel só por acumulação (ex.: líder de ETED que
    também lidera o Ministério de Hospitalidade vinculado), mas clicar
    caía em `notFound()`, porque a página nunca soube desse acesso
    acumulado. As 5 agora usam `getCurrentOrganizationRole` +
    `userHasAnyRole(allRoles, HOSPEDAGEM_ROLES)`. **Padrão a repetir:**
    qualquer página nova que faça sua própria query de papel em vez de
    usar esse helper corre o mesmo risco — nunca reimplementar a checagem
    de permissão do zero.
  - **Líder de escola/seminário com acesso mais completo** — a visão de
    líder de ETED em `escolas/[id]/configuracoes` era deliberadamente
    mais enxuta que a de gestão: só lia nome/subtítulo/tipo, não criava
    turma nova, não editava descrição pública/e-mail/visibilidade. Por
    pedido do usuário (decisão de produto, não bug), o líder passou a ter
    os mesmos formulários de "Informações gerais", "Conteúdo público",
    "Visibilidade", "E-mail da escola" e "Nova turma" que a gestão já
    tinha — reaproveitando as mesmas server actions (`updateSchool`,
    `updateEmail`, `createTurma`), sem checagem de papel adicional dentro
    delas (a página já garante que o líder só acessa a escola que
    lidera). Ficam exclusivos de gestão, por decisão consciente: atribuir/
    trocar/remover o próprio líder da escola, e adicionar obreiro sem
    passar pela aprovação do DH (o líder continua só podendo "solicitar").
  - **Escopo de `/{slug}/inscricoes` por papel** (`roleFiltered` em
    `inscricoes/page.tsx`): líder de ETED só devia ver `pre_inscricao`
    (interesse) e `obreiro`/`pre_inscricao_obreiro` da(s) escola(s) que
    lidera (`allowedSchoolIds`, de `school_leaders`) — o comentário no
    código já dizia "aluno e obreiro", mas o filtro nunca checava o tipo
    `aluno` (candidato com `student_applications` completo), que caía no
    `return true` final e vazava candidatos de **qualquer** escola da
    base pra qualquer líder de ETED. Bug pré-existente (não introduzido
    nas correções desta sessão), só apareceu com a primeira líder de
    ETED de verdade testando com candidatos de escolas diferentes. Líder
    de Ministério (`isLiderMinisterio`) já filtrava certo — só não tinha
    o mesmo espelhamento pro lado de ETED.
- **RLS:** toda tabela de negócio tem policies por organização e papel. Server
  actions administrativas usam `createAdminClient()` (service role) após checar
  permissão na aplicação.
- **Conta pessoal (`/{slug}/conta`, `src/app/[slug]/(admin)/conta/`):**
  self-service para qualquer usuário logado (sem checagem de papel — igual a
  `minha-carteirinha`/`minha-lavanderia`). Nome e avatar ficam em
  `user_metadata` (`full_name`, `avatar_url`); troca de senha reautentica com
  `signInWithPassword` antes de `updateUser({ password })`; conexão com Google
  usa `auth.linkIdentity`/`unlinkIdentity` (client-side, exige **Manual
  Linking** habilitado no Supabase Dashboard) — só permite desvincular se
  sobrar outra forma de entrar. Foto de perfil: recorte circular
  arrastável/zoom no client (`AvatarCropperModal`, canvas puro, sem lib
  externa), convertida para WebP antes do upload ao bucket `avatars`
  (Storage, público para leitura, escrita restrita à própria pasta
  `auth.uid()/`). Trocar ou remover a foto apaga o arquivo antigo do bucket
  (sem resíduo). Retorno do fluxo de vinculação do Google usa
  `/auth/callback?next=<path>` (o callback normal só redireciona por papel;
  `next` é validado como path relativo antes de ser usado).
- **Comunicação da Base (`/{slug}/comunicacao`) e início do aluno:** novo
  módulo para `lider_base` + membros/líderes do Ministério de Comunicação
  criarem anúncios (`base_announcements`) e eventos de base
  (`base_calendar_events`) com audiência granular por papel
  (`visible_to_roles text[]`, `null` = todos, opções em
  `src/lib/audience-roles.ts`). A tela "Início" do aluno foi reformulada
  (sem card de Reservas) com versículo do dia, anúncios da base filtrados
  pela audiência e "Próximos eventos" (base + escola, via
  `school_calendar_events.visible_to_students`, padrão visível).
  **Padrão de permissão reaproveitado:** `ministries.linked_role` ganhou o
  valor `'comunicacao'`, mas — diferente de Hospitalidade/Secretaria/
  Cozinha/Manutenção/DH — **não** virou um `Role` formal no enum de
  `src/lib/auth/permissions.ts`; o acesso é resolvido por participação no
  ministério (`ministry_leaders`/`ministry_members`), não por papel
  principal. Útil como padrão para futuras permissões "ministério-scoped"
  sem inflar o enum de `Role`. `src/lib/school-scope.ts` resolve as escolas
  em que um usuário aluno está matriculado (via `student_profiles`/
  `person_contacts`/`class_students`/`student_applications`), usado para
  filtrar os eventos de escola que aparecem no início dele.
- **Busca global** (painel "Ver tudo", `src/components/layout/AllAppsMenu.tsx`
  + `src/lib/search/global-search.ts`): duas camadas independentes, não uma só.
  1. **Atalho de menu** — filtro client-side sobre a lista de navegação, com
     match tolerante a acento e letra fora de ordem (`matchesLabel`, tipo
     busca de comando de editor) mais um dicionário curado de sinônimo por
     ícone (`ICON_KEYWORDS`, ex. "lavadoura"/"lavadora" → Lavanderia,
     "ausência"/"chamada" → Presença) — necessário porque o nome de uma
     funcionalidade (ex. "Declarar ausência") não é registro de banco, não
     tem como "buscar de verdade". Usa a lista *completa* de atalhos
     (`searchNavItems`, calculada em `layout.tsx` sem o filtro de complemento
     que a grade de navegação aplica), não só o que falta na sidebar atual —
     senão um atalho já fixo na sidebar ficaria invisível pra busca.
  2. **Conteúdo real** — server action `globalSearch(slug, query)`, dispara a
     partir de 2 caracteres (debounce 300ms). Resolve o papel do usuário com
     `getCurrentOrganizationRole` (o mesmo helper de `/escolas`,
     `/ministerios`, `/calendario` — nunca confia em nada vindo do cliente) e
     busca por nome/título/conteúdo em Pessoas, Escolas, Turmas, Ministérios,
     Inscrições, Calendário (`base_calendar_events`/`school_calendar_events`/
     `ministry_calendar_events`/`personal_calendar_notes`), Reservas,
     Solicitações (`service_requests`, escopado por
     `organizations.department_assignments`) e Mensagens de mural
     (`ministry_messages`) — cada bloco só roda e só é visível se aquele
     papel já teria acesso àquela tela, escopado (escola do líder de ETED,
     ministério do líder de ministério, departamento da hospitalidade/
     manutenção/secretaria etc.) com o mesmo padrão de `.in('col', ids.length
     ? ids : ['no-match'])` já usado nas páginas de origem — replicado, nunca
     reinventado. Sem rota de detalhe por item (reservas, solicitações), o
     resultado linka pra lista; calendário linka pro ano do evento
     (`?ano=`); inscrições pré-preenchem a busca da própria página (`?q=`).

---

## 5. Banco de Dados

- **Migrations:** `supabase/migrations/NNN_nome.sql`, numeradas (001→112+),
  aplicadas manualmente com `psql "$DATABASE_URL" -f <arquivo>` (a
  `DATABASE_URL` está em `.env.local`). Não há CLI do Supabase configurada.
  Banco único — é produção mesmo, sempre confirmar com o usuário antes de
  rodar.
- **Storage buckets:** `logos` (branding da org) e `avatars` (foto de perfil
  pessoal, migration 108) — ambos públicos para leitura; escrita restrita a
  usuários autenticados (avatars: só na própria pasta, via policy em
  `storage.foldername(name)[1] = auth.uid()`).
- **Domínios principais:** pessoas/contatos, escolas e inscrições
  (`school_interest_forms` = pré-inscrição; `school_applications` = formulário
  completo com `form_data` jsonb), ministérios (com `linked_role`), hospedagem
  (quartos, camas, alocações), lavanderia (`laundry_machines`,
  `laundry_pricing`, `laundry_sessions`, `laundry_device_models`), financeiro,
  cozinha/refeições, estoque com código de barras, calendários
  (`base_calendar_events`, `ministry_calendar_events`), mural de mensagens,
  push (`push_tokens`).
- **Regra de ouro:** registros nunca são apagados — inscrições/pessoas são
  **realocadas** ou inativadas, preservando histórico.
- **Recusa × Exclusão em inscrições:** desde a migration 109, as 4 tabelas de
  inscrição (`school_interest_forms`, `staff_interest_forms`,
  `student_applications`, `staff_applications`) aceitam um status `excluido`
  além do `descartado`/`reprovado` já existente — "Recusar" (candidato
  avaliado e não aceito) e "Excluir" (cadastro errado, duplicado) são ações
  distintas na UI (`RecusarModal`/`ExcluirModal` em
  `src/app/[slug]/(admin)/inscricoes/RecusarModal.tsx`) e agora gravam status
  diferente — mesma server action (`recusar`, com um campo `kind`), mesmo
  motivo obrigatório, mesma regra de nunca apagar.
- **`schools.school_type` ≠ `type` nos tipos gerados:** `src/types/database.ts`
  lista essa coluna como `type`, mas a coluna real no banco é `school_type`
  (migration 003) — o arquivo de tipos está desatualizado nesse ponto.
  Confiar nele sem checar `\d schools` já causou um bug real (insert de nova
  escola em `escolas/nova/page.tsx` gravava numa coluna inexistente e falhava
  em silêncio, sem nunca redirecionar). Sempre conferir a coluna de verdade
  (`psql "$DATABASE_URL" -c "\d schools"`) antes de confiar nesse arquivo
  pra essa tabela especificamente.
- **`schools.type_name` (migration 133) — nome do tipo, livre e genérico:**
  `school_type` continua com os mesmos valores internos de sempre ('eted',
  'seminario', 'segundo_nivel', 'udn', 'curso_online', 'voluntariado',
  'outro') e continua controlando comportamento (formulário curto/longo,
  matrícula automática pra 'seminario') — os valores nunca podem ser
  renomeados porque a API pública (`api/public/[slug]/schools`,
  `.../events`) os expõe pra sites institucionais externos que já fazem
  `school_type === 'eted'` direto (ex.: `jocumAt_site`, outro repositório).
  O que mudou é a UI: `SCHOOL_TYPES` em `src/lib/schools.ts` agora rotula
  as poucas opções de categoria de forma genérica ("Programa de formação",
  "Curso curto", "Curso de nível avançado", "Outro" — sem nomenclatura de
  uma instituição específica), e a instituição digita livremente o nome de
  verdade do tipo em `type_name` (ex. "ETED", "Curso Técnico",
  "Pós-graduação"), com sugestão via `<datalist>` dos nomes já usados na
  organização (não há tabela/tela de cadastro de tipos — o "salvar pra
  próxima" é só reaproveitar os valores distintos já gravados em
  `schools.type_name`). `schoolDisplayType(school)` (`src/lib/schools.ts`)
  é a função de exibição: mostra `type_name`, caindo pro rótulo genérico da
  categoria (`schoolTypeShortLabel`) só pra dado legado sem `type_name`.
- **Escolas ficam mais leves com "Seminários":** `school_type='seminario'`
  agora tem grupo e seção próprios em `/escolas` (`schoolTypeGroup`/
  `schoolTypeShortLabel` em `src/lib/schools.ts`), separado de "Escolas de
  2º Nível". O formulário de inscrição (`FormularioInscricao.tsx`) fica
  configurável por escola via `schools.form_config.hidden_fields`
  (mecanismo já existente, `escolas/[id]/formulario/page.tsx`): além de
  esconder campo por campo, dois marcadores sintéticos novos permitem
  esconder blocos inteiros — `s8.pastor_bloco` (some com todo o bloco de
  referência de pastor, título/aviso incluídos) e `sX.oculto` (pula a etapa
  X inteira do assistente, ex. `s9.oculto` pra Referência de Amigo). A
  validação de "e-mail ou telefone do pastor obrigatório" em `handleNext`
  respeita `s8.pastor_bloco` — não trava mais o envio quando o bloco está
  escondido.
- **Informações de pagamento + comprovante obrigatório:** mesma tela
  (`escolas/[id]/formulario/page.tsx`, mesma permissão — inclui
  `lider_eted`) ganhou um texto livre salvo em
  `schools.form_config.payment_info` (chave nova no mesmo jsonb, sem
  migration) — vale pra qualquer escola, não só `school_type='seminario'`,
  e só aparece se o líder preencher. Quando preenchido, o comprovante de
  pagamento passa a ser **obrigatório antes do envio de verdade**: ao
  terminar a última seção visível, se `payment_info` existir, o
  componente (`FormularioInscricao.tsx`) não chama `enviarFormulario`
  ainda — mostra `PaymentGateScreen` (informações de pagamento + upload
  `required` de imagem/PDF até 10MB); só depois do upload dar certo é que
  `enviarFormulario` é chamado e a inscrição é marcada `status='enviado'`.
  `anexarComprovante` (`actions.ts`) por isso aceita aplicação ainda em
  `'rascunho'` (não só `'enviado'+`) — o comprovante é anexado ANTES do
  status mudar. Valida token/base/tipo/tamanho, grava no bucket privado
  `payment-receipts` e salva metadados/caminho em
  `school_applications.form_data.payment_receipt`; a equipe abre o
  arquivo na visualização da inscrição por URL assinada (1h). Escolas sem
  `payment_info` configurado não passam por essa tela — comportamento
  idêntico ao de antes (envia direto).
  - **24 de agosto — bug real, achado investigando "inscrições não estão
    chegando" no Seminário de Hospitalidade:** `awaitingPayment` (o que
    decide se `PaymentGateScreen` aparece) era só `useState(false)` — client
    state, não persistido em lugar nenhum. Quem terminava a última seção do
    formulário, entrava na tela de pagamento e depois perdia a conexão,
    fechava a aba ou tinha o navegador recarregado em segundo plano (comum
    em celular) voltava, ao reabrir o mesmo link, pra ÚLTIMA SEÇÃO do
    formulário (já toda preenchida) em vez da tela de pagamento — confuso o
    bastante pra a pessoa desistir sem entender que faltava um passo.
    **Confirmado em produção:** duas candidatas reais (Suelen Waltrick,
    Micheli Karal Tondin) preencheram o formulário inteiro até a Seção 16
    (aceite final, todos os checkboxes marcados) mas nunca tiveram
    `form_data.payment_receipt` nem `enviarFormulario` chamado —
    `school_applications.status` ficou em `'rascunho'` pra sempre, então
    nunca vira uma `school_interest_forms`/aparece em `/inscricoes` (só é
    criada dentro de `enviarFormulario`). Corrigido inicializando
    `awaitingPayment` a partir do estado salvo: se `payment_info` existe,
    não tem `form_data.payment_receipt` ainda, e `current_section` já é a
    última seção visível, a tela de pagamento aparece direto ao reabrir o
    link — sem precisar preencher nada de novo. Os links dessas duas
    candidatas ainda são válidos (expiram só em setembro), então elas
    conseguem terminar reabrindo o mesmo link, sem reenviar nada.
  - **Observação separada, não corrigida ainda:** a rota pública do link
    único de matrícula (`/escola/{schoolSlug}/turma/{classId}/matricula`)
    cria uma `school_applications` nova a CADA acesso, sem distinguir
    visita real de crawler de preview de link (WhatsApp/Telegram/etc. —
    comuns quando o líder compartilha o link em grupo). No caso do
    Seminário de Hospitalidade isso gerou ~64 rascunhos travados na Seção 1
    (nunca preenchidos) — não afeta candidatos reais, só suja o banco.
  - **25 de agosto — mesmo padrão levado pro fluxo de obreiro
    (`staff_applications`), de forma compartilhada em vez de duplicada:**
    `DocumentPreviewGrid`/`AdminFileUpload`/`IncompleteFormLinkCard`
    (já eram presentacionais, sem dependência de tabela) mudaram de
    `inscricoes/formulario/[id]/` pra `src/components/inscricoes/`, ao
    lado de `PipelineStepper`/`AvancarEtapaControl` que já eram
    compartilhados entre escola e obreiro. `IncompleteFormLinkCard`
    trocou o import direto de `reenviarLinkFormulario` (escola) por
    injeção de dependência — recebe `onGenerateLink`/`formPathPrefix`
    por prop, mesmo padrão que `AdminFileUpload.onUpload` já usava — e
    `src/lib/inscricoes/resendLink.ts` (`getOrRegenerateToken`) extrai a
    lógica de "devolve o token válido ou gera um novo" pra um helper só,
    parametrizado por tabela (`school_applications`/`staff_applications`,
    mesmo formato de `token`/`token_expires_at` nas duas); cada domínio
    mantém sua própria checagem de papel (já eram diferentes). Do lado
    obreiro: `salvarSecaoObreiroComArquivos` passa a validar cada
    documento antes do upload (mesmo `basicImageSanity`/
    `classifyDocument`, novo `DocumentKind` `certidao_casamento`); a
    visualização (`inscricoes/formulario-obreiro/[id]/page.tsx`) trocou
    o grid antigo (`<a target="_blank">`) pelo `DocumentPreviewGrid` e o
    banner estático de "não preenchido" pelo card de reenvio de link de
    verdade (só quando `status='rascunho'` — obreiro não tem conceito de
    comprovante de pagamento, então a condição de "incompleto" é mais
    simples que a de escola); a edição de obreiro (que nunca teve upload
    de arquivo nenhum — a Seção 10 de documentos nem aparecia lá) ganhou
    `editar/actions.ts` novo (`anexarDocumentoObreiroAdmin`, grava sempre
    em `form_data.s10` — a seção que sempre existe, ao contrário da 03
    que só mostra certidão quando casado) e a seção "Documentos" na tela.
  - **25 de agosto — lista de `/inscricoes` agrupada por escola/ministério
    e turma** (`InscricoesList.tsx`): antes era uma sequência única
    ordenada por data — com mais de uma turma aberta na mesma escola
    (ex.: DTS + Seminário de Hospitalidade), ficava difícil saber de onde
    vinha cada inscrição sem abrir uma por uma. Os itens já filtrados
    (abas Todas/Alunos/Obreiros + etapa + busca continuam existindo,
    filtrando antes do agrupamento) passam por duas camadas de `Map`:
    primeiro por `schoolId` ou, na falta dele, `ministryId` (obreiro pode
    estar vinculado a um ou outro); dentro de cada grupo, por `classId`
    — só quando existe (obreiro nunca tem turma, cai direto sem esse
    nível; aluno sem turma ainda vai pra um bucket "Outras inscrições"
    ao lado das turmas de verdade, só quando o grupo também tem alguma
    turma). Sem escola/ministério (aguardando encaminhamento) cai num
    grupo final "Sem escola/ministério vinculado". Cada grupo é um
    `<details open>` recolhível (mesmo padrão do Histórico de recusas
    logo abaixo), usando *named groups* do Tailwind (`group/escola`,
    `group/turma`) pra cada nível animar sua própria seta sem os dois
    girarem juntos — o unnamed `group` do Tailwind casa com qualquer
    ancestral, não só o mais próximo. O corpo de renderização de cada
    item (grande — steppers, formulários, ações) não mudou nada por
    dentro, só virou uma função (`renderItem`) chamada de dentro de cada
    grupo/subgrupo em vez de inline num `.map()` só, pra poder ser
    reaproveitado nos três pontos onde um item pode aparecer agora.
  - **25 de agosto — reencaminhar inscrição pra outra escola/ministério a
    qualquer momento** (`page.tsx`/`InscricoesList.tsx`): antes só dava
    pra encaminhar pré-inscrição **sem preferência nenhuma**
    (`school_id`/`ministry_id` nulo); descoberto no meio do processo que
    o obreiro serve é em outro ministério, ou o aluno quer trocar de
    escola, não tinha como sem editar direto no banco.
    `encaminharParaEscola`/`encaminharParaMinisterio`
    (`school_interest_forms`/`staff_interest_forms`) passam a funcionar
    mesmo quando já tem escola/ministério — só viram um `<details>`
    recolhido ("Encaminhar para outra escola/ministério") em vez do
    bloco sempre visível "Sem preferência", que continua igual pra quem
    de fato não tem nada definido ainda. `encaminharParaEscola` agora
    limpa `class_id` quando a escola muda de verdade (turma da escola
    antiga não faz sentido continuar vinculada); se já existe
    `school_applications` (formulário enviado) pra escola antiga, mostra
    um aviso — não bloqueia — de que o formulário antigo fica lá, precisa
    mandar um novo pra escola nova. Nova `reencaminharObreiro`, pro
    obreiro já convertido (`staff_applications`) — não tinha *nenhum*
    jeito de mudar ministério/escola depois de aprovado; mesmo padrão de
    `ministry_id`/`school_id` sempre escritos juntos que
    `encaminharParaMinisterio` já usava, dentro do "Mais ações" já
    existente pra esse tipo. **`tipo: 'aluno'`
    (`student_applications`) ficou de fora de propósito** — confirmado
    no banco (`select count(*)` = 0) que essa tabela nunca recebe
    `INSERT`, é código morto documentado desde antes desta sessão.
  - **25 de agosto — líder de ETED/ministério pede transferência, DH aprova
    e encaminha com o que já existe:** os mesmos botões "Encaminhar..."
    acima ganharam gate mais largo (`canWrite` → `canWrite ||
    canWriteEted`/`canWriteObreiro`, que já inclui líder de ministério e
    ETED) — mas o formulário dentro do modal é condicional: DH continua com
    o form de sempre (encaminha na hora, sem mudança de comportamento);
    líder vê um `SolicitarTransferenciaForm` novo (destino + motivo
    obrigatório) que cria uma `service_requests` em vez de mudar
    `school_id`/`ministry_id` direto. `service_requests` (bucket já usado
    pra hospedagem — `status` `pendente/em_analise/.../resolvido/rejeitado`,
    `target_department` já aceita `'dh'`, `request_type` sem CHECK) ganhou
    `school_interest_form_id`/`staff_interest_form_id` (migration 120) —
    só tinha as versões pós-conversão `school_application_id`/
    `staff_application_id` (adicionadas antes pra hospedagem), faltava
    poder anexar numa pré-inscrição ainda. Motivo e destino pedido vão pro
    `description`, que o `ServiceRequestsPanel` (`/pendentes`) já
    renderiza — **nenhuma mudança em `/pendentes`**, por decisão do
    usuário (reaproveitar 100% em vez de construir uma ponte nova
    pré-preenchendo o encaminhar do DH). Nova
    `assertCanRequestTransfer` (`inscricoes/page.tsx`) — como as actions
    usam `createAdminClient()` (ignora RLS), sem checagem própria
    qualquer usuário autenticado poderia forjar uma solicitação; mesmo
    rigor (só papel, sem verificar posse do item específico) que
    `assertCanRequestHospedagem` já usa nos arquivos irmãos de
    hospedagem.
- **Toggles de campo da seção 5 não faziam nada — bug real, corrigido:**
  a tela de configuração (`escolas/[id]/formulario/page.tsx`) sempre
  listou `estado_civil`, `servico_militar`, `rg`, `cpf`, `passaporte`,
  `trabalha`, `experiencias`, `habilidades`, `instagram`, `facebook`,
  `linkedin`, `outros_links` como campos ocultáveis, mas o componente do
  formulário (`FormularioInscricao.tsx`) nunca tinha o wrapper `<H id="...">`
  correspondente pra a maioria deles — desmarcar o checkbox na config não
  tinha efeito nenhum no formulário público. Corrigido campo a campo.
  Endereço e redes sociais viraram blocos inteiros ocultáveis de uma vez
  (`s5.endereco_bloco`, `s5.redes_bloco`, mesmo padrão de `s8.pastor_bloco`)
  em vez de campo a campo. Documento passa a exigir só **um** entre
  RG/CPF/Passaporte (antes RG+CPF eram os dois obrigatórios pra
  brasileiro) — validação customizada em `handleNext`, que também respeita
  quais desses três a escola escondeu (se os três estiverem escondidos,
  não exige nada). O upload de documentos (seção 15) passa a pedir só
  o(s) documento(s) que a pessoa de fato preencheu na seção 5, em vez de
  todos com base só em nacionalidade. Seções 6 (Histórico pessoal) e 7
  (Família) ganham suporte a `oculto` (etapa inteira) — reaproveita o
  filtro genérico por número de seção que 9/11/13/14 já tinham, sem
  precisar mexer nos componentes `S6Historia`/`S7Familia`. Seção 4 ganha
  "Data prevista de saída"/"Horário previsto de saída" ao lado da "Data
  de chegada" que já existia (e que, por sinal, também nunca tinha
  aparecido na tela de configuração até essa correção).
- **Itens do Termo de compromisso (seção 3) configuráveis por escola:**
  os 10 itens de `d.s3.terms` agora podem ser escondidos individualmente
  (`s3.termo_1`...`s3.termo_10`, novo grupo em `CONFIGURAVEL`).
  `S3Termo` filtra pelo `HiddenCtx` **antes** de numerar, pra não deixar
  buraco na numeração exibida (pula de "8." pra "9." corretamente quando
  um item do meio é escondido) — usa `useContext(HiddenCtx)` direto em
  vez do wrapper `<H>`, já que aqui precisa saber quais itens sobraram
  pra recalcular o índice.
- **Pipeline de matrícula de aluno (ETED) — como é hoje:**
  `school_interest_forms` (pré-inscrição, pública e reaproveitável em
  `/escola/{schoolSlug}/inscricao`) → DH/líder aciona
  `DisponibilizarFormularioButton` → `disponibilizarFormulario`
  (`inscricoes/page.tsx`) cria `school_applications` com
  `interest_form_id` + token único (uma pessoa = um token, gerado
  manualmente) → candidato preenche/envia (`enviarFormulario`,
  `formulario/[token]/actions.ts`) → **única ação de conversão pra
  "aluno matriculado" de verdade**: `aprovar(tipo='pre_inscricao')`
  (`inscricoes/page.tsx`), acionada manualmente pelo DH/líder no botão
  "✓ Aceitar aluno" — cria/reativa `student_profiles`, upsert em
  `class_students`, marca `school_interest_forms.status='convertido'`.
  **`school_applications.status` nunca chega a `'aprovado'` nesse
  caminho** (fica em `'enviado'`/`'em_analise'` pra sempre) — quem marca
  "já convertido" é o `school_interest_forms.status`.
  **`student_applications`** (tabela do schema original, migration
  001) **é código morto** — aparece em `/pendentes` e `/inscricoes`
  como "Candidato a Aluno"/tipo `aluno`, mas nenhum `INSERT` acontece
  nela em lugar nenhum do código atual; sempre vazio na prática. Não
  confundir com `school_applications` (é outra tabela).
- **Link único de matrícula pra Seminário — pula só a pré-inscrição, não
  a aprovação:** só pra `schools.school_type = 'seminario'`. Nova rota
  pública `/escola/{schoolSlug}/turma/{classId}/matricula` (sem token na
  URL, reaproveitável — o líder gera um link por turma na tela da turma,
  `DirectEnrollLinkBox`, só aparece se a turma tiver `registrations_open`
  e a escola for pública): cada acesso cria uma `school_applications`
  nova (`rascunho`, **sem** `interest_form_id`) e redireciona pro
  `FormularioInscricao.tsx` de sempre — reaproveita 100% da UI e da
  validação, sem rota/página duplicada. Diferente do fluxo de ETED, o
  candidato nunca preenche um formulário curto separado antes — vai
  direto pro completo. **A partir do envio, porém, o fluxo volta a ser
  idêntico ao de ETED**: `enviarFormulario` detecta `interest_form_id`
  nulo + escola `seminario` e, só nesse momento (não antes), cria o
  `school_interest_forms` (já com `status='em_analise'`, resolvendo/
  criando a pessoa a partir do que ela mesma preencheu —
  `form_data.s1.nome` + `form_data.s5.email`/`celular`, já que não existe
  pré-inscrição por trás pra linkar) e liga de volta em
  `school_applications.interest_form_id`. Isso faz o INSERT dessa
  `school_interest_forms` disparar sozinho a notificação "Nova
  pré-inscrição" já existente (trigger da migration 066) e faz a pessoa
  aparecer em `/inscricoes` exatamente como uma pré-inscrição normal —
  **precisa do DH/líder clicar "✓ Aceitar aluno" pra virar aluno de
  verdade**, mesmo `aprovar()`/`enrollStudent` de sempre, nada de
  matrícula automática.
- **Seção 1 pede Nome, Seção 5 pede E-mail (era o contrário):** a Seção 1
  isolada só com campo de e-mail, logo antes da Seção 5 (que já pedia
  Nome completo) parecia pedir "e-mail duas vezes" pro candidato. Trocado:
  `S1Nome` (era `S1Email`) agora pede nome (`s1.nome`), e o e-mail saiu da
  Seção 1 e entrou na Seção 5 logo após o campo Celular (`s5.email`,
  `FormularioInscricao.tsx`). `findOrCreatePersonFromApplication`
  (`actions.ts`) e as duas telas administrativas de visualizar/editar
  inscrição (`inscricoes/formulario/[id]/page.tsx` e `.../editar/page.tsx`)
  foram atualizadas pra ler dos campos novos, com fallback pro campo antigo
  (`s1.email`/`s5.nome`) nas inscrições enviadas antes da troca.
- **Upload de documentos (Seção 15) nunca era salvo de verdade — bug
  antigo, não desta sessão:** `salvarSecao` grava a Seção genérica inteira
  como jsonb a partir do `FormData`, mas um `File` vira `{}` vazio nesse
  processo — a seção de documentos (foto do rosto, RG frente/verso, CPF,
  passaporte) sempre "enviava com sucesso" sem nunca persistir o arquivo
  em lugar nenhum. Corrigido com o mesmo padrão do comprovante de
  pagamento: nova Server Action `anexarDocumentos` (`actions.ts`) faz
  upload de cada arquivo presente pro bucket privado novo
  `application-documents` (migration 118, 10MB, pdf/jpg/png/webp) e grava
  só metadados (`path`/`name`/`type`/`size`) em `form_data.s15`, apagando o
  arquivo antigo do Storage se a pessoa reenviar o mesmo documento.
  `handleNext` (`FormularioInscricao.tsx`) chama `anexarDocumentos` em vez
  de `salvarSecao` só quando a seção atual é a 15; `handleBack` foi
  corrigido pra **não** chamar `salvarSecao(..., 15, {})` ao voltar da
  seção 15 (isso zerava `form_data.s15` de volta pra `{}`, já que o
  `FormData` capturado no `handleBack` só pega campos string, não File). A
  visualização da inscrição (`inscricoes/formulario/[id]/page.tsx`) ganhou
  um card "Documentos enviados" ao lado do comprovante de pagamento —
  miniatura pra imagem, ícone de arquivo pra PDF, cada um com URL assinada
  (1h) do bucket `application-documents`. **Mesmo bug existia no
  formulário de obreiro** (`formulario-obreiro/[token]/`), em duas seções
  que misturam texto com arquivo: Seção 03 (Família — certidão de
  casamento, só quando casado) e Seção 10 (Documentos e Aceite Final —
  foto, RG frente/verso ou passaporte). Corrigido com o mesmo padrão, mas
  numa única action reaproveitável pras duas seções —
  `salvarSecaoObreiroComArquivos` (bucket `staff-application-documents`,
  migration 119) — que faz upload de qualquer `File` presente no
  `FormData` e mantém como string qualquer outro campo, preservando o
  metadado já salvo quando a seção é reenviada sem escolher o arquivo de
  novo (inclusive no botão "Voltar", que antes zerava esses campos). A
  visualização (`inscricoes/formulario-obreiro/[id]/page.tsx`) ganhou o
  mesmo card "Documentos enviados", juntando o que foi anexado nas duas
  seções.
- **Painel de Referências (pastor/amigo) na visualização da inscrição
  aparecia mesmo em escolas que escondem essas seções:** o card
  "Aguardando — Pastor/Líder" / "Aguardando — Amigo/Referência"
  (`inscricoes/formulario/[id]/page.tsx`) era mostrado sempre, mesmo
  quando `schools.form_config.hidden_fields` esconde `s8.pastor_bloco`/
  `s9.oculto` do formulário do candidato (comum em seminários) — como o
  candidato nunca vê o botão pra gerar o link nesse caso, o card ficava
  "aguardando" pra sempre, sem nunca poder ser resolvido. Corrigido lendo
  o mesmo `hidden_fields` da escola (que a tela não buscava antes) e só
  renderizando cada card se o bloco correspondente não estiver escondido;
  o painel lateral inteiro some (e o formulário volta a ocupar a largura
  toda) quando os dois se aplicam.

---

## 5-bis. Obreiros: ciclo de vida do vínculo

Tudo que muda o vínculo de um obreiro com a instituição passa por um
processo com etapas (pedido → OK do líder → DH conclui), nunca por um botão
solto que apaga coisas. Regra geral: **nada é apagado**, só encerrado com
data, e cada processo deixa registro próprio.

### Desligamento definitivo (migrations 158 e 175)

- **Tabelas:** `staff_termination_requests` (o processo: quem pediu, tipo,
  status `aguardando_formulario` → `aguardando_lider` → `aguardando_dh` →
  `concluido`/`cancelado`), `staff_terminations` (o desligamento efetivado:
  categoria e texto do motivo, unidade, líder, `retained_until` = retenção
  LGPD de 5 anos) e `staff_exit_interviews` (entrevista de saída, só a gestão
  vê).
- **Quem inicia:** o obreiro em Minha conta (`MeuDesligamentoSection`) ou o
  líder pelo Quadro de Obreiros (`UnitTerminationsCard`); o DH pode desligar
  direto do perfil (`DesligarObreiroCard`). Ações em
  `src/lib/staff/terminationActions.ts`.
- **Cascata** (`concludeTermination` em `src/lib/staff/termination.ts`):
  login (`organization_users`) inativo, lideranças removidas, perfil
  `staff_profiles.active=false` + `left_at`, `school_staff`/`ministry_members`
  inativos, quarto liberado (`releaseRoomAllocations`), período `obreiro` de
  `person_status_history` fechado, termo gerado
  (`/pessoas/[id]/desligamento/[terminationId]`).
- **Depois de desligado o cadastro é só consulta:** os guards de servidor
  (`getStaffLockError` em `src/lib/staff/leave.ts`, usado em
  `obreiros/actions.ts`, `acesso/actions.ts`, `carteirinha/actions.ts`,
  `resolvePersonToUserId.ts`) recusam qualquer movimentação (papel,
  liderança, unidade, carteirinha). A única volta é **Readmitir** (abaixo).
  A pessoa continua aparecendo em Pessoas para DH, administração e liderança
  da base, com o selo "Desligado".

### Desligamento por link (migrations 180 e 181)

- **O DH manda um link para a pessoa preencher** em vez de desligar direto:
  no perfil (`DesligarObreiroCard`), "Enviar link para X preencher" →
  `iniciarDesligamentoDH` cria o pedido com `origin='dh'`, status
  `aguardando_formulario` e `form_token`. O líder da unidade só é avisado
  (evento `staff_termination_info`, só para o líder, mais e-mail).
- **O link vale para todo pedido esperando formulário**, também os que o
  líder iniciou (`iniciarDesligamentoLider` também gera `form_token`). A
  caixa do link (`TerminationFormLinkBox`) aparece para o DH e para o líder,
  com copiar, WhatsApp, e-mail (`enviarLinkDesligamentoPorEmail`) e "Gerar
  outro link" (`gerarNovoLinkDesligamento`: token novo, o antigo para de
  funcionar). Minha conta continua funcionando para quem tem login.
- **O link é pessoal.** A página pública `/[slug]/desligamento/[token]`
  (rota em `PUBLIC_SUBPATHS` do middleware) só mostra o formulário depois
  que a pessoa confirma o CPF ou a data de nascimento da ficha
  (`verificarIdentidadeDesligamento`). Erros contam em
  `form_verify_attempts`; com 5 o link trava até gerarem outro. A
  confirmação fica num cookie httpOnly assinado (HMAC do token), por 2 horas.
  Quem está logado como a própria pessoa, ou como gestão (DH preenchendo
  junto), passa direto. Regras em `src/lib/staff/terminationLink.ts`.
- **Sem CPF nem data de nascimento na ficha** não dá para gerar o link: o DH
  informa um dos dois na hora (fica salvo na ficha, CPF validado pelos
  dígitos). Para pedidos que já estavam abertos, o DH completa na caixa do
  link. O líder só vê o aviso para pedir ao DH.
- **Um link só:** depois de enviar o formulário
  (`enviarFormularioDesligamentoPorLink`), o pedido vai direto para
  `aguardando_dh`. No desligamento definitivo, a entrevista de saída aparece
  em seguida, na mesma tela: `staff_exit_interviews` agora pode nascer
  ligada ao pedido (`request_id`, `termination_id` nulo). Quando o DH
  conclui, `concludeTermination` liga essa mesma entrevista ao termo em vez
  de criar outra.
- **A entrevista de saída avulsa também é pessoal (migration 182).** Vale
  para o link `/[slug]/entrevista-saida/[token]` que o DH manda depois de
  concluir. Antes das perguntas, a mesma confirmação
  (`verificarIdentidadeEntrevista`, `staff_exit_interviews.verify_attempts`,
  cookie próprio com path `/entrevista-saida`). `responderEntrevistaSaida`
  recusa quem não confirmou: aceita a confirmação do link da entrevista ou a
  do link do formulário, quando a entrevista veio em seguida. Na página do
  termo, `ExitInterviewLinkBox` mostra ao DH três coisas: completar
  CPF/data de nascimento quando falta, o aviso de link travado e "Gerar
  outro link" (`gerarNovoLinkEntrevista`).

### Afastamento e desligamento temporário (migration 176)

- **Mesmo processo do desligamento**, com `staff_termination_requests.kind`
  (`definitivo` | `desligamento_temporario` | `afastamento`),
  `leave_ends_on` e `keep_room`. Ao concluir, `concluirDesligamento` chama
  `startLeave` em vez da cascata definitiva.
- **Tabela `staff_leaves`:** um período aberto por pessoa (índice único
  parcial), status `ativo | vencido | retornou | convertido | encerrado`,
  `snapshot` jsonb (papel, extra_roles, ids de `school_staff`/
  `ministry_members`, lideranças — para devolver no retorno), `extensions`
  jsonb (prorrogações do DH), `reminder_sent_at`, `expired_at`,
  `returned_at/by`, `termination_id`.
- **Regras** (`src/lib/staff/leavePolicy.ts`, client-safe): máximo 3 meses
  (`LEAVE_MAX_MONTHS`), lembrete 15 dias antes (`LEAVE_REMINDER_DAYS`),
  datas no fuso America/Sao_Paulo (`todayIso`).

| | Desligamento temporário | Afastamento |
|---|---|---|
| Taxa de ligação (regra `obreiro` de `finance_fee_rules`, gerada só para `staff_profiles.active`) | não cobra (perfil inativo) | continua cobrando (perfil ativo) |
| Termos de obreiro ligado (`canIssueLinkTerms`) | sem acesso | com acesso |
| Login | só consulta (papel vira `obreiro_ministerio` sem extras) | normal |
| Hospedagem | sai | DH escolhe manter ou liberar o quarto |
| Equipe e liderança | sai (guardado no snapshot) | mantém (selo "Afastado até dd/mm") |
| Volta no prazo | DH registra o retorno → `registerReturn` devolve papel, unidades e lideranças | DH registra o retorno |
| Prazo vencido | vira desligamento definitivo automático (`endLeaveWithTermination`) | vira pendência do DH: retorno, prorrogação (`extendLeave`, até +3 meses por vez) ou desligamento |

- **Situação do vínculo:** `getStaffLinkStatus` → `ativo | afastado |
  desligado_temporario | desligado | sem_vinculo`. Aparece na faixa do
  perfil (`layout.tsx`), na aba Acesso (`LeaveManageCard`), em Minha conta
  (`MeuVinculoCard`), nas equipes de escola/ministério, em Pessoas (selos) e
  em `/processos` (seção "Afastamentos e desligamentos temporários";
  vencidos contam nas pendências do DH).
- **Cron diário** `/api/cron/staff-leaves` → `processStaffLeaves`
  (`src/lib/staff/leaveCron.ts`), idempotente: primeiro os vencidos
  (temporário → definitivo; afastamento → `vencido` + evento
  `staff_leave_expired` para a gestão), depois os lembretes (e-mail pt/en/es
  via `sendStaffLeaveEmail` respeitando `getEmailQuota`, mais push pelo
  `sendPushToUsers`, que só chega a quem tem o app nativo). Não marca
  `reminder_sent_at` se a cota de e-mail acabou, para tentar de novo.

### Readmissão (volta pela ligação de novo)

- Botão **Readmitir** no perfil do desligado → `sendDirectStaffInvite` com
  `personId` → `createAndSendStaffApplication`
  (`src/lib/staff/staffApplicationInvite.ts`).
- **Detecção automática:** a pessoa tem `staff_applications` aprovada nesta
  organização e nenhum `staff_profiles` ativo (vale também para quem chega
  pela pré-inscrição pública).
- **Dados recuperados:** do último formulário aprovado copia `s2` (dados
  pessoais e endereço), `s3` (família), `s4` (igreja) e só os arquivos de
  `s10`. Saúde, declarações, "servir na base" e os aceites LGPD são
  respondidos de novo. **Os arquivos são copiados no Storage** para a pasta
  da nova candidatura: o formulário apaga o arquivo antigo quando a pessoa
  troca um documento, e se as duas candidaturas apontassem para o mesmo
  arquivo a troca apagaria o documento do cadastro anterior.
- Marca `form_data.prefill.readmissao = { from_application_id, approved_at,
  documentos, revisar }`. O formulário mostra "Que bom ter você de volta!" e
  exige as caixas `readm_endereco_revisado` (seção 2) e
  `readm_documentos_revisados` (seção 10); `enviarFormularioObreiro` confere
  as duas no servidor.
- **Validação da liderança:** o aceite (`leader_accepted_at`) só é gravado
  na criação se quem enviou é líder do ministério/escola de destino. Senão
  fica pendente até o líder do destino ou a liderança da base (não o DH)
  clicar em "Validar o retorno" na candidatura (`validarReadmissaoLider`).
  Enquanto isso a aprovação do DH mostra a pendência `lideranca`
  (`src/lib/staff/obreiroPendencias.ts`); aprovar com pendência exige
  justificativa. A lista de Inscrições marca "Readmissão de obreiro".
- **Aprovação** (`finalizarObreiroCore`): reativa o perfil limpando
  `left_at`, grava **uma** linha `obreiro` em `person_status_history` (antes
  gravava duas) e, quando o destino é escola, cria o vínculo em
  `school_staff` (antes só tratava ministério).

### Outras mudanças desta etapa

- **Busca de Pessoas** (`src/lib/search/fuzzy.ts`): compara palavra por
  palavra, cada uma com sua tolerância (0 erro até 3 letras, 1 até 9, 2
  acima) e ignorando partículas (da, de, dos, a…). Antes, qualquer erro numa
  busca com nome e sobrenome zerava o resultado.
- **Tela de erro** (`src/components/ErrorScreen.tsx`): símbolo do SISGO no
  centro, selo de sem-internet no canto, versículos em
  `src/lib/missionVerses.ts` na NAA (conferidos em fonte, nunca de memória).

## 5-ter. Histórico de movimentação e passagens entre instituições (migration 177)

### Linha do tempo dentro da instituição

- **`person_unit_events`**: toda entrada/saída de equipe (`ministry_members`,
  `school_staff`) e de liderança (`ministry_leaders`, `school_leaders`) vira
  um evento (`entrou | saiu | assumiu_lideranca | deixou_lideranca`) gravado
  **por gatilho no banco** (`log_unit_member_event`, `log_unit_leader_event`).
  Pega qualquer caminho que mexa nessas tabelas sem cada tela precisar
  lembrar de registrar. Guarda o nome da unidade no momento (`unit_name`),
  porque a unidade pode ser renomeada ou apagada depois. `actor_id` =
  `auth.uid()`, que fica nulo quando a escrita vem do service role (a
  maioria). A migration carregou o que já existia (`source='backfill'`,
  datas só com dia: entradas de `joined_at`, saídas de `left_at`,
  lideranças de `created_at`).
- **Leitura:** `getPersonTimeline` (`src/lib/staff/movementHistory.ts`) junta
  na hora os processos que já têm tabela própria (`staff_applications`
  aprovadas, com "Readmitido" quando há `prefill.readmissao`;
  `staff_loans`/`ministry_transfers` efetivados via `getProcessesForPerson`;
  `staff_leaves` com prorrogações, retorno e vencimento;
  `staff_terminations`; matrículas em `class_students`) com os eventos de
  equipe/liderança. Eventos a até 3 minutos de um processo aparecem dentro
  dele (ex.: a transferência mostra "saiu de X / entrou em Y").
- **Tela:** aba **Histórico** do perfil (`/pessoas/[id]/historico`, só gestão:
  `MANAGEMENT_ROLES`, que inclui o DH). Tem a linha do tempo, as passagens
  por outras instituições já encontradas e a lista detalhada de
  movimentações entre ministérios/escolas. `/transferencias` (a aba antiga)
  redireciona para ela.

### Passagens por outras instituições do SISGO (pelo CPF)

- **Regra de privacidade (decisão do usuário):** a instituição que recebe
  uma inscrição vê de cada passagem **só** nome/cidade da instituição,
  vínculo (aluno/obreiro), período e o contato de referência. Nunca motivo
  de saída, saúde, financeiro, documentos ou anotações; para saber mais,
  fala com o contato. Ver tudo seria antiético.
- **Consentimento:** caixa obrigatória `aceite_historico_instituicoes` no
  aceite final dos dois formulários (obreiro `s10`, escola `s16`; textos em
  `staff-forms`/`forms` pt/en/es). Sem ela, a consulta a outras instituições
  não roda.
- **Busca:** função `find_people_by_cpf(cpf)` (SECURITY DEFINER, **só
  service role**: `authenticated`/`anon` não podem chamar) procura o CPF
  normalizado em `person_documents`, `staff_applications.form_data.s2.cpf` e
  `school_applications.form_data.s5.cpf`, com índices de expressão nas três.
  Hoje o CPF dos formulários só fica no `form_data` (vai para
  `person_documents` apenas pelo import), por isso as três fontes.
- **Resumo** (`runCrossOrgCheck` em `src/lib/people/crossOrgHistory.ts`): por
  organização encontrada (ativa), período de obreiro pelos `staff_profiles`
  (`joined_at`/`left_at`; "atual" se ativo) e de aluno pelas turmas
  (`class_students` → `school_classes.starts_at/ends_at`). Quem lá só teve
  pré-inscrição não conta como passagem. O contato vem de
  `organizations.reference_contact_*` (Configurações → "Contato para
  referências", editável por superadmin/admin_base/lider_base/dh) ou, sem
  ele, do telefone/e-mail geral da instituição.
- **Também acusa duplicado na própria instituição:** outro `people` daqui
  com o mesmo CPF (`same_org_person_ids`). Esse aparece mesmo sem o
  consentimento, porque é dado da própria instituição.
- **Quando roda:** no envio do formulário (`enviarFormularioObreiro`,
  `enviarFormulario` da escola → `checkOnSubmit`, sem nunca derrubar o
  envio) e, para inscrições antigas, na primeira vez que a gestão abre a
  candidatura (`loadCrossOrgForApplication`, sem notificar). O resultado
  fica em `cross_org_history_checks` (uma linha por inscrição).
- **Aviso à gestão** (só na primeira vez que acha passagens): evento
  `cross_org_history` na fila de push e e-mail para a gestão da instituição
  que recebe (`sendCrossOrgHistoryEmail`, respeitando a cota). O e-mail é o
  que chega de fato enquanto ninguém tem o app.
- **Onde aparece:** cartão `CrossOrgHistoryCard` no topo da candidatura de
  obreiro e de aluno (só gestão) e na aba Histórico do perfil.

---

## 5-quater. Aluno da ETED pede para ser obreiro (migration 178)

No fim da fase teórica, o aluno pode pedir para servir na base.

- **Turma:** só na ETED, a edição da turma tem "Fim da fase teórica"
  (`school_classes.theory_ends_on`) e a caixa "Liberar já o pedido"
  (`staff_request_open`).
- **Janela** (`getStaffRequestWindow` em `lib/students/staffRequest.ts`):
  - aluno com matrícula ativa numa turma ativa de ETED;
  - abre 4 semanas antes do fim da teoria, ou na hora se o líder liberar;
  - fica aberta até o fim da turma;
  - não aparece para quem já é obreiro ativo.
- **Aluno:** card no Início (`StudentStaffRequestSlot` →
  `StudentStaffRequestCard`) com "Onde quer servir" (ministério, escola ou
  "ainda não sei") e o motivo. Depois de enviar, o card mostra só o
  andamento ("com o líder da escola" / "encaminhado"), nunca o parecer.
  Enquanto o líder não responde, o aluno pode cancelar.
- **Pedido:** `student_staff_requests`, um aberto por pessoa. Status:
  `aguardando_lider` → `encaminhado`, ou `cancelado`.
- **Aviso:**
  - evento `student_staff_request` (push) e e-mail (`sendNoticeEmail`) só
    para os líderes da escola;
  - a gestão não recebe esse aviso (`UNIT_LEADER_ONLY_EVENTS` em
    `notifications/recipients.ts`).
- **Parecer do líder** (painel `LeaderStaffRequestsPanel` na aba Geral da
  escola, para o líder ou a gestão):
  - opções: recomendo / recomendo com ressalvas / não recomendo;
  - o comentário é obrigatório, exceto em "recomendo".
- **Ao dar o parecer**, `darParecerPedidoObreiro` cria a pré-inscrição de
  obreiro (`staff_interest_forms`):
  - com `student_staff_request_id`, o destino escolhido e o motivo como
    mensagem;
  - com o e-mail do cadastro ou, se não houver, o do login;
  - o trigger da 174 avisa a gestão e o ministério ou escola de destino, e
    daí segue o fluxo normal de obreiro.
- **Inscrições:**
  - selo "Aluno da ETED → obreiro" com o parecer (opinião, comentário,
    líder, turma);
  - na candidatura, a seção "Pedido do aluno da ETED".


## 5-quinquies. Balanço de fim de ano (migration 179)

Todo fim de ano a base pede dados a cada líder e monta o balanço (alunos,
locais de prático no Brasil e no mundo, impactos, projeto social,
pioneirismo). Decisões do usuário (2026-12-15):

- cada líder preenche o da sua unidade;
- os registros são feitos durante o ano, com um fechamento anual com prazo e
  cobrança;
- seções fixas que o sistema soma, mais perguntas extras da base;
- página com totais, filtros e PDF, onde a base também cria seções e dados.

Código em `lib/annual-report/` (`data`, `consolidate`, `actions`, `notify`,
`reminders`, `geo`) e `components/annual-report/`.

- **Registros durante o ano** (`unit_activities`):
  - tipos: prático (escola/equipe/igreja), impacto evangelístico ou evento
    com público;
  - cada um com local (cidade/região, UF, país ISO-2), datas, pessoas
    alcançadas, equipe e observação;
  - têm unidade (escola ou ministério) ou são "da base" (os dois nulos,
    lançados em `/balanco`);
  - como tudo tem data, qualquer período pode ser filtrado.
- **Turmas:** o nº de alunos conta as matrículas (`class_students`) ou, se o
  líder informar, `school_classes.reported_student_count`. "Turma que não
  está no sistema" cria uma `school_classes` inativa, sem inscrição, só para
  o balanço.
- **Aba "Balanço"** da escola e do ministério (líder da unidade e gestão,
  `UnitReportPanel`):
  - registros e turmas do período;
  - com o fechamento aberto, a parte que o líder escreve (pessoas atendidas,
    atividades oferecidas, novidades, perguntas extras) e "Confirmar
    balanço";
  - dá para corrigir até a base encerrar;
  - **ministério vinculado a uma escola** (`linked_ministry_id`) não tem
    balanço próprio: a aba aponta para a escola.
- **Fechamento** (`annual_reports`, um por ano):
  - a gestão abre em `/balanco` com período, prazo e perguntas extras
    (`extra_questions`: texto ou número; todas, só escolas ou só
    ministérios);
  - ao abrir, cria uma `annual_report_units` para cada escola ativa e cada
    ministério ativo não vinculado, cria as seções fixas e avisa os líderes;
  - aviso: evento `annual_report` (push, só líder da unidade) e e-mail
    (`sendNoticeEmail`);
  - unidade sem líder aparece marcada "sem líder" em "Ver unidades".
- **Cobrança:**
  - automática no cron diário (`processAnnualReportReminders`), 7 dias
    antes do prazo e no dia;
  - manual pelo botão "Cobrar pendentes";
  - `last_reminder_at` evita repetir no mesmo dia;
  - o líder também vê a pendência em Pendentes (`AnnualReportPendingCard`).
- **Consolidado** (`consolidate`), filtrável por ano, período e unidade:
  - alunos das escolas (ETED + segundo nível), de seminário e de eventos;
  - maior impacto por pessoas alcançadas, mais "também estivemos em…";
  - locais no Brasil (impactos × escolas/equipes/igrejas, sem repetir);
  - países fora do Brasil por continente, com o total;
  - ministérios e projetos (pessoas atendidas, atividades, eventos com
    público);
  - o que os líderes escreveram como novidades;
  - respostas às perguntas extras.
- **Seções e dados à mão:**
  - `annual_report_sections`: as fixas têm `key`; as da base são criadas
    com "+ Nova seção";
  - `annual_report_items`: "+ Dado" em qualquer seção, com número, sufixo
    (ex.: "421+"), texto e detalhe;
  - seção pode ser renomeada, reordenada e ocultada; a seção da base pode
    ser excluída.
- **Impressão:** `/[slug]/imprimir-balanco` tem capa "Nosso {ano}" e uma
  seção por página. Seção oculta ou vazia não sai.

## 5-sexies. Liderança de escolas e ministérios

- **Modelo:** líder é um login em `school_leaders` / `ministry_leaders`
  (um ou vários por unidade: líder e colíderes). Não há passo antes:
  qualquer pessoa da base pode virar líder na hora. Quem ainda não tem login
  ganha um (`resolvePersonToUserId`, criado com o e-mail do cadastro).
- **Uma pessoa pode liderar vários ministérios e escolas:** cada liderança
  soma às outras, e o menu dela lista todas. O card do líder mostra
  "Também lidera: …". A busca mostra "Já lidera: …". Na ficha da pessoa
  (aba Acesso, card "Liderança", `SetAsLeaderCard`) ficam todas as
  lideranças dela, com "+ Adicionar outra liderança", que não oferece o que
  ela já lidera.
- **Liderança principal (migration 188):** quem lidera mais de uma unidade
  marca a principal, onde tem mais atuação. Fica em
  `organization_users.primary_leadership_type/id`.
  - Quem define: o próprio líder (Minha conta, "Minha liderança principal")
    ou a gestão — superadmin, admin_base, lider_base e dh (ficha da pessoa,
    aba Acesso).
  - Cada mudança vai para `leadership_primary_changes`, com quem mudou, nome,
    papel e data. O líder vê em Minha conta: "Comunicação: definida por
    Maria (DH) em 21/12/2026 às 14:30".
  - A principal vira a "área" do cadastro (`staff_profiles.area`).
  - No bloco da Equipe aparece "Liderança principal aqui" ou "Liderança
    principal: X".
  - Com uma liderança só, ela já é a principal. Se a pessoa deixa de liderar
    a principal, a marcação é ignorada até escolherem outra.
  - Regras em `src/lib/units/primaryLeadership.ts` e
    `primaryLeadershipActions.ts`; tela em
    `components/units/PrimaryLeadershipPicker`.
- **Lugar principal:** o bloco "Liderança" no topo da aba Equipe de cada
  escola e ministério (`UnitLeadershipSection` / `UnitLeadershipCard` em
  `src/components/units`).
  - Mostra nome e foto de quem lidera.
  - Para quem pode atribuir (`canAssignLeadership`): "Definir líder",
    "Adicionar colíder", "Trocar líder" e "Remover" (por modal).
  - Cada membro da lista tem "Tornar líder", que abre o mesmo modal pela URL
    (`?lider=<personId>`).
  - A busca mostra primeiro quem já está na equipe, depois os outros
    obreiros e por último o resto da base.
  - Para quem não tem login nem e-mail, o modal pede o e-mail na hora.
  - Actions em `src/lib/units/leadershipActions.ts`, com checagem de
    permissão.
- **Regras, valem em todos os caminhos** (`src/lib/units/leadership.ts`):
  - quem vira líder entra na equipe da unidade (`ensureLeaderInTeam`:
    `school_staff` / `ministry_members`);
  - o papel principal vira `lider_eted` / `lider_ministerio` só para quem é
    obreiro, aluno, pendente ou já é líder (`promoteLeaderRole`). Gestão, DH
    e serviços mantêm o papel e lideram pelo vínculo;
  - ao sair da última liderança, `demoteIfNoLeaderships` devolve o papel.
- **Caminhos antigos continuam** e levam ao bloco novo por um atalho:
  - o card em Configurações da escola;
  - o painel lateral do ministério;
  - "Funções adicionais" em Obreiros.

  O aviso "Esta escola ainda não tem um líder" na visão geral leva a
  `equipe#lideranca`.

---

## 6. Módulo de Hospedagem

- **Hierarquia real** (migrations 110-112): `blocks` → `floors` (FK
  `block_id`) → `rooms` (FK `floor_id`) → `beds` (FK `room_id`) — antes
  "bloco"/"andar" eram texto livre em `rooms.block`/`rooms.floor`; agora são
  entidades de verdade, renomeáveis num lugar só, com `ON DELETE RESTRICT`
  (não apaga bloco/andar com filho dentro — a UI em
  `hospedagem/quartos/page.tsx` já bloqueia isso com mensagem clara antes de
  chegar no banco). `floors.destination`/`gender_constraint` são só um
  **padrão** que pré-preenche `rooms` novo ao criar (`RoomForm.tsx`) — cada
  quarto pode sobrescrever, não é regra travada.
- **Navegação em 3 camadas** em `/hospedagem` (`view=grid`, a aba "Mapa de
  Quartos e Camas"), dirigida por `searchParams` (`?block=id&floor=id`, sem
  rota nova nem estado client): nada selecionado → cards de Bloco
  (`BlockCard.tsx`); só bloco → cards de Andar do bloco (`FloorCard.tsx`);
  bloco+andar → `BedGrid.tsx` escopado só aos quartos daquele andar. Cada
  card mostra ocupação agregada (camas ocupadas hoje / total) e um selo de
  reserva de espaço (ver abaixo) se houver.
- **Reserva de bloco/andar/quarto inteiro sem alocar cama** —
  `space_holds` (migrations 111-112, `scope` em `'block'|'floor'|'room'`,
  `HoldForm.tsx`/`HoldBanner.tsx`): só um bloqueio/aviso ("Reservado pro
  Grupo X, de tal a tal data"), **não** aloca cama nenhuma sozinho — a
  distribuição cama a cama continua vindo de `createAllocation`/
  `allocateWholeRoom`, sem relação direta. O botão de reservar fica sempre
  no nível que a pessoa está olhando (bloco na tela de blocos, andar na
  tela de andares, quarto na tela de quartos) — não no nível de onde ela
  veio. Cancelar hold pede confirmação + motivo (mesmo padrão de
  `ConfirmSubmitButton`/passo de confirmação inline usado em Reservas).
- **Reservas ↔ Hospedagem, ligados**: aprovar uma reserva de quarto em
  `/reservas` (tipo `quarto`) pode alocar a cama/quarto na hora
  (`room_allocations.reservation_id` preenchido), evitando digitar o mesmo
  hóspede duas vezes. Alocação feita direto no mapa de camas (sem reserva
  formal por trás) também aparece em Reservas como linha "sintética"
  (`reservation_id is null`), com cancelamento próprio. Aba **Histórico**
  em Reservas (só gestão/hospitalidade) mostra tudo — qualquer status,
  qualquer origem — com resumo (total/aprovadas/canceladas/taxa) e filtro
  de período; é somente leitura (sem botão de ação).
- **Agenda** (antes rota separada `/hospedagem/agenda`, hoje um toggle
  "Grade"/"Agenda" dentro da própria Hospedagem — a rota antiga só
  redireciona) é clicável: célula vazia → aloca ali (quarto+data
  pré-preenchidos); barra de reserva existente → abre gerenciamento
  (check-in/check-out/cancelar, com confirmação+motivo).

---

## 7. Módulo de Lavanderia (IoT)

Autosserviço com pagamento por tempo. Cada máquina tem um relé Wi-Fi
**Shelly 1PM** (Gen3/Gen4) que corta a energia quando o tempo pago acaba.

- **Dois modos de conexão por máquina** (`laundry_machines.connection_mode`):
  - **`cloud` (padrão em produção):** Shelly Cloud Control API v2
    (`src/lib/laundry/shelly-cloud.ts`). O servidor na Vercel comanda o relé
    de qualquer lugar: `POST {server}/v2/devices/api/set/switch?auth_key=...`
    com `toggle_after` (segundos) como timer; status em lote via
    `POST {server}/v2/devices/api/get` (até 10 devices/chamada, limite
    1 req/s por conta — por isso o status agrupa máquinas por conta).
    Credenciais por máquina: `cloud_server`, `cloud_device_id`,
    `cloud_auth_key`. Atenção: a API retorna `online` como `1/0` (número).
  - **`local`:** HTTP direto no IP (`http://{ip}/relay/0?turn=on&timer={s}`),
    só funciona com servidor na mesma rede — usado em dev/instalações locais.
- **Modelos de dispositivo** (`laundry_device_models`): templates de URL
  (`{ip}`, `{seconds}`) para suportar outros relés (Tasmota etc.), com
  instruções de instalação e nível de dificuldade.
- **Fluxo admin:** hospitalidade libera no painel → `startMachine` liga o relé
  com timer e cria `laundry_sessions` → sessão expira ou é parada → máquina
  volta a `available`. Sessões expiradas são auto-completadas na renderização.
- **Fluxo público com PIX** (`/{slug}/lavanderia`): qualquer pessoa escolhe a
  máquina disponível → seleciona o tempo (preço de `laundry_pricing`) → o
  sistema cria cobrança PIX no **Asaas** (`src/lib/laundry/payments.ts`,
  config por org em `laundry_payment_settings`: API key, customer padrão,
  webhook token, sandbox/produção) → QR code + copia-e-cola na tela → paga →
  webhook `/api/payments/laundry/webhook` (ou o polling
  `/api/payments/laundry/status`, que confere direto no Asaas — funciona sem
  webhook) confirma, **liga a máquina** e lança receita em
  `financial_transactions` (categoria Lavanderia). Confirmação idempotente
  via update condicional de `payment_status` (webhook e polling podem correr
  em paralelo). Máquinas ocupadas aparecem com countdown e não são clicáveis.
- **Fluxo interno** (`/{slug}/minha-lavanderia`, seção Pessoal do menu, todos
  os papéis): mesma UI e mesmo fluxo PIX da página pública (componente
  `PublicLaundry` com `payerName`/`embedded`), mas a rota de cobrança resolve
  o usuário logado pelos cookies e grava `created_by`/`person_id`/nome na
  sessão. O nome aparece só para a hospitalidade no painel — a página pública
  nunca exibe nomes. A máquina do próprio usuário ganha o selo "Sua lavagem".
- Cortesia (admin) libera a máquina com `amount_paid = 0` — não gera receita.
- Código compartilhado em `src/lib/laundry/`: `control.ts` (relé + status
  online, individual e em lote), `payments.ts` (cobrança/confirmação),
  `public-data.ts` (loader das páginas de cliente), `shelly-cloud.ts`
  (API Shelly), `devices.ts` (templates de URL).

---

## 8. Integrações Externas

| Integração | Uso | Onde |
|---|---|---|
| Shelly Cloud | Relés da lavanderia | `src/lib/laundry/shelly-cloud.ts` |
| Asaas / Mercado Pago / PagBank | PIX (refeições, cobranças) | `src/lib/payments/` + `/api/payments/*` |
| Firebase (FCM) | Push notifications no app | `src/lib/firebase/` + `/api/push/*` |
| Brevo (API REST v3, não SMTP) | E-mails transacionais (formulário de inscrição, verificação de e-mail da ETED) | `src/lib/email/sendFormEmail.ts` chama `POST https://api.brevo.com/v3/smtp/email` direto (nome do endpoint é do Brevo, mas é a API transacional, não SMTP). Domínio `centralmidiajocum.com.br` verificado — envio funcionando. Autenticação é por `BREVO_API_KEY` (`.env.local` local / env var na Vercel para produção — **duas cópias independentes**, atualizar as duas se a chave for regenerada no painel do Brevo). Se `sendFormEmail` começar a falhar com "Key not found", teste a chave direto: `curl -H "api-key: $BREVO_API_KEY" https://api.brevo.com/v3/account` — se der unauthorized, a chave foi revogada/regenerada no Brevo e precisa gerar uma nova (Configurações → Chaves SMTP e API → aba **"Chaves de API"**, não a de SMTP). E-mail suporta 3 idiomas (`src/lib/i18n/emails/`) — quem envia escolhe o idioma no modal de confirmação (`DisponibilizarFormularioButton`), que embute `?lang=xx` no link para o formulário abrir no mesmo idioma do e-mail; a página lê isso em `searchParams.lang` como `initialLang`. |
| bible-api.com | Versículo do dia (início do aluno) | `src/lib/votd.ts` — usar sempre o endpoint de capítulo (`/data/almeida/{USFM}/{capítulo}`), **nunca** o de referência única (`/{livro} {cap}:{vers}?translation=almeida`), que retorna 404 falso-negativo para várias referências válidas na tradução "almeida"; cache de 12h evita o rate limit (429 após ~10 req/s) |
| Site institucional | Consome `/api/public/[slug]/*` | projeto separado `jocumat-site` (Next 16 + Tailwind v4) |
| Anthropic (Claude) — **desligada por padrão, custo zero** | Validação por IA de que a imagem anexada (foto, RG, CPF, passaporte, comprovante) é mesmo o documento pedido, não bloqueio automático de imagem errada só por script | `src/lib/documents/classifyDocument.ts` — só chama a API se `DOCUMENT_AI_VALIDATION=1` **e** `ANTHROPIC_API_KEY` estiverem setados; sem isso sempre aprova (`{valid: true}`), sem gastar nada. Usa `claude-haiku-4-5` (mais barato, suficiente pra essa classificação simples — ~US$0,002/imagem). Pra ligar: adicionar `ANTHROPIC_API_KEY` (console.anthropic.com) e `DOCUMENT_AI_VALIDATION=1` no `.env.local`/Vercel — nenhuma mudança de código necessária. Sempre roda antes (e independente) uma checagem 100% local e sem custo via `basicImageSanity.ts` (usa `sharp`, já dependência do projeto) — rejeita imagem corrompida, minúscula demais ou com proporção absurda pra um documento; não entende o *conteúdo* da imagem, só descarta os casos mais óbvios enquanto a validação por IA estiver desligada. As duas rodam em toda seção de documentos, tanto do lado escola (`anexarDocumentos`/`anexarComprovante` no formulário, `anexarDocumentoAdmin`/`anexarComprovanteAdmin` na edição) quanto obreiro (`salvarSecaoObreiroComArquivos` no formulário, `anexarDocumentoObreiroAdmin` na edição) antes do upload pro Storage. |

---

## 9. Mobile (Capacitor)

- Pastas `android/` e `ios/` geradas pelo Capacitor (`npm run cap:sync`).
- Push nativo, splash/status bar, biometria (`@aparajita/capacitor-biometric-auth`).
- PWA: ícones em `public/icons/`.
- Deep link `sisgo://` para OAuth nativo.

---

## 10. Convenções de Desenvolvimento

- **Mobile first** em toda tela e formulário.
- **Cards clicáveis:** padrão de lift (`hover:shadow-md` + `translate-y` +
  título colorido + "Abrir →") em qualquer card/linha navegável.
- Server components por padrão; client components apenas onde há interação
  (sufixo em PascalCase no mesmo diretório da página, ex. `DeviceSelect.tsx`,
  `ConnectionFields.tsx`).
- Server actions em `actions.ts` por módulo, ou inline (`'use server'`) na
  própria página quando dependem do contexto dela.
- Mensagens de feedback via query param `?msg=` renderizadas pela página.
- Idioma do produto e do código de domínio: **português**.
- **Overlay de modal/dialog (`fixed inset-0 ...`):** nunca hardcode
  `md:left-60` para não cobrir a sidebar — ela pode estar recolhida
  (`md:w-16`, padrão inicial) ou expandida (`md:w-60`), então um valor fixo
  deixa uma faixa de conteúdo sem overlay. Use
  `useSidebarLeftClass()` de `@/components/layout/account-context`
  (lê `collapsed` do `BrandCtx`, já injetado pelo `AppShell`) e monte a
  classe como `` `fixed inset-0 ${sidebarLeftClass} z-50 ...` ``. O
  componente `Modal` (`@/components/ui/Modal`) já faz isso — prefira
  reaproveitá-lo em vez de montar um overlay próprio.
  **Renderiza via `createPortal(..., document.body)`** — necessário porque
  um `fixed` nascido dentro de um ancestral com `transform`/`filter` (ex.:
  a animação de `.animate-stagger`, que deixa um `transform: translateY(0)`
  residual mesmo depois de terminar, via `animation-fill-mode: both`) vira
  "fixed" em relação a esse ancestral, não à viewport — o modal aparece
  preso num canto da tela em vez de centralizado. Mesmo padrão que o painel
  "Ver tudo" (`AllAppsPanel`) já usava. Ao criar um modal novo, prefira
  sempre `Modal` em vez de montar um `fixed inset-0` próprio — evita
  reintroduzir esse bug.
- **Confirmação de ação destrutiva/rápida (excluir, cancelar):** nunca usar
  `confirm()`/`window.confirm()` nativo do navegador — padrão é sempre modal.
  Dois componentes prontos em `@/components/ui/`, ambos por cima do visual
  compartilhado `ConfirmModal`:
  - **`ConfirmSubmitButton`**: botão dentro de um `<form action={serverAction}>`
    já existente — abre o modal e só dá `requestSubmit()` no form ao confirmar.
    Caso de uso típico: ícone de lixeira numa linha/card de listagem (ver
    `DeleteTurmaButton`, `DeleteSchoolButton` em `escolas/`).
  - **`ConfirmDialog`**: quando não há um `<form>` por perto — recebe
    `onConfirm` como callback direto e envolve qualquer `children` clicável.
  Ambos tratam o digest `NEXT_REDIRECT` (não é erro de verdade, é o
  `redirect()` da Server Action se propagando) e mostram `toast.error` pra
  falhas reais.
- **Naming genérico (não-JOCUM):** o SISGO é um SaaS multi-instituição — a
  JOCUM é só o primeiro cliente. Termos de jargão específico da JOCUM (ex.:
  "ETED" para escola bíblica) nunca devem aparecer hardcoded em texto de UI,
  nome de variável/tipo ou rótulo — sempre trocar por um nome genérico que
  faça sentido pra qualquer instituição (escola, curso, turma...). Quando o
  contexto tem uma única escola/turma/etc. concreta, prefira usar o nome
  cadastrado dela (`schools.name`) em vez de um rótulo de categoria (ex.:
  "Agenda da semana — {nome da escola}" em vez de "Semana da ETED"); com mais
  de uma, use um rótulo neutro ("Agenda escolar da semana"). Identificadores
  internos (`layer: 'escola'`, chaves de tipo) podem continuar em português
  genérico — o problema é a sigla/jargão específico da instituição vazando
  pra fora.
- **Barra horizontal com scroll (`overflow-x-auto`) dentro de um container
  flex:** sempre dar `min-w-0` (além de `w-full`, se for pra ocupar a largura
  toda) ao próprio elemento com `overflow-x-auto` — não só ao ancestral. O
  painel de conteúdo do `AppShell` (`src/components/layout/AppShell.tsx`) é
  `flex flex-col overflow-x-hidden`; sem `min-w-0`, um filho direto com
  `overflow-x-auto` e itens `shrink-0` (ex.: `WorkspaceTabBar`) tenta ocupar
  a largura natural do conteúdo em vez de respeitar o espaço disponível, e o
  `overflow-x-hidden` do pai corta o elemento inteiro — ele some da tela
  (sem erro no console) em telas estreitas/zoom alto, em vez de rolar
  horizontalmente como deveria. Foi o que aconteceu com as abas de
  `/pessoas/[id]` (Geral/Carteirinha/Financeiro/...) — sumiam em qualquer
  tela estreita, não só em mobile, e para qualquer pessoa/papel (não era bug
  de permissão). Mesmo componente é usado em `/escolas/[id]` e
  `/ministerios/[id]`, então vale o mesmo cuidado em qualquer barra de abas
  ou lista horizontal nova dentro do painel admin.
- **`SearchableSelectModal`** (`@/components/ui/SearchableSelectModal`):
  substitui `<select>` nativo pra escolher usuário/pessoa numa lista —
  abre `Modal` com busca (mesmo critério tolerante a acento/cedilha/
  maiúsculas do "Ver tudo": normaliza como NFD, remove as marcas
  diacríticas resultantes e aplica `toLowerCase`, aceita digitação fora
  de ordem). Recebe `options: {id, label, sublabel?}[]`
  — passe nome em `label` e e-mail em `sublabel` (ou vice-versa) pra buscar
  por ambos de uma vez. Renderiza um `<input type="hidden">` por baixo, então
  funciona dentro de `<form action={serverAction}>` sem mudar a action.

## 11. Scripts e Operações

- `npm run dev` (Turbopack) · `npm run build` · `npm run type-check` · `npm run lint`
- **Nunca rode `next build` com o dev server aberto** — os dois escrevem em
  `.next/` e corrompem o cache (sintoma: erro genérico nas server actions).
- Importação de inscrições externas (Google Forms):
  `node scripts/import-applications/run.mjs <arquivo> --org=<slug>`
  (ver `scripts/import-applications/README.md`; fluxo dry-run → `--confirm`).
- **Crons (vercel.json):** `/api/push/process` a cada minuto (fila de
  notificações) e `/api/cron/staff-leaves` diário às 11h UTC (afastamentos
  e desligamentos temporários + cobrança do balanço de fim de ano). Os dois exigem `Authorization: Bearer
  $CRON_SECRET`. **O banco do `.env.local` é produção:** um evento de teste
  em `notification_events` é processado por esse cron em até 1 minuto e vira
  push real para a gestão — apague eventos de teste na hora.
- Deploy: push na `main` → build automático na Vercel. O domínio apex
  redireciona para `www` na borda da Vercel.
