<script setup>
import { ref } from 'vue'

defineProps({ popperClass: { type: String, default: '' } })

const dropdown = ref(null)
const openedWithPointer = ref(false)

function handleTriggerClick(event) {
  openedWithPointer.value = event.detail > 0
  // Keep Escape on the trigger until Element Plus moves focus into the menu.
  event.target.closest('button')?.focus({ preventScroll: true })
}

function handleTriggerKeydown(event) {
  if (event.target.getAttribute('aria-expanded') !== 'true') {
    openedWithPointer.value = false
    return
  }
  if (event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  dropdown.value?.handleClose()
}
</script>

<template>
  <el-dropdown
    ref="dropdown"
    trigger="click"
    :popper-class="['console-dropdown-popper', popperClass, { 'is-pointer-open': openedWithPointer }]"
    @click.capture="handleTriggerClick"
    @keydown.capture="handleTriggerKeydown"
  >
    <slot />
    <template #dropdown><slot name="dropdown" /></template>
  </el-dropdown>
</template>

<style>
.console-dropdown-popper:is(.el-zoom-in-top-enter-active, .el-zoom-in-top-leave-active) {
  opacity: 1;
  transform: none;
  transition: none;
}

@media (prefers-reduced-motion: no-preference) {
  .console-dropdown-popper[data-popper-placement$="-start"] { --console-dropdown-origin-x: left; }
  .console-dropdown-popper[data-popper-placement$="-end"] { --console-dropdown-origin-x: right; }
  .console-dropdown-popper[data-popper-placement^="top"] { --console-dropdown-origin-y: bottom; }
  .console-dropdown-popper.is-pointer-open.el-zoom-in-top-enter-active {
    --console-dropdown-ease: cubic-bezier(0.23, 1, 0.32, 1);
    transform-origin: var(--console-dropdown-origin-x, center) var(--console-dropdown-origin-y, top);
    transition: opacity 180ms var(--console-dropdown-ease), transform 180ms var(--console-dropdown-ease);
  }
  .console-dropdown-popper.is-pointer-open.el-zoom-in-top-enter-from {
    opacity: 0;
    transform: scale(0.97);
  }
}
</style>
