// Conteúdo inicial dos documentos da JOCUM Almirante Tamandaré. É dado de UMA
// instituição (por isso não está em migration nem no código do sistema).
// Fontes: Manual de Obreiros 2024-1, Política de Proteção às Crianças,
// Lei 9.608/1998, ECA art. 13 e os 18 valores (ywam.org, tradução nossa).

const S = (title, side, body) => ({ title, side, body: body.trim() })

export const DOCUMENTS = [
  {
    kind: 'termo_voluntariado', status: 'rascunho', format: 'secoes',
    title: 'Termo de Voluntariado',
    summary: 'O que se espera de você e o que a base assume com você.',
    audience: ['obreiro'],
    sections: [
      S('Natureza do serviço', 'ambos', `
O serviço prestado à JOCUM Almirante Tamandaré é voluntário, nos termos da Lei nº 9.608/1998. Não há salário e não se forma vínculo de emprego, nem obrigação trabalhista ou previdenciária.

A atividade, o ministério ou a escola em que você serve são os que constam da sua inscrição no sistema. O serviço acontece na base e nos lugares onde o ministério atua, nos dias e horários combinados com o seu líder. Quando for preciso, você pode ser chamado a ajudar em outra área da base.`),
      S('O que cremos e praticamos', 'ambos', `
Estes são os 18 valores da JOCUM, que orientam nossas decisões e nossa convivência:

- Conhecer a Deus
- Fazer Deus conhecido
- Ouvir a voz de Deus
- Praticar a adoração e a intercessão
- Ser visionários
- Apoiar e dar espaço aos jovens
- Ser descentralizados
- Ser internacionais e interdenominacionais
- Ter uma visão de mundo bíblica e cristã
- Trabalhar em equipe
- Liderar servindo
- Fazer primeiro, depois ensinar
- Dar prioridade aos relacionamentos
- Valorizar cada pessoa
- Valorizar as famílias
- Depender de Deus
- Praticar a hospitalidade
- Comunicar com integridade`),
      S('O que se espera de você', 'pessoa', `
- Participar das reuniões da base e cumprir a escala combinada.
- Contribuir com o valor definido pela liderança para as despesas de alimentação e moradia, dentro do prazo determinado pela instituição.
- Ser membro ativo de uma igreja local.
- Combinar antes com o seu líder as férias, ausências, estudos ou trabalhos fora da base.
- Não usar bebida alcoólica nem drogas, dentro ou fora da base, e viver a sexualidade de acordo com os princípios que a base ensina.
- Tratar todos com respeito e resolver conflitos conversando.
- Seguir o Manual do Obreiro, as regras de convivência e a política de proteção às crianças.
- Comunicar à liderança, assim que souber, qualquer suspeita de abuso contra criança ou adolescente. A suspeita também precisa ser levada ao Conselho Tutelar, mesmo sem prova (ECA, art. 13).`),
      S('O que a instituição assume com você', 'instituicao', `
- Dar a você um líder direto, que acompanha o seu serviço e a sua vida na base.
- Oferecer a assistência possível em dificuldades emocionais e espirituais.
- Explicar com clareza a sua função e avisar quando algo mudar.
- Ouvir você. Se não concordar com uma decisão do seu líder, você pode recorrer ao líder dele e, depois, ao concílio.
- Garantir que você possa se explicar perante o concílio em qualquer questão de disciplina.
- Cobrar dos líderes a mesma conduta que é cobrada de você.
- Não pedir que você faça algo ilegal ou que ponha sua segurança em risco.
- Cuidar dos seus dados pessoais e usá-los só para o que a base precisa (Lei Geral de Proteção de Dados).`),
      S('Despesas e reembolso', 'ambos', `
Você cuida do seu próprio sustento. A base só reembolsa despesas feitas no serviço voluntário que tenham sido autorizadas antes, por escrito, pela liderança. Guarde os comprovantes.`),
      S('Saída e disciplina', 'ambos', `
Você pode encerrar o serviço quando quiser. Pedimos que avise o seu líder com antecedência e acerte as pendências com a base.

Quando houver um problema de conduta, estes são os passos:

- O líder conversa com você em particular.
- Se não se resolver, conversa de novo, com uma testemunha.
- Se continuar, o caso vai ao concílio, que ouve você e decide.

Só o concílio pode desligar alguém. Pelo manual, uso de bebida alcoólica, uso de drogas e imoralidade sexual são motivo de desligamento imediato.`),
    ],
    declarations: [
      'Li e entendi este termo.',
      'Sei o que é esperado de mim e o que posso esperar da instituição.',
      'Sei que o serviço é voluntário, sem salário e sem vínculo de emprego.',
    ],
  },
  {
    kind: 'manual', status: 'publicado', format: 'pdf', file: 'Manual de Obreiros.pdf',
    title: 'Manual do Obreiro (2024-1)',
    summary: 'Requisitos, reuniões, moradia, finanças, disciplina e direitos.',
    audience: ['obreiro'],
    declarations: ['Li e entendi o Manual do Obreiro.', 'Comprometo-me a seguir o que está no manual.'],
  },
  {
    kind: 'protecao_crianca', status: 'publicado', format: 'pdf', file: 'Lei de proteção a criança.pdf',
    title: 'Política de Proteção às Crianças e Adolescentes',
    summary: 'Conduta com menores e o que fazer diante de uma suspeita.',
    audience: ['obreiro', 'aluno_escola', 'aluno_seminario'],
    // Item 10 do documento.
    declarations: [
      'Eu li e entendi as normas da JOCUM sobre proteção de crianças e adolescentes.',
      'Eu trabalharei dentro destas normas.',
      'Eu nunca estive envolvido em qualquer caso que envolvesse o abuso físico ou sexual a qualquer criança ou adolescente.',
      'Eu entendo que qualquer reclamação ou acusação que se levante contra mim a respeito de abuso de crianças, enquanto envolvido nas atividades da JOCUM, será devidamente investigada pelas autoridades apropriadas.',
    ],
  },
  {
    kind: 'convivencia', status: 'rascunho', format: 'secoes',
    title: 'Convivência, horários e espaços',
    summary: 'Horários, alojamentos, relacionamentos, danos e onde entrar.',
    audience: ['obreiro', 'aluno_escola'],
    sections: [
      S('Horários', 'pessoa', `
Reuniões da base:

- Terça, das 8h às 9h: louvor
- Quarta, das 7h30 às 9h: reunião dos obreiros
- Quinta, das 8h às 9h: intercessão
- Quinta, das 19h às 21h: culto da base

Alunos seguem também o horário da sua escola. O silêncio na base começa às 22h.`),
      S('Onde entrar e onde não entrar', 'pessoa', `
Espaços livres para todos: [confirmar]

Espaços que precisam de autorização, e de quem: [confirmar]

Espaços restritos a quem trabalha neles: [confirmar]

Na dúvida, pergunte antes de entrar.`),
      S('Respeito aos alojamentos', 'pessoa', `
O alojamento é a casa de quem mora nele. Bata antes de entrar e entre só se for convidado.

- Não entre em alojamento do sexo oposto. Exceções: [confirmar]
- Receba visitas somente nos horários combinados: [confirmar]
- Mantenha o quarto e as áreas comuns limpos.
- Não use nem pegue o que é de outra pessoa sem pedir.
- Ao se mudar, deixe o lugar em bom estado e faça os reparos necessários.`),
      S('Relacionamentos', 'pessoa', `
Recomendamos que um relacionamento comece com um tempo de amizade especial, para as duas pessoas se conhecerem melhor. Esse tempo ainda não é namoro e é apresentado na reunião da base.

Namoro, noivado e casamento são liberados depois da aprovação da família de ambos. A base reconhece o casamento civil como a união do casal, para alunos e obreiros.`),
      S('Se algo for danificado', 'pessoa', `
- Avise a liderança em até 24 horas, mesmo que o dano pareça pequeno.
- Desgaste normal pelo uso é por conta da base.
- Se houve descuido ou mau uso, quem causou o dano conserta, repõe ou combina o valor com a liderança, por escrito.`),
      S('Regras comuns', 'pessoa', `
- Bebida alcoólica e drogas não são permitidas, dentro ou fora da base.
- Músicas seculares: use fone de ouvido.
- Cuide dos equipamentos e devolva-os ao lugar depois de usar.`),
      S('O que a base assume', 'instituicao', `
- Avisar com antecedência quando um horário ou uma regra mudar.
- Cuidar da manutenção dos espaços comuns.
- Aplicar as mesmas regras a todos, inclusive aos líderes.
- Ouvir quem tiver uma dificuldade para cumprir alguma regra.`),
    ],
    declarations: ['Li e entendi as regras de convivência.', 'Comprometo-me a respeitar os horários, os espaços e as pessoas.'],
  },
]
