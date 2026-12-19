// Convite de obreiro no Quadro de Obreiros (ministério/escola). Daqui o líder
// só manda o formulário DEFINITIVO: se ele já conversou com a pessoa, o
// interesse já foi mostrado — não tem pré-inscrição. Pré-inscrição fica para
// quem chega por página pública ou pelo DH (/inscricoes).
// `children` = o botão de enviar o formulário (EnviarFormularioObreiroDiretoButton).
export function StaffInviteCard({ unitLabel, children }: {
  unitLabel: string
  children: React.ReactNode
}) {
  return (
    <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-violet-900">Convidar obreiro</p>
        <p className="text-xs text-violet-800/70 mt-0.5">
          Conversou com alguém que quer servir em {unitLabel}? Envie o formulário definitivo — a pessoa já
          preenche tudo, sem passar pela pré-inscrição.
        </p>
      </div>
      <div className="flex shrink-0">{children}</div>
    </div>
  )
}
