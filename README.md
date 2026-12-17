# OfferMaster v0.1

个人求职进度管理 Web 应用。可以手动管理多轮和并行申请，按时间查看面试、测评、截止任务与跟进，接收站内和邮件提醒。界面为简体中文，账号默认时区为北京时间。

## 本机启动

准备 Docker Engine 与 Docker Compose v2 或更新版本。在仓库根目录运行以下命令。首次启动会构建镜像、创建 PostgreSQL 持久卷并自动迁移表结构。

~~~sh
docker compose up -d --build --wait
docker compose ps
~~~

- 打开 [工作台](http://127.0.0.1:3180)，点击「注册账号」，填写邮箱和至少 8 位密码。无预置账号。无需验证邮箱即可使用手动管理和站内提醒。
- 本机预览模式下，邮件只会进入 [Mailpit 收件箱](http://127.0.0.1:8180)。它能收到本部署所有账号的验证码与提醒，仅供个人开发或测试。请勿将它开放到公网。
- 运行 `docker compose logs -f web api worker` 查看服务日志。使用 `docker compose stop` 暂停，使用 `docker compose up -d --wait` 恢复。关闭浏览器不影响后台任务，关闭电脑、停止 Docker 或电脑休眠会推迟提醒。
- 数据保存在 Compose 的 `data` 卷。普通 `docker compose down` 保留该卷。不要使用带 `-v` 的删除命令，除非明确要清除所有数据。更新前请先备份。

~~~sh
umask 077
docker compose exec -T db pg_dump -U offermaster -d offermaster -Fc > "offermaster-$(date +%Y%m%d-%H%M%S).dump"
~~~

备份含隐私数据，保存在安全位置。

## 第一次使用

1. 点击「新增申请」，只填公司或项目名即可保存。计划可以自行命名，如“2027 届秋招”。校招、社招、实习和项目申请分别提供环节建议，也能自由填写。相同计划、类型和主阶段下可复用已填写的环节。
2. 看板每张卡代表一次独立申请。遇到相似申请可查看已有记录，或选择「另投一次」。列表按最近安排排序，表格的「列显示」可以恢复计划、类型等可选列。拖放卡片或用切换菜单更改主阶段，在表格中按 Enter 或移出单元格保存。多选可批量改阶段或设置跟进。搜索栏按当前视图筛选，顶部搜索查全部申请，包含已结束记录。收藏的筛选组合仅在当前账号的本浏览器保存。
3. 详情内点「添加日程」。同一岗位可以同时保留二面、补测和确认出席期限。时间窗口只在要求截止前完成时填写作答时长。若要求 18:00 交卷、作答 90 分钟，系统按 16:30 计算最晚开始。如果 16:00–17:00 还有面试，系统会建议最迟 14:30 开始，可在编辑日程时预留时段。保存后提醒按预留开始时间计算，原截止时间仍保留。仅填日期的事项按当地上午 9 点计算提醒。
4. 点击已有日程改期、取消、完成或导出单场 ICS。改期会替换关联提醒，拖动主阶段不会结束日程。暂停申请保留提醒。结案时默认勾选旧跟进、笔试等建议取消项，入职、签约、体检等建议保留。请核对勾选项和保留数量后再确认。
5. 修改失误可在申请详情通过「进度记录」恢复历史版本。永久删除会连同相关日程、通知和历史一起删除，无法用历史恢复。外部已经发送的邮件和导出的 ICS 不会跟着撤销。
6. 「工作台」顶部可展开 48 小时内到期或已逾期的任务、时间冲突、待补时间和建议跟进。可直接补录日程或选择跟进日期。下方按逾期、进行中、今天、未来 7 天等分组。「日历」可查某一天的安排，识别相撞的面试。网页打开时约每 15 秒刷新一次通知，返回页面会主动刷新。

7. 「求职申请 → 投递概览」可切换全部申请与当前筛选，按岗位或渠道对比。仅使用现有阶段和保留的环节统计，不补推缺失环节。确认录用意向环节或接受、拒绝、入职结果计入 Offer。

### 管理环节与推进申请

- 从「意向 → 推进申请 → 已投递」进入简历筛选。后续可直接选择「收到笔试 / 测评」或面试邀请。时间待定可只建环节，确认时间后再补日程。若已知时间、链接、作答时长或提醒，可一次填写并确认。
- 「更多信息」可保存岗位描述、薪资范围和简历版本。完成已关联的日程时可以追加环节复盘，查看变更预览后选择「完成并更新」。

- 在「申请详情 → 添加环节」中记录面试、补测或材料提交，可单独设置状态、备注和主环节。只有主环节决定看板列。拖到另一列会取消原主环节标记，保留所有环节和日程。要更正名称请在时间线点「修改」，直接在表格换名称会新建一轮。
- 新增或编辑申请、环节时，在「关联日程」里添加多项安排，或选取申请下未分配的日程。展开日程可改时间、状态、时区和提醒，最后只需保存一次。独立添加日程默认关联主环节，也可选择其他环节或「仅关联申请」。
- 修改环节名称时，同名待办会一起改名，自定义标题保持不变。更改环节状态后，可一并完成或取消待办，也可逐项调整。保留的待办继续提醒。
- 点击环节右侧「删除」，确认后默认保留日程和提醒，也可将日程转给其他环节或勾选取消待办。删除主环节不移动看板列。在「进度记录」可撤销整次修改。
- 在工作台、日历或申请详情点击「完成」。只想停止该日程提醒时选「仅完成日程」。需要更新进展时先查看变更摘要，再确认保存。等结果时可选 3、7、14 天后跟进或自定义日期。没有待办也能从详情点击「推进申请」。
- 「下一步」留空时自动推导。手动填写会优先展示，点击详情里的「恢复自动」或清空文本即可恢复。收到 Offer 后可填写答复期限，自动下一步优先提示录用决定。可继续协商待遇或延期，也可接受或拒绝并结束申请。

## 邮件设置与部署边界

1. 先在设置页点「获取验证码」，从 Mailpit 查收，填入验证码后验证。勾选「接收邮件提醒」并保存。可发送测试邮件。
2. 真实投递需要自有 SMTP 服务。按 [.env.example](.env.example) 在未跟踪的 `.env` 中填写 SMTP_HOST、SMTP_PORT、SMTP_USER、SMTP_PASS、SMTP_FROM 和 SMTP_SECURE。465 端口通常使用直接 TLS，587 端口配合账号密码使用 STARTTLS。重新运行 `docker compose up -d --wait`，检查收件和退信。切换出 Mailpit 后要重新验证真实邮箱并开启提醒。外部 SMTP 的实际送达率、退信回调和运营商过滤需要在部署环境验证。
3. 提醒与申请变更在同一个 PostgreSQL 事务中保存。Worker 空闲时每 2 秒轮询，任务租约为 90 秒。错过的多条提前提醒合并，过期后只补站内记录。准时提醒有 5 分钟发送宽限。SMTP 最多尝试 4 次，间隔 15、60、240 秒，过期后停止。渠道接受后网络超时仍可能造成重复投递。
4. 当前默认绑定本机回环地址。如需自托管，请在初始化数据卷前设置独立的长随机 URL 安全数据库密码，已有数据库需要单独轮换数据库账号密码。在 HTTPS 反向代理后开启 COOKIE_SECURE。未提供公开注册管控、找回密码、生产级监控、自动备份和账号注销，当前按本机个人内测环境使用。

## 工程与测试

采用 TypeScript 模块化单体，使用 pnpm workspace 和 TypeScript 项目引用。Web、API、Worker 在 Compose 中各有独立的容器。浏览器通过 Caddy 加载静态文件，同源的 `/api/*` 由 Caddy 转发到 NestJS。API 和 Worker 使用同一份服务端镜像，独立启动。只有 Web 和本机邮件预览映射宿主机端口。

| 目录 | 职责 |
| --- | --- |
| [apps/web](apps/web) | React、Vite、Ant Design、TanStack Query、dnd-kit。看板、表格、日历与浏览器交互 |
| [apps/api](apps/api) | Node.js 24、NestJS。身份与会话、申请操作、工作台、历史和 OpenAPI，使用 Express 适配器 |
| [apps/worker](apps/worker) | 扫描到期提醒、消费 pg-boss 作业、发送前复核、重试和会话清理 |
| [packages/domain](packages/domain) | 阶段模板与操作、时间语义、日程冲突和提醒计算，供多端复用 |
| [packages/contracts](packages/contracts) | 跨端数据类型、Zod 校验、生成的 HTTP 接口类型 |
| [packages/db](packages/db) | Prisma 模型与迁移、PostgreSQL 连接、申请与日程映射、提醒同步 |
| [packages/integrations](packages/integrations) | SMTP 和 pg-boss 适配器 |
| [tests](tests)、[e2e](e2e) | HTTP 与数据库集成测试、浏览器端到端测试 |

### 数据与升级

一次申请是并发控制单位。更新时校验账号和版本，在同一事务内写入申请、环节、日程、历史快照和提醒。过期更新返回 409 并触发客户端刷新。申请、环节和日程的固定字段使用关系表，日期与精确时刻分别存为 DATE 和 TIMESTAMPTZ，保留原时区。自定义字段和完整的历史快照使用 JSONB。

`reminders` 同时承担事务发件箱的职责。pg-boss 只接收提醒 ID，队列数据位于独立的 `pgboss` schema。队列去重与数据库租约共同控制重试。Worker 启动消费者并成功扫描一次后才通过健康检查，连续 30 秒没有成功扫描会返回异常。该检查不代表外部邮箱已收到邮件。

**从旧版首次升级前先备份并停止旧进程。** 在原 Compose 项目和数据卷上执行，确保没有其他客户端正在写入。可提前运行 `docker compose build` 缩短停机时间。

~~~sh
docker compose stop web api worker
umask 077
docker compose exec -T db pg_dump -U offermaster -d offermaster -Fc > "offermaster-before-upgrade-$(date +%Y%m%d-%H%M%S).dump"
# 确认备份成功后再继续
docker compose up -d --build --wait
docker compose logs migrate
docker compose ps -a
~~~

一次性 `migrate` 服务退出码为 0 后 API 和 Worker 才能启动。空库从第一条迁移开始执行。旧库先核对迁移记录和表列，再把原始 SQL 登记为 Prisma 基线。第二条迁移检查每个当前版本都有匹配的历史快照，拆分申请和日程，保留原始 ID、顺序、版本及提醒。第三条迁移从非空环节名称创建主环节，保留旧日程及历史快照。升级后刷新已打开的旧页面，新版写入请求需包含 `steps` 数组。发现不一致时检查迁移日志和备份，避免手动跳过迁移。新结构与旧代码不兼容，回退需将升级前备份还原到独立空库，再用旧镜像连接验证。

### 契约与回归

[本机 OpenAPI](http://127.0.0.1:3180/api/openapi.json) 与仓库中的 [OpenAPI 文档](docs/openapi.json) 同源。服务部署仅需 Docker。要修改接口或运行浏览器测试，宿主机使用 Node.js 24 和 `package.json` 固定的 pnpm 10。首次安装后执行 `pnpm check` 生成 Prisma Client 并编译共享包。修改 Nest 控制器或校验模型后运行 `pnpm openapi`，提交更新的文档和 [客户端类型](packages/contracts/src/openapi.ts)。镜像构建会检查类型与接口是否同步。

~~~sh
pnpm install --frozen-lockfile
pnpm check
pnpm openapi:check
pnpm format:check
~~~

Vitest 集成测试使用随机 PostgreSQL schema 并自动清理。宿主机运行 `pnpm test` 时，未配置 TEST_DATABASE_URL 会跳过数据库测试。以下命令用独立的验收项目运行完整测试，使用默认 Mailpit 和本机 Chrome。浏览器测试会创建测试账号，勿指向日常数据库。

~~~sh
WEB_PORT=13180 MAILPIT_PORT=18180 docker compose -p offermaster-qa up -d --build --wait
WEB_PORT=13180 MAILPIT_PORT=18180 docker compose -p offermaster-qa run --rm --build test
BASE_URL=http://127.0.0.1:13180 MAILPIT_URL=http://127.0.0.1:18180 pnpm e2e
node scripts/check-restart.mjs
WEB_PORT=13180 MAILPIT_PORT=18180 docker compose -p offermaster-qa down
~~~

重启检查只作用于 offermaster-qa。它先停止 Worker，在停止期间写入两条已错过提前量的提醒，再重启整个验收环境，检查会话、申请和合并后的通知。Playwright 的 trace 和截图可能含测试账号信息，默认不纳入 Git。

[旧版迁移样例](scripts/legacy-fixture.mjs) 只用于独立空白测试库。在旧版 Web 容器内通过标准输入运行 `node --input-type=module - seed`，保持旧 Worker 停止。升级并启动新版 Worker 后，在新版 API 容器内对同一脚本运行 `node --input-type=module -`，核对原密码登录、两版快照、自定义字段、日程和已到期的站内通知。

## 后续版本

[产品与架构设计稿](docs/product-and-architecture.md) 包含后续规划。v0.1 没有模型调用、模拟 AI、MCP、附件存储或邮箱采集。智能版优先评估 pi-agent-sdk 生态与真实 deepseek-flash 的兼容性，并在接入附件时评估 RustFS。个人令牌与内置助手产生的修改都应先进入审核流程。
