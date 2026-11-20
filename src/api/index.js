/**
 * 数据访问层入口 —— 页面只从这里取数据，不直接调用 HTTP。
 */
import adapter from '@api-adapter'
import { useMock } from './config'

if (import.meta.env.DEV) {
  console.info(`[api] 当前适配器：${useMock ? 'mock' : 'http'}`)
}

export default adapter
