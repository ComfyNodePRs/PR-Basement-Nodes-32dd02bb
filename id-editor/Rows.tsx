import { useState } from 'react'
import { Box, ChevronDown, Crosshair, Layers, Network } from 'lucide-react'
import type { Row, planGraph } from './graph'
import type { Changes } from './copies'

type Props = {
  plan: ReturnType<typeof planGraph>
  edits: Changes
  change: (key:string, value:string) => void
  locate: (path:string) => void
  filter: string
  edited: boolean
}

function groupRows({plan, edits, filter, edited}: Props) {
  const term = filter.toLowerCase().trim()
  const groups = new Map<string, Row[]>()
  for (const row of plan.rows) {
    const input = edits[row.key] || ''
    if (edited && (!input || input === row.id) && !plan.errors[row.key]) continue
    if (term && ![row.name,row.type,row.scope,'#'+row.id,input,...row.paths].join(' ').toLowerCase().includes(term)) continue
    const group = row.key.split(':')[0]
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group)!.push(row)
  }
  return groups
}

export function Rows(props: Props) {
  const {plan, edits, change, locate} = props
  const [collapsed, toggle] = useState(new Set<string>())
  const groups = groupRows(props)
  if (!groups.size) return <div className="empty">
    {plan.rows.length ? 'No matching nodes' : 'Add this node to a workflow to list its IDs.'}
  </div>
  return <>
    <div className="columns cap"><span>Node</span><span>Current ID</span><span>New ID</span></div>
    <div className="scroll" aria-label="Workflow nodes">
      {[...groups].map(([group, rows]) => {
        const open = !collapsed.has(group) || !!props.filter || props.edited
        return <div key={group}>
          {(groups.size > 1 || rows[0].scope !== 'Main') &&
          <button type="button" className="group" aria-expanded={open} disabled={!!props.filter || props.edited}
            onClick={() => {
              const next = new Set(collapsed)
              if (open) next.add(group)
              else next.delete(group)
              toggle(next)
            }}>
            <ChevronDown size={14} className={!open ? 'closed' : ''}/>
            {rows[0].scope === 'Main' ? 'Main workflow' : rows[0].scope}
            <span className="count">{rows.length}</span>
          </button>}
          {open && rows.map(row => {
            const error = plan.errors[row.key]
            const val = edits[row.key] || ''
            const changed = !!val && val !== row.id
            const id = row.paths[0] || row.id
            const Icon = row.container ? Layers : row.paths[0]?.includes(':') ? Network : Box
            return <div key={row.key} className={'record' + (error ? ' bad' : changed ? ' edit' : '')}>
              <div className="columns line">
                <button type="button" className="node" disabled={!row.paths.length}
                  title={row.name + ' · ' + row.type + '\n' + (id.includes(':') ? 'Center on parent subgraph' : 'Center on node')}
                  onClick={() => locate(id)}>
                  <Icon size={15} className="kind"/><Crosshair className="locate" size={15}/>
                  <span className="cut">{row.name}</span>
                </button>
                <span className="old mono" title={row.paths.join(', ') || row.id}>{id}
                  {row.paths.length > 1 && <small> +{row.paths.length-1}</small>}</span>
                <input type="text" inputMode="numeric" autoComplete="off" spellCheck={false}
                  className="number mono" aria-invalid={!!error}
                  aria-label={'New ID for ' + row.name + ' #' + id}
                  placeholder={row.id} maxLength={16} value={val}
                  onFocus={e => {
                    e.target.select()
                    e.target.closest('.record')?.scrollIntoView({block:'nearest'})
                  }}
                  onChange={e => change(row.key,e.target.value.trim())}
                  onKeyDown={e => {
                    if (e.key === 'Escape') { change(row.key,''); e.currentTarget.blur() }
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      const fields = [...e.currentTarget.closest('.scroll')!.querySelectorAll<HTMLInputElement>('.number')]
                      const next = fields[fields.indexOf(e.currentTarget) + (e.shiftKey ? -1 : 1)]
                      if (next) next.focus()
                      else e.currentTarget.blur()
                    }
                  }}/>
              </div>
              {error && <p className="row-error">{error}</p>}
            </div>
          })}
        </div>
      })}
    </div>
  </>
}
