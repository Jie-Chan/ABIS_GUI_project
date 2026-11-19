import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { beszelHostResourcesPlugin, loadBeszelConfig } from './server/beszelHostResources.js'

export default defineConfig(({ command, mode }) => {
  const plugins = [vue()]
  let proxy
  if (command === 'serve' && mode === 'demo') {
    const config = loadBeszelConfig(new URL('./config/beszel.json', import.meta.url))
    plugins.push(beszelHostResourcesPlugin(config, loadEnv(mode, process.cwd(), config.envNames)))
  }
  if (command === 'serve' && mode === 'integration') {
    const { ABIS_PROXY_TARGET } = loadEnv(mode, process.cwd(), 'ABIS_PROXY_TARGET')
    const target = URL.canParse(ABIS_PROXY_TARGET) ? new URL(ABIS_PROXY_TARGET) : null
    if (!target || !['http:', 'https:'].includes(target.protocol) || target.hostname === 'xxx'
      || target.username || target.password || target.pathname !== '/' || target.search || target.hash) {
      throw new Error('请在 .env.integration.local 配置有效的 ABIS_PROXY_TARGET=http://后端IP:端口')
    }
    proxy = { '/abis-admin': { target: target.origin, changeOrigin: true } }
  }
  return {
    plugins,
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: {
      port: 5173,
      proxy,
      fs: {
        deny: ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**', '**/config/beszel.json'],
      },
    },
  }
})
