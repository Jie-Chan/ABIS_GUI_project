export const useMock = import.meta.env.MODE !== 'integration' && import.meta.env.VITE_USE_MOCK !== 'false'
export const TOKEN_KEY = useMock ? 'abis_console_token' : 'abis_console_http_token'
export const SESSION_EXPIRED_EVENT = 'abis-console-session-expired'
