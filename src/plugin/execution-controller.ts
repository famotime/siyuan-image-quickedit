import { showMessage as defaultShowMessage } from "siyuan";

import {
  COMMAND_DEFINITIONS,
  DOCUMENT_BATCH_COMMAND_DEFINITIONS,
} from "@/core/command-meta.ts";
import type {
  CommandId,
  DocumentBatchCommandId,
  DocumentBatchSkipOptions,
  PluginSettings,
} from "@/core/command-settings.ts";
import { buildBatchResultMessage } from "@/core/formatters.ts";
import type { DocumentBatchMode } from "@/core/menu-items.ts";
import { runTargetsSequentially } from "@/core/task-runner.ts";
import {
  addBorderToImageTarget as prepareBorderedImage,
  buildProcessedResultMarkdown,
  buildReplacedBlockMarkdown,
  collectSuperBlockImageTargets,
  mergeSuperBlockImages,
  prepareProcessedImage,
  type GeneratedImageResult,
  type ImageTarget,
  type SkippedImageResult,
} from "@/services/image-workflow.ts";
import {
  getBlockById,
  getBlockMarkdown,
  insertMarkdownAfterBlock,
  safeRelinkAssetWithFallback,
  updateMarkdownBlock,
  uploadAsset,
} from "@/services/kernel.ts";
import {
  cleanupLocalEditorEditSession,
  commitLocalEditorEditSession,
  openLocalEditorAndWait,
  prepareLocalEditorEditSession,
  resolveLocalEditorImageSource,
} from "@/services/local-editor.ts";
import { createLocalEditorPreviewRefresher } from "@/services/local-editor-preview.ts";
import { backupAndReplaceSuperBlock } from "@/services/superblock-backup.ts";

const PROGRESS_MESSAGE_ID = "siyuan-image-quickedit-progress";
const LOCAL_EDITOR_REFRESH_DELAY_MS = 200;

export type ShowMessageFn = typeof defaultShowMessage;

export interface ExecutionControllerDeps {
  getSettings: () => PluginSettings;
  showMessage?: ShowMessageFn;
}

export interface TargetExecutionResult {
  originalBytes: number;
  outputBytes: number;
  skipped?: boolean;
  summary: string;
}

export interface BatchExecutionSummary {
  failureCount: number;
  processedCount: number;
  savedBytes: number;
  skippedCount: number;
  successCount: number;
}

type SingleImageTask =
  | { commandId: CommandId; kind: "command" }
  | { kind: "border" };

export class ExecutionController {
  private readonly previewRefresher = createLocalEditorPreviewRefresher();
  private isProcessing = false;

  constructor(private readonly deps: ExecutionControllerDeps) {}

  private showMessage(...args: Parameters<ShowMessageFn>): ReturnType<ShowMessageFn> {
    return (this.deps.showMessage ?? defaultShowMessage)(...args);
  }

  public launchExclusive(task: () => Promise<unknown>): boolean {
    if (this.isProcessing) {
      this.showMessage("图片快剪正在处理，请等待当前任务完成。", 4000, "error");
      return false;
    }

    this.isProcessing = true;
    void (async () => {
      try {
        await task();
      }
      catch (error) {
        console.error("[siyuan-image-quickedit] Unexpected task failure", error);
      }
      finally {
        this.isProcessing = false;
      }
    })();
    return true;
  }

  public async tryRunExclusiveAsync<T>(
    task: () => Promise<T>,
  ): Promise<{ started: true; value: T } | { started: false }> {
    if (this.isProcessing) {
      return { started: false };
    }

    this.isProcessing = true;
    try {
      const value = await task();
      return { started: true, value };
    }
    finally {
      this.isProcessing = false;
    }
  }

  public async processSingleTarget(target: ImageTarget, commandId: CommandId): Promise<void> {
    try {
      const result = await this.executeSingleImageTask(
        target,
        { commandId, kind: "command" },
        "insert",
      );
      this.showMessage(`${COMMAND_DEFINITIONS[commandId].label}完成：${result.summary}`, 6000, "info");
    }
    catch (error) {
      this.showMessage(error instanceof Error ? error.message : String(error), 6000, "error");
    }
  }

  public async addBorderToImageTarget(target: ImageTarget): Promise<void> {
    const settings = this.deps.getSettings();
    if (settings.superBlockMergeOptions.borderWidthPx <= 0) {
      this.showMessage("请先在“超级块图片合并”设置中填写大于 0 的图片边框宽度。", 6000, "error");
      return;
    }

    try {
      await this.executeSingleImageTask(target, { kind: "border" }, "insert");
      this.showMessage("添加图像边框完成，结果已插入到当前图片下方。", 6000, "info");
    }
    catch (error) {
      this.showMessage(error instanceof Error ? error.message : String(error), 6000, "error");
    }
  }

  public async editImageWithLocalEditor(target: ImageTarget): Promise<void> {
    const editorPath = this.deps.getSettings().localEditorPath.trim();
    if (!editorPath) {
      this.showMessage("请先在插件设置中配置本地图片编辑器路径。", 5000, "error");
      return;
    }

    if (!navigator.userAgent.includes("Electron")) {
      this.showMessage("本地图片编辑仅支持 Electron 桌面端。", 5000, "error");
      return;
    }

    const dataDir = this.getSiyuanDataDir();
    if (!dataDir) {
      this.showMessage("无法读取思源工作空间数据目录。", 5000, "error");
      return;
    }

    try {
      const imageSource = resolveLocalEditorImageSource(target.src, {
        dataDir,
        origin: location.origin,
      });
      const editSession = await prepareLocalEditorEditSession(imageSource);

      try {
        this.reportProgress("本地图片编辑：正在打开编辑器");
        await openLocalEditorAndWait({
          editorPath,
          imagePath: editSession.imagePath,
        });
        await this.delay(LOCAL_EDITOR_REFRESH_DELAY_MS);

        await commitLocalEditorEditSession(editSession);
      }
      finally {
        await cleanupLocalEditorEditSession(editSession);
      }

      this.reportProgress("本地图片编辑：正在刷新图片");
      const refreshedCount = await this.refreshEditedImages(imageSource.filePath, dataDir);
      this.showMessage(
        refreshedCount > 0
          ? `本地图片编辑完成，已刷新 ${refreshedCount} 张图片。`
          : "本地图片编辑完成，但未找到可刷新的图片块。",
        6000,
        "info",
      );
    }
    catch (error) {
      this.showMessage(error instanceof Error ? error.message : String(error), 6000, "error");
    }
  }

  public async processDocumentTargets(
    targets: ImageTarget[],
    commandId: DocumentBatchCommandId,
    mode: DocumentBatchMode,
  ): Promise<BatchExecutionSummary> {
    const indexedTargets = targets.map((target, index) => ({
      ...target,
      executionId: `${target.blockId}-${index}`,
    }));
    const targetMap = new Map(indexedTargets.map(target => [target.executionId, target]));
    const batchCommandLabel = mode === "replace"
      ? DOCUMENT_BATCH_COMMAND_DEFINITIONS[commandId].replaceBatchLabel
      : DOCUMENT_BATCH_COMMAND_DEFINITIONS[commandId].insertBatchLabel;

    const result = await runTargetsSequentially<TargetExecutionResult, DocumentBatchCommandId>({
      commandId,
      onProgress: message => this.reportProgress(`${batchCommandLabel}：${message}`),
      runTarget: async ({ id }) => {
        const target = targetMap.get(id);
        if (!target) {
          throw new Error(`找不到图片任务：${id}`);
        }

        const task: SingleImageTask = commandId === "add-border"
          ? { kind: "border" }
          : { commandId, kind: "command" };
        return this.executeSingleImageTask(
          target,
          task,
          mode,
          this.deps.getSettings().documentBatchSkipOptions,
        );
      },
      targets: indexedTargets.map((target, index) => ({
        id: target.executionId,
        label: `第 ${index + 1} 张图片`,
      })),
    });

    const skippedCount = result.successes.filter(success => success.skipped).length;
    const actualSuccessCount = result.successes.length - skippedCount;
    const savedBytes = result.successes.reduce((total, success) => {
      if (success.skipped) {
        return total;
      }
      return total + Math.max(0, success.originalBytes - success.outputBytes);
    }, 0);

    const summaryMessage = buildBatchResultMessage({
      failureCount: result.failures.length,
      mode,
      processedCount: targets.length,
      savedBytes,
      skippedCount,
      successCount: actualSuccessCount,
    });

    this.showMessage(
      summaryMessage,
      7000,
      result.failures.length ? "error" : "info",
    );

    return {
      failureCount: result.failures.length,
      processedCount: targets.length,
      savedBytes,
      skippedCount,
      successCount: actualSuccessCount,
    };
  }

  public async mergeImagesForSuperBlock(superBlockElement: HTMLElement): Promise<void> {
    const superBlockId = superBlockElement.dataset.nodeId;
    if (!superBlockId) {
      this.showMessage("找不到超级块 ID。", 6000, "error");
      return;
    }

    const settings = this.deps.getSettings();
    try {
      const targets = collectSuperBlockImageTargets(superBlockElement);
      if (targets.length < 2) {
        throw new Error("超级块中至少需要两张图片才能合并。");
      }

      this.reportProgress("图片合并：正在生成拼接结果");
      const merged = await mergeSuperBlockImages(targets, settings.superBlockMergeOptions);

      this.reportProgress("图片合并：正在上传处理结果");
      const assetPath = await uploadAsset(new File([merged.output.blob], merged.fileName, {
        type: "image/webp",
      }));

      if (settings.superBlockMergeBackupEnabled) {
        this.reportProgress("图片合并：正在备份原超级块");
        const result = await backupAndReplaceSuperBlock({
          mergedMarkdown: `![图片合并](${assetPath})`,
          superBlockId,
        });

        if (result.moveFailed) {
          this.showMessage(
            `图片合并完成，但移动原超级块到备份文档失败，原超级块已保留在本文档（空备份文档「${result.backup.backupDocTitle}」可手动删除或重试）。`,
            7000,
            "error",
          );
          return;
        }

        this.showMessage(`图片合并完成，原超级块已备份至「${result.backup.backupDocTitle}」。`, 6000, "info");
        return;
      }

      this.reportProgress("图片合并：正在插入结果块");
      await insertMarkdownAfterBlock(superBlockId, `![图片合并](${assetPath})`);

      this.showMessage("图片合并完成，结果已插入到超级块下方。", 6000, "info");
    }
    catch (error) {
      this.showMessage(error instanceof Error ? error.message : String(error), 6000, "error");
    }
  }

  public async refreshEditedImages(editedImagePath: string, dataDir: string): Promise<number> {
    return this.previewRefresher.refreshEditedImages(editedImagePath, dataDir);
  }

  public dispose(): void {
    this.previewRefresher.dispose();
  }

  private async executeSingleImageTask(
    target: ImageTarget,
    task: SingleImageTask,
    mode: DocumentBatchMode,
    skipOptions?: DocumentBatchSkipOptions,
  ): Promise<TargetExecutionResult> {
    const settings = this.deps.getSettings();
    let prepared: GeneratedImageResult | SkippedImageResult;
    let progressLabel: string;

    if (task.kind === "border") {
      progressLabel = "添加图像边框";
      this.reportProgress(`${progressLabel}：正在读取图片`);
      prepared = skipOptions === undefined
        ? await prepareBorderedImage(target, settings.superBlockMergeOptions)
        : await prepareBorderedImage(target, settings.superBlockMergeOptions, skipOptions);
    }
    else {
      progressLabel = COMMAND_DEFINITIONS[task.commandId].label;
      this.reportProgress(`${progressLabel}：正在读取图片`);
      prepared = await prepareProcessedImage(
        target,
        task.commandId,
        settings.compressionStrategy,
        message => this.reportProgress(`${progressLabel}：${message}`),
        skipOptions,
      );
    }

    if ("skipped" in prepared) {
      return {
        originalBytes: prepared.original.bytes,
        outputBytes: prepared.original.bytes,
        skipped: true,
        summary: `${prepared.commandLabel}：图片符合跳过条件，已跳过`,
      };
    }

    return this.finalizeGeneratedTarget(target, prepared, mode, progressLabel);
  }

  private async finalizeGeneratedTarget(
    target: ImageTarget,
    prepared: GeneratedImageResult,
    mode: DocumentBatchMode,
    progressLabel: string,
  ): Promise<TargetExecutionResult> {
    this.reportProgress(`${progressLabel}：正在上传处理结果`);
    const file = new File([prepared.output.blob], prepared.fileName, {
      type: "image/webp",
    });
    const assetPath = await uploadAsset(file);

    if (mode === "replace") {
      this.reportProgress(`${progressLabel}：正在替换原图`);

      const relinkResult = await safeRelinkAssetWithFallback({
        blockId: target.blockId,
        newAssetPath: assetPath,
        oldSrc: target.src,
        onFallback: async () => {
          const blockMarkdown = await getBlockMarkdown(target.blockId);
          const updatedMarkdown = buildReplacedBlockMarkdown(blockMarkdown, target, assetPath);
          await updateMarkdownBlock(target.blockId, updatedMarkdown);
        },
      });

      const summary = relinkResult.method === "relink"
        ? `${prepared.commandLabel}已完成全局替换（更新 ${relinkResult.relinkedCount} 处引用）`
        : `${prepared.commandLabel}已直接替换原图`;

      return {
        originalBytes: prepared.original.bytes,
        outputBytes: prepared.output.bytes,
        summary,
      };
    }

    this.reportProgress(`${progressLabel}：正在插入结果块`);
    const markdown = buildProcessedResultMarkdown(prepared, assetPath);
    try {
      await insertMarkdownAfterBlock(target.blockId, markdown);
    }
    catch (insertError) {
      const block = await getBlockById(target.blockId);
      if (block?.root_id && block.root_id !== target.blockId) {
        await insertMarkdownAfterBlock(block.root_id, markdown);
      }
      else {
        throw insertError;
      }
    }

    return {
      originalBytes: prepared.original.bytes,
      outputBytes: prepared.output.bytes,
      summary: markdown.split("\n", 1)[0],
    };
  }

  private reportProgress(message: string): void {
    this.showMessage(message, 3000, "info", PROGRESS_MESSAGE_ID);
  }

  private getSiyuanDataDir(): string {
    const siyuanWindow = window as Window & {
      siyuan?: {
        config?: {
          system?: {
            dataDir?: string;
          };
        };
      };
    };

    return siyuanWindow.siyuan?.config?.system?.dataDir || "";
  }

  private async delay(timeout: number): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, timeout));
  }
}
