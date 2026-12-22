export type EmailLang = 'pt' | 'en' | 'es'

const dict = {
  pt: {
    org: 'Organização Missionária',
    subtitle: 'Formulário de Inscrição',
    greeting: 'Olá, {name}! 👋',
    body: 'Seu formulário de inscrição para a <strong style="color:#111827;">{school}</strong> está disponível. Clique no botão abaixo para acessá-lo e preencher com atenção.',
    cta: 'Acessar meu formulário →',
    infoTitle: 'Informações importantes',
    validity: '⏰ <strong>Validade do link:</strong> {date}',
    time: '📝 <strong>Tempo estimado:</strong> 30 a 45 minutos',
    progress: '💾 <strong>Progresso salvo:</strong> Você pode pausar e continuar depois.',
    fallback: 'Se o botão acima não funcionar, copie e cole este link no seu navegador:',
    contact: 'Dúvidas? Entre em contato:',
    disclaimer: 'Este e-mail foi enviado automaticamente. O preenchimento do formulário não garante aceitação.',
  },
  en: {
    org: 'Missionary Organization',
    subtitle: 'Application Form',
    greeting: 'Hello, {name}! 👋',
    body: 'Your application form for <strong style="color:#111827;">{school}</strong> is ready. Click the button below to access and complete it carefully.',
    cta: 'Access my form →',
    infoTitle: 'Important information',
    validity: '⏰ <strong>Link expires:</strong> {date}',
    time: '📝 <strong>Estimated time:</strong> 30 to 45 minutes',
    progress: '💾 <strong>Progress saved:</strong> You can pause and continue later.',
    fallback: 'If the button above does not work, copy and paste this link into your browser:',
    contact: 'Questions? Contact us:',
    disclaimer: 'This email was sent automatically. Completing the form does not guarantee acceptance.',
  },
  es: {
    org: 'Organización Misionera',
    subtitle: 'Formulario de Inscripción',
    greeting: '¡Hola, {name}! 👋',
    body: 'Tu formulario de inscripción para <strong style="color:#111827;">{school}</strong> está disponible. Haz clic en el botón de abajo para acceder y completarlo con atención.',
    cta: 'Acceder a mi formulario →',
    infoTitle: 'Información importante',
    validity: '⏰ <strong>Validez del enlace:</strong> {date}',
    time: '📝 <strong>Tiempo estimado:</strong> 30 a 45 minutos',
    progress: '💾 <strong>Progreso guardado:</strong> Puedes pausar y continuar después.',
    fallback: 'Si el botón de arriba no funciona, copia y pega este enlace en tu navegador:',
    contact: '¿Dudas? Contáctanos:',
    disclaimer: 'Este correo fue enviado automáticamente. Completar el formulario no garantiza la aceptación.',
  },
}

const localeMap: Record<EmailLang, string> = { pt: 'pt-BR', en: 'en-US', es: 'es' }

export function getEmailDict(lang: EmailLang) { return dict[lang] }
export function emailLocale(lang: EmailLang) { return localeMap[lang] }

// ── E-mail de aprovação (aluno) ─────────────────────────────────────────────
const approvalDict = {
  pt: {
    org: 'Organização Missionária',
    title: 'Parabéns, você foi aceito!',
    greeting: 'Olá, {name}! 🎉',
    body: 'Temos uma ótima notícia: sua inscrição para a <strong style="color:#111827;">{school}</strong> foi analisada e você foi <strong style="color:#16a34a;">aceito(a)</strong> na turma <strong style="color:#111827;">{class}</strong>.',
    infoTitle: 'Informações da turma',
    infoSchool: '🏫 <strong>Escola:</strong> {school}',
    infoClass: '📚 <strong>Turma:</strong> {class}',
    infoStart: '📅 <strong>Início:</strong> {date}',
    nextSteps: 'Em breve você receberá mais informações sobre os próximos passos. Caso tenha dúvidas, responda este e-mail ou entre em contato diretamente.',
    leaderWordTitle: 'Uma palavra da liderança',
    contact: 'Dúvidas? Entre em contato:',
    disclaimer: 'Este e-mail foi enviado automaticamente após sua aprovação.',
    subject: 'Você foi aceito(a) — {school} · {class}',
  },
  en: {
    org: 'Missionary Organization',
    title: 'Congratulations, you’ve been accepted!',
    greeting: 'Hello, {name}! 🎉',
    body: 'Great news: your application for <strong style="color:#111827;">{school}</strong> has been reviewed and you have been <strong style="color:#16a34a;">accepted</strong> into the <strong style="color:#111827;">{class}</strong> class.',
    infoTitle: 'Class information',
    infoSchool: '🏫 <strong>School:</strong> {school}',
    infoClass: '📚 <strong>Class:</strong> {class}',
    infoStart: '📅 <strong>Starts:</strong> {date}',
    nextSteps: 'You will soon receive more information about the next steps. If you have any questions, reply to this email or contact us directly.',
    leaderWordTitle: 'A word from the leadership',
    contact: 'Questions? Contact us:',
    disclaimer: 'This email was sent automatically after your approval.',
    subject: 'You’ve been accepted — {school} · {class}',
  },
  es: {
    org: 'Organización Misionera',
    title: '¡Felicidades, has sido aceptado!',
    greeting: '¡Hola, {name}! 🎉',
    body: 'Tenemos una excelente noticia: tu inscripción para <strong style="color:#111827;">{school}</strong> fue analizada y fuiste <strong style="color:#16a34a;">aceptado(a)</strong> en la clase <strong style="color:#111827;">{class}</strong>.',
    infoTitle: 'Información de la clase',
    infoSchool: '🏫 <strong>Escuela:</strong> {school}',
    infoClass: '📚 <strong>Clase:</strong> {class}',
    infoStart: '📅 <strong>Inicio:</strong> {date}',
    nextSteps: 'Pronto recibirás más información sobre los próximos pasos. Si tienes dudas, responde este correo o contáctanos directamente.',
    leaderWordTitle: 'Una palabra del liderazgo',
    contact: '¿Dudas? Contáctanos:',
    disclaimer: 'Este correo fue enviado automáticamente después de tu aprobación.',
    subject: 'Has sido aceptado(a) — {school} · {class}',
  },
}

// ── E-mail de reprovação (aluno) ────────────────────────────────────────────
const rejectionDict = {
  pt: {
    org: 'Organização Missionária',
    title: 'Atualização sobre sua inscrição',
    greeting: 'Olá, {name}',
    body: 'Sua inscrição para a <strong style="color:#111827;">{school}</strong> foi analisada e, neste momento, <strong style="color:#374151;">não foi aprovada</strong>.',
    leaderWordTitle: 'Uma palavra da liderança',
    contact: 'Dúvidas? Entre em contato:',
    subject: 'Atualização sobre sua inscrição — {school}',
  },
  en: {
    org: 'Missionary Organization',
    title: 'Update on your application',
    greeting: 'Hello, {name}',
    body: 'Your application for <strong style="color:#111827;">{school}</strong> has been reviewed and, at this time, <strong style="color:#374151;">was not approved</strong>.',
    leaderWordTitle: 'A word from the leadership',
    contact: 'Questions? Contact us:',
    subject: 'Update on your application — {school}',
  },
  es: {
    org: 'Organización Misionera',
    title: 'Actualización sobre tu inscripción',
    greeting: 'Hola, {name}',
    body: 'Tu inscripción para <strong style="color:#111827;">{school}</strong> fue analizada y, por el momento, <strong style="color:#374151;">no fue aprobada</strong>.',
    leaderWordTitle: 'Una palabra del liderazgo',
    contact: '¿Dudas? Contáctanos:',
    subject: 'Actualización sobre tu inscripción — {school}',
  },
}

// ── E-mail de aprovação (obreiro) ───────────────────────────────────────────
const staffApprovalDict = {
  pt: {
    title: 'Parabéns, você foi aceito!',
    greeting: 'Olá, {name}! 🎉',
    bodyMinistry: 'Temos uma ótima notícia: sua inscrição como obreiro foi analisada e você foi <strong style="color:#16a34a;">aceito(a)</strong> no ministério <strong style="color:#111827;">{ministry}</strong>. Em breve você receberá mais informações sobre os próximos passos.',
    bodyTeam: 'Temos uma ótima notícia: sua inscrição como obreiro foi analisada e você foi <strong style="color:#16a34a;">aceito(a)</strong> na equipe da <strong style="color:#111827;">{org}</strong>. Em breve você receberá mais informações sobre os próximos passos.',
    leaderWordTitle: 'Uma palavra da liderança',
    contact: 'Dúvidas? Entre em contato:',
    disclaimer: 'Este e-mail foi enviado automaticamente após sua aprovação.',
    subject: 'Você foi aceito(a) como obreiro — {org}',
  },
  en: {
    title: 'Congratulations, you’ve been accepted!',
    greeting: 'Hello, {name}! 🎉',
    bodyMinistry: 'Great news: your staff application has been reviewed and you have been <strong style="color:#16a34a;">accepted</strong> into the <strong style="color:#111827;">{ministry}</strong> ministry. You will soon receive more information about the next steps.',
    bodyTeam: 'Great news: your staff application has been reviewed and you have been <strong style="color:#16a34a;">accepted</strong> onto the <strong style="color:#111827;">{org}</strong> team. You will soon receive more information about the next steps.',
    leaderWordTitle: 'A word from the leadership',
    contact: 'Questions? Contact us:',
    disclaimer: 'This email was sent automatically after your approval.',
    subject: 'You’ve been accepted as staff — {org}',
  },
  es: {
    title: '¡Felicidades, has sido aceptado!',
    greeting: '¡Hola, {name}! 🎉',
    bodyMinistry: 'Tenemos una excelente noticia: tu inscripción como obrero fue analizada y fuiste <strong style="color:#16a34a;">aceptado(a)</strong> en el ministerio <strong style="color:#111827;">{ministry}</strong>. Pronto recibirás más información sobre los próximos pasos.',
    bodyTeam: 'Tenemos una excelente noticia: tu inscripción como obrero fue analizada y fuiste <strong style="color:#16a34a;">aceptado(a)</strong> en el equipo de <strong style="color:#111827;">{org}</strong>. Pronto recibirás más información sobre los próximos pasos.',
    leaderWordTitle: 'Una palabra del liderazgo',
    contact: '¿Dudas? Contáctanos:',
    disclaimer: 'Este correo fue enviado automáticamente después de tu aprobación.',
    subject: 'Has sido aceptado(a) como obrero — {org}',
  },
}

export function getApprovalDict(lang: EmailLang) { return approvalDict[lang] }
// ── E-mail de aviso de pendência financeira ─────────────────────────────────
const financePendingDict = {
  pt: {
    title: 'Pendência financeira',
    greeting: 'Olá, {name}',
    bodyCandidate: 'Identificamos uma pendência financeira em seu nome junto à <strong style="color:#111827;">{org}</strong>: {amount}. Por favor, regularize sua situação o quanto antes.',
    bodyLeader: '<strong style="color:#111827;">{person}</strong> tem uma pendência financeira junto à <strong style="color:#111827;">{org}</strong>: {amount}. Esta mensagem é só um aviso informativo.',
    contact: 'Dúvidas? Entre em contato:',
    disclaimer: 'Este e-mail foi enviado automaticamente por causa de uma pendência financeira em aberto.',
    subject: 'Pendência financeira — {org}',
  },
  en: {
    title: 'Outstanding balance',
    greeting: 'Hello, {name}',
    bodyCandidate: 'We found an outstanding balance under your name with <strong style="color:#111827;">{org}</strong>: {amount}. Please settle it as soon as possible.',
    bodyLeader: '<strong style="color:#111827;">{person}</strong> has an outstanding balance with <strong style="color:#111827;">{org}</strong>: {amount}. This message is just an informational notice.',
    contact: 'Questions? Contact us:',
    disclaimer: 'This email was sent automatically because of an outstanding financial balance.',
    subject: 'Outstanding balance — {org}',
  },
  es: {
    title: 'Pendiente financiero',
    greeting: 'Hola, {name}',
    bodyCandidate: 'Identificamos un pendiente financiero a tu nombre con <strong style="color:#111827;">{org}</strong>: {amount}. Por favor, regulariza tu situación lo antes posible.',
    bodyLeader: '<strong style="color:#111827;">{person}</strong> tiene un pendiente financiero con <strong style="color:#111827;">{org}</strong>: {amount}. Este mensaje es solo un aviso informativo.',
    contact: '¿Dudas? Contáctanos:',
    disclaimer: 'Este correo fue enviado automáticamente por un pendiente financiero abierto.',
    subject: 'Pendiente financiero — {org}',
  },
}

// ── Afastamento / desligamento temporário de obreiro (lib/staff/leaveCron) ──
const staffLeaveDict = {
  pt: {
    titleReminder: 'Seu período está terminando',
    titleEnded: 'Seu período terminou',
    greeting: 'Olá, {name}',
    reminderAfastamento: 'Seu afastamento temporário junto à <strong style="color:#111827;">{org}</strong> termina em <strong style="color:#111827;">{date}</strong>. Converse com a sua liderança para combinar a sua volta — se precisar de mais tempo, o DH pode prorrogar.',
    reminderTemporario: 'Seu desligamento temporário junto à <strong style="color:#111827;">{org}</strong> termina em <strong style="color:#111827;">{date}</strong>. Para voltar e retomar de onde parou, converse com a sua liderança antes dessa data. Depois dela, o desligamento passa a ser definitivo e a volta exige de novo o processo de ligação.',
    endedAfastamento: 'O prazo do seu afastamento temporário junto à <strong style="color:#111827;">{org}</strong> terminou em <strong style="color:#111827;">{date}</strong>. Converse com a sua liderança — o DH vai registrar o seu retorno ou combinar os próximos passos.',
    endedTemporario: 'O prazo do seu desligamento temporário junto à <strong style="color:#111827;">{org}</strong> terminou em <strong style="color:#111827;">{date}</strong> sem retorno, e o desligamento passou a ser definitivo. Se quiser voltar a servir, fale com a liderança: a volta passa de novo pelo processo de ligação, aproveitando os dados que já temos.',
    contact: 'Dúvidas? Entre em contato:',
    disclaimer: 'Este e-mail foi enviado automaticamente por causa do prazo do seu afastamento/desligamento temporário.',
    subjectReminder: 'Seu período termina em {date} — {org}',
    subjectEnded: 'Seu período terminou — {org}',
  },
  en: {
    titleReminder: 'Your period is ending soon',
    titleEnded: 'Your period has ended',
    greeting: 'Hello, {name}',
    reminderAfastamento: 'Your temporary leave with <strong style="color:#111827;">{org}</strong> ends on <strong style="color:#111827;">{date}</strong>. Talk to your leadership to plan your return — if you need more time, HR can extend it.',
    reminderTemporario: 'Your temporary disconnection from <strong style="color:#111827;">{org}</strong> ends on <strong style="color:#111827;">{date}</strong>. To come back and pick up where you left off, talk to your leadership before that date. After it, the disconnection becomes permanent and returning requires the joining process again.',
    endedAfastamento: 'Your temporary leave with <strong style="color:#111827;">{org}</strong> ended on <strong style="color:#111827;">{date}</strong>. Talk to your leadership — HR will register your return or agree on the next steps.',
    endedTemporario: 'Your temporary disconnection from <strong style="color:#111827;">{org}</strong> ended on <strong style="color:#111827;">{date}</strong> without a return, so it is now permanent. If you want to serve again, talk to the leadership: returning goes through the joining process again, reusing the information we already have.',
    contact: 'Questions? Contact us:',
    disclaimer: 'This email was sent automatically because of the deadline of your temporary leave/disconnection.',
    subjectReminder: 'Your period ends on {date} — {org}',
    subjectEnded: 'Your period has ended — {org}',
  },
  es: {
    titleReminder: 'Tu período está terminando',
    titleEnded: 'Tu período terminó',
    greeting: 'Hola, {name}',
    reminderAfastamento: 'Tu alejamiento temporal de <strong style="color:#111827;">{org}</strong> termina el <strong style="color:#111827;">{date}</strong>. Habla con tu liderazgo para acordar tu regreso — si necesitas más tiempo, RR. HH. puede prorrogarlo.',
    reminderTemporario: 'Tu desvinculación temporal de <strong style="color:#111827;">{org}</strong> termina el <strong style="color:#111827;">{date}</strong>. Para volver y retomar donde lo dejaste, habla con tu liderazgo antes de esa fecha. Después, la desvinculación pasa a ser definitiva y volver exige de nuevo el proceso de vinculación.',
    endedAfastamento: 'El plazo de tu alejamiento temporal de <strong style="color:#111827;">{org}</strong> terminó el <strong style="color:#111827;">{date}</strong>. Habla con tu liderazgo — RR. HH. registrará tu regreso o acordará los próximos pasos.',
    endedTemporario: 'El plazo de tu desvinculación temporal de <strong style="color:#111827;">{org}</strong> terminó el <strong style="color:#111827;">{date}</strong> sin regreso, y la desvinculación pasó a ser definitiva. Si quieres volver a servir, habla con el liderazgo: volver pasa de nuevo por el proceso de vinculación, aprovechando los datos que ya tenemos.',
    contact: '¿Dudas? Contáctanos:',
    disclaimer: 'Este correo fue enviado automáticamente por el plazo de tu alejamiento/desvinculación temporal.',
    subjectReminder: 'Tu período termina el {date} — {org}',
    subjectEnded: 'Tu período terminó — {org}',
  },
}
export function getStaffLeaveDict(lang: EmailLang) { return staffLeaveDict[lang] }

export function getRejectionDict(lang: EmailLang) { return rejectionDict[lang] }
export function getStaffApprovalDict(lang: EmailLang) { return staffApprovalDict[lang] }
export function getFinancePendingDict(lang: EmailLang) { return financePendingDict[lang] }

// ── E-mail de confirmação de recebimento (aluno) ────────────────────────────
const applicationReceivedDict = {
  pt: {
    title: 'Recebemos sua inscrição!',
    greeting: 'Olá, {name}! ✅',
    body: 'Sua inscrição para a <strong style="color:#111827;">{school}</strong> foi enviada com sucesso. Nossa equipe vai analisar e em breve você recebe mais informações sobre os próximos passos.',
    infoTitle: 'Informações importantes',
    pdfCta: 'Baixar PDF com mais detalhes →',
    contact: 'Dúvidas? Entre em contato:',
    disclaimer: 'Este e-mail foi enviado automaticamente após o envio da sua inscrição.',
    subject: 'Recebemos sua inscrição — {school}',
    participantsTitle: 'Pessoas inscritas',
    waitlistTitle: 'Você está na lista de espera',
    waitlistBody: 'As vagas para a sua inscrição estavam esgotadas, então ela entrou na lista de espera. Não é preciso pagar agora. Se alguém desistir, a organização avisa você por e-mail com o link para concluir o pagamento.',
  },
  en: {
    title: 'We received your application!',
    greeting: 'Hello, {name}! ✅',
    body: 'Your application for <strong style="color:#111827;">{school}</strong> was submitted successfully. Our team will review it and you will soon receive more information about the next steps.',
    infoTitle: 'Important information',
    pdfCta: 'Download PDF with more details →',
    contact: 'Questions? Contact us:',
    disclaimer: 'This email was sent automatically after your application was submitted.',
    subject: 'We received your application — {school}',
    participantsTitle: 'Registered people',
    waitlistTitle: 'You are on the waiting list',
    waitlistBody: 'There were no spots left for your registration, so it joined the waiting list. You do not need to pay now. If someone cancels, the organizers will email you a link to complete the payment.',
  },
  es: {
    title: '¡Recibimos tu inscripción!',
    greeting: '¡Hola, {name}! ✅',
    body: 'Tu inscripción para <strong style="color:#111827;">{school}</strong> fue enviada con éxito. Nuestro equipo la analizará y pronto recibirás más información sobre los próximos pasos.',
    infoTitle: 'Información importante',
    pdfCta: 'Descargar PDF con más detalles →',
    contact: '¿Dudas? Contáctanos:',
    disclaimer: 'Este correo fue enviado automáticamente después del envío de tu inscripción.',
    subject: 'Recibimos tu inscripción — {school}',
    participantsTitle: 'Personas inscritas',
    waitlistTitle: 'Estás en la lista de espera',
    waitlistBody: 'No quedaban cupos para tu inscripción, así que entró en la lista de espera. No es necesario pagar ahora. Si alguien desiste, la organización te avisará por correo con el enlace para completar el pago.',
  },
}

export function getApplicationReceivedDict(lang: EmailLang) { return applicationReceivedDict[lang] }
