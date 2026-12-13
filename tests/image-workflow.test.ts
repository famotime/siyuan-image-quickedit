// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import {
  addBorderToImageTarget,
  buildCompressionScaleSteps,
  collectImageTargets,
  collectImageTargetsByDocId,
  collectSuperBlockImageTargets,
  prepareProcessedImage,
} from "../src/services/image-workflow.ts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

vi.mock("../src/services/kernel-query.ts", () => ({
  getDocBlockMarkdowns: vi.fn(async (docId: string) => {
    if (docId === "long-doc-123") {
      return [
        { id: "block-1", markdown: "Header\n\n![img1](assets/pic1.png)" },
        { id: "block-2", markdown: "Paragraph text without images" },
        { id: "block-3", markdown: "HTML tag: <img src=\"/assets/pic2.png\"> and markdown: ![img3](https://example.com/pic3.jpg)" },
        { id: "block-4", markdown: "Data URI: <img src=\"data:image/png;base64,12345\">" },
      ];
    }
    return [];
  }),
}));

test("buildCompressionScaleSteps tries original resolution before display-scale reductions", () => {
  expect(buildCompressionScaleSteps(0.5)).toEqual([
    1,
    0.5,
    0.45,
    0.4,
    0.35,
    0.3,
    0.25,
    0.2,
    0.15,
    0.1,
  ]);
});

test("buildCompressionScaleSteps de-duplicates scales when display scale is already full size", () => {
  expect(buildCompressionScaleSteps(1)).toEqual([
    1,
    0.9,
    0.8,
    0.7,
    0.6,
    0.5,
    0.4,
    0.3,
    0.2,
  ]);
});

test("buildCompressionScaleSteps caps starting scale when original width exceeds 1920px", () => {
  const steps = buildCompressionScaleSteps(1, 3840);
  expect(steps[0]).toBeCloseTo(0.5, 5);
  expect(steps).toContain(0.45);
  expect(steps).toContain(0.2);
  expect(steps).not.toContain(1);
});

test("buildCompressionScaleSteps does not cap when original width is at most 1920px", () => {
  expect(buildCompressionScaleSteps(1, 1920)).toEqual([
    1,
    0.9,
    0.8,
    0.7,
    0.6,
    0.5,
    0.4,
    0.3,
    0.2,
  ]);
});

test("buildCompressionScaleSteps does not cap when original width is not provided", () => {
  expect(buildCompressionScaleSteps(1)[0]).toBe(1);
});

test("buildCompressionScaleSteps clamps base scale below natural scale when original width exceeds 1920px", () => {
  const steps = buildCompressionScaleSteps(0.8, 2560);
  expect(steps[0]).toBeCloseTo(0.75, 5);
  expect(steps[1]).toBeCloseTo(0.675, 5);
  expect(steps.length).toBe(9);
  expect(steps[steps.length - 1]).toBeCloseTo(0.15, 5);
});

test("collectImageTargetsByDocId extracts both markdown and HTML img tags across multiple document blocks", async () => {
  const targets = await collectImageTargetsByDocId("long-doc-123");
  expect(targets).toHaveLength(3);
  expect(targets).toEqual(expect.arrayContaining([
    expect.objectContaining({ blockId: "block-1", src: "/assets/pic1.png" }),
    expect.objectContaining({ blockId: "block-3", src: "/assets/pic2.png" }),
    expect.objectContaining({ blockId: "block-3", src: "https://example.com/pic3.jpg" }),
  ]));
});

test("prepareProcessedImage returns skipped result when image meets skip conditions", async () => {
  const fakeBlob = new Blob(["small image data"], { type: "image/png" });
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: true,
    blob: async () => fakeBlob,
  })));
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({
    width: 60,
    height: 60,
    close: vi.fn(),
  })));

  const result = await prepareProcessedImage(
    { alt: "demo", blockId: "b1", displayHeight: 60, displayWidth: 60, src: "/assets/demo.png" },
    "convert-webp",
    "comprehensive",
    undefined,
    { enabled: true, minSizeKb: 500, minDimensionPx: 100 },
  );

  expect("skipped" in result && result.skipped).toBe(true);
  expect(result.commandLabel).toBe("转为 WebP 格式");
  expect(result.original.width).toBe(60);
  expect(result.original.height).toBe(60);
});

test("addBorderToImageTarget returns skipped result when image meets skip conditions", async () => {
  const fakeBlob = new Blob(["small image data"], { type: "image/png" });
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: true,
    blob: async () => fakeBlob,
  })));
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({
    width: 80,
    height: 80,
    close: vi.fn(),
  })));

  const result = await addBorderToImageTarget(
    { alt: "demo", blockId: "b1", displayHeight: 80, displayWidth: 80, src: "/assets/demo.png" },
    undefined,
    { enabled: true, minSizeKb: 500, minDimensionPx: 100 },
  );

  expect("skipped" in result && result.skipped).toBe(true);
  expect(result.commandLabel).toBe("添加图像边框");
});

test("collectImageTargets and collectSuperBlockImageTargets deduplicate repeated blockId+src pairs", () => {
  const container = document.createElement("div");
  container.innerHTML = `
    <div data-node-id="b-1">
      <img src="/assets/dup.png">
      <img src="/assets/dup.png">
      <img src="data:image/png;base64,abc">
      <img src="/assets/vector.svg">
    </div>
    <div data-node-id="b-2"><img src="/assets/two.png"></div>
  `;

  const docTargets = collectImageTargets({ contentElement: container, element: container } as any);
  const superTargets = collectSuperBlockImageTargets(container);

  expect(docTargets.map(t => `${t.blockId}|${t.src}`)).toEqual(["b-1|/assets/dup.png", "b-2|/assets/two.png"]);
  expect(superTargets.map(t => `${t.blockId}|${t.src}`)).toEqual(["b-1|/assets/dup.png", "b-2|/assets/two.png"]);
});

test("prepareProcessedImage searches binary quality bounds for resolution-first and color-first strategies", async () => {
  const fakeBlob = new Blob([new Uint8Array(1000)], { type: "image/png" });
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: true,
    blob: async () => fakeBlob,
  })));
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({
    width: 400,
    height: 300,
    close: vi.fn(),
  })));

  const originalCreateElement = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation(((tagName: string) => {
    if (tagName === "canvas") {
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => ({
          drawImage: vi.fn(),
          getImageData: (_x: number, _y: number, w: number, h: number) => ({
            data: new Uint8ClampedArray(Math.max(1, w * h * 4)),
          }),
          putImageData: vi.fn(),
        }),
        toBlob: (cb: BlobCallback, _mime?: string, quality = 0.8) => {
          // 尺寸越小、质量越低、模拟输出字节越小
          const areaFactor = Math.max(0.1, (canvas.width * canvas.height) / (400 * 300));
          const bytes = Math.max(50, Math.round(900 * areaFactor * quality));
          cb(new Blob([new Uint8Array(bytes)], { type: "image/webp" }));
        },
      };
      return canvas as unknown as HTMLCanvasElement;
    }
    return originalCreateElement(tagName);
  }) as typeof document.createElement);

  const resFirst = await prepareProcessedImage(
    { alt: "demo", blockId: "b-1", displayHeight: 300, displayWidth: 400, src: "/assets/big.png" },
    "compress-50",
    "resolution-first",
  );
  expect("skipped" in resFirst).toBe(false);
  if (!("skipped" in resFirst)) {
    expect(resFirst.output.bytes).toBeLessThanOrEqual(500);
    expect(resFirst.output.format).toBe("webp");
  }

  const colorFirst = await prepareProcessedImage(
    { alt: "demo", blockId: "b-2", displayHeight: 300, displayWidth: 400, src: "/assets/big.png" },
    "compress-10",
    "color-first",
  );
  expect("skipped" in colorFirst).toBe(false);
  if (!("skipped" in colorFirst)) {
    expect(colorFirst.output.bytes).toBeLessThanOrEqual(100);
    expect(colorFirst.output.format).toBe("webp");
  }
});

test("prepareProcessedImage evaluates MIN_COMPRESSION_QUALITY boundary and reuses variant search on fallback", async () => {
  const fakeBlob = new Blob([new Uint8Array(1000)], { type: "image/png" });
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: true,
    blob: async () => fakeBlob,
  })));
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({
    width: 100,
    height: 100,
    close: vi.fn(),
  })));

  const encodeCalls = new Map<string, number>();
  const originalCreateElement = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation(((tagName: string) => {
    if (tagName === "canvas") {
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => ({
          drawImage: vi.fn(),
          getImageData: (_x: number, _y: number, w: number, h: number) => ({
            data: new Uint8ClampedArray(Math.max(1, w * h * 4)),
          }),
          putImageData: vi.fn(),
        }),
        toBlob: (cb: BlobCallback, _mime?: string, quality = 0.8) => {
          const key = `${canvas.width}x${canvas.height}@${quality}`;
          encodeCalls.set(key, (encodeCalls.get(key) ?? 0) + 1);
          // 仅在质量刚好为 0.05 且最低分辨率 20x20 时达标，触发 resolution-first 回退综合压缩
          const bytes = canvas.width <= 20 && quality <= 0.05 ? 90 : 800;
          cb(new Blob([new Uint8Array(bytes)], { type: "image/webp" }));
        },
      };
      return canvas as unknown as HTMLCanvasElement;
    }
    return originalCreateElement(tagName);
  }) as typeof document.createElement);

  const result = await prepareProcessedImage(
    { alt: "demo", blockId: "b-fallback", displayHeight: 100, displayWidth: 100, src: "/assets/hard.png" },
    "compress-10",
    "resolution-first",
  );

  expect("skipped" in result).toBe(false);
  if (!("skipped" in result)) {
    expect(result.output.bytes).toBe(90);
    expect(result.output.width).toBe(20);
  }
  // 原色 100x100 在 resolution-first 与 fallback 的 comprehensive 中不应重复编码（每个质量仅 1 次，除非调色板变体）
  expect(encodeCalls.get("100x100@0.3")).toBe(1);
});

