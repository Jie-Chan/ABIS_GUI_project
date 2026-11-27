import { nextTick } from 'vue'

export async function focusFirstInvalidField(form) {
  await nextTick()
  for (const field of form?.fields ?? []) {
    if (field.validateState !== 'error') continue
    const input = field.$el?.querySelector('input:not([type="hidden"]):enabled, textarea:enabled, select:enabled')
    input?.focus()
    if (input && document.activeElement === input) return
  }
}
