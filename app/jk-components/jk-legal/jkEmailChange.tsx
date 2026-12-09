'use client'

/**
 * Settings, Account: the email on the account. It is shown, never typed over. "Change"
 * sends an 8-digit code to the new address and the email changes only once that code is
 * entered; "Verify email" does the same for the address already on the account
 * (convex/emailChange.ts). The words are in lib/legal/copy.ts (EMAIL_CHANGE_COPY).
 */
import { useEffect, useState } from "react"
import { useAction, useMutation, useQuery } from "convex/react"
import { Check } from "lucide-react"
import { api } from "@/convex/_generated/api"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { EMAIL_CHANGE_COPY as C } from "@/lib/legal/copy"
import { toast } from "@/lib/toast"
import { cn } from "@/lib/utils"
import { JkFieldLabel, JkFormError, jkFieldCls } from "../jkField"

export type JkEmailMode = "change" | "verify"

const REQUEST_ERRORS: Record<string, string> = {
  same: C.errSame, invalid: C.errInvalid, taken: C.errTaken, cooldown: C.errCooldown,
  hourly: C.errHourly, send: C.errSend, verified: C.errAlreadyVerified, signedOut: C.errSend,
}

/** Seconds until `at` (ms), counting down once a second. */
function useSecondsUntil(at: number | null): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!at || at <= Date.now()) return
    setNow(Date.now())
    const id = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(id)
  }, [at])
  return at ? Math.max(0, Math.ceil((at - now) / 1000)) : 0
}

export function JkEmailDialog({ mode, onClose }: { mode: JkEmailMode; onClose: () => void }) {
  const status = useQuery(api.emailChange.status, {})
  const request = useAction(api.emailChange.request)
  const confirm = useAction(api.emailChange.confirm)
  const cancel = useMutation(api.emailChange.cancel)
  const [email, setEmail] = useState("")
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState<"send" | "confirm" | null>(null)
  const [error, setError] = useState("")
  const pending = status?.pending ?? null
  const wait = useSecondsUntil(pending?.resendAt ?? null)
  const verifying = mode === "verify"

  const send = async (to?: string) => {
    if (busy) return
    setBusy("send"); setError("")
    try {
      const result = await request(to === undefined ? {} : { email: to })
      if (result.status === "sent") setCode("")
      else setError(REQUEST_ERRORS[result.status] ?? C.errSend)
    } catch { setError(C.errSend) }
    setBusy(null)
  }

  const submitCode = async () => {
    if (busy || code.replace(/\D/g, "").length < 8) return
    setBusy("confirm"); setError("")
    try {
      const result = await confirm({ code })
      if (result.status === "changed") {
        toast.success(C.doneTitle, { description: C.doneBody.replace("{email}", result.email), duration: 5000 })
        // Receipts follow the new address. Best effort: the change itself is already done.
        void fetch("/api/account/billing-email", { method: "POST" }).catch(() => {})
        onClose(); return
      }
      if (result.status === "verified") {
        toast.success(C.verifyDoneTitle, { description: C.verifyDoneBody, duration: 4000 })
        onClose(); return
      }
      setCode("")
      setError(
        result.status === "wrong" ? C.errWrongCode.replace("{left}", String(result.left))
          : result.status === "locked" ? C.errTooManyTries
          : result.status === "taken" ? C.errTaken
          : C.errExpired,
      )
    } catch { setError(C.errExpired) }
    setBusy(null)
  }

  const startOver = async () => { setError(""); setCode(""); try { await cancel({}) } catch { /* nothing waiting */ } }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose() }}>
      <DialogContent className="flex max-h-[90dvh] max-w-[min(460px,calc(100%-2rem))] flex-col gap-0 rounded-3xl border-border bg-card p-0">
        <DialogHeader className="px-6 pb-4 pt-6 text-left sm:px-7">
          <DialogTitle className="pr-6 text-[22px] font-medium leading-[27px] tracking-[-0.3px]">{verifying ? C.verifyTitle : C.dialogTitle}</DialogTitle>
          <DialogDescription className="mt-1.5 break-words text-[14.5px] leading-[22px] text-muted-foreground">
            {pending ? C.codeSentTo.replace("{email}", pending.email)
              : verifying ? C.verifyIntro.replace("{email}", status?.email ?? "") : C.dialogIntro}
          </DialogDescription>
        </DialogHeader>
        <div className="chat-scroll min-h-0 flex-1 overflow-y-auto border-t border-border px-6 py-5 sm:px-7">
          {status === undefined ? <div className="h-[72px]" aria-hidden /> : pending ? (
            <form onSubmit={(e) => { e.preventDefault(); void submitCode() }}>
              <JkFieldLabel htmlFor="jk-email-code">{C.codeLabel}</JkFieldLabel>
              <input id="jk-email-code" value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d\s]/g, "").slice(0, 10))} disabled={busy !== null}
                autoFocus inputMode="numeric" autoComplete="one-time-code" spellCheck={false}
                className={cn(jkFieldCls, "h-12 font-mono text-[18px] tracking-[0.3em] max-lg:text-[18px]")} />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 text-[13px]">
                <button type="button" disabled={wait > 0 || busy !== null} onClick={() => send(verifying && pending.email === status?.email ? undefined : pending.email)}
                  className="font-medium text-foreground underline underline-offset-4 hover:text-primary disabled:text-subtle-foreground disabled:no-underline">
                  {busy === "send" ? C.sending : wait > 0 ? C.resendWait.replace("{seconds}", String(wait)) : C.resend}
                </button>
                {!verifying && (
                  <button type="button" disabled={busy !== null} onClick={startOver} className="text-muted-foreground underline underline-offset-4 hover:text-foreground">{C.differentEmail}</button>
                )}
              </div>
            </form>
          ) : verifying ? null : (
            <form onSubmit={(e) => { e.preventDefault(); void send(email) }}>
              <JkFieldLabel htmlFor="jk-email-new">{C.newEmailLabel}</JkFieldLabel>
              <input id="jk-email-new" type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy !== null}
                autoFocus autoComplete="email" autoCapitalize="none" spellCheck={false}
                className={cn(jkFieldCls, "h-11 max-lg:text-[16px]")} />
            </form>
          )}
          {error && <div className={cn(pending || !verifying ? "mt-4" : "")}><JkFormError>{error}</JkFormError></div>}
        </div>
        <div className="flex justify-end border-t border-border px-6 py-4 sm:px-7">
          {pending ? (
            <Button type="button" className="h-10 px-6 max-sm:h-12 max-sm:w-full max-sm:text-[16px]" disabled={busy !== null || code.replace(/\D/g, "").length < 8} onClick={submitCode}>
              {busy === "confirm" ? C.confirming : C.confirmButton}
            </Button>
          ) : (
            <Button type="button" className="h-10 px-6 max-sm:h-12 max-sm:w-full max-sm:text-[16px]" disabled={busy !== null || status === undefined || (!verifying && !email.trim())}
              onClick={() => send(verifying ? undefined : email)}>
              {busy === "send" ? C.sending : C.sendButton}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** The email as Settings shows it: the address, whether it is verified, and the two actions. */
export function JkEmailField({ fallback }: { fallback: string }) {
  const status = useQuery(api.emailChange.status, {})
  const [open, setOpen] = useState<JkEmailMode | null>(null)
  const email = status?.email ?? fallback
  return (
    <>
      <div className="relative">
        <input id="jk-set-email" type="email" value={email} readOnly aria-describedby="jk-set-email-note"
          className={cn(jkFieldCls, "h-[45px] rounded-[12px] bg-card pr-[92px] text-muted-foreground focus-visible:border-input focus-visible:shadow-none max-lg:h-11 max-lg:text-[16px]")} />
        <button type="button" onClick={() => setOpen("change")}
          className="absolute right-1.5 top-1/2 h-8 -translate-y-1/2 rounded-full border border-input bg-card px-3.5 text-[12.5px] font-medium text-foreground transition-colors hover:bg-accent">
          {C.changeButton}
        </button>
      </div>
      <p id="jk-set-email-note" className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-[17px] text-subtle-foreground max-lg:text-[13px]">
        {status === undefined ? <span>{C.emailNote}</span> : status?.verified ? (
          <>
            <span className="inline-flex items-center gap-1 font-medium text-ok"><Check className="size-3.5" strokeWidth={2.4} />{C.verifiedBadge}</span>
            <span>{C.emailNote}</span>
          </>
        ) : (
          <>
            <span>{C.unverifiedNote}</span>
            <button type="button" onClick={() => setOpen("verify")} className="font-medium text-foreground underline underline-offset-4 hover:text-primary">{C.verifyButton}</button>
          </>
        )}
      </p>
      {open && <JkEmailDialog mode={open} onClose={() => setOpen(null)} />}
    </>
  )
}
