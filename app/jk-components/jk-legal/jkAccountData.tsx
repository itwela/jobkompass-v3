'use client'

/**
 * Settings, Your data: download a copy of everything on the account, or delete the account.
 * The download is built in the browser (lib/account/exportClient.ts). Deleting goes through
 * app/api/account/delete, which stops any Stripe subscription before the account is removed.
 * The words are in lib/legal/copy.ts (ACCOUNT_COPY).
 */
import { useEffect, useState } from "react"
import { useConvex, useMutation, useQuery } from "convex/react"
import { api } from "@/convex/_generated/api"
import { JkEmailDialog } from "./jkEmailChange"
import { useAuthActions } from "@convex-dev/auth/react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ACCOUNT_COPY as C, REMINDER_COPY as R } from "@/lib/legal/copy"
import { buildExport, saveBlob } from "@/lib/account/exportClient"
import { isDeleteConfirmed } from "@/convex/accountTables"
import { resetAnalytics } from "@/lib/analytics/client"
import { toast } from "@/lib/toast"
import { cn } from "@/lib/utils"
import { JkFieldLabel, JkFormError, jkFieldCls } from "../jkField"

/** Read once on the next page load to say the account is gone (JkAccountDeletedNotice). */
const DELETED_FLAG = "jk_account_deleted"

function useDataExport() {
  const convex = useConvex()
  const [ratio, setRatio] = useState<number | null>(null)
  const run = async () => {
    if (ratio !== null) return
    setRatio(0)
    try {
      const result = await buildExport(convex, (p) => setRatio(p.ratio))
      saveBlob(result.blob, result.fileName)
      toast.success(C.exportDoneTitle, {
        description: result.missing.length ? C.exportMissing.replace("{count}", String(result.missing.length)) : C.exportDoneBody,
        duration: result.missing.length ? 8000 : 4000,
      })
    } catch {
      toast.error(C.exportErrorTitle, { description: C.exportErrorBody, duration: 5000 })
    } finally { setRatio(null) }
  }
  return { ratio, working: ratio !== null, run }
}

function Row({ title, body, note, children, danger }: { title: string; body: string; note?: React.ReactNode; children: React.ReactNode; danger?: boolean }) {
  return (
    <div className="flex flex-col gap-4 px-[18px] py-[18px] sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <h3 className={cn("text-[15px] font-medium leading-5", danger ? "text-destructive" : "text-foreground")}>{title}</h3>
        <p className="mt-1 max-w-[520px] text-[13.5px] leading-[20px] text-muted-foreground max-lg:text-[14.5px] max-lg:leading-[21px]">{body}</p>
        {note && <p className="mt-1.5 max-w-[520px] text-[12.5px] leading-[18px] text-subtle-foreground max-lg:text-[13.5px] max-lg:leading-[20px]">{note}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function ReminderRow() {
  const mine = useQuery(api.reminders.mine, {})
  const save = useMutation(api.reminders.setMine).withOptimisticUpdate((store, { on }) => store.setQuery(api.reminders.mine, {}, { on }))
  const on = mine?.on ?? true
  return (
    <Row title={R.settingTitle} body={R.settingBody}>
      <button type="button" role="switch" aria-checked={on} aria-label={R.settingTitle} disabled={!mine} className={cn("jk-switch", on && "is-on")}
        onClick={() => { save({ on: !on }).catch(() => toast.error(R.settingError)) }}>
        <span aria-hidden className="jk-switch-knob" />
      </button>
    </Row>
  )
}

export function JkAccountData({ renews, lifetime }: {
  /** On a subscription that would charge again. */
  renews: boolean
  /** Owns Lifetime. */
  lifetime: boolean
}) {
  const exporter = useDataExport()
  const email = useQuery(api.emailChange.status, {})
  const [open, setOpen] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const unverified = email !== undefined && email !== null && !email.verified
  const exportLabel = exporter.working ? C.exportWorking : C.exportButton
  return (
    <>
      <div className="overflow-hidden rounded-[16px] border border-input bg-card">
        <Row title={C.exportTitle} body={C.exportBody}
          note={unverified ? <>{C.exportEmailRecordsNote} <button type="button" onClick={() => setVerifying(true)} className="font-medium text-foreground underline underline-offset-4 hover:text-primary">{C.keptVerifyLink}</button></> : undefined}>
          <Button variant="outline" className="relative h-10 w-full overflow-hidden px-6 text-[13.5px] sm:w-auto max-lg:h-12 max-lg:text-[16px]"
            disabled={exporter.working} aria-busy={exporter.working} onClick={exporter.run}>
            {exporter.working && (
              <span aria-hidden className="absolute inset-y-0 left-0 bg-plan/20 transition-[width] duration-300"
                style={{ width: `${Math.round((exporter.ratio ?? 0) * 100)}%` }} />
            )}
            <span className="relative">{exportLabel}</span>
          </Button>
        </Row>
        <div className="border-t border-border"><ReminderRow /></div>
        <div className="border-t border-border">
          <Row danger title={C.deleteTitle} body={C.deleteBody}>
            <Button variant="destructive" className="h-10 w-full px-6 text-[13.5px] sm:w-auto max-lg:h-12 max-lg:text-[16px]" onClick={() => setOpen(true)}>
              {C.deleteButton}
            </Button>
          </Row>
        </div>
      </div>
      {open && !verifying && (
        <DeleteDialog renews={renews} lifetime={lifetime} exporter={exporter} email={email?.email ?? ""} verified={!!email?.verified}
          onVerify={() => setVerifying(true)} onClose={() => setOpen(false)} />
      )}
      {verifying && <JkEmailDialog mode="verify" onClose={() => setVerifying(false)} />}
    </>
  )
}

function Point({ children, tone = "var(--border-strong)" }: { children: React.ReactNode; tone?: string }) {
  return (
    <li className="flex gap-3 text-[14px] leading-[21px] text-foreground">
      <span aria-hidden className="mt-[8px] h-[5px] w-[5px] shrink-0 rounded-full" style={{ background: tone }} />
      <span className="min-w-0">{children}</span>
    </li>
  )
}

function DeleteDialog({ renews, lifetime, exporter, email, verified, onVerify, onClose }: {
  renews: boolean; lifetime: boolean; exporter: ReturnType<typeof useDataExport>
  email: string; verified: boolean; onVerify: () => void; onClose: () => void
}) {
  const { signOut } = useAuthActions()
  const [typed, setTyped] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const ready = isDeleteConfirmed(typed)

  const remove = async () => {
    if (!ready || busy) return
    setBusy(true)
    setError("")
    try {
      const res = await fetch("/api/account/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: typed }) })
      if (!res.ok) throw new Error()
      try { window.sessionStorage.setItem(DELETED_FLAG, "1") } catch { /* private mode */ }
      resetAnalytics()
      // The session is already gone on the server; this clears what the browser still holds.
      try { await signOut() } catch { /* nothing left to sign out of */ }
      window.location.assign("/")
    } catch {
      setError(C.deleteError)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose() }}>
      <DialogContent className="flex max-h-[90dvh] max-w-[min(520px,calc(100%-2rem))] flex-col gap-0 rounded-3xl border-border bg-card p-0" showCloseButton={!busy}>
        <DialogHeader className="px-6 pb-4 pt-6 text-left sm:px-7">
          <DialogTitle className="pr-6 text-[22px] font-medium leading-[27px] tracking-[-0.3px]">{C.dialogTitle}</DialogTitle>
          <DialogDescription className="mt-1.5 text-[14.5px] leading-[22px] text-muted-foreground">{C.dialogIntro}</DialogDescription>
        </DialogHeader>
        <div className="chat-scroll min-h-0 flex-1 overflow-y-auto border-t border-border px-6 py-5 sm:px-7">
          <ul className="flex flex-col gap-3">
            <Point tone="var(--destructive)">{C.dialogRemoves}</Point>
            {renews && <Point tone="var(--plan)">{C.dialogPremium}</Point>}
            {lifetime && <Point tone="var(--plan)">{C.dialogLifetime}</Point>}
            <Point>
              {verified ? C.keptVerified.replace("{email}", email) : (
                <>{C.keptUnverified}{" "}
                  <button type="button" disabled={busy} onClick={onVerify} className="font-medium underline underline-offset-4 hover:text-primary disabled:opacity-60">{C.keptVerifyLink}</button>
                </>
              )}
            </Point>
            <Point>{C.deleteConfirmEmailLine}</Point>
          </ul>
          <p className="mt-5 text-[13.5px] leading-[20px] text-muted-foreground">
            {C.dialogExportHint}{" "}
            <button type="button" disabled={exporter.working || busy} onClick={exporter.run}
              className="font-medium text-foreground underline underline-offset-4 hover:text-primary disabled:opacity-60">
              {exporter.working ? C.exportWorking : C.dialogExportLink}
            </button>
          </p>
          <form className="mt-6" onSubmit={(e) => { e.preventDefault(); void remove() }}>
            <JkFieldLabel htmlFor="jk-delete-confirm">{C.confirmLabel}</JkFieldLabel>
            <input id="jk-delete-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} disabled={busy}
              autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              className={cn(jkFieldCls, "h-11 max-lg:text-[16px]")} />
          </form>
          {error && <div className="mt-4"><JkFormError>{error}</JkFormError></div>}
        </div>
        <div className="flex flex-col-reverse gap-2.5 border-t border-border px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <Button type="button" variant="outline" className="h-10 px-5 max-sm:h-12 max-sm:text-[16px]" disabled={busy} onClick={onClose}>{C.cancelButton}</Button>
          <Button type="button" variant="destructive" className="h-10 px-5 max-sm:h-12 max-sm:text-[16px]" disabled={!ready || busy} onClick={remove}>
            {busy ? C.deleting : C.confirmButton}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** On the page a person lands on after deleting their account: says so once. */
export function JkAccountDeletedNotice() {
  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(DELETED_FLAG) !== "1") return
      window.sessionStorage.removeItem(DELETED_FLAG)
    } catch { return }
    const id = window.setTimeout(() => toast.success(C.goodbyeTitle, { description: C.goodbyeBody, duration: 9000 }), 600)
    return () => window.clearTimeout(id)
  }, [])
  return null
}
