import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { elementPlusDateRangeTimeFix } from './server/elementPlusDateRange.js'
import { wsqSampleBoundsFix } from './server/wsqSampleBounds.js'

export default defineConfig(async ({ command, mode }) => {
  const plugins = [vue(), elementPlusDateRangeTimeFix(), wsqSampleBoundsFix()]
  const useMock = mode !== 'integration' && loadEnv(mode, process.cwd(), 'VITE_USE_MOCK').VITE_USE_MOCK !== 'false'
  let abisTarget
  if (command === 'serve' && mode === 'integration') {
    const { ABIS_PROXY_TARGET } = loadEnv(mode, process.cwd(), 'ABIS_PROXY_TARGET')
    const target = URL.canParse(ABIS_PROXY_TARGET) ? new URL(ABIS_PROXY_TARGET) : null
    if (!target || !['http:', 'https:'].includes(target.protocol) || target.hostname === 'xxx'
      || target.username || target.password || target.pathname !== '/' || target.search || target.hash) {
      throw new Error('请在 .env.integration.local 配置有效的 ABIS_PROXY_TARGET=http://后端IP:端口')
    }
    abisTarget = target.origin
  }
  if (command === 'serve' && (abisTarget || (mode === 'demo' && useMock))) {
    const { beszelHostResourcesPlugin, loadBeszelConfig } = await import('./server/beszelHostResources.js')
    const config = loadBeszelConfig(new URL('./config/beszel.json', import.meta.url))
    const env = loadEnv(mode, process.cwd(), config.envNames)
    plugins.push(beszelHostResourcesPlugin(config, env, { abisTarget }))
  }
  return {
    plugins,
    optimizeDeps: { rolldownOptions: { plugins: [elementPlusDateRangeTimeFix(), wsqSampleBoundsFix()] } },
    worker: { plugins: () => [wsqSampleBoundsFix()] },
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        '@api-adapter': fileURLToPath(new URL(useMock ? './src/api/adapters/mock.js' : './src/api/adapters/http.js', import.meta.url)),
      },
    },
    server: {
      port: 5173,
      proxy: abisTarget && { '/abis-admin': { target: abisTarget, changeOrigin: true } },
      fs: {
        deny: ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**', '**/config/beszel.json*'],
      },
    },
  }
})
