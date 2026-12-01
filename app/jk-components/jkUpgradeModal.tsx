'use client'

/**
 * D15 / M17 Upgrade, pricing v2. Opened wherever a feature is locked (search, CLI keys,
 * templates, insights, AI document and job limits). The headline names the feature; the left
 * side says what Premium adds over the current plan; the right side is billing: Quarterly
 * ($13/month, billed $39 every 3 months, picked by default) or Monthly ($19.99 with a 3-day
 * free trial), and "Or pay once for Lifetime, $99" when Lifetime would unlock the feature too.
 */
import { useEffect, useMemo, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { trackUpgradeClicked } from '@/lib/analytics/client'
import { useAuth } from '@/providers/jkAuthProvider'
import { useSubscription } from '@/providers/jkSubscriptionProvider'
import { LIFETIME_PRICE, PREMIUM_MONTHLY, PREMIUM_QUARTERLY } from './jkPlanData'
import { trialEligibleFor, useJkCheckout } from './jkPricing'
import JkArt from './jkArt'
import { cn } from '@/lib/utils'
import { trialEndLabel, upgradeOffer } from '@/lib/upgradeOffer'

interface JkUpgradeModalProps {
  isOpen: boolean
  onClose: () => void
  /** The locked feature, e.g. "jk CLI", "Search functionality", "Mar resume template". */
  feature: string
  currentLimit?: string
  /** The plan to describe as current. Defaults to the signed-in person's plan. */
  currentPlan?: string
}

const mono = "font-mono text-[10.5px] font-medium uppercase tracking-[2px]"

function JkBillingOption({ selected, onSelect, label, sub, price, save }: {
  selected: boolean; onSelect: () => void; label: string; sub: string; price: string; save?: string
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "relative flex min-h-[116px] w-full flex-col items-start rounded-[18px] border px-4 pb-3.5 pt-[17px] text-left transition-colors",
        selected ? "border-[1.5px] border-premium bg-accent" : "border-input bg-card hover:bg-accent/60",
      )}
    >
      {save && (
        <span className="absolute -top-[11px] left-4 flex h-[22px] items-center rounded-full bg-premium px-3 font-mono text-[9.5px] font-bold uppercase tracking-[0.8px] text-premium-foreground">Save {save}</span>
      )}
      <span aria-hidden className={cn("absolute right-[13px] top-[19px] flex size-[18px] items-center justify-center rounded-full border-[1.6px]",
        selected ? "border-premium" : "border-border-strong")}>
        {selected && <span className="size-[9px] rounded-full bg-premium" />}
      </span>
      <span className={cn("block pr-7 text-[17px] font-medium leading-5", selected ? "text-foreground" : "text-muted-foreground")}>{label}</span>
      <span className="mt-1 block text-[12.5px] leading-4 text-muted-foreground">{sub}</span>
      <span className="mt-auto flex items-baseline gap-3 pt-3">
        <span className={cn("text-[30px] font-medium leading-9 tracking-[-0.6px]", selected ? "text-foreground" : "text-muted-foreground")}>{price}</span>
        <span className="font-mono text-[11px] text-subtle-foreground">/mo</span>
      </span>
    </button>
  )
}

export default function JkUpgradeModal({ isOpen, onClose, feature, currentPlan }: JkUpgradeModalProps) {
  const { user } = useAuth()
  const { planId, subscription } = useSubscription()
  // The 3-day trial is for a first subscription only (the checkout route enforces it).
  const trial = trialEligibleFor(subscription)
  const { start, loading } = useJkCheckout('pricing_modal')
  const [quarterly, setQuarterly] = useState(true)

  const offer = useMemo(() => upgradeOffer(feature || '', currentPlan ?? planId), [feature, currentPlan, planId])
  const trialEnd = trialEndLabel(PREMIUM_MONTHLY.trialDays)

  useEffect(() => { if (isOpen) setQuarterly(true) }, [isOpen])
  useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, onClose])

  const go = (checkout: 'premium-monthly' | 'premium-quarterly' | 'lifetime') => {
    if (!user) { window.location.href = '/auth?mode=signup'; return }
    trackUpgradeClicked({ surface: 'upgrade_modal', authenticated: true, plan_id: checkout === 'lifetime' ? 'lifetime' : checkout === 'premium-quarterly' ? 'premium-quarterly' : 'premium' })
    void start(checkout)
  }
  const busy = loading !== null
  const pick = quarterly ? 'premium-quarterly' : 'premium-monthly'

  const enter = (i: number) => ({ "--i": i } as React.CSSProperties)

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-50 bg-background/75 backdrop-blur-[2px]"
          />
          <div className="fixed inset-0 z-50 flex items-center justify-center sm:p-6" onClick={onClose}>
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="jk-upgrade-title"
              initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              data-enter
              className="jk-stagger relative grid h-full w-full overflow-y-auto bg-card sm:h-auto sm:max-h-[calc(100dvh-48px)] sm:max-w-[1040px] sm:rounded-[32px] sm:border sm:border-input md:grid-cols-2"
            >
              <button type="button" onClick={onClose} aria-label="Close"
                className="absolute right-5 top-5 z-10 flex size-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground max-sm:size-[34px] max-sm:bg-background/80 sm:right-6 sm:top-6">
                <X className="size-5" strokeWidth={1.8} />
              </button>

              {/* Left: the ship, the feature, what the plan adds */}
              <div className="flex flex-col pb-8 md:border-r md:border-border md:px-10 md:pb-12 md:pt-3">
                {/* Square box: a spot painting is always square (aspect-square), so a wider box let it spill onto the text below. */}
                <div className="relative h-[250px] w-full sm:mx-auto sm:size-[262px]">
                  <JkArt name="ship4" variant="spot" live className="max-sm:hidden" />
                  <div className="absolute inset-0 sm:hidden"><JkArt name="ship4" variant="section" fade="bottom" live /></div>
                </div>
                <div className="px-5 md:px-0">
                  <p className={cn(mono, "jk-enter flex items-center gap-3 text-muted-foreground")} style={enter(1)}>
                    <span aria-hidden className="h-[14px] w-[3px] rounded-full bg-premium" />{offer.target ? "Upgrade required" : "Plan limit"}
                  </p>
                  <h2 id="jk-upgrade-title" className="jk-enter mt-3 max-w-[300px] text-[34px] font-medium leading-[40px] tracking-[-0.8px] text-foreground md:max-w-[340px] md:text-[36px] md:leading-[42px]" style={enter(2)}>
                    {offer.headline}
                  </h2>
                  {offer.target ? (
                    <>
                      <p className="jk-enter mt-2 text-[14.5px] text-muted-foreground" style={enter(3)}>
                        You are on {offer.currentName}. Premium adds:
                      </p>
                      <ul className="jk-enter mt-4 flex flex-col gap-3" style={enter(4)}>
                        {offer.adds.map((a) => (
                          <li key={a} className="flex items-start gap-3 text-[14.5px] leading-5 text-foreground">
                            <Check className="mt-0.5 size-4 shrink-0 text-premium" strokeWidth={2} />{a}
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <p className="jk-enter mt-3 text-[14.5px] leading-[22px] text-muted-foreground" style={enter(3)}>
                      Premium is the top plan. Your monthly AI documents reset at the start of each month.
                    </p>
                  )}
                </div>
              </div>

              {/* Right: billing */}
              {offer.target ? (
                <div className="flex flex-col px-5 pb-8 md:justify-center md:px-10 md:pb-10 md:pt-12">
                  <div role="radiogroup" aria-label="Billing" className="jk-enter mt-2 grid grid-cols-2 gap-3 md:mt-0" style={enter(3)}>
                    <JkBillingOption selected={quarterly} onSelect={() => setQuarterly(true)} label="Quarterly" save={PREMIUM_QUARTERLY.save}
                      sub={`${PREMIUM_QUARTERLY.price} every 3 months`} price={PREMIUM_QUARTERLY.perMonth} />
                    <JkBillingOption selected={!quarterly} onSelect={() => setQuarterly(false)} label="Monthly"
                      sub={trial ? `${PREMIUM_MONTHLY.trialDays}-day free trial` : "Billed monthly"} price={PREMIUM_MONTHLY.price} />
                  </div>

                  <Button disabled={busy} onClick={() => go(pick)}
                    className="jk-enter mt-[18px] h-[54px] w-full bg-premium text-[17px] font-semibold text-premium-foreground hover:bg-premium/90 md:mt-[30px]" style={enter(4)}>
                    {loading === pick ? "Opening checkout…" : quarterly ? "Continue with Quarterly" : trial ? `Start ${PREMIUM_MONTHLY.trialDays}-day free trial` : "Continue with Monthly"}
                  </Button>
                  <p className="jk-enter mt-[14px] text-center text-[13px] leading-5 text-muted-foreground md:mt-4" style={enter(5)}>
                    {quarterly
                      ? `${PREMIUM_QUARTERLY.price} today, then every 3 months. Cancel anytime.`
                      : trial
                        ? `$0 today, then ${PREMIUM_MONTHLY.price} a month from ${trialEnd}. Cancel anytime.`
                        : `${PREMIUM_MONTHLY.price} today, then every month. Cancel anytime.`}
                  </p>
                  {offer.lifetime && (
                    <button type="button" disabled={busy} onClick={() => go('lifetime')}
                      className="jk-enter mx-auto mt-0.5 text-[13px] font-semibold leading-5 text-premium hover:underline disabled:opacity-60" style={enter(6)}>
                      {loading === 'lifetime' ? "Opening checkout…" : `Or pay once for Lifetime, ${LIFETIME_PRICE}`}
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex flex-col justify-center gap-4 px-5 pb-10 md:px-11">
                  <Button className="h-12" onClick={onClose}>Got it</Button>
                </div>
              )}
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  )
}
