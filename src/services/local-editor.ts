interface ResolveLocalEditorImagePathOptions {
  dataDir: string;
  origin?: string;
}

export interface LocalEditorImageSource {
  filePath: string;
  kind: "external-file" | "workspace-asset";
  workspaceRelativePath?: string;
}

export type LocalEditorEditSessionStatus = "ready" | "committed" | "cleaned";

export interface LocalEditorEditSession {
  imagePath: string;
  kind: "external-file" | "workspace-asset";
  originalPath: string;
  status: LocalEditorEditSessionStatus;
  tempDirPath?: string;
  tempPath?: string;
}

interface LaunchLocalEditorOptions {
  editorPath: string;
  imagePath: string;
  platform?: NodeJS.Platform;
  signal?: AbortSignal;
}

interface PrepareLocalEditorEditSessionOptions {
  tempDir?: string;
}

export function resolveLocalEditorImagePath(
  imageSrc: string,
  options: ResolveLocalEditorImagePathOptions,
): string {
  return resolveLocalEditorImageSource(imageSrc, options).filePath;
}

export function resolveLocalEditorImageSource(
  imageSrc: string,
  options: ResolveLocalEditorImagePathOptions,
): LocalEditorImageSource {
  const baseOrigin = options.origin || getCurrentOrigin();
  const parsedUrl = new URL(imageSrc, baseOrigin);

  if (parsedUrl.protocol === "file:") {
    return {
      filePath: normalizePlatformPath(decodeURIComponent(parsedUrl.pathname)),
      kind: "external-file",
    };
  }

  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    throw new Error("仅支持本地 assets 或 file 协议的图片。");
  }

  if (parsedUrl.host !== new URL(baseOrigin).host) {
    throw new Error("仅支持编辑当前思源工作空间中的本地图片。");
  }

  const workspaceRelativePath = decodeURIComponent(parsedUrl.pathname).replace(/^\/+/, "");
  return {
    filePath: joinPlatformPath(options.dataDir, workspaceRelativePath),
    kind: "workspace-asset",
    workspaceRelativePath,
  };
}

export async function prepareLocalEditorEditSession(
  source: LocalEditorImageSource,
  options: PrepareLocalEditorEditSessionOptions = {},
): Promise<LocalEditorEditSession> {
  if (source.kind === "external-file") {
    return {
      imagePath: source.filePath,
      kind: source.kind,
      originalPath: source.filePath,
      status: "ready",
    };
  }

  const { mkdir, mkdtemp, copyFile, rm } = await getNodeBuiltin<typeof import("node:fs/promises")>("node:fs/promises");
  const { basename, join } = await getNodeBuiltin<typeof import("node:path")>("node:path");
  const tempRoot = options.tempDir || join((await getNodeBuiltin<typeof import("node:os")>("node:os")).tmpdir(), "siyuan-image-quickedit");
  await mkdir(tempRoot, { recursive: true });

  const tempDirPath = await mkdtemp(join(tempRoot, "edit-"));
  const tempPath = join(tempDirPath, basename(source.filePath));
  try {
    await copyFile(source.filePath, tempPath);
  }
  catch (error) {
    // 拷贝失败时清理刚创建的临时目录，防止孤儿目录泄漏
    await rm(tempDirPath, { force: true, recursive: true }).catch(() => {});
    throw error;
  }

  return {
    imagePath: tempPath,
    kind: source.kind,
    originalPath: source.filePath,
    status: "ready",
    tempDirPath,
    tempPath,
  };
}

export async function commitLocalEditorEditSession(session: LocalEditorEditSession): Promise<void> {
  if (session.status !== "ready") {
    throw new Error(`本地编辑会话当前状态（${session.status}）不允许提交修改。`);
  }

  if (session.kind === "workspace-asset" && session.tempPath) {
    const { copyFile } = await getNodeBuiltin<typeof import("node:fs/promises")>("node:fs/promises");
    await copyFile(session.tempPath, session.originalPath);
  }

  session.status = "committed";
  await cleanupLocalEditorEditSession(session);
}

export async function cleanupLocalEditorEditSession(session: LocalEditorEditSession): Promise<void> {
  if (session.status === "cleaned") {
    return;
  }

  if (session.tempDirPath) {
    const { rm } = await getNodeBuiltin<typeof import("node:fs/promises")>("node:fs/promises");
    await rm(session.tempDirPath, {
      force: true,
      recursive: true,
    });
  }

  delete session.tempDirPath;
  delete session.tempPath;
  session.status = "cleaned";
}

export function removeCacheBustingSearchParam(imageSrc: string): string {
  const parsedUrl = createUrlWithCurrentOrigin(imageSrc);
  parsedUrl.searchParams.delete("t");

  return serializeUrlForCurrentOrigin(parsedUrl);
}

export async function createEditedImagePreviewUrl(imageSrc: string): Promise<string> {
  const stableSrc = removeCacheBustingSearchParam(imageSrc);
  const parsedStableUrl = createUrlWithCurrentOrigin(stableSrc);
  if (!["http:", "https:"].includes(parsedStableUrl.protocol)) {
    return stableSrc;
  }

  const response = await fetch(serializeUrlForFetch(parsedStableUrl), {
    cache: "reload",
  });
  if (!response.ok) {
    throw new Error(`无法刷新编辑后的图片预览：${response.status}`);
  }

  return stableSrc;
}

export async function openLocalEditorAndWait(options: LaunchLocalEditorOptions): Promise<void> {
  if (options.signal?.aborted) {
    throw new Error("本地编辑已取消。");
  }

  const nodeRequire = getNodeRequire();
  if (!nodeRequire) {
    throw new Error("当前环境无法调用本地编辑器。");
  }

  const { spawn } = nodeRequire("child_process") as typeof import("child_process");
  const launch = buildLocalEditorLaunchCommand(options);

  await new Promise<void>((resolve, reject) => {
    const child = spawn(launch.command, launch.args, {
      stdio: "ignore",
      windowsHide: true,
    });

    const cleanupListeners = () => {
      child.off("error", onError);
      child.off("close", onClose);
      options.signal?.removeEventListener("abort", onAbort);
    };

    const onError = (error: Error) => {
      cleanupListeners();
      reject(error);
    };

    const onClose = (code: number | null) => {
      cleanupListeners();
      if (code && code !== 0) {
        reject(new Error(`本地编辑器退出异常，退出码：${code}`));
        return;
      }

      resolve();
    };

    const onAbort = () => {
      cleanupListeners();
      reject(new Error("本地编辑已取消。"));
    };

    child.once("error", onError);
    child.once("close", onClose);
    options.signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function createUrlWithCurrentOrigin(imageSrc: string): URL {
  const currentOrigin = getCurrentOrigin();
  return new URL(imageSrc, currentOrigin);
}

function serializeUrlForCurrentOrigin(parsedUrl: URL): string {
  const currentOrigin = getCurrentOrigin();
  if (parsedUrl.origin === currentOrigin) {
    const pathname = parsedUrl.pathname.startsWith("/assets/")
      ? parsedUrl.pathname.slice(1)
      : parsedUrl.pathname;
    return `${pathname}${parsedUrl.search}`;
  }

  return parsedUrl.toString();
}

function serializeUrlForFetch(parsedUrl: URL): string {
  const currentOrigin = getCurrentOrigin();
  if (parsedUrl.origin === currentOrigin) {
    return `${parsedUrl.pathname}${parsedUrl.search}`;
  }

  return parsedUrl.toString();
}

function buildLocalEditorLaunchCommand(options: LaunchLocalEditorOptions): {
  args: string[];
  command: string;
} {
  const platform = options.platform || process.platform;
  if (platform === "darwin" && options.editorPath.toLowerCase().endsWith(".app")) {
    return {
      args: ["-a", options.editorPath, options.imagePath],
      command: "open",
    };
  }

  return {
    args: [options.imagePath],
    command: options.editorPath,
  };
}

function getCurrentOrigin(): string {
  return globalThis.location?.origin || "http://127.0.0.1:6806";
}

async function getNodeBuiltin<T>(specifier: string): Promise<T> {
  const nodeRequire = getNodeRequire();
  if (nodeRequire) {
    return nodeRequire(specifier) as T;
  }

  const builtinModule = (globalThis as typeof globalThis & {
    process?: NodeJS.Process & {
      getBuiltinModule?: <Module>(specifier: string) => Module;
    };
  }).process?.getBuiltinModule?.<T>(specifier);
  if (builtinModule) {
    return builtinModule;
  }

  const dynamicImport = new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<T>; // eslint-disable-line no-new-func
  return dynamicImport(specifier);
}

function joinPlatformPath(basePath: string, relativePath: string): string {
  const separator = detectPathSeparator(basePath);
  const normalizedBase = basePath.replace(/[\\/]+$/, "");
  const normalizedRelative = normalizePlatformPath(relativePath, separator).replace(/^[\\/]+/, "");
  return `${normalizedBase}${separator}${normalizedRelative}`;
}

function normalizePlatformPath(
  filePath: string,
  separator = detectPathSeparator(filePath),
): string {
  const shouldUseWindowsSeparator = separator === "\\" || /^\/?[a-zA-Z]:\//.test(filePath);
  if (shouldUseWindowsSeparator) {
    return filePath.replace(/^\/([a-zA-Z]:\/)/, "$1").replace(/\//g, "\\");
  }

  return filePath.replace(/^\/+/, "/");
}

function detectPathSeparator(filePath: string): "\\" | "/" {
  return /^(?:\/?[a-zA-Z]:[\\/]|\\\\)/.test(filePath) || filePath.includes("\\") ? "\\" : "/";
}

function getNodeRequire(): NodeRequire | null {
  const maybeRequire = (globalThis as typeof globalThis & {
    require?: NodeRequire;
  }).require;
  if (typeof maybeRequire === "function") {
    return maybeRequire;
  }

  return (new Function("return typeof require !== 'undefined' ? require : null;")()) as NodeRequire | null; // eslint-disable-line no-new-func
}
