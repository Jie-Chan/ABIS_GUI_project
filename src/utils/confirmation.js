import { ElMessageBox } from 'element-plus'
import { cloneVNode, h } from 'vue'

const cancelButtonClass = 'confirmation-cancel-focus'

/** 只调整确认内容的展示；动态账户名作为文本节点渲染，不解析 HTML。 */
export function buildConfirmationMessage(question, details = []) {
  return h('div', { class: 'confirmation-copy' }, [
    h('p', { class: 'confirmation-question' }, question),
    details.length ? h('div', { class: 'confirmation-details' }, details.map(detail => h('p', detail))) : null,
  ])
}

export function confirmWithCancelFocus(message, title, options) {
  const content = cloneVNode(message, {
    onVnodeMounted({ el }) {
      const dialog = el.closest('.el-message-box')
      dialog?.addEventListener('focus', () => {
        // Wait for Element Plus to finish focusing the dialog container.
        queueMicrotask(() => {
          if (document.activeElement === dialog) dialog.querySelector(`.${cancelButtonClass}`)?.focus({ preventScroll: true })
        })
      }, { once: true })
    },
  })
  return ElMessageBox.confirm(content, title, { ...options, autofocus: false, cancelButtonClass })
}
