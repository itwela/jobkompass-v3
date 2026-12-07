'use client'

import { useSubscription } from '@/providers/jkSubscriptionProvider'
import { useFeatureAccess } from '@/hooks/useFeatureAccess'
import { canSpendFreeDoc, freeDocsState, type FreeDocsState } from '@/lib/freeDocs'

export interface FreeDocs {
  /** What to tell a Free user about their monthly AI documents; null for paid plans or while loading. */
  state: FreeDocsState | null
  /**
   * Call before an action that spends a document. Returns false, and opens the upgrade
   * modal, when a Free user has none left this month.
   */
  gate: () => boolean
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
    gate: () => canSpendFreeDoc(state) || canGenerateDocument(),
    upgrade: upgradeModal,
    closeUpgrade: () => setUpgradeModal((prev) => ({ ...prev, isOpen: false })),
  }
}
