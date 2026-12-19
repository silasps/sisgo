// Convite de obreiro — no Quadro de Obreiros (ministério/escola) e no topo da
// aba Obreiros de /inscricoes. Daqui só sai o formulário DEFINITIVO: se o
// líder já conversou com a pessoa, o interesse já foi mostrado — não tem
// pré-inscrição. Pré-inscrição fica para quem chega por página pública ou
// pelo DH. `children` = o botão de convidar
// (EnviarFormularioObreiroDiretoButton), que tem as duas opções: enviar para
// uma pessoa ou o link fixo da unidade. Sem `unitLabel` (mais de uma unidade
// possível), o texto fala de "um ministério ou escola".
export function StaffInviteCard({ unitLabel, children }: {
  unitLabel?: string
  children: React.ReactNode
}) {
  return (
    <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-violet-900">Convidar obreiro</p>
        <p className="text-xs text-violet-800/70 mt-0.5">
          {unitLabel ? (
            <>
              Conversou com alguém que quer servir em {unitLabel}? Envie o formulário definitivo para a pessoa, ou
              gere o link de {unitLabel} para mandar a quem quiser — quem abrir já preenche tudo, sem pré-inscrição.
            </>
          ) : (
            <>
              Conversou com alguém que quer servir? Envie o formulário definitivo para a pessoa, ou gere o link de
              um ministério ou escola para mandar a quem quiser — quem abrir já preenche tudo, sem pré-inscrição.
            </>
          )}
        </p>
      </div>
      <div className="flex shrink-0">{children}</div>
    </div>
  )
}
