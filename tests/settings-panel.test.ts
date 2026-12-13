// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";

import { mergeSettings, type PluginSettings } from "../src/core/command-settings.ts";
import { createSettingColorPaletteRow, createSettingsPanelBuilders } from "../src/ui/settings-panel.ts";

afterEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = "";
});

function createPanelHarness(initial?: Partial<PluginSettings>) {
  let settings = mergeSettings(initial as any);
  const persistSpy = vi.fn((next: Partial<PluginSettings>) => {
    settings = mergeSettings({
      ...settings,
      ...next,
    });
  });

  const builders = createSettingsPanelBuilders({
    getSettings: () => settings,
    persistSettings: persistSpy,
  });

  return {
    builders,
    getSettings: () => settings,
    persistSpy,
  };
}

test("createImageMenuToggleGroup includes add-border, super block merge, notification toggles, and reset", () => {
  const { builders, getSettings, persistSpy } = createPanelHarness();
  const wrapper = builders.createImageMenuToggleGroup();

  const labels = Array.from(wrapper.querySelectorAll("label"));
  const addBorderOption = labels.find(label => label.textContent?.includes("添加图像边框"));
  const mergeOption = labels.find(label => label.textContent?.includes("超级块图片合并"));
  const addBorderCheckbox = addBorderOption?.querySelector("input") as HTMLInputElement;
  const mergeCheckbox = mergeOption?.querySelector("input") as HTMLInputElement;

  expect(addBorderCheckbox.checked).toBe(false);
  expect(mergeCheckbox.checked).toBe(true);

  addBorderCheckbox.checked = true;
  addBorderCheckbox.dispatchEvent(new Event("change"));
  mergeCheckbox.checked = false;
  mergeCheckbox.dispatchEvent(new Event("change"));

  expect(getSettings().showAddImageBorderMenuItem).toBe(true);
  expect(getSettings().showSuperBlockMergeMenuItem).toBe(false);

  const notificationCheckbox = wrapper.querySelector(".image-quickedit-notification-row input") as HTMLInputElement;
  expect(notificationCheckbox.checked).toBe(false);
  notificationCheckbox.checked = true;
  notificationCheckbox.dispatchEvent(new Event("change"));

  expect(getSettings().showImageInfoNotification).toBe(true);
  expect(persistSpy).toHaveBeenCalled();

  const resetBtn = wrapper.querySelector(".image-quickedit-toolbar .image-quickedit-tool-btn:last-child") as HTMLButtonElement;
  resetBtn.click();
  expect(getSettings().showAddImageBorderMenuItem).toBe(false);
  expect(getSettings().showSuperBlockMergeMenuItem).toBe(true);
  expect(getSettings().showImageInfoNotification).toBe(false);
});

test("createImageMenuToggleGroup supports selectAll, unselectAll, and reset defaults in a single persist call", () => {
  const { builders, getSettings, persistSpy } = createPanelHarness();
  const wrapper = builders.createImageMenuToggleGroup();
  const toolBtns = Array.from(wrapper.querySelectorAll(".image-quickedit-tool-btn")) as HTMLButtonElement[];
  const selectAllBtn = toolBtns.find(btn => btn.textContent === "全选");
  const unselectAllBtn = toolBtns.find(btn => btn.textContent === "取消全选");
  const resetBtn = toolBtns.find(btn => btn.textContent === "恢复默认");
  const cardCheckboxes = Array.from(wrapper.querySelectorAll<HTMLInputElement>(".image-quickedit-setting-card input[type='checkbox']"));

  selectAllBtn?.click();
  expect(cardCheckboxes.every(cb => cb.checked)).toBe(true);
  expect(getSettings().imageMenuCommands["compress-75"]).toBe(true);
  expect(getSettings().showAddImageBorderMenuItem).toBe(true);
  expect(getSettings().showSuperBlockMergeMenuItem).toBe(true);
  expect(persistSpy).toHaveBeenCalledTimes(1);

  unselectAllBtn?.click();
  expect(cardCheckboxes.every(cb => !cb.checked)).toBe(true);
  expect(getSettings().imageMenuCommands["convert-webp"]).toBe(false);
  expect(getSettings().showAddImageBorderMenuItem).toBe(false);
  expect(getSettings().showSuperBlockMergeMenuItem).toBe(false);
  expect(persistSpy).toHaveBeenCalledTimes(2);

  resetBtn?.click();
  expect(getSettings().imageMenuCommands["convert-webp"]).toBe(true);
  expect(getSettings().imageMenuCommands["compress-75"]).toBe(false);
  expect(getSettings().showAddImageBorderMenuItem).toBe(false);
  expect(getSettings().showSuperBlockMergeMenuItem).toBe(true);
  expect(persistSpy).toHaveBeenCalledTimes(3);
});

test("createDocumentBatchMenuToggleGroup manages insert/replace toggles and skip options panel", () => {
  const { builders, getSettings, persistSpy } = createPanelHarness();
  const wrapper = builders.createDocumentBatchMenuToggleGroup();
  const cards = Array.from(wrapper.querySelectorAll(".image-quickedit-batch-card")) as HTMLElement[];
  expect(cards).toHaveLength(6);

  const borderCard = cards.find(card => card.querySelector(".image-quickedit-batch-title")?.textContent?.includes("全部图片添加边框"));
  const insertCheckbox = borderCard?.querySelector('input[data-mode="insert"]') as HTMLInputElement;
  const replaceCheckbox = borderCard?.querySelector('input[data-mode="replace"]') as HTMLInputElement;

  insertCheckbox.checked = true;
  insertCheckbox.dispatchEvent(new Event("change"));
  replaceCheckbox.checked = true;
  replaceCheckbox.dispatchEvent(new Event("change"));

  expect(getSettings().documentInsertMenuCommands["add-border"]).toBe(true);
  expect(getSettings().documentReplaceMenuCommands["add-border"]).toBe(true);

  const buttons = Array.from(wrapper.querySelectorAll(".image-quickedit-tool-btn")) as HTMLButtonElement[];
  buttons.find(b => b.textContent === "全选新增")?.click();
  expect(cards.every(card => (card.querySelector('input[data-mode="insert"]') as HTMLInputElement).checked)).toBe(true);

  buttons.find(b => b.textContent === "清空新增")?.click();
  expect(cards.every(card => !(card.querySelector('input[data-mode="insert"]') as HTMLInputElement).checked)).toBe(true);

  buttons.find(b => b.textContent === "全选替换")?.click();
  expect(cards.every(card => (card.querySelector('input[data-mode="replace"]') as HTMLInputElement).checked)).toBe(true);

  buttons.find(b => b.textContent === "清空替换")?.click();
  expect(cards.every(card => !(card.querySelector('input[data-mode="replace"]') as HTMLInputElement).checked)).toBe(true);

  const skipPanel = wrapper.querySelector(".image-quickedit-batch-skip-panel") as HTMLElement;
  const switchInput = skipPanel.querySelector("input[type='checkbox']") as HTMLInputElement;
  const [sizeInput, dimensionInput] = Array.from(skipPanel.querySelectorAll<HTMLInputElement>("input[type='number']"));

  switchInput.checked = false;
  switchInput.dispatchEvent(new Event("change"));
  sizeInput.value = "200";
  sizeInput.dispatchEvent(new Event("change"));
  dimensionInput.value = "80";
  dimensionInput.dispatchEvent(new Event("change"));

  expect(getSettings().documentBatchSkipOptions).toEqual({
    enabled: false,
    minSizeKb: 200,
    minDimensionPx: 80,
  });

  persistSpy.mockClear();
  buttons.find(b => b.textContent === "恢复默认")?.click();
  expect(persistSpy).toHaveBeenCalledTimes(1);
  expect(getSettings().documentBatchSkipOptions).toEqual({
    enabled: true,
    minSizeKb: 300,
    minDimensionPx: 100,
  });
  expect(getSettings().documentInsertMenuCommands["convert-webp"]).toBe(true);
  expect(getSettings().documentInsertMenuCommands["add-border"]).toBe(false);
});

test("createSettingColorPaletteRow normalizes short hex, updates swatches, and opens color picker", () => {
  const onChange = vi.fn();
  const row = createSettingColorPaletteRow({
    initialValue: "#abc",
    label: "边框颜色",
    onChange,
  });

  const preview = row.querySelector(".image-quickedit-color-preview") as HTMLElement;
  const hexInput = row.querySelector(".image-quickedit-color-hex-input") as HTMLInputElement;
  const colorInput = row.querySelector(".image-quickedit-hidden-color-input") as HTMLInputElement;
  const swatches = Array.from(row.querySelectorAll(".image-quickedit-color-swatch")) as HTMLElement[];

  expect(hexInput.value).toBe("#AABBCC");
  expect(colorInput.value).toBe("#aabbcc");
  expect(swatches).toHaveLength(5);

  swatches[1]?.click();
  expect(onChange).toHaveBeenLastCalledWith("#4285f4");
  expect(hexInput.value).toBe("#4285F4");

  hexInput.value = "#ff5500";
  hexInput.dispatchEvent(new Event("change"));
  expect(onChange).toHaveBeenLastCalledWith("#ff5500");
  expect(preview.style.backgroundColor).toBe("rgb(255, 85, 0)");

  const clickSpy = vi.spyOn(colorInput, "click");
  preview.click();
  expect(clickSpy).toHaveBeenCalledTimes(1);
});

test("createSuperBlockMergeOptionsGroup persists numeric, color, crop, and backup options", () => {
  const { builders, getSettings } = createPanelHarness();
  const wrapper = builders.createSuperBlockMergeOptionsGroup();
  const inputs = Array.from(wrapper.querySelectorAll("input")) as HTMLInputElement[];
  const numberInputs = inputs.filter(input => input.type === "number");
  const gapInput = numberInputs[0];
  const borderWidthInput = numberInputs[1];
  const colorInput = inputs.find(input => input.type === "color") as HTMLInputElement;
  const checkboxes = inputs.filter(input => input.type === "checkbox");
  const cropCheckbox = checkboxes[0];
  const backupCheckbox = checkboxes[1];

  gapInput.value = "-5";
  gapInput.dispatchEvent(new Event("change"));
  expect(gapInput.value).toBe("0");

  gapInput.value = "6";
  gapInput.dispatchEvent(new Event("change"));
  borderWidthInput.value = "4";
  borderWidthInput.dispatchEvent(new Event("change"));
  colorInput.value = "#00ff88";
  colorInput.dispatchEvent(new Event("change"));
  cropCheckbox.checked = true;
  cropCheckbox.dispatchEvent(new Event("change"));
  backupCheckbox.checked = true;
  backupCheckbox.dispatchEvent(new Event("change"));

  expect(getSettings().superBlockMergeOptions).toEqual({
    borderColor: "#00ff88",
    borderWidthPx: 4,
    gapPx: 6,
    cropToSameHeight: true,
  });
  expect(getSettings().superBlockMergeBackupEnabled).toBe(true);
});

test("createCompressionStrategySelect updates active card and persists strategy", () => {
  const { builders, getSettings } = createPanelHarness();
  const wrapper = builders.createCompressionStrategySelect();
  const cards = Array.from(wrapper.querySelectorAll(".image-quickedit-strategy-card")) as HTMLElement[];
  expect(cards).toHaveLength(3);

  cards[1].click();
  expect(getSettings().compressionStrategy).toBe("resolution-first");
  expect(cards[1].classList.contains("is-active")).toBe(true);

  cards[2].click();
  expect(getSettings().compressionStrategy).toBe("color-first");
  expect(cards[2].classList.contains("is-active")).toBe(true);
  expect(cards[1].classList.contains("is-active")).toBe(false);
});

test("createLocalEditorPathInput trims path and clear button resets input", () => {
  const { builders, getSettings } = createPanelHarness({
    localEditorPath: "C:\\Windows\\notepad.exe",
  });
  const wrapper = builders.createLocalEditorPathInput();
  const input = wrapper.querySelector("input") as HTMLInputElement;
  const clearBtn = wrapper.querySelector(".image-quickedit-input-clear") as HTMLButtonElement;

  expect(input.value).toBe("C:\\Windows\\notepad.exe");
  expect(clearBtn.style.display).not.toBe("none");

  clearBtn.click();
  expect(input.value).toBe("");
  expect(getSettings().localEditorPath).toBe("");
  expect(clearBtn.style.display).toBe("none");
});

test("number and color inputs avoid redundant onChange callbacks on unchanged blur or Enter+blur", () => {
  const colorOnChange = vi.fn();
  const row = createSettingColorPaletteRow({
    initialValue: "#123456",
    label: "边框颜色",
    onChange: colorOnChange,
  });
  const hexInput = row.querySelector(".image-quickedit-color-hex-input") as HTMLInputElement;

  hexInput.dispatchEvent(new Event("blur"));
  expect(colorOnChange).not.toHaveBeenCalled();

  hexInput.value = "#abcdef";
  hexInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  hexInput.dispatchEvent(new Event("blur"));
  expect(colorOnChange).toHaveBeenCalledTimes(1);
  expect(colorOnChange).toHaveBeenCalledWith("#abcdef");

  const { builders, persistSpy } = createPanelHarness();
  const wrapper = builders.createSuperBlockMergeOptionsGroup();
  const gapInput = wrapper.querySelector("input[type='number']") as HTMLInputElement;

  gapInput.dispatchEvent(new Event("blur"));
  expect(persistSpy).not.toHaveBeenCalled();

  gapInput.value = "12";
  gapInput.dispatchEvent(new Event("change"));
  gapInput.dispatchEvent(new Event("blur"));
  expect(persistSpy).toHaveBeenCalledTimes(1);
});
