import { Fragment, useContext, useLayoutEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, type To } from 'react-router-dom'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { useT } from '@/i18n/context'

export type WorkbenchAncestor = { label: string } & ({ to: To; state?: unknown } | { onSelect: () => void; disabled?: boolean } | { currentContext: true })

export function WorkbenchPanel({ children, foldedLabel }: { children: ReactNode; foldedLabel?: string }) {
  const workbench = useContext(WorkbenchContext)
  const panel = workbench?.panel
  const setHasPanel = workbench?.setHasPanel
  const setPanelLabel = workbench?.setPanelLabel
  useLayoutEffect(() => {
    if (!foldedLabel || !setPanelLabel) return
    setPanelLabel(foldedLabel)
    return () => setPanelLabel(undefined)
  }, [foldedLabel, setPanelLabel])
  // Only the current level supplies a menu. Its controls stay mounted while folded.
  useLayoutEffect(() => {
    if (!panel || !setHasPanel) return
    panel.parentElement?.scrollTo(0, 0)
    setHasPanel(true)
    return () => setHasPanel(false)
  }, [panel, setHasPanel])
  return workbench ? panel && createPortal(children, panel) : children
}

export function WorkbenchStatus({ children }: { children: ReactNode }) {
  const target = useContext(WorkbenchContext)?.status
  return target ? createPortal(children, target) : null
}

/** Route-specific controls after the shared language and theme selectors. */
export function WorkbenchStatusEnd({ children }: { children: ReactNode }) {
  const target = useContext(WorkbenchContext)?.statusEnd
  return target ? createPortal(children, target) : null
}

type TrailProps = { ancestors?: WorkbenchAncestor[]; current: string; onWorkspaceSelect?: () => void; rootLabel?: string }

export function WorkbenchTrail({ ancestors = [], current, onWorkspaceSelect, rootLabel }: TrailProps) {
  const t = useT()
  const workspace: WorkbenchAncestor = { label: rootLabel ?? t('nav.workspace'), ...(onWorkspaceSelect ? { onSelect: onWorkspaceSelect } : { to: '/' }) }
  return <nav aria-label={t('nav.location')} className="workbench-trail" data-requirement-trail={ancestors.some(a => 'currentContext' in a) || undefined}>
    <ol>
      {[workspace, ...ancestors].map((item, index) => <Fragment key={index}>
        <li className="workbench-crumb">{'to' in item
          ? <Link to={item.to} state={'state' in item ? item.state : undefined} title={item.label}>{item.label}</Link>
          : 'onSelect' in item ? <button type="button" title={item.label} disabled={item.disabled} onClick={item.onSelect}>{item.label}</button>
          : <span title={item.label}>{item.label}</span>}</li>
        <li aria-hidden className="workbench-trail-separator">/</li>
      </Fragment>)}
      <li aria-current="page" className="workbench-crumb workbench-trail-current" title={current}><span>{current}</span></li>
    </ol>
  </nav>
}

/** Route-owned names, using the existing page data and navigation handlers. */
export function WorkbenchLocation({ status, ...props }: TrailProps & { status?: string }) {
  const workbench = useContext(WorkbenchContext)
  return workbench?.trail ? createPortal(<>
    <WorkbenchTrail {...props} />
    {status && <span role="status" className="workbench-trail-status">{status}</span>}
  </>, workbench.trail) : null
}
