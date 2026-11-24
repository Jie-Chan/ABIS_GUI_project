<script setup>
import en from 'element-plus/es/locale/lang/en'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import { locale } from './locales'
</script>

<template>
  <el-config-provider :locale="locale === 'en-US' ? en : zhCn">
    <router-view />
  </el-config-provider>
</template>
