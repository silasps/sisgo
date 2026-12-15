// Versículos missionais para as telas de erro/sem conexão. Ficam no próprio
// bundle (sem API) porque essas telas aparecem justamente quando não há rede.
// Texto: Nova Almeida Atualizada (NAA, © 2017 Sociedade Bíblica do Brasil),
// conferido em bibliaonline.com.br/naa. "(…)" marca trecho omitido do verso.
export type MissionVerse = { text: string; reference: string }

export const MISSION_VERSES: MissionVerse[] = [
  { reference: 'Mateus 28:19', text: 'Portanto, vão e façam discípulos de todas as nações, batizando-os em nome do Pai, do Filho e do Espírito Santo.' },
  { reference: 'Marcos 16:15', text: 'Vão por todo o mundo e preguem o evangelho a toda criatura.' },
  { reference: 'Atos 1:8', text: 'Mas vocês receberão poder, ao descer sobre vocês o Espírito Santo, e serão minhas testemunhas tanto em Jerusalém como em toda a Judeia e Samaria e até os confins da terra.' },
  { reference: 'Isaías 6:8', text: 'Depois disto, ouvi a voz do Senhor, que dizia: “A quem enviarei, e quem há de ir por nós?” (…) “Eis-me aqui, envia-me a mim.”' },
  { reference: 'Romanos 10:15', text: 'E como pregarão, se não forem enviados? Como está escrito: “Quão formosos são os pés dos que anunciam coisas boas!”' },
  { reference: 'Mateus 9:37-38', text: 'A seara é grande, mas os trabalhadores são poucos. Por isso, peçam ao Senhor da seara que mande trabalhadores para a sua seara.' },
  { reference: 'João 20:21', text: 'Que a paz esteja com vocês! Assim como o Pai me enviou, eu também envio vocês.' },
  { reference: 'Salmos 96:3', text: 'Anunciem entre as nações a sua glória, entre todos os povos, as suas maravilhas.' },
  { reference: 'Habacuque 2:14', text: 'Porque a terra se encherá do conhecimento da glória do Senhor, como as águas cobrem o mar.' },
  { reference: 'Mateus 24:14', text: 'E será pregado este evangelho do Reino por todo o mundo, para testemunho a todas as nações. Então virá o fim.' },
  { reference: 'Isaías 52:7', text: 'Quão formosos são sobre os montes os pés do que anuncia boas-novas, que faz ouvir a paz, que anuncia coisas boas, que faz ouvir a salvação, que diz a Sião: “O seu Deus reina!”' },
  { reference: '2 Coríntios 5:20', text: 'Portanto, somos embaixadores em nome de Cristo, como se Deus exortasse por meio de nós. Em nome de Cristo, pois, pedimos que vocês se reconciliem com Deus.' },
  { reference: 'Romanos 1:16', text: 'Pois não me envergonho do evangelho, porque é o poder de Deus para a salvação de todo aquele que crê, primeiro do judeu e também do grego.' },
  { reference: 'Salmos 67:2', text: 'Para que se conheça na terra o teu caminho e, em todas as nações, a tua salvação.' },
  { reference: 'Gálatas 6:9', text: 'E não nos cansemos de fazer o bem, porque no tempo certo faremos a colheita, se não desanimarmos.' },
  { reference: 'Apocalipse 7:9', text: 'Depois destas coisas, vi, e eis grande multidão que ninguém podia contar, de todas as nações, tribos, povos e línguas (…)' },
]
