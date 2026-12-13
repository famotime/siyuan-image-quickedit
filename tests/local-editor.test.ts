// @vitest-environment jsdom
import { mkdtemp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";
import { afterEach, vi } from "vitest";

import {
  cleanupLocalEditorEditSession,
  commitLocalEditorEditSession,
  createEditedImagePreviewUrl,
  removeCacheBustingSearchParam,
  prepareLocalEditorEditSession,
  resolveLocalEditorImageSource,
  resolveLocalEditorImagePath,
} from "../src/services/local-editor.ts";
import { createLocalEditorPreviewRefresher } from "../src/services/local-editor-preview.ts";

const tempDirectories: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  return Promise.all(tempDirectories.splice(0).map(dir => rm(dir, {
    force: true,
    recursive: true,
  })));
});

test("resolveLocalEditorImagePath resolves workspace asset urls against Siyuan data dir", () => {
  const imagePath = resolveLocalEditorImagePath("/assets/demo/image.png?t=100", {
    dataDir: "D:\\SiYuan\\workspace\\data",
    origin: "http://127.0.0.1:6806",
  });

  expect(imagePath).toBe("D:\\SiYuan\\workspace\\data\\assets\\demo\\image.png");
});

test("resolveLocalEditorImagePath accepts file protocol paths directly", () => {
  const imagePath = resolveLocalEditorImagePath("file:///D:/Images/demo.png", {
    dataDir: "D:\\SiYuan\\workspace\\data",
    origin: "http://127.0.0.1:6806",
  });

  expect(imagePath).toBe("D:\\Images\\demo.png");
});

test("removeCacheBustingSearchParam keeps the persisted image path stable", () => {
  expect(removeCacheBustingSearchParam("/assets/demo.png?t=100&foo=bar")).toBe(
    "assets/demo.png?foo=bar",
  );
});

test("createEditedImagePreviewUrl refreshes cache and returns a stable asset url", async () => {
  const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
    ok: true,
  } as Response);
  const createObjectURL = vi.fn(() => "blob:http://127.0.0.1:6806/preview");
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: createObjectURL,
  });

  await expect(createEditedImagePreviewUrl("/assets/demo.png?foo=bar")).resolves.toBe(
    "assets/demo.png?foo=bar",
  );
  expect(fetchSpy).toHaveBeenCalledWith(
    "/assets/demo.png?foo=bar",
    { cache: "reload" },
  );
  expect(createObjectURL).not.toHaveBeenCalled();
});

test("createEditedImagePreviewUrl keeps file urls stable without fetch cache refresh", async () => {
  const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
    ok: true,
  } as Response);

  await expect(createEditedImagePreviewUrl("file:///D:/Images/demo.png?t=100")).resolves.toBe(
    "file:///D:/Images/demo.png",
  );
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("workspace assets are edited through a temporary copy and written back after the editor closes", async () => {
  const workspaceRoot = await mkdtemp(join(tmpdir(), "siyuan-image-quickedit-workspace-"));
  tempDirectories.push(workspaceRoot);
  const editorTempRoot = join(workspaceRoot, "editor-temp");
  const workspaceFile = join(workspaceRoot, "data", "assets", "demo", "image.png");
  await mkdir(dirname(workspaceFile), { recursive: true });
  await writeFile(workspaceFile, "original-image");

  const source = resolveLocalEditorImageSource("/assets/demo/image.png?t=100", {
    dataDir: join(workspaceRoot, "data"),
    origin: "http://127.0.0.1:6806",
  });
  const session = await prepareLocalEditorEditSession(source, {
    tempDir: editorTempRoot,
  });

  expect(session.imagePath).not.toBe(workspaceFile);
  expect(session.status).toBe("ready");
  expect(await readFile(session.imagePath, "utf8")).toBe("original-image");

  await writeFile(session.imagePath, "edited-image");
  await commitLocalEditorEditSession(session);

  expect(session.status).toBe("cleaned");
  expect(await readFile(workspaceFile, "utf8")).toBe("edited-image");
  await expect(stat(session.imagePath)).rejects.toThrow();
  await expect(commitLocalEditorEditSession(session)).rejects.toThrow("不允许提交修改");
});

test("prepareLocalEditorEditSession cleans up created temp directory if copying source file fails", async () => {
  const workspaceRoot = await mkdtemp(join(tmpdir(), "siyuan-image-quickedit-fail-"));
  tempDirectories.push(workspaceRoot);
  const editorTempRoot = join(workspaceRoot, "editor-temp");
  const missingSource = resolveLocalEditorImageSource("/assets/missing.png", {
    dataDir: join(workspaceRoot, "data"),
    origin: "http://127.0.0.1:6806",
  });

  await expect(prepareLocalEditorEditSession(missingSource, {
    tempDir: editorTempRoot,
  })).rejects.toThrow();

  const entries = await readdir(editorTempRoot);
  expect(entries).toHaveLength(0);
});

test("external file images keep editing the original file path", async () => {
  const workspaceRoot = await mkdtemp(join(tmpdir(), "siyuan-image-quickedit-external-"));
  tempDirectories.push(workspaceRoot);
  const externalFile = join(workspaceRoot, "external.png");
  await writeFile(externalFile, "external-image");

  const source = resolveLocalEditorImageSource(`file:///${externalFile.replace(/\\/g, "/")}`, {
    dataDir: join(workspaceRoot, "data"),
    origin: "http://127.0.0.1:6806",
  });
  const session = await prepareLocalEditorEditSession(source, {
    tempDir: join(workspaceRoot, "editor-temp"),
  });

  expect(session.imagePath).toBe(externalFile);
  await commitLocalEditorEditSession(session);
  await cleanupLocalEditorEditSession(session);
  expect(await readFile(externalFile, "utf8")).toBe("external-image");
});

test("createLocalEditorPreviewRefresher updates matching images and revokes tracked blob urls on replace/dispose", async () => {
  const revokeObjectURL = vi.fn();
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: revokeObjectURL,
  });
  vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true } as Response);

  document.body.innerHTML = `
    <div class="protyle-wysiwyg">
      <div data-node-id="img-1"><img src="/assets/demo.png" data-src="/assets/demo.png"></div>
      <div data-node-id="img-2"><img src="/assets/other.png" data-src="/assets/other.png"></div>
    </div>
  `;

  const refresher = createLocalEditorPreviewRefresher({
    createPreviewUrl: async () => "blob:http://127.0.0.1:6806/preview-1",
  });
  const count = await refresher.refreshEditedImages(
    "D:\\SiYuan\\workspace\\data\\assets\\demo.png",
    "D:\\SiYuan\\workspace\\data",
  );

  const img1 = document.querySelector('[data-node-id="img-1"] img') as HTMLImageElement;
  expect(count).toBe(1);
  expect(img1.getAttribute("src")).toBe("blob:http://127.0.0.1:6806/preview-1");
  expect(img1.dataset.src).toBe("assets/demo.png");

  await refresher.refreshEditedImages(
    "D:\\SiYuan\\workspace\\data\\assets\\demo.png",
    "D:\\SiYuan\\workspace\\data",
  );
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:http://127.0.0.1:6806/preview-1");

  refresher.dispose();
  expect(revokeObjectURL).toHaveBeenCalledTimes(2);
  expect(await refresher.refreshEditedImages(
    "D:\\SiYuan\\workspace\\data\\assets\\demo.png",
    "D:\\SiYuan\\workspace\\data",
  )).toBe(0);
  document.body.innerHTML = "";
});

test("createLocalEditorPreviewRefresher deduplicates same-src requests, refcounts shared blobs, and prunes detached nodes", async () => {
  const revokeObjectURL = vi.fn();
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: revokeObjectURL,
  });

  document.body.innerHTML = `
    <div class="protyle-wysiwyg">
      <div data-node-id="img-1"><img src="/assets/demo.png" data-src="/assets/demo.png"></div>
      <div data-node-id="img-2"><img src="/assets/demo.png" data-src="/assets/demo.png"></div>
    </div>
  `;

  const createPreviewUrl = vi.fn(async () => "blob:http://127.0.0.1:6806/shared-blob");
  const refresher = createLocalEditorPreviewRefresher({ createPreviewUrl });

  const count = await refresher.refreshEditedImages(
    "D:\\SiYuan\\workspace\\data\\assets\\demo.png",
    "D:\\SiYuan\\workspace\\data",
  );
  expect(count).toBe(2);
  expect(createPreviewUrl).toHaveBeenCalledTimes(1);

  // 移除其中一个节点并触发新一轮刷新：未移除节点仍在使用 shared-blob，不应提前 revoke
  document.querySelector('[data-node-id="img-1"]')?.remove();
  createPreviewUrl.mockResolvedValueOnce("blob:http://127.0.0.1:6806/next-blob");
  await refresher.refreshEditedImages(
    "D:\\SiYuan\\workspace\\data\\assets\\other.png",
    "D:\\SiYuan\\workspace\\data",
  );
  expect(revokeObjectURL).not.toHaveBeenCalled();

  refresher.dispose();
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:http://127.0.0.1:6806/shared-blob");
  document.body.innerHTML = "";
});
