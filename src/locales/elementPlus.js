import { computed, watch } from 'vue'
import dayjs from 'dayjs'
import 'dayjs/locale/fr.js'
import en from 'element-plus/es/locale/lang/en'
import fr from 'element-plus/es/locale/lang/fr'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import { locale } from './index.js'

const locales = { 'zh-CN': zhCn, 'en-US': en, 'fr-FR': fr }

export const elementLocale = computed(() => locales[locale.value])

watch(locale, code => {
  dayjs.locale(code === 'fr-FR' ? 'fr' : 'en')
}, { immediate: true, flush: 'sync' })
