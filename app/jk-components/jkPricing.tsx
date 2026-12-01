'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/providers/jkAuthProvider'
import { useSubscription } from '@/providers/jkSubscriptionProvider'
import JkPricingView from './jk-pricing/jkPricingView'
import { trackCheckoutStarted, trackCtaClicked, trackPlanUpgrade } from '@/lib/analytics/client'
import { toast } from '@/lib/toast'
import { hasLifetime, hasLiveSubscription, normalizePlanId } from '@/convex/plans'
import type { CheckoutPlan } from '@/lib/billing/catalog'
import type { PlanAction } from './jkPlanData'

export { PLANS } from './jkPlanData'
export type { Plan, PlanAction } from './jkPlanData'

/** What a row of plan buttons needs: label, disabled, which one is loading, and the click. */
export interface JkPlanActions {
  label: (action: PlanAction, fallback: string) => string
  disabled: (action: PlanAction) => boolean
  loading: PlanAction | null
  onSelect: (action: PlanAction) => void
  /** Whether Premium monthly comes with the free trial for this person (first subscription only). */
  trialEligible: boolean
}

/**
 * The 3-day trial is for someone's first subscription only (the checkout route enforces it
 * against Stripe). A row that ever held a subscription means no trial; a Lifetime-only row
 * ("lifetime:" id) never did.
 */
export function trialEligibleFor(subscription: { stripeSubscriptionId?: string | null } | null | undefined): boolean {
  const id = subscription?.stripeSubscriptionId
  return !id || id.startsWith('lifetime:')
}

/**
 * Opens Stripe Checkout for a plan, or Stripe's confirm screen when someone who already
 * subscribes switches between monthly and quarterly. Buying Lifetime with a running
 * subscription goes to checkout too: that subscription stops renewing once Lifetime is
 * paid. Signed-out people go to sign-up first.
 */
export function useJkCheckout(surface: 'pricing' | 'pricing_modal') {
  const router = useRouter()
  const { user, isAuthenticated } = useAuth()
  const [loading, setLoading] = useState<CheckoutPlan | null>(null)

  const start = async (checkout: CheckoutPlan): Promise<boolean> => {
    if (!isAuthenticated || !user) {
      trackPlanUpgrade({ surface, checkout, authenticated: false })
      router.push('/auth?mode=signup')
      return false
    }
    setLoading(checkout)
    trackPlanUpgrade({ surface, checkout, authenticated: true })
    try {
      const res = await fetch('/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Only the plan: the server reads who you are, your email and Stripe customer from your session.
        body: JSON.stringify({ plan: checkout }),
      })
      const data = await res.json()
      if (data.portalUrl) {
        // Already subscribed: Stripe's screen to confirm the switch (or the billing portal).
        window.location.href = data.portalUrl
        return true
      }
      if (res.status === 409 && data.error) {
        // Would double-charge: they already own Lifetime.
        toast.error(data.error, { duration: 6000 })
        setLoading(null)
        return false
      }
      if (!data.checkoutUrl) throw new Error(data.error || 'Checkout did not open. Try again.')
      trackCheckoutStarted({ checkout })
      window.location.href = data.checkoutUrl
      return true
    } catch (e) {
      toast.error('Checkout did not open', { description: e instanceof Error ? e.message : 'Try again in a moment.', duration: 4000 })
      setLoading(null)
      return false
    }
  }

  return { start, loading }
}

/**
 * Labels and states for the plan cards (pricing page and landing), from the person's plan.
 * `signupCta` also records the Free button as a sign-up CTA click (the landing does).
 */
export function useJkPlanActions(surface: 'pricing' | 'pricing_modal', opts: { signupCta?: boolean } = {}): JkPlanActions {
  const router = useRouter()
  const { isAuthenticated } = useAuth()
  const { planId, subscription } = useSubscription()
  const { start, loading } = useJkCheckout(surface)
  const current = normalizePlanId(planId)
  const ownsLifetime = hasLifetime(subscription)
  const trialEligible = trialEligibleFor(subscription)
  // Already paying for Premium: the other Premium price is a switch, not a new purchase.
  const subscribed = hasLiveSubscription(subscription)
  const isSwitch = (action: PlanAction) => subscribed && (action === 'premium-monthly' || action === 'premium-quarterly')

  const isCurrent = (action: PlanAction) =>
    (action === 'premium-monthly' && (current === 'premium' || current === 'pro')) ||
    (action === 'premium-quarterly' && current === 'premium-quarterly') ||
    (action === 'lifetime' && ownsLifetime)

  return {
    loading,
    trialEligible,
    label: (action, fallback) => {
      if (action === 'free') return isAuthenticated ? 'Go to the app' : fallback
      if (loading === action) return isSwitch(action) ? 'Opening billing…' : 'Opening checkout…'
      if (isCurrent(action)) return action === 'lifetime' ? 'You own Lifetime' : action === 'premium-quarterly' ? 'Current' : 'Current plan'
      if (isSwitch(action)) return action === 'premium-quarterly' ? 'Switch' : 'Switch to monthly'
      if (action === 'premium-monthly' && !trialEligible) return 'Start Premium'
      return fallback
    },
    disabled: (action) => action !== 'free' && (loading !== null || isCurrent(action)),
    onSelect: (action) => {
      if (action === 'free') {
        if (!isAuthenticated && opts.signupCta) trackCtaClicked({ cta: 'signup', surface: 'hero' })
        router.push(isAuthenticated ? '/app' : '/auth?mode=signup')
        return
      }
      void start(action)
    },
  }
}

export default function JkPricing() {
  const actions = useJkPlanActions('pricing')
  return <JkPricingView actions={actions} />
}
