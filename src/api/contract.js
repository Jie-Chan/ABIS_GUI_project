/**
 * 管理 API 契约 —— 前端侧唯一真源
 *
 * 本文件用 JSDoc 描述每个接口的入参与返回。两个适配器
 * （adapters/mock.js 与 adapters/http.js）都必须实现这里的签名。
 *
 * 正式 HTTP 适配器按《20261116-ABIS GUI后端接口需求》对接同步 ABIS。
 *
 * 需求出处：附录 A.1（8 条管理 API）、1.1、1.2、1.3、1.4、2.2
 */

/**
 * @typedef {Object} Account
 * @property {number} id
 * @property {string} username
 * @property {string} displayName
 * @property {'admin'|'operator'} role
 * @property {boolean} enabled
 * @property {string} createdAt
 * @property {string} lastLoginAt
 * @property {string} [updatedAt]
 * @property {string} [phone]
 * @property {string} [email]
 * @property {string} [remark]
 */

/**
 * @typedef {Object} Applicant
 * @property {string} userId 申请人业务 ID，按字符串保存
 * @property {number} faceCount 当前人脸记录数
 * @property {number} fingerCount 当前指纹记录数
 * @property {string} enrolledAt 首次人脸注册成功时间，整人重采保留历史值
 * @property {string|null} updatedAt 首次采集之后最近一次成功注册或删除；仅首次采集时为 null
 * @property {EnrollmentChange[]} [changes] 详情随附的入库变更
 * @property {EnrollmentRecord[]} [records] 列表记录用于显示缩略图，详情记录用于显示当前入库原图和质量分
 */

/**
 * @typedef {Object} EnrollmentChange
 * @property {string} userId
 * @property {string} requestId 可用于定位本次操作的请求日志
 * @property {'face'|'finger'} feature
 * @property {string} operation 后端返回操作键，Mock 样例使用中文
 * @property {string} effectiveAt
 * @property {string} [changeId] Mock 样例的变更标识
 * @property {string[]} [requestIds] Mock 样例的关联请求
 */

/**
 * @typedef {Object} EnrollmentRecord
 * @property {string} userId 完整业务对象 ID
 * @property {string} [recordId] Mock 内部组织图像记录用的编号，不展示或作为正式接口、数据库的新增字段要求；正式取图复用 userId、模态、指位及已有存储引用
 * @property {'face'|'finger'} feature
 * @property {number|null} [qualityScore] 图像记录质量分，0 为有效值，缺失不推断
 * @property {string|null} [fingerPosition] 已知指位枚举，缺失为 null
 * @property {string|null} enrolledAt ABIS 确认注册成功的时间
 * @property {string|null} updatedAt 最近成功改变此记录的时间
 * @property {string|null} imageUrl 每条记录的浏览器图像地址；缺失或加载失败保留记录
 * @property {string|null} requestId 可明确关联的入库请求，预置记录可为空
 */

/**
 * @typedef {Object} ApplicantQueryParams
 * @property {number} [page=1]
 * @property {number} [pageSize=20]
 * @property {string} [userId] 去除首尾空白后精确匹配
 * @property {'enrolledAt'|'updatedAt'} [sortBy] 全量过滤后排序，再分页
 * @property {'ascending'|'descending'} [sortOrder]
 * @property {string} [startTime] 首次入库时间下界，YYYY-MM-DD HH:mm:ss，包含边界
 * @property {string} [endTime] 首次入库时间上界，包含边界
 */

/**
 * @typedef {{'zh-CN': string, 'en-US'?: string}} LocalizedName
 */

/**
 * @typedef {Object} HostDirectoryEntry
 * @property {string} hostId 配置中的稳定主机 ID
 * @property {LocalizedName} displayName
 * @property {string} [ip]
 * @property {'application'|'algorithm'|'storage'} [group]
 * @property {boolean} mapped 是否已配置采集映射
 */

/**
 * @typedef {Object} MonitorItem
 * @property {string} serviceId
 * @property {Array<{hostId: string, displayName: LocalizedName, ip?: string, status: 'normal'|'running'|'abnormal'|'unknown'}>} instances 按主机名录顺序排列。已配置容器缺少映射、记录或无法确认状态时为 unknown
 */

/**
 * @typedef {Object} ContainerHistoryPoint
 * @property {string} collectedAt 带时区的 ISO 8601 采集时间
 * @property {number|null} cpuPercent
 * @property {number|null} memoryUsedMiB
 * @property {number|null} netRxBps
 * @property {number|null} netTxBps
 */

/**
 * @typedef {Object} MonitorTrend
 * @property {string} serviceId
 * @property {'1h'|'12h'|'24h'|'1w'|'30d'} range 请求的容器趋势档位
 * @property {string} windowEnd 近一小时历史窗口终点
 * @property {Array<{hostId: string, points: ContainerHistoryPoint[], failed?: boolean}>} history 各实例保留自己的采集时刻及查询失败标记
 * @property {boolean} [failed] 部分或全部实例的历史读取失败
 */

/**
 * @typedef {Object} MonitorHost
 * @property {string} id 服务与资源共用的固定主机或 VM 标识
 * @property {string} name
 * @property {string} [ip]
 */

/**
 * @typedef {Object} HostResourceSample
 * @property {string} collectedAt 带时区的 ISO 8601 采集时间
 * @property {number|null} cpuPercent
 * @property {number|null} cpuUserPercent 用户态 CPU 百分比
 * @property {number|null} cpuSystemPercent 内核态 CPU 百分比
 * @property {number|null} cpuIowaitPercent I/O 等待百分比
 * @property {number|null} memoryPercent
 * @property {number|null} memoryUsedGiB
 * @property {number|null} memoryTotalGiB
 * @property {number|null} memoryCacheGiB 内存缓冲与缓存
 * @property {number|null} swapUsedGiB
 * @property {number|null} swapTotalGiB
 * @property {number|null} diskPercent Agent 主文件系统使用率
 * @property {number|null} diskUsedGiB Agent 主文件系统已用容量
 * @property {number|null} diskTotalGiB
 * @property {number|null} diskReadBps
 * @property {number|null} diskWriteBps
 * @property {number|null} diskReadLatencyMs 平均读取等待时间，单位 ms
 * @property {number|null} diskWriteLatencyMs 平均写入等待时间，单位 ms
 * @property {number|null} netRxBps
 * @property {number|null} netTxBps
 */

/**
 * @typedef {'default'|'original'|'deleted'|'face'|'complete'|'failed'|'document-original'|'document-deleted'|'document-face'|'document-complete'} RecaptureScenario 仅 Mock 演示状态
 */

/**
 * @typedef {Object} LogRecord
 * @property {number|string} id
 * @property {string|null} userId 业务对象 ID，字符串保留前导零；未指定对象的 1:N 识别不回填候选人
 * @property {string} requestId 逻辑请求唯一标识，重投、调用尝试和发布重试归入同一请求
 * @property {'sync'|'async'|null} [mode] 复用现有调用方式；历史未记录时缺失或为 null，界面显示「未记录」。同步一个 ABIS_HANDLING；异步三个顶层阶段，调用阶段内嵌 ABIS_HANDLING
 * @property {string} scenario Mock 场景说明
 * @property {number} collectionRound 明确采集轮次；1 为首次人脸/指纹采集，2 及以上为后续重采或变更
 * @property {string} receivedAt 接收时间，带时区 ISO 格式
 * @property {string|null} responseSentAt 同步服务端完成响应发送时间
 * @property {string|null} publishedAt 异步最终响应通过路由且可靠发布确认的时间
 * @property {number|null} [confirmedDurationMs] 服务端按请求闭环口径确认的毫秒耗时；仅已完成请求使用，优先于完成时间差，0 为有效值
 * @property {'published'|'pending'|'none'|'sync'} publication 独立于业务执行结果
 * @property {string} currentStage 当前阶段或需要关注的阶段
 * @property {boolean} collectionDelayed 日志采集延迟，不改变已有证据的判定
 * @property {LogStage[]} stages 摘要可以为空，详情按链路逻辑顺序排列
 * @property {unknown} [requestBody] 同步详情直接返回的请求正文
 * @property {unknown} [responseBody] 同步详情直接返回的响应正文
 * @property {string[]} [lokiLogs] 同步详情返回的原始应用日志
 * @property {string} calledAt
 * @property {string} caller
 * @property {string|null} sourceIp 已确认的原始请求发起方 IP；不回退到 MQ、适配服务或重试节点
 * @property {boolean} [historical] Mock 历史、重采或补充验收样例的来源标记，参与默认查询
 * @property {string} api
 * @property {string[]} [relatedRequestIds] 注册请求明确关联的查重请求，不能按相邻时间推测
 * @property {EnrollmentRecord[]} [enrollmentRecords] Mock 本次成功注册的完整有效模态记录
 * @property {string} apiLabel
 * @property {'face'|'finger'} feature
 * @property {'success'|'failure'|'running'|'waiting'|'unknown'} result 执行状态
 * @property {number|null} costMs 前端摘要派生的已完成请求总耗时；非最终响应或时间无效时为 null，不代替 confirmedDurationMs
 */

/**
 * @typedef {Object} LogStage
 * @property {string} key 阶段名
 * @property {string} instanceId 阶段实例唯一标识，同一请求可有多次 ABIS 实际执行
 * @property {string} [attemptId] 对应调用尝试
 * @property {'WAITING'|'RUNNING'|'SUCCESS'|'FAILED'|'UNKNOWN'} status
 * @property {boolean} applicable false 表示确定不会执行，展示不适用
 * @property {string|null} startedAt 带时区 ISO 时间
 * @property {string|null} endedAt 缺少时间不推断耗时
 * @property {boolean} [retryPending] 保留阶段状态枚举，展示文案为待重试
 * @property {LogStage[]} [children] ADAPTER_CALLING 内的 ABIS_HANDLING 实例
 * @property {LogEvent[]} events 保留每次尝试，展示按发生时间排序
 */

/**
 * @typedef {Object} LogEvent
 * @property {string} id 事件唯一标识
 * @property {string} requestId 逻辑请求标识
 * @property {string} kind 接收、业务开始/结束、发送响应及适配服务动作类型
 * @property {string} action 中文动作说明
 * @property {string|null} at 事件发生时间，缺失时不猜测
 * @property {string} [observedAt] 采集时间，不用于排序或耗时
 * @property {'STARTED'|'SUCCESS'|'FAILED'} status 本次动作的结果
 * @property {string|null} errorCode
 * @property {string} description
 * @property {string} [attemptId] 调用尝试标识
 * @property {string} [executionId] 业务处理开始与结束配对标识
 * @property {{userId:string|null,api:string,feature?:'face'|'finger',fingerPosition?:string|null}} [payload] 接收 Event 的入口字段；不同入口分别保留
 * @property {Object|null} [requestBody] 对应调用尝试实际记录的 ABIS 请求正文，缺失时不从入口字段推断
 * @property {Object|null} [responseBody] 此次 ABIS 发送响应 Event 的正文，不回退到其他请求或其他尝试
 */

/**
 * @typedef {Object} AuditRecord
 * @property {number} id
 * @property {string} operatedAt
 * @property {string} operator
 * @property {'admin'|'operator'} role
 * @property {string} [roleLabel] Mock 兼容展示字段，联调接口使用 role
 * @property {string} action
 * @property {string} target
 * @property {string} beforeValue
 * @property {string} afterValue
 * @property {string} result
 * @property {string} sourceIp
 * @property {string} sessionId
 * @property {string} [failureCategory] 登录失败时允许对当前查看者呈现的失败类别；缺失不猜测
 */

/**
 * @typedef {Object} PageParams
 * @property {number} [page=1]
 * @property {number} [pageSize=20]
 */

/**
 * @typedef {Object} LogQueryParams
 * @property {'receivedAt'} [sortBy='receivedAt'] 对全部匹配记录排序后分页；导出沿用同一排序
 * @property {'ascending'|'descending'} [sortOrder='descending'] 默认接收时间从新到旧
 * @property {string} [userId] 申请人 ID，去除首尾空白后精确匹配
 * @property {string} [requestId] 业务请求 ID，去除首尾空白后精确匹配；与其他条件取交集
 * @property {string[]} [requestIds] 明确关联的请求集合；成员按完整 ID 匹配，与 userId、requestId 和其他筛选条件取交集
 * @property {number} [page]
 * @property {number} [pageSize]
 * @property {string} [startTime] 见下方 ⚠ —— 必须是 'YYYY-MM-DD HH:mm:ss'
 * @property {string} [endTime]   同上
 * @property {string} [api]       LOG_APIS 的 key（comparison / verification / identification / enrollment / delete）
 * @property {'face'|'finger'} [feature]
 * @property {'success'|'failure'|'running'|'waiting'|'unknown'} [result]
 * @property {'published'|'pending'|'none'} [publication] 留空时同步和异步均参与；指定时仅匹配对应异步请求
 * @property {number} [minCost] 只筛选已完成且总耗时有效的请求
 * @property {number} [maxCost] 同上
 */

/**
 * @typedef {Object} AuditQueryParams
 * @property {'operatedAt'} [sortBy='operatedAt'] 全部匹配记录按操作时间排序后分页，CSV 复用同一顺序
 * @property {'ascending'|'descending'} [sortOrder='descending'] 默认操作时间从新到旧
 * @property {number} [page]
 * @property {number} [pageSize]
 * @property {string} [startTime] 'YYYY-MM-DD HH:mm:ss'
 * @property {string} [endTime]   'YYYY-MM-DD HH:mm:ss'
 * @property {string} [operator]
 * @property {string} [action]
 * @property {string} [result]    '成功' | '失败'（中文，非 success/failure）
 */

/**
 * @typedef {Object} LogComparisonImage
 * @property {string|null} userId
 * @property {string|null} fingerPosition
 * @property {string|null} imageUrl
 */

/**
 * @typedef {Object} LogComparisonImages
 * @property {'face'|'finger'} feature
 * @property {boolean} complete 已收到完整的查重候选结果
 * @property {Array<{probe: LogComparisonImage, candidates: Array<LogComparisonImage & {rank: number, score: number|null}>}>} groups
 */

/**
 * 契约本身 —— 两个适配器都按此实现。
 *
 * ⚠⚠ startTime / endTime 是 **'YYYY-MM-DD HH:mm:ss' 字符串**。
 *   过滤实现按字符串比较（mock 与后端皆然），传 Date 对象或 'YYYY-MM-DD'
 *   **不会报错，只会静默返回空列表** —— 页面从 el-date-picker 拿到 Date 后，
 *   必须先经 formatDateTime（@/utils/datetime）归一化再传入。
 *
 * @typedef {Object} ApiContract
 * @property {(username: string, password: string) => Promise<{token: string, account: Account}>} login
 * @property {() => Promise<void>} logout
 * @property {() => Promise<{account: Account}|null>} getSession
 * @property {(payload: {oldPassword: string, newPassword: string}) => Promise<void>} changePassword 本人改密；身份来自当前会话，不接受目标账户 ID
 * @property {(params?: PageParams & {keyword?: string}) => Promise<{total: number, items: Account[]}>} listAccounts
 * @property {(params?: ApplicantQueryParams) => Promise<{total: number, items: Applicant[]}>} listApplicants 当前库内按 userId 去重的人员，不能从调用日志推算
 * @property {(userId: string) => Promise<Applicant & {records: EnrollmentRecord[], changes: EnrollmentChange[]}>} getApplicant
 * @property {(query: {userId: string, feature: 'face'|'finger', fingerPosition?: string|null}) => Promise<{userId: string, feature: string, fingerPosition: string|null, status: 'available'|'missing'|'deleted', recordId?: string|null, imageUrl: string|null}>} getUserImage 按当前有效入库记录查询图像；仅明确删除时返回 deleted，临时读取失败抛错。真实 GUI 后端取图接口待对接。
 * @property {(payload: {username: string, displayName: string, role: 'admin'|'operator', phone?: string, email?: string, remark?: string}) => Promise<Account & {initialPassword?: string}>} createAccount
 * @property {(id: number, payload: Partial<Account>) => Promise<Account>} updateAccount
 * @property {(id: number) => Promise<void>} deleteAccount
 * @property {(id: number) => Promise<{temporaryPassword?: string}|void>} resetPassword
 * @property {() => Promise<{face: number, finger: number}>} getThresholds
 * @property {(payload: {face?: number, finger?: number}) => Promise<{face: number, finger: number}>} updateThresholds
 * @property {(options?: {serviceId?: string|null, range?: '1h'|'12h'|'24h'|'1w'|'30d', signal?: AbortSignal}) => Promise<{items: MonitorItem[], fetchedAt: string, trend?: MonitorTrend, statusError?: boolean}>} getHealth 仅在传入服务 ID 时按筛选档位读取该服务的历史，默认 1h，所有已接入主机的容器状态读取失败时返回 statusError
 * @property {(options?: {range?: '1h'|'12h'|'24h'|'1w'|'30d', signal?: AbortSignal}) => Promise<{hosts: HostDirectoryEntry[], items: Array<MonitorHost & {connectionStatus?: 'online'|'offline'|'unknown', connectionError?: boolean, sample: HostResourceSample|null, history: HostResourceSample[], sampleError?: boolean, historyError?: boolean}>, windowEnd?: string|null}>} getHostResources hosts 为完整目录，items 仅含已接入的主机。connectionError 表示无法读取 Beszel 主机连接状态。sample 为最新分钟点，history 为所选范围的升序记录
 * @property {() => Promise<{scenario: RecaptureScenario, userId: string}>} getRecaptureScenario 仅 Mock；HTTP 适配器明确拒绝
 * @property {(scenario: RecaptureScenario) => Promise<{scenario: RecaptureScenario, userId: string}>} setRecaptureScenario 仅 Mock，切换当前会话的共享业务快照，default 恢复完整的默认快照
 * @property {(params?: LogQueryParams) => Promise<{total: number, items: LogRecord[], serverTime: string}>} listLogs serverTime 为本次响应计算使用的带时区 ISO 8601 服务端时间；未结束请求以此校准并用 performance.now() 累计
 * @property {(requestId: string, options?: {signal?: AbortSignal}) => Promise<LogRecord>} getLog 按完整 ID 查询请求详情和原始报文
 * @property {(requestId: string, options?: {signal?: AbortSignal}) => Promise<LogComparisonImages>} [getLogComparisonImages] HTTP 模式按请求 ID 获取待查图像和候选图像，候选按本次响应顺序返回
 * @property {(params?: AuditQueryParams) => Promise<{total: number, items: AuditRecord[], demoDateRange?: {start: string, end: string}}>} listAudits demoDateRange 为全部 Mock 样例的日期覆盖范围，独立于当前筛选
 * @property {(params?: LogQueryParams) => Promise<Blob>} exportLogs 所有未结束请求共用生成导出结果时的同一服务端时点；耗时单位与列表一致
 * @property {(params?: AuditQueryParams) => Promise<Blob>} exportAudits
 */

/**
 * 适配器必须实现的接口清单。
 * 新增接口时先改这里，再改两个适配器。
 */
export const API_METHODS = [
  'login', 'logout', 'getSession', 'changePassword',
  'listAccounts', 'createAccount', 'updateAccount', 'deleteAccount', 'resetPassword',
  'listApplicants', 'getApplicant', 'getUserImage',
  'getThresholds', 'updateThresholds',
  'getHealth', 'getHostResources', 'getRecaptureScenario', 'setRecaptureScenario',
  'listLogs', 'getLog', 'listAudits',
  'exportLogs', 'exportAudits',
]

export default API_METHODS
