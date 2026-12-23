import { createRoot, type Root } from 'react-dom/client'
import { app } from '../../scripts/app.js'
import { EDITOR } from './copies'
import { editorHost } from './host'
import { Editor } from './Editor'
import styles from './style.css?inline'

const title = 'Basement Node ID Editor'
app.registerExtension({
  name: 'Basement.NodeIDEditor',
  registerCustomNodes() {
    class EditorNode extends window.LGraphNode {
      static title = title
      static category = 'Basement'
      private mount?: Root
      private frame = 0
      private slot: HTMLElement
      constructor(label?: string) {
        super(label || title)
        this.isVirtualNode = true
        this.serialize_widgets = false
        const root = document.createElement('div')
        root.dataset.basementIds = ''
        root.dataset.captureWheel = 'true'
        root.style.cssText = 'width:100%;height:100%;min-height:0;overflow:hidden;pointer-events:auto;contain:strict'
        const shadow = root.attachShadow({mode:'open'})
        const sheet = document.createElement('style')
        sheet.textContent = styles
        this.slot = document.createElement('section')
        this.slot.setAttribute('aria-label', title)
        shadow.append(sheet, this.slot)
        for (const event of ['pointerdown','mousedown','touchstart','wheel','keydown','keyup','dblclick','contextmenu']) {
          root.addEventListener(event, e => e.stopPropagation())
        }
        const widget = this.addDOMWidget('id_editor', 'div', root, {
          serialize:false, hideInPanel:true, hideOnZoom:false, socketless:true,
          getMinHeight: () => 380,
        })
        const size = widget.computeLayoutSize.bind(widget)
        widget.computeLayoutSize = (...args) => ({...size(...args), minWidth: 444})
        this.setSize([564,574])
      }
      onAdded() {
        cancelAnimationFrame(this.frame)
        this.frame = requestAnimationFrame(() => {
          if (!this.graph || this.mount) return
          const host = editorHost(() => !!this.graph && this.graph === app.rootGraph)
          this.mount = createRoot(this.slot)
          this.mount.render(<Editor host={host}/>)
        })
      }
      onRemoved() {
        cancelAnimationFrame(this.frame)
        this.mount?.unmount()
        this.mount = undefined
      }
    }
    window.LiteGraph.registerNodeType(EDITOR, EditorNode)
    EditorNode.category = 'Basement'
  },
  beforeRegisterVueAppNodeDefs(defs: {name: string; display_name: string; description: string}[]) {
    const def = defs.find(d => d.name === EDITOR)
    if (def) {
      def.display_name = title
      def.description = 'Edit IDs on a copy, review connections and export API JSON. No connections needed.'
    }
  }
})
