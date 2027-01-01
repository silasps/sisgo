# Fluxo de Inscrição de Obreiros

> Descrição funcional combinada com o usuário em 2026-07-09. Implementado —
> ver `src/app/[slug]/(admin)/inscricoes/page.tsx`,
> `src/app/[slug]/formulario-obreiro/[token]/`. Atualizado em 2026-07-16 com
> o fluxo de convite direto (seção 1.1).

## Visão geral das fases

1. **Pré-inscrição** (pública) → 2. **Formulário de obreiro** (preenchido
   pela pessoa) → 3. **Recomendações** (pastor + liderança de escola, se
   houver) → 4. **Verificações** (antecedentes, etc.) → 5. **Aprovação DH** →
   6. **Hospitalidade / chegada** (líder).

### 1.1 Entrada alternativa: convite direto (sem pré-inscrição pública)

Quando a pessoa já conversou diretamente com o líder do ministério (ou com o
DH) fora do sistema, não é preciso passar pela pré-inscrição pública — o
líder/DH pode enviar o formulário definitivo (fase 2) direto, pelo botão
"Enviar formulário direto" (`/inscricoes`, ao lado de "+ Obreiro") ou pela
seção "Convidar obreiro" em `/ministerios/[id]/equipe`.

Por baixo dos panos, isso ainda cria uma `staff_interest_forms` (para manter
toda a lógica de listagem/dedup existente), mas já nasce em
`status: 'formulario_enviado'` — pula `pendente`/`em_contato`, já que o
alinhamento de expectativas (fase 2 da seção anterior) já aconteceu fora do
sistema. Fica marcada com `created_by` (quem enviou) e aparece na listagem
com o selo "🔗 Convite direto". Lógica compartilhada em
`src/lib/staff/staffApplicationInvite.ts`. A partir daqui os dois fluxos
convergem — mesmas fases 3-6 abaixo.

**Regra (decidida em 2026-12-18): líder não manda pré-inscrição.** Se o
líder de ministério/escola convida alguém de dentro da área dele, é porque
a pessoa já mostrou interesse numa conversa — então vai sempre o formulário
definitivo (o cartão "Convidar obreiro" no Quadro de Obreiros e o botão em
`/inscricoes` não oferecem mais link de pré-inscrição para líder).
Pré-inscrição fica só para quem chega por **página pública** (a pessoa vê e
diz "quero servir") ou pelo **DH/gestão**, que continua com o link geral
`/servir` em `/inscricoes`.

### 1.2 Link fixo da unidade (decidido em 2026-12-18)

Na mesma janela do convite direto (card "Convidar obreiro" no Quadro de
Obreiros e no topo da aba Obreiros de `/inscricoes`) há duas opções:

1. **Enviar para uma pessoa** — o líder digita nome (WhatsApp/e-mail
   opcionais) e manda o link pessoal (seção 1.1).
2. **Link para divulgar** — um link fixo por ministério/escola, que o líder
   manda pra quantas pessoas quiser. Quem abre se candidata
   **obrigatoriamente** pra aquela unidade (destino travado) e vai direto pro
   formulário definitivo, sem pré-inscrição.

Como funciona (`src/lib/staff/inviteLinks.ts`, `inviteLinkActions.ts`,
página `src/app/[slug]/inscricao-obreiro/[code]`, migration 183):
- A página pede só nome, WhatsApp e e-mail antes de criar qualquer coisa —
  abrir o link (inclusive a prévia do WhatsApp) não cria inscrição. Depois
  cria o convite igual ao da seção 1.1 (`sendDirectStaffInvite`, com
  `created_by` = quem gerou o link e `invite_link_id`) e leva a pessoa pro
  `/formulario-obreiro/[token]` já preenchido; o link pessoal também vai por
  e-mail pra ela continuar depois.
- Mesma pessoa (e-mail ou WhatsApp) com inscrição aberta na unidade:
  continua a mesma (rascunho → volta pro formulário; já enviado → aviso;
  pré-inscrição pública esperando contato → segue dela).
- "Gerar novo link" desativa o anterior (`revoked_at`); quem já começou
  continua. Gera/vê o link: gestão, DH ou líder da unidade.
- Em `/inscricoes` aparece com o selo "🔗 Link de convite — {quem gerou}".
- O resto do processo (recomendações, verificações, aprovação) não muda.
- O link que já existe vem pronto da página (`getActiveInviteLinks`, promise
  sem await): a aba abre na hora; só gera quando a unidade ainda não tem link.

**Onde o líder de ministério trabalha (decidido em 2026-12-18):** quem só
lidera ministério (sem escola, sem ser gestão/DH) não tem "Inscrições" no
menu — o Quadro de Obreiros do ministério já tem o convite e os candidatos em
andamento. `/inscricoes` continua sendo a entrada da base inteira (alunos e
obreiros) pra gestão, DH e líderes de escola, e abre pro líder de ministério
pelos links do Quadro (detalhe do candidato, "Abrir Inscrições"). Links
públicos de pré-inscrição ("Links para servir / ministérios") são só da gestão.

---

## 1. Pré-inscrição pública

- Pessoa externa preenche formulário público solicitando se tornar obreiro
  da base, selecionando um **ministério** (opcional).
- **Se selecionou ministério:** a pendência aparece na tela do **líder do
  ministério**.
- **Se não selecionou ministério:** a pendência vai direto para o **DH**
  (Departamento Humano).

## 2. Contato e alinhamento de expectativas

- Responsável (líder ou DH, conforme o caso) conversa com a pessoa até
  alinhar expectativas entre o que a pessoa quer e o que a instituição
  espera.
- **Quando é o líder que está conduzindo:**
  - DH visualiza a pré-inscrição e acompanha **há quanto tempo** está sem
    contato/resposta, para poder cobrar o líder ("você ainda não entrou em
    contato").
  - Se o líder estiver ausente ou não responder, **DH pode assumir** a
    conversa e dar prosseguimento no lugar dele.
- **Quando é o DH que está conduzindo** (sem ministério selecionado): ele
  mesmo faz todo esse processo.
- Ao alinhar expectativas, quem está conduzindo (líder ou DH) tem um botão
  de ação para **enviar o formulário definitivo de obreiro** para a pessoa.

## 3. Formulário de obreiro (definitivo)

- A partir daqui, quem **acompanha os próximos passos é o DH** (o líder
  passa a só visualizar).
- O formulário pede, entre outras coisas:
  - Contato (e-mail e telefone) do **pastor** da pessoa.
  - Se a pessoa já fez alguma **escola da instituição** (ex.: escola da
    JOCUM) — se sim, pede contato (e-mail e telefone) da **liderança
    daquela escola/período**.

### Documentos e assinaturas (última etapa)

A pessoa lê e assina os documentos da instituição (termo, manual, proteção à
criança…). Quem já tinha enviado assina pelo mesmo link. Sem assinatura, o
formulário não é enviado; quem pede para conversar com o DH envia, e a
assinatura fica como pendência na aprovação. Detalhes no
`SYSTEM_ARCHITECTURE.md`, seção 5-nonies.

## 4. Envio automático de recomendações

- Assim que a pessoa **finaliza** o formulário:
  - **Obrigatório:** e-mail automático pedindo recomendação a **uma pessoa que
    o candidato escolhe** na seção 4 (`form_data.s4.referencia_por`): o
    **pastor** ou o **líder da escola/projeto mais recente** (contato na seção
    5, com e-mail obrigatório nesse caso). A seção 5 repete a escolha e deixa
    mudar ali mesmo, sem voltar; se faltar, pede o e-mail do pastor na hora, e
    sem escola nem projeto passa sozinha para o pastor (`withSection`). Desde 2027-01-01 é um pedido só; os
    dois usam a mesma referência (`type = 'pastor'`), com a mesma conferência,
    troca e pulo.
  - O pedido à parte para a liderança (`lideranca_experiencia`) só existe em
    formulários enviados antes disso: aparece como "Não obrigatória", e o link
    antigo continua valendo.
  - Cada formulário de recomendação é **único por processo** (tem um ID
    vinculado à inscrição específica) — não é um link genérico reutilizável.
- **Na tela de confirmação**, depois de finalizar, a pessoa também vê o
  mesmo link do formulário do pastor, com uma mensagem sugerindo que ela
  mesma possa enviar por WhatsApp/outro meio para agilizar (útil quando o
  pastor não usa e-mail, ou em outras nações onde outro canal é mais
  rápido). O envio automático por e-mail acontece de qualquer forma.
- Perguntas do formulário do pastor (a refinar depois): quem é essa pessoa,
  há quanto tempo frequenta a igreja, se tem bom testemunho, forma de
  avaliação/recomendação.

## 5. Acompanhamento das recomendações

- DH e líder visualizam o status (ex.: "pendente resposta do pastor").
- **Exceção manual pelo DH:** se não for possível obter resposta do pastor
  (pessoa sem igreja vinculada no momento, etc.), o DH pode **avançar
  manualmente** essa etapa, mas precisa **descrever/justificar** a
  recomendação obtida por outra via. A recomendação do pastor é obrigatória
  por padrão — pular exige justificativa registrada.
- **Recomendação do amigo (2026-12-26):** é etapa própria, logo depois da do
  pastor. Sem resposta, o processo fica parado nela e a aprovação mostra a
  pendência; a exceção é o "Avançar etapa manualmente" do DH, com
  justificativa. O formulário exige nome e e-mail do amigo na seção 4, ao lado
  do pastor, e o pedido sai por e-mail no envio. A instituição liga ou desliga
  a exigência em Configurações → "Recomendações na inscrição de obreiro"
  (`organizations.staff_friend_reference_required`, migration 202, padrão
  ligado); desligada, não há campo, etapa nem pendência. O link também sai do
  fim do formulário do candidato ou do botão
  "Copiar link" na seção Referências. Quem já estava aprovado não muda.
- **Escolas num quadro só (2026-12-28):** se a pessoa escreve várias escolas no
  mesmo quadro ("ETED, EMF e EACV"), a tela oferece separar em um quadro para
  cada (`lib/staff/splitSchools.ts`). O mês/ano fica só na última, para conferir.
- **Falta enviar (2026-12-28):** em rascunho, a tela do DH abre no aviso do que
  falta e mantém a etiqueta "Falta enviar" no cabeçalho fixo.
- **Nenhuma seção é pulada (2026-12-28):** o servidor confere os campos
  obrigatórios ao avançar e ao enviar (`lib/staff/staffFormCompletion.ts`, mesma
  regra dos campos com * da tela), e o link reabre na primeira seção
  incompleta. "Formulário enviado" só fica verde com o envio de verdade; antes,
  bastava haver respostas. A trava é para quem preenche: a análise do DH começa
  com o formulário concluído, mas ele pode entrar antes, ver o que falta,
  reenviar o link, "Preencher junto com a pessoa" (abre o mesmo formulário) e
  avançar etapas com justificativa. Aprovar em rascunho exige justificar. Se o DH trocou ou pulou o
  pastor ou o amigo, os dados deles deixam de ser cobrados no formulário.
- **Hospedagem no formulário (2026-12-28):** a seção 6 pergunta se a pessoa vai
  precisar de hospedagem na base (sim, não ou ainda não sei). Com "não", o envio
  já marca a etapa de hospedagem como "não vai se hospedar"
  (`hospedagem_skip_reason`, sem autor), e o DH pode reverter. Não mexe se o DH
  já decidiu ou se já há pedido à hospitalidade (`lib/staff/lodgingAnswer.ts`).
- **Pular o amigo com justificativa (2026-12-28):** o DH pode avançar
  a recomendação do amigo sem resposta, registrando o motivo (igual à do
  pastor). Serve para quem enviou o formulário antes de o amigo ser
  obrigatório. Fica em `staff_applications.amigo_reference_skip_*`.
  Pastor e amigo têm "Desfazer" até a decisão final: a etapa volta a ficar
  pendente e a justificativa é apagada. "Avançar etapa manualmente" numa
  recomendação sem resposta tem o mesmo efeito do pular (e do desfazer).
- **Trocar quem responde (2026-12-27):** do rascunho até a decisão final, o DH
  pode, na seção Referências, trocar a pessoa do pastor ou do amigo (com atalho
  para quem o candidato não escolheu: liderança recente ou pastor), reenviar o e-mail ou copiar o link. A
  troca gera link novo; quem abrir o antigo vê o aviso de que não precisa mais
  responder (`reference_forms.previous_tokens`). Se já havia resposta, ela vai
  para `previous_answers` (aparece como "Resposta anterior") e a etapa volta a
  ficar pendente. A pessoa nova fica em `form_data.referencias`, sem apagar o
  que o candidato informou na seção 4 (`lib/staff/referenceContact.ts`), e o
  envio do formulário não refaz um pedido já trocado nem reabre resposta.
- **Conferência do DH (2026-12-26, migration 200):** a resposta do pastor e a
  do amigo só concluem a etapa depois do "OK, conferi a resposta" do DH, com
  consideração opcional (`reference_forms.reviewed_at/reviewed_by/review_notes`).
  Com alerta de conduta com menores na resposta, a consideração é obrigatória.
  O DH pode editar a consideração ou desfazer o OK; gerar link novo limpa a
  conferência. A consideração aparece na inscrição e no Resumo da pessoa.

## 6. Verificações

- Verificação de antecedentes criminais.
- Verificação em registros/sistemas de proteção (ex.: pedofilia).
- (Demais critérios a detalhar depois.)

## De quem é a vez (2027-01-01)

O DH entra quando a pessoa envia o formulário. Para não abrir candidatura por
candidatura, `src/lib/staff/applicationTurns.ts` separa as pendências da
aprovação (`computeObreiroPendencias`, a mesma regra) em três: o que o **DH**
pode fazer agora, o que está com a **hospitalidade** e o que depende de **outras
pessoas** (pastor, amigo, assinatura). Mudou a regra da aprovação, muda junto.

- **Inscrições** (gestão): botões "Precisa do DH / Com a hospitalidade /
  Esperando outras pessoas / Todas" (`?vez=dh|hospitalidade|outros|todas`). O
  papel `dh` já abre em "Precisa do DH" quando há algo. Cada etiqueta "DH: …"
  leva à parte certa da candidatura. Líderes veem só "Aguardando: …".
- **Pendentes** (gestão): "Pendências do DH nas inscrições" no topo. Para o
  `dh`, pré-inscrições e alunos ficam recolhidos em "Acompanhar".
- **Hospitalidade**: entra em Inscrições e vê só os pedidos de hospedagem
  (`HospedagemInscricoesList`): nome, unidade e datas, nada do processo
  seletivo. "Responder" abre o pedido em Pendentes (`?pedido=<id>`).

## 7. Aprovação final e handoff para hospitalidade

- Concluídas as etapas do DH, o processo **volta para o líder**, que agora
  pode seguir os próximos passos operacionais:
  - Abrir requisições de **hospitalidade**: onde a pessoa vai ficar, data e
    horário de chegada, quem vai recebê-la, etc.
  - Essas informações ficam visíveis tanto para o **líder** quanto para o
    **DH** (acompanhamento da chegada).
- Assim que aprovada, a pessoa **já se torna obreiro vinculado à
  instituição**, ficando apenas aguardando a data de chegada.

---

## Pontos em aberto / a refinar depois

- Perguntas definitivas do formulário de recomendação do pastor.
- Perguntas definitivas do formulário de recomendação da liderança de
  escola.
- Regras exatas de SLA para o DH cobrar o líder por falta de contato.
- Detalhes das verificações de antecedentes (fonte, integração, etc.).
