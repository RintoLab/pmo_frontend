import { Fragment, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, type To } from 'react-router-dom'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { useT } from '@/i18n/context'

export type WorkbenchAncestor = { label: string } & ({ to: To } | { onSelect: () => void })

export function WorkbenchPanel({ children }: { children: ReactNode }) {
  const workbench = useContext(WorkbenchContext)
  return workbench ? workbench.panel && createPortal(children, workbench.panel) : children
}

/** Route-specific controls after the shared language and theme selectors. */
export function WorkbenchStatusEnd({ children }: { children: ReactNode }) {
  const target = useContext(WorkbenchContext)?.statusEnd
  return target ? createPortal(children, target) : null
}

export function WorkbenchTrail({ ancestors = [], current }: { ancestors?: WorkbenchAncestor[]; current: string }) {
  const t = useT()
  return <nav aria-label={t('nav.location')} className="workbench-trail">
    <ol>
      {[{ label: t('nav.workspace'), to: '/' }, ...ancestors].map((item, index) => <Fragment key={index}>
        <li className="workbench-crumb">{'to' in item
          ? <Link to={item.to} title={item.label}>{item.label}</Link>
          : <button type="button" title={item.label} onClick={item.onSelect}>{item.label}</button>}</li>
        <li aria-hidden className="workbench-trail-separator">/</li>
      </Fragment>)}
      <li aria-current="page" className="workbench-crumb workbench-trail-current" title={current}><span>{current}</span></li>
    </ol>
  </nav>
}

/** Route-owned names, using the existing page data and navigation handlers. */
export function WorkbenchLocation({ ancestors, current }: {
  ancestors: WorkbenchAncestor[]
  current: string
}) {
  const workbench = useContext(WorkbenchContext)
  return workbench?.trail ? createPortal(<WorkbenchTrail ancestors={ancestors} current={current} />, workbench.trail) : null
}
