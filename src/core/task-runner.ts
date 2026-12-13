import type { CommandId } from "./command-settings.ts";

interface TaskTarget {
  id: string;
  label: string;
}

interface RunTargetsSequentiallyOptions<TResult, TCommandId extends string = CommandId> {
  commandId: TCommandId;
  onProgress?: (message: string) => void;
  runTarget: (target: TaskTarget, commandId: TCommandId) => Promise<TResult>;
  signal?: AbortSignal;
  targets: TaskTarget[];
}

interface TaskFailure {
  error: string;
  targetId: string;
}

type TaskSuccess<TResult> = TResult & {
  targetId: string;
};

function waitWithSignal(timeoutMs: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) {
    return Promise.resolve(false);
  }

  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, timeoutMs);

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function runTargetsSequentially<TResult, TCommandId extends string = CommandId>(
  options: RunTargetsSequentiallyOptions<TResult, TCommandId>,
): Promise<{
  aborted: boolean;
  failures: TaskFailure[];
  successes: TaskSuccess<TResult>[];
}> {
  const successes: TaskSuccess<TResult>[] = [];
  const failures: TaskFailure[] = [];

  for (const [index, target] of options.targets.entries()) {
    if (options.signal?.aborted) {
      return {
        aborted: true,
        failures,
        successes,
      };
    }

    if (index > 0) {
      const shouldContinue = await waitWithSignal(50, options.signal);
      if (!shouldContinue) {
        return {
          aborted: true,
          failures,
          successes,
        };
      }
    }

    options.onProgress?.(`[${index + 1}/${options.targets.length}] 正在处理${target.label}`);

    try {
      const result = await options.runTarget(target, options.commandId);
      successes.push({
        ...result,
        targetId: target.id,
      });
    }
    catch (error) {
      failures.push({
        error: error instanceof Error ? error.message : String(error),
        targetId: target.id,
      });
    }
  }

  return {
    aborted: Boolean(options.signal?.aborted),
    failures,
    successes,
  };
}
