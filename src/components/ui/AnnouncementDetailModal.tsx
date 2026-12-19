'use client'

import { Pin, ExternalLink, Eye } from 'lucide-react'
import { Modal } from './Modal'
import { CATEGORY_STYLES } from '@/lib/announcement-categories'
import type { AnnouncementListItem } from './AnnouncementList'

export function AnnouncementDetailModal({ announcement, onClose }: {
  announcement: AnnouncementListItem
  onClose: () => void
}) {
  const cat = CATEGORY_STYLES[announcement.category] ?? CATEGORY_STYLES.aviso

  return (
    <Modal open onClose={onClose} title={announcement.title} hideFooter>
      {announcement.image_url && (
        // Imagem inteira, na proporção original — o recorte por ponto focal/zoom
        // é só pros cards (carrossel/lista); aqui a pessoa abriu pra ver tudo.
        <div className="w-full bg-gray-100 flex justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- imagem pública do bucket, não passa pelo otimizador */}
          <img
            src={announcement.image_url}
            alt=""
            className="block w-auto max-w-full h-auto max-h-[60vh] object-contain"
          />
        </div>
      )}
      <div className="p-5 space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          {announcement.pinned && <Pin size={14} className="text-brand-500" />}
          <span className={`text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded ${cat.className}`}>
            {cat.label}
          </span>
        </div>
        {announcement.audienceLabel && (
          <p className="flex items-center gap-1.5 text-xs text-gray-500">
            <Eye size={14} className="shrink-0 text-gray-400" />
            <span>Visível para: <span className="font-medium text-gray-700">{announcement.audienceLabel}</span></span>
          </p>
        )}
        <p className="text-sm text-gray-700 whitespace-pre-wrap">{announcement.body}</p>
        {announcement.link_url && (
          <a
            href={announcement.link_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand-500 hover:bg-brand-600 text-white text-sm font-semibold rounded-lg transition-colors"
          >
            {announcement.link_label || 'Saiba mais'} <ExternalLink size={14} />
          </a>
        )}
        <div className="flex items-center gap-2 text-xs text-gray-400 pt-2 border-t border-gray-100">
          <span>{announcement.author_name}</span>
          <span>·</span>
          <span>{new Date(announcement.created_at).toLocaleDateString('pt-BR')}</span>
        </div>
      </div>
    </Modal>
  )
}
