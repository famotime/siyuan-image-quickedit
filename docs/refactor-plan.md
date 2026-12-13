# 重构计划

## 1. 项目快照

- 生成日期：2026-12-13
- 范围：`siyuan-image-quickedit` 全仓库（`src/`、`tests/`、`tsconfig.json`）
- 目标：拆解高耦合巨型文件（`src/index.ts`、`src/services/image-workflow.ts`），修复静态类型缺陷与潜在运行时异常，消除跨模块重复逻辑与死代码，在不改变既有对外行为的前提下提升可维护性与可测试性。
- 基线状态：
  - `pnpm test`：23 个测试文件、147 个测试用例全部通过。
  - `pnpm exec tsc --noEmit`：存在 **21 个类型错误**（包含 `src/index.ts` L1733 缺失 `getBlockById` 导入的潜在运行时 `ReferenceError`、联合类型收窄失败、未使用私有方法与导入、以及 `tsconfig.json` `lib` 与 `replaceAll` / `siyuan` 类型声明不一致）。
- 文档刷新目标：`docs/project-structure.md`、`README.md`、`AGENTS.md`

## 2. 架构与模块分析

| 模块 | 关键文件 | 当前职责 | 主要痛点 | 测试覆盖情况 |
| --- | --- | --- | --- | --- |
| 入口与插件主类 | `src/index.ts`（2156 行） | 承担生命周期、980+ 行设置面板 DOM 构建、菜单事件装饰与信息水合、并发互斥锁、单图/批量/边框/超块编排、本地编辑器刷新、PowerButtons 集成 | 严重违反单一职责（7 类职责耦合）；L1733 缺失 `getBlockById` 导入；存在 3 个未使用私有方法；重复实现了 `command-settings.ts` 已有的数值/颜色校验；`addBorder` 与 `finalizeGeneratedTarget` 流程重复；PowerButtons `workflow-step` 手动复制互斥锁逻辑 | `tests/plugin-lifecycle.test.ts`（27 用例）、`tests/power-buttons-integration.test.ts`（6 用例），大量通过 `(plugin as any)` 直接调用私有方法 |
| 图像处理与压缩流水线 | `src/services/image-workflow.ts`（1203 行） | DOM/Markdown 图片目标收集、图片读取与元信息探测、WebP/压缩搜索算法、超块拼接与边框渲染 | 单文件混杂 4 类职责；`findBestCandidateForVariant` 存在 2 处几乎完全相同的二分搜索+细化循环；`collectImageTargets` 与 `collectSuperBlockImageTargets` 逻辑重复；含单行透传包装函数 | `tests/image-workflow.test.ts`（9 用例）、`tests/image-targets.test.ts`（3 用例）、`tests/super-block-image-merge.test.ts`（8 用例）、`tests/compression-strategy.test.ts`（3 用例） |
| 内核 API 与查询 | `src/services/kernel.ts`（234 行）、`src/services/kernel-query.ts`（23 行） | SiYuan API 封装、块 CRUD、资产上传/重链接与状态缓存、SQL 查询文档块 | `escapeSqlValue` 与 `escapeSqlLiteral` 在两文件重复；`replaceAll` 触发 `TS2550`；`fetchSyncPost` 4 参调用触发 `TS2554` | `tests/kernel-asset-relink.test.ts`（10 用例）、`tests/superblock-backup.test.ts`（10 用例） |
| 本地编辑器集成 | `src/services/local-editor.ts`（293 行） | 路径解析、临时目录编辑会话管理、系统编辑器进程拉起、预览 URL 缓存清理 | `getFsPromises` / `getNodeOs` / `getNodePath` 动态加载逻辑重复；浏览器端图片 DOM 刷新逻辑（`refreshEditedImages` 等）仍滞留在 `src/index.ts` | `tests/local-editor.test.ts`（7 用例），缺少 `refreshEditedImages` 刷新行为专项测试 |
| 核心纯逻辑与元数据 | `src/core/*.ts` | 命令元数据、设置合并与跳过规则、文本格式化、Markdown 替换、菜单构建、PowerButtons 协议、顺序任务执行器 | `task-runner.ts` 将 `commandId` 死板限定为 `CommandId`（与 `DocumentBatchCommandId` 冲突）；`plugin-setting.ts` 存在未使用的 `CommandMenuSettingKey` 导入 | `command-meta`、`command-settings`、`formatters`、`image-markdown`、`menu-items`、`plugin-setting`、`power-buttons-provider`、`task-runner` 均有对应测试 |
| 辅助服务 | `src/services/compression-strategy.ts`、`document-asset-stats.ts`、`image-info-notification.ts`、`message-display.ts`、`palette-quantization.ts`、`superblock-backup.ts` | 压缩候选评分、文档内嵌资产统计、通知、消息多行样式、调色板量化、超块备份迁移 | 职责清晰、边界明确，无重大架构问题 | 均有对应单元测试覆盖 |
| 模板残留与类型定义 | `src/main.ts`、`src/App.vue`、`src/api.ts`、`src/utils/index.ts`、`src/components/SiyuanTheme/*`、`src/types/*.d.ts` | 上游 `plugin-sample-vite-vue` 模板残留文件及 SiYuan 类型声明 | `vite.config.ts` 仅以 `src/index.ts` 为入口，Vue 模板文件与 `src/api.ts` 未被任何源码或测试引用；`src/types/index.d.ts` 中 `Window.siyuan` 缺少 `config.system.dataDir` 声明 | 无业务引用（`tests/plugin-assets.test.ts` 仅校验图标与预览图大小） |

## 3. 按优先级排序的重构待办

| ID | 优先级 | 模块/场景 | 涉及文件 | 重构目标 | 风险等级 | 重构前测试清单 | 文档影响 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RF-001 | P0 | 静态类型缺陷修复与死代码清理 | `src/index.ts`、`src/core/plugin-setting.ts`、`src/core/task-runner.ts`、`src/services/kernel.ts`、`src/services/kernel-query.ts`、`src/types/index.d.ts`、`tsconfig.json` | 1. 补齐 `src/index.ts` 缺失的 `getBlockById` 导入；2. 删除未使用导入与 3 个孤立私有方法（`createSettingCheckboxOption`、`createSettingNumberInputOption`、`createSettingColorInputOption`）；3. 完善跳过结果类型收窄并泛化 `task-runner.ts` 的 `commandId` 类型；4. 合并 `escapeSqlValue`、修复 `fetchSyncPost`/`getActiveEditor`/`replaceAll`/`IGetDocInfo` 类型错误，使 `pnpm exec tsc --noEmit` 零报错 | 低 | - [x] `insertMarkdownAfterBlock` 失败后回退到 `block.root_id` 插入测试；<br>- [x] 批量跳过（`skipped: true`）与 `add-border` 批量任务类型与运行回归测试 | `docs/project-structure.md`：无新增文件；`README.md`：无 | done |
| RF-002 | P0 | 抽离设置面板 UI 构建器 | `src/index.ts`、新建 `src/ui/settings-panel.ts`、`tests/plugin-lifecycle.test.ts` | 1. 将 `src/index.ts` 中 ~980 行的设置面板 DOM 构建方法抽离至 `src/ui/settings-panel.ts`；2. 复用 `command-settings.ts` 的 `normalizeNonNegativeInteger` 与 `normalizeHexColor`，移除 `index.ts` 重复校验方法；3. 抽出通用复选框批处理与面板绑定辅助函数；4. 同步迁移或保留测试接口，确保所有设置交互测试不降级 | 中 | - [x] `imageMenuCommands` 全选/清空/重置与附加项联动测试；<br>- [x] `documentBatchMenu` 新增/替换/跳过参数面板测试；<br>- [x] 超级块参数、色板输入与压缩策略卡片选择测试 | `docs/project-structure.md`：补充 `src/ui/settings-panel.ts`；`README.md`：无 | done |
| RF-003 | P0 | 拆解 `src/index.ts` 菜单装饰、任务执行与 PowerButtons 编排 | `src/index.ts`、新建 `src/plugin/menu-controller.ts`、新建 `src/plugin/execution-controller.ts`、新建 `src/plugin/power-buttons-controller.ts`、`tests/plugin-lifecycle.test.ts`、`tests/power-buttons-integration.test.ts` | 1. 统一单图/边框/批量处理的 `prepare -> upload -> insert/replace` 公共执行流水线，消除 `addBorderToImageTarget` 与 `processBorderTarget` 重复；2. 统一 `runExclusive` 与 PowerButtons `workflow-step` 的并发互斥控制；3. 独立菜单装饰与信息水合控制器；4. 独立 PowerButtons 上下文解析与命令路由控制器，将 `src/index.ts` 收敛为纯粹插件生命周期入口（< 200 行） | 高 | - [x] 单图与批量 `add-border`、`convert-webp`/`compress-*` 的 insert/replace 端到端流程测试；<br>- [x] 互斥锁拦截与 `workflow-step` 结果摘要测试；<br>- [x] 右键菜单、块图标菜单、文档菜单水合及缓存复用测试 | `docs/project-structure.md`：记录 `src/plugin/` 新控制层结构；`README.md`：无 | done |
| RF-004 | P1 | 按职责拆解 `src/services/image-workflow.ts` | `src/services/image-workflow.ts`、新建 `src/services/image-targets.ts`、新建 `src/services/image-compression.ts`、新建 `src/services/image-merge.ts` | 1. 将目标解析、压缩搜索、拼接加边框拆分为三个内聚服务模块，并在 `image-workflow.ts` 保留门面导出（或视确认范围保持向后兼容）；2. 提取 `collectImageTargetsFromContainer` 消除 `collectImageTargets` 与 `collectSuperBlockImageTargets` 重复；3. 合并 `findBestCandidateForVariant` 的上下界二分搜索+细化分支，移除冗余透传函数 | 中 | - [x] `buildCompressionScaleSteps` 与三大压缩策略搜索回归测试；<br>- [x] DOM 与 SQL Markdown 目标提取及去重测试；<br>- [x] 水平拼接、显式宽度缩放、裁剪一致高度与加边框测试 | `docs/project-structure.md`：补充拆分后的 `src/services/image-*.ts` 说明；`README.md`：无 | done |
| RF-005 | P1 | 收拢 `local-editor.ts` 与浏览器图片刷新逻辑 | `src/services/local-editor.ts`、新建或整合刷新助手、`src/index.ts`、`tests/local-editor.test.ts` | 1. 将 `getFsPromises` / `getNodeOs` / `getNodePath` 合并为通用 `getNodeBuiltin`；2. 将 `refreshEditedImages`、`getStableImageSrc`、`replaceLocalEditorPreviewUrl`、`disposeLocalEditorPreviewUrls` 从 `src/index.ts` 迁入独立预览刷新管理器；3. 统一本地编辑器 URL 规范化工具 | 低 | - [x] `local-editor` 路径解析、临时目录会话提交与清理测试；<br>- [x] 编辑器退出后图片 DOM 预览刷新与 `ObjectURL` 释放测试 | `docs/project-structure.md`：补充预览刷新职责归属；`README.md`：无 | done |
| RF-006 | P2 | 模板残留清理与调试日志规范化 | `src/App.vue`、`src/main.ts`、`src/api.ts`、`src/utils/index.ts`、`src/components/SiyuanTheme/*`、`src/services/image-workflow.ts`、`src/services/kernel-query.ts` | 1. 确认并清理未被构建入口或测试引用的上游 `plugin-sample-vite-vue` 模板残留文件（若用户确认保留则跳过文件删除，仅移除无用类型）；2. 统一/精简各服务中散落的 `console.log` 调试日志格式 | 低 | - [x] `pnpm test` 全量测试通过；<br>- [x] `pnpm exec tsc --noEmit` 与 `pnpm run build` 验证打包产物正常 | `docs/project-structure.md`：反映清理后的 `src/` 文件清单；`README.md`、`AGENTS.md`：同步最新项目结构与开发验证命令 | done |

优先级说明：
- `P0`：价值和风险都最高，优先执行
- `P1`：价值或风险中等，放在 `P0` 之后
- `P2`：低风险清理项，最后执行

状态说明：
- `pending`
- `in_progress`
- `done`
- `blocked`

## 4. 执行日志

| ID | 开始日期 | 结束日期 | 验证命令 | 结果 | 已刷新文档 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| RF-001 | 2026-12-13 | 2026-12-13 | `pnpm test && pnpm exec tsc --noEmit` | pass | — | 新增 `src/types/siyuan-runtime.d.ts`；修复 `getBlockById` 缺失导入及 21 处 TS 错误；`vitest` 23 文件 148 用例全通过，`tsc --noEmit` 0 错误 |
| RF-002 | 2026-12-13 | 2026-12-13 | `pnpm exec vitest run tests/settings-panel.test.ts tests/plugin-lifecycle.test.ts && pnpm test && pnpm exec tsc --noEmit` | pass | — | 新建 `src/ui/settings-panel.ts` 与 `tests/settings-panel.test.ts`；`src/index.ts` 精简 945 行；全部 146 测试与 `tsc` 通过 |
| RF-003 | 2026-12-13 | 2026-12-13 | `pnpm exec vitest run tests/plugin-controllers.test.ts tests/plugin-lifecycle.test.ts tests/power-buttons-integration.test.ts tests/superblock-merge-backup-flow.test.ts && pnpm test && pnpm exec tsc --noEmit` | pass | — | 新建 `src/plugin/{execution,menu,power-buttons}-controller.ts` 与 `tests/plugin-controllers.test.ts`；`src/index.ts` 收敛至 114 行；150 测试与 `tsc` 全通过 |
| RF-004 | 2026-12-13 | 2026-12-13 | `pnpm exec vitest run tests/image-workflow.test.ts tests/image-targets.test.ts tests/super-block-image-merge.test.ts && pnpm test && pnpm exec tsc --noEmit` | pass | — | 拆分为 `image-targets.ts`、`image-canvas.ts`、`image-compression.ts`、`image-merge.ts` 并保留 `image-workflow.ts` 门面；152 测试与 `tsc` 全通过 |
| RF-005 | 2026-12-13 | 2026-12-13 | `pnpm exec vitest run tests/local-editor.test.ts tests/plugin-lifecycle.test.ts && pnpm test && pnpm exec tsc --noEmit` | pass | — | 新建 `src/services/local-editor-preview.ts` 收拢预览刷新；合并 `getNodeBuiltin`；153 测试与 `tsc` 全通过 |
| RF-006 | 2026-12-13 | 2026-12-13 | `pnpm test && pnpm exec tsc --noEmit && pnpm run build` | pass | `docs/project-structure.md`、`README.md`、`AGENTS.md` | 已删除 Vue 模板残留文件、清理 `_sy_plugin_sample` 类型、统一 `[siyuan-image-quickedit]` 日志前缀并刷新仓库文档 |

## 5. 决策与确认

- 用户批准的条目：RF-001 ~ RF-006（全部批准，同意在 RF-006 一并清理未被引用的 Vue 模板残留文件）
- 延后的条目：无
- 阻塞条目及原因：无

## 6. 文档刷新

- `docs/project-structure.md`：已新建并写入完整模块结构、文件清单与测试映射（`src/` 35 文件、`tests/` 26 文件）。
- `README.md`：已更新功能特性列表，补充 `75%` 压缩、压缩策略选择、图像边框、超级块合并与子文档备份、跳过阈值与 PowerButtons 集成说明。
- `AGENTS.md`：已刷新目录分层与 `pnpm` / `tsc --noEmit` 验证命令，保持精简。
- 最终同步检查：全部获批条目 `RF-001` ~ `RF-006` 均为 `done`，文档与代码一致。

## 7. 下一步

1. 审阅最终改动与重构结果（可通过 `git status` / `git diff` 核对）。
2. 如确认结果符合预期，再按仓库提交规范创建本地 Git Commit。
