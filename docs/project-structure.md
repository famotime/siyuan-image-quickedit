# 项目模块结构说明

本文档记录 `siyuan-image-quickedit` 重构后的模块划分、文件清单、职责边界与测试映射。

## 1. 分层架构概览

```text
src/index.ts (插件生命周期入口)
  ├── src/ui/settings-panel.ts        (设置面板 DOM 构建)
  ├── src/plugin/menu-controller.ts   (菜单装饰与信息水合)
  ├── src/plugin/power-buttons-controller.ts (PowerButtons 命令路由与上下文解析)
  └── src/plugin/execution-controller.ts     (并发互斥与任务执行编排)
        ├── src/core/*                (纯逻辑、元数据、格式化、菜单定义、任务运行器)
        └── src/services/*            (SiYuan 内核 API、图像处理流水线、本地编辑器与备份)
```

依赖方向保持单向：`index -> plugin/ui -> core/services`，`core/` 保持与浏览器/SiYuan 运行时解耦的纯逻辑实现。

## 2. 源码目录与职责映射

### 2.1 入口与样式
| 文件 | 职责 |
| --- | --- |
| `src/index.ts` | SiYuan `Plugin` 生命周期入口：设置加载/持久化、事件总线绑定、设置面板初始化、暴露 PowerButtons 集成接口。 |
| `src/index.scss` | 设置面板、色板控件、策略卡片与批量设置网格样式。 |

### 2.2 插件控制层 (`src/plugin/`)
| 文件 | 职责 |
| --- | --- |
| `src/plugin/execution-controller.ts` | 统一单任务并发互斥锁（`launchExclusive` / `tryRunExclusiveAsync`），编排单图处理、添加边框、文档批量处理、超级块合并与本地编辑会话。 |
| `src/plugin/menu-controller.ts` | 响应 `open-menu-image`、`click-blockicon`、`click-editortitleicon`，构建菜单并异步水合图片信息及文档内嵌资源汇总。 |
| `src/plugin/power-buttons-controller.ts` | 解析 PowerButtons 外部命令上下文（当前图片/超级块/文档），处理确认交互与 `workflow-step` 同步结果摘要。 |

### 2.3 设置界面层 (`src/ui/`)
| 文件 | 职责 |
| --- | --- |
| `src/ui/settings-panel.ts` | 构建设置对话框各分组面板：图片右键菜单开关、文档批量菜单及跳过阈值、本地编辑器路径、超级块合并参数与色板、压缩策略卡片。 |

### 2.4 核心纯逻辑层 (`src/core/`)
| 文件 | 职责 |
| --- | --- |
| `src/core/command-meta.ts` | 定义命令 ID、菜单显示文案与目标压缩比例元数据。 |
| `src/core/command-settings.ts` | 定义设置数据结构、默认值、旧配置迁移合并（`mergeSettings`）、输入规范化与图片跳过条件判断（`shouldSkipImageTarget`）。 |
| `src/core/formatters.ts` | 字节/比例/分辨率格式化、图片信息标签、处理结果 Markdown 与批量汇总提示构建。 |
| `src/core/image-markdown.ts` | Markdown 与 HTML `<img>` 图片源规范化比对与替换。 |
| `src/core/menu-items.ts` | 生成图片右键子菜单与文档批量子菜单项结构，处理只读菜单项多行样式同步。 |
| `src/core/plugin-setting.ts` | 懒初始化 SiYuan `Setting` 实例并注册五个设置分组。 |
| `src/core/power-buttons-provider.ts` | 构造并校验 PowerButtons v2 公开命令提供者与命令 ID 解析器。 |
| `src/core/power-buttons-provider-types.ts` | PowerButtons 公开集成协议 TypeScript 类型定义。 |
| `src/core/task-runner.ts` | 顺序执行批量目标任务并聚合成功/失败结果与进度通知。 |

### 2.5 服务与副作用层 (`src/services/`)
| 文件 | 职责 |
| --- | --- |
| `src/services/image-workflow.ts` | 图像处理模块对外门面，统一重导出各图像子服务并构建结果/替换 Markdown。 |
| `src/services/image-targets.ts` | 从 DOM（编辑器/超级块）或文档 SQL Markdown 中提取与去重可处理图片目标，解析显式排版宽度。 |
| `src/services/image-canvas.ts` | 图片读取（`fetch`）、`ImageBitmap` 探测、颜色深度检测、Canvas 创建与 WebP 编码基础能力。 |
| `src/services/image-compression.ts` | WebP 转换与三种策略（综合比较、分辨率优先、颜色优先）的尺度/质量二分搜索算法。 |
| `src/services/image-merge.ts` | 超级块多图横向顶对齐拼接（支持间距、边框、同高裁剪、高清等比缩放）与单图加边框处理。 |
| `src/services/compression-strategy.ts` | 满足大小约束的压缩候选质量评分与排序逻辑。 |
| `src/services/palette-quantization.ts` | RGBA 像素缓冲区颜色位数截取与最大色数调色板量化。 |
| `src/services/kernel.ts` | SiYuan 内核 API 请求封装、块 CRUD、资产上传/统计、SQL 转义及 `relinkAsset` 自动降级回退。 |
| `src/services/kernel-query.ts` | 通过内核 SQL 查询文档非排除块的 Markdown 内容列表。 |
| `src/services/document-asset-stats.ts` | 查询文档引用资产路径并累加内嵌资产总字节数。 |
| `src/services/superblock-backup.ts` | 创建空备份子文档并原子迁移原超级块，支持失败回滚与空段落清理。 |
| `src/services/local-editor.ts` | 本地编辑器路径解析（工作空间资产与 `file://`）、临时副本编辑会话管理与子进程调用。 |
| `src/services/local-editor-preview.ts` | 本地编辑完成后刷新编辑器 DOM 图片预览并管理 `blob:` `ObjectURL` 释放。 |
| `src/services/image-info-notification.ts` | 基于设置的右键图片信息通知封装。 |
| `src/services/message-display.ts` | SiYuan 多行提示消息的 `pre-line` 样式同步工具。 |

### 2.6 类型与国际化 (`src/types/`, `src/i18n/`)
| 文件 | 职责 |
| --- | --- |
| `src/types/api.d.ts` | SiYuan 内核 API 响应结构声明。 |
| `src/types/index.d.ts` | 文档/块与 `Window.siyuan` 基础类型声明。 |
| `src/types/siyuan-runtime.d.ts` | `siyuan` 模块运行期导出（`getActiveEditor`、`fetchSyncPost` 静默参数）类型扩展。 |
| `src/i18n/zh_CN.json` / `src/i18n/en_US.json` | 插件命令与快捷键描述多语言词条。 |

## 3. 测试文件映射 (`tests/`)

| 测试文件 | 覆盖模块 / 场景 |
| --- | --- |
| `tests/command-meta.test.ts` | `src/core/command-meta.ts` |
| `tests/command-settings.test.ts` | `src/core/command-settings.ts`（配置合并、迁移、跳过规则） |
| `tests/formatters.test.ts` | `src/core/formatters.ts` |
| `tests/image-markdown.test.ts` | `src/core/image-markdown.ts` |
| `tests/menu-items.test.ts` | `src/core/menu-items.ts` |
| `tests/plugin-setting.test.ts` | `src/core/plugin-setting.ts` |
| `tests/power-buttons-provider.test.ts` | `src/core/power-buttons-provider.ts` |
| `tests/task-runner.test.ts` | `src/core/task-runner.ts` |
| `tests/compression-strategy.test.ts` | `src/services/compression-strategy.ts` |
| `tests/palette-quantization.test.ts` | `src/services/palette-quantization.ts` |
| `tests/document-asset-stats.test.ts` | `src/services/document-asset-stats.ts` |
| `tests/image-info-notification.test.ts` | `src/services/image-info-notification.ts` |
| `tests/message-display.test.ts` | `src/services/message-display.ts` |
| `tests/kernel-asset-relink.test.ts` | `src/services/kernel.ts`（路径解析与重链接降级） |
| `tests/superblock-backup.test.ts` | `src/services/superblock-backup.ts` |
| `tests/superblock-merge-backup-flow.test.ts` | 超级块合并 + 备份子文档端到端流程 |
| `tests/image-targets.test.ts` | `src/services/image-targets.ts` |
| `tests/image-workflow.test.ts` | `src/services/image-workflow.ts` / `image-compression.ts` |
| `tests/super-block-image-merge.test.ts` | `src/services/image-merge.ts` |
| `tests/local-editor.test.ts` | `src/services/local-editor.ts` & `src/services/local-editor-preview.ts` |
| `tests/settings-panel.test.ts` | `src/ui/settings-panel.ts` |
| `tests/plugin-controllers.test.ts` | `src/plugin/{execution,menu,power-buttons}-controller.ts` |
| `tests/plugin-lifecycle.test.ts` | `src/index.ts` 生命周期、菜单与执行编排集成 |
| `tests/power-buttons-integration.test.ts` | PowerButtons 集成协议端到端路由 |
| `tests/plugin-assets.test.ts` | 发布资产尺寸预算校验（`icon.png`、`preview.png`） |
| `tests/stubs/siyuan.ts` | Vitest 环境下 `siyuan` 运行时桩模块 |
