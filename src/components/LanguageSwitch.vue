<script setup>
import { computed } from 'vue'
import ConsoleDropdown from '@/components/ConsoleDropdown.vue'
import UiIcon from '@/components/UiIcon.vue'
import { locale, setLocale, t } from '@/locales'

const languageNames = { 'zh-CN': '简体中文', 'fr-FR': 'Français', 'en-US': 'English' }
const options = Object.keys(languageNames)
const currentName = computed(() => languageNames[locale.value])

function selectLanguage(code) {
  setLocale(code, { remember: true })
}
</script>

<template>
  <ConsoleDropdown class="language-switch" placement="bottom-end" :show-arrow="false"
    popper-class="language-menu" @command="selectLanguage">
    <button class="language-trigger" type="button" :aria-label="`${t('common.language')} · ${currentName}`">
      <UiIcon name="globe" :size="16" />
      <span :lang="locale">{{ currentName }}</span>
      <UiIcon class="language-chevron" name="arrow" :size="12" />
    </button>
    <template #dropdown>
      <el-dropdown-menu>
        <el-dropdown-item v-for="code in options" :key="code" :command="code"
          :lang="code" :aria-current="locale === code ? 'true' : undefined">
          <span>{{ languageNames[code] }}</span>
          <UiIcon v-if="locale === code" name="check" :size="14" />
        </el-dropdown-item>
      </el-dropdown-menu>
    </template>
  </ConsoleDropdown>
</template>

<style scoped>
.language-switch { flex: none; }
.language-trigger {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 36px;
  padding: 0 10px;
  border: 1px solid var(--language-trigger-border, var(--el-border-color));
  border-radius: 6px;
  background: var(--language-trigger-background, #fff);
  color: var(--language-trigger-color, var(--el-text-color-primary));
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
}
.language-trigger:is(:hover, [aria-expanded="true"]) {
  background: var(--language-trigger-hover, var(--el-color-primary-light-9));
}
.language-chevron { transform: rotate(90deg); }
:global(.language-menu .el-dropdown-menu) { min-width: 138px; padding: 4px; }
:global(.language-menu .el-dropdown-menu__item) {
  justify-content: space-between;
  gap: 12px;
  min-height: 36px;
  padding: 0 10px;
  border-radius: 5px;
  font-size: 13px;
}
:global(.language-menu .el-dropdown-menu__item[aria-current="true"]) {
  color: var(--el-color-primary-dark-2);
  font-weight: 600;
}
</style>
