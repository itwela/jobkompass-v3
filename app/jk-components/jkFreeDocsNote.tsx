'use client'

/**
 * The quiet line under a button that spends a free AI document ("Uses 1 free AI document.
 * 2 of 2 left this month."), and the upgrade modal that button opens once none are left. Free
 * plan only: paid plans render nothing. Feed both from one useFreeDocs() per surface.
 */
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import JkUpgradeModal from './jkUpgradeModal'
import { freeDocsLine, type FreeDocsAction } from '@/lib/freeDocs'
import type { FreeDocs } from '@/hooks/useFreeDocs'
import { cn } from '@/lib/utils'

export function JkFreeDocsNote({ docs, action = 'generate', freeUpdate = false, id, className }: {
  docs: FreeDocs
  action?: FreeDocsAction
  /** An update on a resume whose first update is still free (useFreeResumeUpdate). */
  freeUpdate?: boolean
  /** For aria-describedby on the button it sits under. */
  id?: string
  className?: string
}) {
  if (!docs.state) return null
  return (
    <p id={id} className={cn('text-[12.5px] leading-[17px] text-muted-foreground', className)}>
      {freeDocsLine(docs.state, action, { freeUpdate })}
    </p>
  )
}

/**
 * Render once per surface, next to the buttons that call docs.gate(). Portaled to the body
 * so a card, bottom bar or dialog around the button can't clip or contain it.
 */
export function JkFreeDocsUpgrade({ docs }: { docs: FreeDocs }) {
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  if (!mounted) return null
  return createPortal(
    <JkUpgradeModal
      isOpen={docs.upgrade.isOpen}
      onClose={docs.closeUpgrade}
      feature={docs.upgrade.feature}
      currentLimit={docs.upgrade.currentLimit}
      currentPlan={docs.upgrade.currentPlan}
    />,
    document.body,
  )
}
