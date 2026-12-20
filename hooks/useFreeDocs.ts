'use client'

import { useSubscription } from '@/providers/jkSubscriptionProvider'
import { useFeatureAccess } from '@/hooks/useFeatureAccess'
import { useJobKompassResume } from '@/providers/jkResumeProvider'
import { qualifiesForFreeAnswersUpdate } from "@/convex/documentCount"
import { canSpendFreeDoc, freeDocsState, type FreeDocsState } from '@/lib/freeDocs'

export interface FreeDocs {
  /** What to tell a Free user about their monthly AI documents; null for paid plans or while loading. */
  state: FreeDocsState | null
  /**
   * Call before an action that spends a document. Returns false, and opens the upgrade
   * modal, when a Free user has none left this month. Pass { freeUpdate: true } for a
   * resume's free first update, which never spends one.
   */
  gate: (opts?: { freeUpdate?: boolean }) => boolean
  upgrade: ReturnType<typeof useFeatureAccess>['upgradeModal']
  closeUpgrade: () => void
}

/**
 * Free AI documents left this month. Reads the same usage and plan limit as the Settings
 * and sidebar meters (useFeatureAccess), so every surface shows one number.
 */
export function useFreeDocs(): FreeDocs {
  const { isFree, isLoading } = useSubscription()
  const { usage, limits, canGenerateDocument, upgradeModal, setUpgradeModal } = useFeatureAccess()
  const state = freeDocsState({
    isFree,
    loading: isLoading || !usage,
    used: usage?.documentsGeneratedThisMonth,
    limit: limits.documentsPerMonth,
  })
  return {
    state,
    // At zero, canGenerateDocument opens the existing upgrade modal and returns false.
    gate: (opts) => canSpendFreeDoc(state, opts) || canGenerateDocument(),
    upgrade: upgradeModal,
    closeUpgrade: () => setUpgradeModal((prev) => ({ ...prev, isOpen: false })),
  }
}

/**
 * True while this resume's first answers update is still free. Read from the resume row the
 * Documents list already loads (freeUpdateUsedAt), so it flips by itself once the update runs.
 * False while the list is loading: the usual "uses 1" line is the safe thing to show.
 */
export function useFreeResumeUpdate(resumeId: string | undefined): boolean {
  const { resumes } = useJobKompassResume()
  const doc = resumeId ? (resumes ?? []).find((r: { _id: unknown }) => String(r._id) === String(resumeId)) : undefined
  return qualifiesForFreeAnswersUpdate(doc)
}
