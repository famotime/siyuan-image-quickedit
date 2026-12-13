# Repository Guidelines

## Project Structure & Module Organization

`src/` contains the plugin code:
- `src/index.ts`: SiYuan `Plugin` lifecycle entry and wiring.
- `src/plugin/`: runtime controllers (`execution-controller.ts`, `menu-controller.ts`, `power-buttons-controller.ts`).
- `src/ui/`: settings panel DOM builders (`settings-panel.ts`).
- `src/core/`: pure command metadata, settings, formatters, markdown rewriting, menu item builders, PowerButtons provider, and task runner.
- `src/services/`: kernel API access, image target/compression/merge pipeline (`image-workflow.ts` facade), local editor session & preview refresh, and document asset stats.
- `src/i18n/` & `src/types/`: command labels and SiYuan runtime type declarations.

`tests/` mirrors the runtime modules with Vitest specs such as `image-workflow.test.ts` and `plugin-lifecycle.test.ts`. `assets/` stores README/supporting images. `developer_docs/` is a local SiYuan API and plugin reference set; treat it as background documentation, not runtime code. `plugin-sample-vite-vue/` is an upstream template snapshot kept for comparison and reference; do not patch it unless you are intentionally updating the local template copy. Top-level release artifacts are `plugin.json`, `README.md`, `icon.png`, `preview.png`, and generated `package.zip`. `dist/` is build output and should not be edited manually.

## Build, Test, and Development Commands

- `pnpm install`: install dependencies.
- `pnpm run dev`: build in watch mode to the SiYuan workspace from `VITE_SIYUAN_WORKSPACE_PATH`.
- `pnpm test`: run the full Vitest suite.
- `pnpm exec vitest run tests/plugin-lifecycle.test.ts`: run a single spec while iterating.
- `pnpm exec tsc --noEmit`: run TypeScript type checks.
- `pnpm run build`: create `dist/` and refresh `package.zip`.

Before a release, rebuild after changing `plugin.json`, `README.md`, screenshots, or icons.

## Coding Style & Naming Conventions

Follow `.editorconfig`: UTF-8, spaces, 2-space indentation, final newline. ESLint uses `@antfu/eslint-config`; prefer TypeScript, single quotes, and trailing commas in multiline objects/arrays. Keep file names descriptive and lower-kebab-case for tests, e.g. `document-asset-stats.test.ts`.

Prefer small focused modules: metadata in `core`, side effects and I/O in `services`. Reuse constants like `SETTINGS_STORAGE` instead of hard-coded strings.

## Testing Guidelines

Vitest is the test runner. Add or update a test for every behavior change, especially plugin lifecycle, menu generation, markdown rewriting, and compression logic. Name tests by observable behavior, for example `test("uninstall removes persisted settings data", ...)`.

Use targeted runs during development, then finish with `npm test`.

## Commit & Pull Request Guidelines

Recent history mixes short imperative summaries and `feat:` prefixes. Prefer concise imperative subjects such as `Add local editor cleanup on uninstall` or `feat: improve compression candidate selection`. Keep one logical change per commit.

PRs should summarize user-visible behavior, list validation steps, and mention whether `package.zip` was rebuilt. Include screenshots when changing menus, icons, or README visuals, and call out any platform limitations such as Electron-only features.

## Release Notes

Bazaar submissions are sensitive to metadata quality. Keep `plugin.json`, `README.md`, `icon.png`, `preview.png`, and `LICENSE` synchronized, and verify raw image links and icon size before publishing.

## Reference Projects

重要：在涉及解析思源笔记文档块结构和内容、确认API时，务必查看developer_docs目录下开发者文档 和 siyuan-note 项目源码确认，不要凭猜测开发和测试。

路径按开发机器取用其一（两套路径指向同一批参考工程，不同机器布局不同）：

- siyuan-note（思源笔记源码项目）
  - Windows 开发机：`D:\MyCodingProjects\siyuan-note`
  - Linux 开发机：`/home/quincyzou/projects/siyuan-note`
- `developer_docs/`：思源笔记插件开发者文档
  - 仓库根目录，并已列入 `.gitignore`（仅本机参考，不入库、不推送）。
- 核对内核行为时以 siyuan-note 的 Go 源码为准（`kernel/server/serve.go`、`kernel/model/assets.go`），`app/src` 为前端实现参考；developer_docs 未覆盖的细节不要凭猜测推断。
