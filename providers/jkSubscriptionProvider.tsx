'use client'

import { createContext, useContext, ReactNode, useEffect } from 'react'
import { useQuery, useMutation } from 'convex/react'
import { api } from '@/convex/_generated/api'
import { useConvexAuth } from 'convex/react'
import { effectivePlanId, planRank, PLAN_SPECS, RANK_PREMIUM, type PlanRank } from '@/convex/plans'

interface SubscriptionContextType {
  /** The raw subscription row (Stripe ids, period dates, cancelAtPeriodEnd). */
  subscription: any | null
  isLoading: boolean
  /**
   * The caller's tier as a comparable rank. UI uses it to reflect entitlement;
   * it is never the enforcement point, which lives server-side.
   */
  rank: PlanRank
  isFree: boolean
  isPremium: boolean
  isLifetime: boolean
  hasActiveSubscription: boolean
  isTrialing: boolean
  /**
   * The plan the person is on right now (convex/plans.ts effectivePlanId): "free",
   * "premium", "premium-quarterly", "lifetime", or an old plan id. null while signed out.
   */
  planId: string | null
}

const SubscriptionContext = createContext<SubscriptionContextType | null>(null)

export function SubscriptionProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useConvexAuth()
  const subscription = useQuery(api.subscriptions.getUserSubscription, isAuthenticated ? {} : "skip")
  const ensureConvexUserId = useMutation(api.auth.ensureConvexUserId)
  
  const effective = effectivePlanId(subscription)
  const status = (subscription?.status || '').toLowerCase()
  
  // Ensure convex_user_id is set for the user (runs once on mount)
  useEffect(() => {
    if (isAuthenticated) {
      ensureConvexUserId().catch(console.error)
    }
  }, [ensureConvexUserId, isAuthenticated])
  
  const value: SubscriptionContextType = {
    subscription,
    isLoading: subscription === undefined,
    rank: planRank(subscription),
    isFree: effective === 'free',
    isPremium: PLAN_SPECS[effective].rank === RANK_PREMIUM,
    isLifetime: effective === 'lifetime',
    hasActiveSubscription: status === 'active' || status === 'trialing',
    isTrialing: status === 'trialing',
    planId: subscription ? effective : null,
  }

  return (
    <SubscriptionContext.Provider value={value}>
      {children}
    </SubscriptionContext.Provider>
  )
}

export const useSubscription = () => {
  const ctx = useContext(SubscriptionContext)
  if (!ctx) {
    throw new Error('useSubscription must be used within SubscriptionProvider')
  }
  return ctx
}

