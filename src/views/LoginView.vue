<script setup>
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { HOME_ROUTE } from '@/constants/nav'
import BrandMark from '@/components/BrandMark.vue'
import LanguageSwitch from '@/components/LanguageSwitch.vue'
import LoginBackdrop from '@/components/LoginBackdrop.vue'
import UiIcon from '@/components/UiIcon.vue'
import { locale, t } from '@/locales'
import { focusFirstInvalidField } from '@/utils/form'

const title = computed(() => t('common.pageTitle.consoleName'))

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const formRef = ref(null)
const form = ref({ username: '', password: '' })
const rules = {
  username: [{ required: true, whitespace: true, message: () => t('common.validation.usernameRequired') }],
  password: [{ required: true, message: () => t('common.validation.passwordRequired') }],
}
const usernameInvalid = computed(() => formRef.value?.getField('username')?.validateState === 'error')
const passwordInvalid = computed(() => formRef.value?.getField('password')?.validateState === 'error')
const passwordVisible = ref(false)
const passwordToggleLabel = computed(() => t(passwordVisible.value ? 'common.passwordVisibility.hide' : 'common.passwordVisibility.show'))
const loading = ref(false)
const submitFailure = shallowRef(null)
const feedback = computed(() => submitFailure.value ? submitFailure.value.message || t('errors.forms.login') : '')
let credentialsRevision = 0
watch(locale, () => formRef.value?.clearValidate())

function clearError(field) {
  credentialsRevision++
  formRef.value?.clearValidate(field)
  submitFailure.value = null
}

async function handleSubmit() {
  if (loading.value) return
  const submittedRevision = credentialsRevision
  submitFailure.value = null
  loading.value = true
  try {
    if (!await formRef.value?.validate().catch(() => false)) {
      await focusFirstInvalidField(formRef.value)
      return
    }
    if (submittedRevision !== credentialsRevision) return
    await auth.login(form.value.username, form.value.password)
  } catch (e) {
    // 登录失败事件须记入审计 —— 由 ABIS 侧落库（需求 2.1）
    if (submittedRevision === credentialsRevision) submitFailure.value = e
    return
  } finally {
    loading.value = false
  }

  // 跳转必须留在 try 之外：导航失败和登录失败是两回事。
  // 把它放进 try 里，任何导航异常都会被上面的 catch 报成「登录失败」——
  // 而用户其实**已经登录成功**了，提示与事实相反。
  const raw = route.query.redirect
  // `?redirect=a&redirect=b` 会被解析成**数组**。数组不是合法路由位置：
  // vue-router 会把它解析回当前位置（仍是 /login），且**不抛错**（只返回 NavigationFailure），
  // 于是用户在「登录成功」之后继续停在登录页，且没有任何提示。
  // 只取第一项，且必须确认是字符串。
  const redirect = Array.isArray(raw) ? raw[0] : raw
  router.push(typeof redirect === 'string' && redirect ? redirect : { name: HOME_ROUTE })
}
</script>

<template>
  <main class="login-page">
    <LoginBackdrop />
    <LanguageSwitch class="login-language" />
    <section class="login-content" aria-labelledby="login-heading">
      <h1 id="login-heading" class="brand" :aria-label="title"><BrandMark /><strong>ABIS</strong><span>{{ title.replace(/^ABIS\s*/, '') }}</span></h1>

      <el-form ref="formRef" :model="form" :rules="rules" label-position="top" hide-required-asterisk novalidate @submit.prevent="handleSubmit">
        <el-form-item :label="t('common.login.username')" prop="username" for="login-username">
          <el-input
            id="login-username"
            v-model="form.username"
            name="username"
            autocomplete="username"
            :validate-event="false"
            aria-required="true"
            :aria-invalid="usernameInvalid || undefined"
            :aria-describedby="usernameInvalid ? 'login-username-error' : feedback ? 'login-feedback' : undefined"
            @input="clearError('username')"
          />
          <template #error="{ error }">
            <span id="login-username-error" class="el-form-item__error" role="alert">{{ error }}</span>
          </template>
        </el-form-item>
        <el-form-item :label="t('common.login.password')" prop="password" for="login-password">
          <el-input
            id="login-password"
            v-model="form.password"
            name="password"
            :type="passwordVisible ? 'text' : 'password'"
            autocomplete="current-password"
            :validate-event="false"
            aria-required="true"
            :aria-invalid="passwordInvalid || undefined"
            :aria-describedby="passwordInvalid ? 'login-password-error' : feedback ? 'login-feedback' : undefined"
            @input="clearError('password')"
          >
            <template #suffix>
              <button
                class="password-toggle"
                type="button"
                :aria-label="passwordToggleLabel"
                :title="passwordToggleLabel"
                aria-controls="login-password"
                @mousedown.prevent
                @click="passwordVisible = !passwordVisible"
              >
                <UiIcon :name="passwordVisible ? 'eye-off' : 'eye'" :size="18" />
              </button>
            </template>
          </el-input>
          <template #error="{ error }">
            <span id="login-password-error" class="el-form-item__error" role="alert">{{ error }}</span>
          </template>
        </el-form-item>
        <p id="login-feedback" class="login-feedback" role="alert" aria-live="polite">{{ feedback }}</p>
        <el-button class="login-button" type="primary" native-type="submit" :loading="loading">{{ t('common.login.submit') }}</el-button>
      </el-form>

    </section>
  </main>
</template>

<style scoped>
@font-face { font-family: 'ABIS Login Wordmark'; src: url('/fonts/login/abis-wordmark-black.woff2') format('woff2'); font-style: normal; font-weight: 900; font-display: swap; unicode-range: U+0041-0042, U+0049, U+0053; }
.login-page { --login-inline-padding: 24px; position: relative; isolation: isolate; min-height: 100vh; min-height: 100dvh; display: grid; grid-template-columns: minmax(0, 1fr); place-items: center; padding: 48px var(--login-inline-padding); background: #f1f5fb; }
.login-language { position: absolute; inset-block-start: 24px; inset-inline-end: 24px; z-index: 1; }
.login-content { position: relative; width: 400px; max-width: 100%; }
.brand { display: flex; align-items: center; justify-content: center; gap: 0; width: 87%; margin: 0 auto 44px; color: #102746; line-height: 1; white-space: nowrap; }
.brand :deep(.brand-mark) { width: 36px; height: 36px; gap: 3px; }
.brand strong { margin: 0 13px 0 18px; font-family: 'ABIS Login Wordmark', 'Noto Sans CJK SC', sans-serif; font-size: 45px; font-weight: 900; letter-spacing: 1.25px; }
.brand > span:last-child { font-size: 34px; font-weight: 600; }
.brand:is(:lang(en), :lang(fr)) {
  position: relative;
  inset-inline-start: 50%;
  width: max-content;
  max-width: calc(100vw - 2 * var(--login-inline-padding));
  margin-inline: 0;
  transform: translateX(-50%);
  flex-wrap: wrap;
  row-gap: 6px;
}
.brand:is(:lang(en), :lang(fr)) > span:last-child { font-family: system-ui, sans-serif; font-size: clamp(18px, 4.5vw, 26px); line-height: 1.2; text-align: center; }
.login-content :deep(.el-form-item) { margin-bottom: 24px; }
.login-content :deep(.el-form-item:last-of-type) { margin-bottom: 0; }
.login-content :deep(.el-form-item__label) { height: auto; margin-bottom: 8px; padding: 0; color: #29394f; font-size: 16px; line-height: 20px; }
.login-content :deep(.el-input__wrapper) { min-height: 48px; padding: 0 13px; background: #ffffffec; box-shadow: 0 0 0 1px #c9d5e8 inset, 0 1px 2px #10274603; }
.login-content :deep(.el-input__wrapper:hover) { box-shadow: 0 0 0 1px #9ab9f1 inset; }
.login-content :deep(.el-input__wrapper.is-focus) { box-shadow: 0 0 0 1px #3268e8 inset, 0 0 0 3px #3268e812; }
.login-content :deep(.el-form-item.is-error .el-input__wrapper) { box-shadow: 0 0 0 1px var(--el-color-danger) inset; }
.password-toggle {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  color: var(--el-text-color-secondary);
  background: transparent;
}
.password-toggle:hover, .password-toggle:focus-visible {
  color: var(--el-color-primary-dark-2);
  background: var(--el-color-primary-light-9);
}
.password-toggle .ui-icon { pointer-events: none; }
.login-feedback { min-height: 22px; margin: 0 0 8px; color: var(--el-color-danger); font-size: 13px; line-height: 22px; overflow-wrap: anywhere; }
.login-button { width: 100%; height: 48px; font-size: 17px; font-weight: 600; --el-color-primary: #2463f8; --el-button-hover-bg-color: #4077ff; --el-button-hover-border-color: #4077ff; background: radial-gradient(ellipse at 50% 0, #ffffff08, #ffffff00 72%), linear-gradient(105deg, #2161f7 0%, #2364f9 52%, #2462f7 100%); box-shadow: inset 0 1px 0 #ffffff1f, 0 4px 12px #2463ff0d; }
.login-button:hover { background: radial-gradient(ellipse at 50% 0, #ffffff14, #ffffff00 72%), linear-gradient(105deg, #3671ff, #4079ff 52%, #3772ff); }
.login-button:active { background: linear-gradient(105deg, #1e57eb, #245ff0 52%, #2059ec); }
@media (max-width: 600px) {
  .brand { width: max-content; max-width: 100%; justify-content: center; gap: 0; margin-bottom: 36px; }
  .brand strong { margin-inline: 11px; font-size: clamp(30px, 9.75vw, 38px); letter-spacing: .75px; }
  .brand :deep(.brand-mark) { width: clamp(28px, 8.2vw, 32px); height: clamp(28px, 8.2vw, 32px); gap: 3px; }
  .brand > span:last-child { font-size: clamp(21px, 6.15vw, 24px); }
}
</style>
