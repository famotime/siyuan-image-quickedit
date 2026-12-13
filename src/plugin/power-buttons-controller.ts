import type { IProtyle } from "siyuan";
import {
  confirm as defaultConfirm,
  getActiveEditor as defaultGetActiveEditor,
} from "siyuan";

import { COMMAND_DEFINITIONS } from "@/core/command-meta.ts";
import { formatBytes } from "@/core/formatters.ts";
import {
  createPowerButtonsProvider,
  parsePublicPowerButtonsCommandId,
} from "@/core/power-buttons-provider.ts";
import type {
  PowerButtonsCommandProvider,
  PowerButtonsInvokeContext,
  PowerButtonsInvokeResult,
} from "@/core/power-buttons-provider-types.ts";
import type { BatchExecutionSummary, ExecutionController } from "@/plugin/execution-controller.ts";
import {
  collectImageTargets,
  collectImageTargetsByDocId,
  collectSuperBlockImageTargets,
  resolveImageTarget,
  resolveImageTargetFromBlockElements,
  type ImageTarget,
} from "@/services/image-workflow.ts";

export interface PowerButtonsControllerDeps {
  confirm?: typeof defaultConfirm;
  execution: ExecutionController;
  getActiveEditor?: typeof defaultGetActiveEditor;
  pluginVersion?: string;
}

const BUSY_ERROR_RESULT: PowerButtonsInvokeResult = {
  alreadyNotified: true,
  errorCode: "provider-unavailable",
  message: "图片快剪正在处理，请等待当前任务完成。",
  ok: false,
};

function formatBatchSummaryLabel(summary: BatchExecutionSummary): string {
  if (summary.failureCount > 0) {
    return `已处理 ${summary.processedCount} 张图片，成功 ${summary.successCount}，失败 ${summary.failureCount}；节省 ${formatBytes(summary.savedBytes)}`;
  }

  if (summary.skippedCount > 0) {
    return `已处理 ${summary.processedCount} 张图片，成功 ${summary.successCount}，跳过 ${summary.skippedCount}；节省 ${formatBytes(summary.savedBytes)}`;
  }

  return `已处理 ${summary.processedCount} 张图片，节省 ${formatBytes(summary.savedBytes)}`;
}

export class PowerButtonsController {
  public readonly provider: PowerButtonsCommandProvider;

  constructor(private readonly deps: PowerButtonsControllerDeps) {
    this.provider = createPowerButtonsProvider({
      invokeCommand: (commandId, context) => this.invokeCommand(commandId, context),
      pluginVersion: deps.pluginVersion ?? "0.0.0",
    });
  }

  private confirmFn(...args: Parameters<typeof defaultConfirm>): ReturnType<typeof defaultConfirm> {
    return (this.deps.confirm ?? defaultConfirm)(...args);
  }

  private getActiveEditorFn(): ReturnType<typeof defaultGetActiveEditor> {
    return (this.deps.getActiveEditor ?? defaultGetActiveEditor)();
  }

  public async invokeCommand(
    commandId: string,
    context: PowerButtonsInvokeContext,
  ): Promise<PowerButtonsInvokeResult> {
    if (this.deps.execution.getState() === "disposed") {
      return {
        errorCode: "provider-unavailable",
        message: "图片快剪插件已卸载，无法执行命令。",
        ok: false,
      };
    }

    if (this.deps.execution.isBusy()) {
      return BUSY_ERROR_RESULT;
    }

    const command = parsePublicPowerButtonsCommandId(commandId);
    if (!command) {
      return {
        errorCode: "command-not-found",
        message: `未找到公开命令：${commandId}`,
        ok: false,
      };
    }

    if (command.kind === "current-image-local-editor") {
      const target = this.resolveCurrentImageTarget();
      if (!target) {
        return {
          errorCode: "context-unavailable",
          message: "请先选中图片，再使用本地编辑器编辑。",
          ok: false,
        };
      }

      return this.startTask(async () => this.deps.execution.editImageWithLocalEditor(target));
    }

    if (command.kind === "current-image-command") {
      const target = this.resolveCurrentImageTarget();
      if (!target) {
        return {
          errorCode: "context-unavailable",
          message: "请先选中图片，再执行该操作。",
          ok: false,
        };
      }

      return this.startTask(async () => this.deps.execution.processSingleTarget(target, command.commandId));
    }

    if (command.kind === "current-super-block-merge") {
      const superBlockElement = this.resolveCurrentSuperBlockElement();
      if (!superBlockElement || collectSuperBlockImageTargets(superBlockElement).length < 2) {
        return {
          errorCode: "context-unavailable",
          message: "请先选中包含至少两张图片的超级块，再执行图片合并。",
          ok: false,
        };
      }

      return this.startTask(async () => this.deps.execution.mergeImagesForSuperBlock(superBlockElement));
    }

    console.log(`[siyuan-image-quickedit] invokePowerButtonsCommand: commandId=${commandId}, docId=${context.docId || "(none)"}, trigger=${context.trigger}, scope=${context.scope || "(none)"}`);

    const protyle = this.resolveProtyle();
    const effectiveDocId = context.docId
      || protyle?.block?.rootID
      || protyle?.options?.rootId
      || protyle?.block?.id;

    let targets: ImageTarget[] = [];
    if (effectiveDocId) {
      try {
        targets = await collectImageTargetsByDocId(effectiveDocId);
      }
      catch (error) {
        console.error("[siyuan-image-quickedit] Failed to collect targets by docId in power buttons", error);
      }
    }
    if (!targets.length && protyle) {
      targets = collectImageTargets(protyle);
    }
    console.log(`[siyuan-image-quickedit] collected ${targets.length} image targets for docId=${effectiveDocId || "(current)"}`);

    if (!targets.length) {
      console.warn("[siyuan-image-quickedit] no targets found, returning context-unavailable");
      return {
        errorCode: "context-unavailable",
        message: context.docId
          ? "目标文档中没有可处理的图片。"
          : "请先打开包含图片的文档，再执行该操作。",
        ok: false,
      };
    }

    const commandLabel = command.mode === "replace"
      ? COMMAND_DEFINITIONS[command.commandId].replaceBatchLabel
      : COMMAND_DEFINITIONS[command.commandId].insertBatchLabel;
    const detail = command.mode === "replace"
      ? "原图将直接替换，正文文本保持不变。"
      : "原图不会删除，处理结果会插入到对应图片块后方。";

    if (context.trigger !== "workflow-step") {
      const confirmed = await this.askConfirm(
        "图片快剪",
        `将对本文档中的 ${targets.length} 张图片执行"${commandLabel}"。${detail}`,
      );
      if (!confirmed) {
        return {
          alreadyNotified: true,
          errorCode: "execution-failed",
          ok: false,
        };
      }
    }

    if (context.trigger === "workflow-step") {
      try {
        const outcome = await this.deps.execution.tryRunExclusiveAsync(async () =>
          this.deps.execution.processDocumentTargets(targets, command.commandId, command.mode),
        );
        if (!outcome.started) {
          return BUSY_ERROR_RESULT;
        }

        const batchResult = outcome.value;
        return {
          alreadyNotified: true,
          ok: true,
          resultSummary: {
            failureCount: batchResult.failureCount,
            label: formatBatchSummaryLabel(batchResult),
            processedCount: batchResult.processedCount,
            savedBytes: batchResult.savedBytes,
            successCount: batchResult.successCount,
          },
        };
      }
      catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error("[siyuan-image-quickedit] workflow-step: task failed", message);
        return { errorCode: "execution-failed", message, ok: false };
      }
    }

    return this.startTask(async () =>
      this.deps.execution.processDocumentTargets(targets, command.commandId, command.mode),
    );
  }

  private startTask(task: () => Promise<unknown>): PowerButtonsInvokeResult {
    const started = this.deps.execution.launchExclusive(task);
    if (!started) {
      console.warn("[siyuan-image-quickedit] startPowerButtonsTask: mutex locked, returning provider-unavailable");
      return BUSY_ERROR_RESULT;
    }

    console.log("[siyuan-image-quickedit] startPowerButtonsTask: task launched successfully");
    return {
      alreadyNotified: true,
      ok: true,
    };
  }

  private async askConfirm(title: string, text: string): Promise<boolean> {
    return new Promise((resolve) => {
      this.confirmFn(
        title,
        text,
        () => resolve(true),
        () => resolve(false),
      );
    });
  }

  private resolveCurrentImageTarget(): ImageTarget | null {
    const selectedBlockTarget = resolveImageTargetFromBlockElements(this.getSelectedBlockElements());
    if (selectedBlockTarget) {
      return selectedBlockTarget;
    }

    for (const candidate of this.getContextElements()) {
      const target = resolveImageTarget(candidate);
      if (target) {
        return target;
      }
    }

    return null;
  }

  private resolveCurrentSuperBlockElement(): HTMLElement | null {
    for (const blockElement of this.getSelectedBlockElements()) {
      if (blockElement.dataset.type === "NodeSuperBlock") {
        return blockElement;
      }

      const superBlockElement = blockElement.closest<HTMLElement>("[data-type='NodeSuperBlock']");
      if (superBlockElement) {
        return superBlockElement;
      }
    }

    for (const candidate of this.getContextElements()) {
      const superBlockElement = candidate.closest<HTMLElement>("[data-type='NodeSuperBlock']");
      if (superBlockElement) {
        return superBlockElement;
      }
    }

    return null;
  }

  private resolveProtyle(): IProtyle | null {
    const activeEditor = this.getActiveEditorFn();
    const protyle = activeEditor?.protyle as IProtyle | undefined;
    if (!protyle) {
      return null;
    }

    if (protyle.contentElement || protyle.element) {
      return protyle;
    }

    return null;
  }

  private getSelectedBlockElements(): HTMLElement[] {
    return Array.from(document.querySelectorAll<HTMLElement>(
      "[data-node-id].protyle-wysiwyg--select, [data-node-id].protyle-select",
    ));
  }

  private getContextElements(): HTMLElement[] {
    const elements: HTMLElement[] = [];
    const activeElement = document.activeElement;
    if (activeElement instanceof HTMLElement) {
      elements.push(activeElement);
    }

    const selection = window.getSelection?.();
    const anchorNode = selection?.anchorNode;
    if (anchorNode instanceof HTMLElement) {
      elements.push(anchorNode);
    }
    else if (anchorNode?.parentElement instanceof HTMLElement) {
      elements.push(anchorNode.parentElement);
    }

    return elements;
  }
}
