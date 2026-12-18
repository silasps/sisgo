import type { ReactNode } from 'react'

/**
 * Linha de cima da Início: banner de anúncios + quadro de resumo.
 * No celular, um embaixo do outro. No computador (lg+), em colunas: o banner
 * à esquerda (~40%) e o resumo à direita, os dois com a mesma altura — o
 * banner nunca fica menor que 16:9 e estica se o resumo for mais alto.
 * Sem anúncio, o resumo ocupa a linha toda; sem resumo, o banner fica com
 * metade da largura em vez de esticar a tela inteira.
 */
export function HomeTopRow({ carousel, summary }: { carousel: ReactNode; summary: ReactNode }) {
  if (!carousel) return summary ? <div className="home-summary">{summary}</div> : null
  if (!summary) return <div className="lg:max-w-[50%]">{carousel}</div>

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      {carousel}
      <div className="home-summary flex flex-col" data-beside="">{summary}</div>
    </div>
  )
}
