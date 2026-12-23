import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArchiveRestore, Check, ChevronRight, FileJson2, RefreshCw, RotateCcw, Search, Undo2, X } from 'lucide-react'
import { backup } from './backup'
import { type Changes, download, rowChanges } from './copies'
import { planGraph } from './graph'
import type { Host, Snapshot, Destination } from './host'
import { Rows } from './Rows'
import { Review } from './Review'

type Note = {text:string; error?:boolean}
const issue = (e: unknown) => e instanceof Error ? e.message : String(e)
const empty = {past: [] as Changes[], edits: {} as Changes, key: ''}

export function Editor({host}: {host: Host}) {
  const [source, setSource] = useState<Snapshot>()
  const [{edits,past}, setHistory] = useState(empty)
  const [filter, setFilter] = useState('')
  const [edited, setEdited] = useState(false)
  const [review, setReview] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, note] = useState<Note>()
  const {plan, problem} = useMemo(() => {
    try {
      const plan = source && planGraph(source.graph, edits)
      for (const row of plan?.rows ?? []) {
        if (row.name === row.type) row.name = window.LiteGraph.registered_node_types[row.type]?.title || row.name
      }
      return {plan, problem:''}
    }
    catch(e) { return {plan:undefined, problem:issue(e)} }
  }, [source,edits])
  const errors = plan ? Object.keys(plan.errors).length : 0
  const changed = plan ? rowChanges(plan.rows, edits).length : 0
  const refresh = useCallback(() => {
    try {
      const snap = host.read()
      setSource(snap)
      setName(snap.name.slice(0, 86) + ' - IDs')
      setHistory(empty)
      setEdited(false)
      setFilter('')
      setReview(false)
      note(undefined)
    } catch(e) { note({text:issue(e),error:true}) }
  }, [host])
  useEffect(refresh,[refresh])
  useEffect(() => host.subscribe(() => {
    if (!changed && !review) refresh()
    else note({text:'Canvas changed. Your pending edits are still here. Refresh before exporting.', error:true})
  }), [host, changed, review, refresh])
  function change(key:string, value:string) {
    note(undefined)
    setHistory(h => ({
      edits:{...h.edits, [key]: value}, key,
      past:h.key === key ? h.past : [...h.past.slice(-49), h.edits]
    }))
  }
  function preview() {
    if (!source) return
    try {
      host.check(source.stamp)
      note(undefined)
      setReview(true)
    } catch(e) { note({text:issue(e),error:true}) }
  }
  async function save(to:Destination) {
    if (!source || busy) return
    setBusy(true)
    note(undefined)
    try { note({text:await host.create(source.stamp, edits, to, name)}) }
    catch(e) { note({text:issue(e),error:true}) }
    finally { setBusy(false) }
  }
  async function recover() {
    try {
      const previous = await backup()
      if (!previous) { note({text:'No backups yet. Saving a copy creates the first one.'}); return }
      download(previous.name, previous.graph)
      note({text:'Downloaded ' + previous.name})
    } catch(e) { note({text:issue(e),error:true}) }
  }
  const undo = () => {
    note(undefined)
    if (past.length) setHistory({edits:past[past.length-1], past:past.slice(0,-1), key:''})
  }
  return <>
    <div className="headline">
      <FileJson2 size={18} className="accent"/>
      <strong className="cut" title={source?.name}>{source?.name || 'Workflow'}</strong>
      {plan && <span className="count">{plan.rows.length} nodes</span>}
      <div className="spacer"/>
      <button className="icon" disabled={busy} aria-label="Download last original" title="Download last original from this browser" onClick={recover}><ArchiveRestore size={16}/></button>
      {!review && <button className="icon" title="Refresh nodes from canvas" aria-label="Refresh nodes"
        onClick={()=>{
          if (!changed || window.confirm('Refresh the node list and discard the pending ID edits?')) refresh()
        }}><RefreshCw size={15}/></button>}
    </div>
    {notice && <div className={notice.error ? 'notice error':'notice'} role={notice.error ? 'alert':'status'}>
      {notice.error ? <AlertTriangle size={15}/> : <Check size={15}/>}
      <span>{notice.text}</span><button className="icon" aria-label="Dismiss message" onClick={()=>note(undefined)}><X size={14}/></button>
    </div>}
    {!plan ? <div className="empty">{problem || 'Waiting for workflow'}</div> : review ?
      <Review {...{plan,name,setName,busy,save}} back={()=>{setReview(false);note(undefined)}}/> :
      <>
        <div className="tools">
          <label className="search">
            <Search size={15}/>
            <input type="search" aria-label="Find a node" value={filter} placeholder="Find a node or ID" onChange={e=>setFilter(e.target.value)}/>
          </label>
          <button className="ghost" aria-pressed={edited} onClick={()=>setEdited(!edited)}>Edited <span className="mono">{changed}</span></button>
          <button className="icon" disabled={!past.length} title="Undo last field change" aria-label="Undo last field change" onClick={undo}><Undo2 size={16}/></button>
          <button className="icon" disabled={!changed} title="Reset all ID edits" aria-label="Reset all ID edits"
            onClick={()=>{setHistory({edits:{},past:[...past,edits],key:''});setEdited(false);note(undefined)}}><RotateCcw size={15}/></button>
        </div>
        <Rows {...{plan, edits, change, filter, edited}} locate={host.locate}/>
        <footer>
          <div aria-live="polite" className={'summary' + (errors ? ' error':'')}>
            {errors ? <><AlertTriangle size={15}/>{errors} {errors===1?'field needs':'fields need'} attention</> :
             changed ? <><Check size={15} className="accent"/>{changed} edited · {plan.wires.length} connections</> :
             <>Enter an ID to start</>}
          </div>
          <button className="primary" onClick={preview} disabled={!!errors || !changed}>Review changes <ChevronRight size={16}/></button>
        </footer>
      </>}
  </>
}
