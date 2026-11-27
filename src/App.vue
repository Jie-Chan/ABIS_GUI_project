<script setup>
import { watchEffect } from 'vue'
import { useRoute } from 'vue-router'
import { t } from './locales'
import { elementLocale } from './locales/elementPlus'

const route = useRoute()
const consoleName = 'ABIS'

watchEffect(() => {
  const page = typeof route.name === 'string'
    ? t(`common.pageTitle.routes.${route.name}`, {}, '')
    : ''
  document.title = page ? t('common.pageTitle.format', { page, consoleName }) : consoleName
})
</script>

<template>
  <el-config-provider :locale="elementLocale">
    <router-view />
  </el-config-provider>
</template>
