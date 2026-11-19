/**
 * 数据访问层入口 —— 页面只从这里取数据，不直接调用 HTTP。
 */
import mockAdapter from './adapters/mock'
import httpAdapter from './adapters/http'
import { useMock } from './config'

const adapter = useMock ? mockAdapter : httpAdapter

if (import.meta.env.DEV) {
  console.info(`[api] 当前适配器：${useMock ? 'mock' : 'http'}`)
}

export default adapter
