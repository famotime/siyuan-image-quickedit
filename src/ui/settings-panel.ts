import {
  COMMAND_DEFINITIONS,
  DOCUMENT_BATCH_COMMAND_DEFINITIONS,
} from "@/core/command-meta.ts";
import {
  COMMAND_ORDER,
  DEFAULT_SETTINGS,
  DEFAULT_SUPER_BLOCK_MERGE_OPTIONS,
  DOCUMENT_BATCH_COMMAND_ORDER,
  normalizeHexColor,
  normalizeNonNegativeInteger,
  type CommandId,
  type CommandToggleMap,
  type CompressionStrategy,
  type DocumentBatchCommandId,
  type DocumentBatchCommandToggleMap,
  type DocumentBatchSkipOptions,
  type PluginSettings,
  type SuperBlockMergeOptions,
} from "@/core/command-settings.ts";

export interface SettingsPanelContext {
  getSettings: () => PluginSettings;
  persistSettings: (nextSettings: Partial<PluginSettings>) => void;
}

export interface SettingsPanelBuilders {
  createCompressionStrategySelect: () => HTMLElement;
  createDocumentBatchMenuToggleGroup: () => HTMLElement;
  createImageMenuToggleGroup: () => HTMLElement;
  createLocalEditorPathInput: () => HTMLElement;
  createSuperBlockMergeOptionsGroup: () => HTMLElement;
}

const PRESET_BORDER_COLORS = ["#000000", "#4285f4", "#9e9e9e", "#e0e0e0", "#ffffff"] as const;

const COMPRESSION_STRATEGIES: ReadonlyArray<{
  desc: string;
  name: string;
  tag?: string;
  value: CompressionStrategy;
}> = [
  {
    desc: "遍历尝试分辨率与色彩所有组合，自动寻找体积最小且画质最优的平衡点，但耗时较长。",
    name: "综合比较",
    tag: "推荐",
    value: "comprehensive",
  },
  {
    desc: "保持原有色彩层次与深度，优先按比例适度缩小图像尺寸（适合大图/高分辨率截图）。",
    name: "优先压缩分辨率",
    value: "resolution-first",
  },
  {
    desc: "保持完整分辨率细节，优先通过调色板量化减少色彩深度（适合图表、文字、代码截图）。",
    name: "优先压缩颜色",
    value: "color-first",
  },
];

function createToolButton(label: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "image-quickedit-tool-btn";
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
}

function syncCheckboxVisual(checkbox: HTMLInputElement, checked: boolean): void {
  checkbox.checked = checked;
  const wrapper = checkbox.closest(".image-quickedit-setting-card, .image-quickedit-sub-checkbox");
  wrapper?.classList.toggle("is-checked", checked);
}

function buildToggleMap<TKey extends string>(keys: readonly TKey[], checked: boolean): Record<TKey, boolean> {
  return Object.fromEntries(keys.map((key) => [key, checked])) as Record<TKey, boolean>;
}

function createSwitchOptionRow(options: {
  checked: boolean;
  label: string;
  labelClassName: string;
  onChange: (checked: boolean) => void;
  rowClassName?: string;
  textClassName: string;
  title?: string;
}): { checkbox: HTMLInputElement; element: HTMLLabelElement } {
  const row = document.createElement("label");
  row.className = options.labelClassName;

  const text = document.createElement("span");
  text.className = options.textClassName;
  text.textContent = options.label;
  if (options.title) {
    text.title = options.title;
  }

  const checkbox = document.createElement("input");
  checkbox.className = "b3-switch fn__flex-center";
  checkbox.type = "checkbox";
  checkbox.checked = options.checked;
  checkbox.addEventListener("change", () => {
    options.onChange(checkbox.checked);
  });

  if (options.rowClassName === "text-first") {
    row.append(text, checkbox);
  }
  else {
    row.append(checkbox, text);
  }

  return { checkbox, element: row };
}

export function createCardCheckboxOption(options: {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}): HTMLLabelElement {
  const card = document.createElement("label");
  card.className = `image-quickedit-setting-card${options.checked ? " is-checked" : ""}`;

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = options.checked;

  const content = document.createElement("div");
  content.className = "image-quickedit-card-content";

  const title = document.createElement("span");
  title.className = "image-quickedit-card-title";
  title.textContent = options.label;
  content.appendChild(title);

  checkbox.addEventListener("change", () => {
    card.classList.toggle("is-checked", checkbox.checked);
    options.onChange(checkbox.checked);
  });

  card.append(checkbox, content);
  return card;
}

function createNumberInputColControl(options: {
  affix: string;
  initialValue: number;
  label: string;
  onChange: (value: number) => void;
}): { element: HTMLElement; syncValue: (value: number) => void } {
  const col = document.createElement("div");
  col.className = "image-quickedit-param-col";

  const label = document.createElement("span");
  label.className = "image-quickedit-param-label";
  label.textContent = `${options.label}（${options.affix}）`;

  const affixWrapper = document.createElement("div");
  affixWrapper.className = "image-quickedit-input-affix";

  const input = document.createElement("input");
  input.className = "b3-text-field fn__block";
  input.type = "number";
  input.min = "0";
  input.step = "1";
  const initialNormalized = normalizeNonNegativeInteger(options.initialValue, 0);
  let lastSavedValue = initialNormalized;
  input.value = String(initialNormalized);

  const affix = document.createElement("span");
  affix.className = "image-quickedit-affix-text";
  affix.textContent = options.affix;

  const save = () => {
    const normalized = normalizeNonNegativeInteger(input.value, 0);
    input.value = String(normalized);
    if (normalized === lastSavedValue) {
      return;
    }

    lastSavedValue = normalized;
    options.onChange(normalized);
  };

  input.addEventListener("change", save);
  input.addEventListener("blur", save);

  affixWrapper.append(input, affix);
  col.append(label, affixWrapper);
  return {
    element: col,
    syncValue: (value: number) => {
      const normalized = normalizeNonNegativeInteger(value, 0);
      lastSavedValue = normalized;
      input.value = String(normalized);
    },
  };
}

export function createSettingParamNumberCol(options: {
  affix: string;
  initialValue: number;
  label: string;
  onChange: (value: number) => void;
}): HTMLElement {
  return createNumberInputColControl(options).element;
}

export function createSettingColorPaletteRow(options: {
  initialValue: string;
  label: string;
  onChange: (value: string) => void;
}): HTMLElement {
  const row = document.createElement("div");
  row.className = "image-quickedit-color-row";

  const pickerBox = document.createElement("div");
  pickerBox.className = "image-quickedit-color-picker-box";

  const label = document.createElement("span");
  label.className = "image-quickedit-param-label";
  label.textContent = options.label;

  const initialColor = normalizeHexColor(options.initialValue, DEFAULT_SUPER_BLOCK_MERGE_OPTIONS.borderColor);

  const preview = document.createElement("div");
  preview.className = "image-quickedit-color-preview";
  preview.title = "点击打开调色板选取颜色";
  preview.style.backgroundColor = initialColor;

  const colorInput = document.createElement("input");
  colorInput.type = "color";
  colorInput.className = "image-quickedit-hidden-color-input";
  colorInput.value = initialColor;

  const hexInput = document.createElement("input");
  hexInput.type = "text";
  hexInput.className = "b3-text-field image-quickedit-color-hex-input";
  hexInput.maxLength = 7;
  hexInput.spellcheck = false;
  hexInput.value = initialColor.toUpperCase();
  hexInput.title = "可直接输入十六进制颜色代码（如 #D5D5D8）";

  let lastSavedColor = initialColor;

  const updateColor = (newVal: string) => {
    const normalized = normalizeHexColor(newVal, DEFAULT_SUPER_BLOCK_MERGE_OPTIONS.borderColor);
    colorInput.value = normalized;
    preview.style.backgroundColor = normalized;
    hexInput.value = normalized.toUpperCase();
    if (normalized === lastSavedColor) {
      return;
    }

    lastSavedColor = normalized;
    options.onChange(normalized);
  };

  const triggerColorPicker = () => {
    try {
      const pickerInput = colorInput as HTMLInputElement & { showPicker?: () => void };
      if (typeof pickerInput.showPicker === "function") {
        pickerInput.showPicker();
        return;
      }
    }
    catch {
      // ignore
    }
    colorInput.click();
  };

  colorInput.addEventListener("click", event => event.stopPropagation());
  preview.addEventListener("click", triggerColorPicker);

  colorInput.addEventListener("input", () => {
    preview.style.backgroundColor = colorInput.value;
    hexInput.value = colorInput.value.toUpperCase();
  });
  colorInput.addEventListener("change", () => updateColor(colorInput.value));

  const handleHexInputChange = () => updateColor(hexInput.value);
  hexInput.addEventListener("change", handleHexInputChange);
  hexInput.addEventListener("blur", handleHexInputChange);
  hexInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      handleHexInputChange();
      hexInput.blur();
    }
  });

  preview.appendChild(colorInput);
  pickerBox.append(label, preview, hexInput);

  const rightBox = document.createElement("div");
  rightBox.className = "image-quickedit-color-right-box";

  const swatches = document.createElement("div");
  swatches.className = "image-quickedit-color-swatches";

  for (const color of PRESET_BORDER_COLORS) {
    const swatch = document.createElement("div");
    swatch.className = "image-quickedit-color-swatch";
    swatch.style.backgroundColor = color;
    swatch.title = color;
    swatch.addEventListener("click", () => updateColor(color));
    swatches.appendChild(swatch);
  }

  rightBox.append(swatches);
  row.append(pickerBox, rightBox);
  return row;
}

export function createSettingsPanelBuilders(context: SettingsPanelContext): SettingsPanelBuilders {
  const persistSuperBlockMergeOptions = (nextOptions: Partial<SuperBlockMergeOptions>): void => {
    context.persistSettings({
      superBlockMergeOptions: {
        ...context.getSettings().superBlockMergeOptions,
        ...nextOptions,
      },
    });
  };

  const persistDocumentBatchSkipOptions = (nextOptions: Partial<DocumentBatchSkipOptions>): void => {
    context.persistSettings({
      documentBatchSkipOptions: {
        ...context.getSettings().documentBatchSkipOptions,
        ...nextOptions,
      },
    });
  };

  const createDocumentBatchMenuToggleGroup = (): HTMLElement => {
    const wrapper = document.createElement("div");
    wrapper.className = "image-quickedit-setting-group";

    const insertCheckboxes: HTMLInputElement[] = [];
    const replaceCheckboxes: HTMLInputElement[] = [];

    const grid = document.createElement("div");
    grid.className = "image-quickedit-batch-grid";

    const currentSettings = context.getSettings();
    for (const commandId of DOCUMENT_BATCH_COMMAND_ORDER) {
      const card = document.createElement("div");
      card.className = "image-quickedit-batch-card";

      const title = document.createElement("span");
      title.className = "image-quickedit-batch-title";
      title.textContent = DOCUMENT_BATCH_COMMAND_DEFINITIONS[commandId].insertBatchLabel.replace("（新增）", "");
      card.appendChild(title);

      const toggles = document.createElement("div");
      toggles.className = "image-quickedit-batch-toggles";

      const createBatchCheckbox = (mode: "insert" | "replace", text: string) => {
        const settingKey = mode === "insert" ? "documentInsertMenuCommands" : "documentReplaceMenuCommands";
        const isChecked = Boolean(currentSettings[settingKey][commandId]);
        const label = document.createElement("label");
        label.className = `image-quickedit-sub-checkbox is-${mode}${isChecked ? " is-checked" : ""}`;

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = isChecked;
        checkbox.dataset.commandId = commandId;
        checkbox.dataset.mode = mode;

        const span = document.createElement("span");
        span.textContent = text;

        checkbox.addEventListener("change", () => {
          label.classList.toggle("is-checked", checkbox.checked);
          const latest = context.getSettings();
          context.persistSettings({
            [settingKey]: {
              ...latest[settingKey],
              [commandId]: checkbox.checked,
            },
          });
        });

        label.append(checkbox, span);
        return { checkbox, label };
      };

      const insertToggle = createBatchCheckbox("insert", "新增");
      const replaceToggle = createBatchCheckbox("replace", "替换");
      insertCheckboxes.push(insertToggle.checkbox);
      replaceCheckboxes.push(replaceToggle.checkbox);

      toggles.append(insertToggle.label, replaceToggle.label);
      card.appendChild(toggles);
      grid.appendChild(card);
    }

    const skipPanel = document.createElement("div");
    skipPanel.className = "image-quickedit-batch-skip-panel";

    const skipHeader = document.createElement("div");
    skipHeader.className = "image-quickedit-skip-header";

    const paramRow = document.createElement("div");
    paramRow.className = "image-quickedit-param-row";

    const skipOptions = currentSettings.documentBatchSkipOptions;
    const sizeColControl = createNumberInputColControl({
      affix: "KB",
      initialValue: skipOptions.minSizeKb,
      label: "文件大小小于",
      onChange: value => persistDocumentBatchSkipOptions({ minSizeKb: value }),
    });

    const dimensionColControl = createNumberInputColControl({
      affix: "px",
      initialValue: skipOptions.minDimensionPx,
      label: "宽或高之一小于",
      onChange: value => persistDocumentBatchSkipOptions({ minDimensionPx: value }),
    });

    const updateDisabledState = (enabled: boolean) => {
      sizeColControl.element.querySelectorAll<HTMLInputElement>("input").forEach(input => (input.disabled = !enabled));
      dimensionColControl.element.querySelectorAll<HTMLInputElement>("input").forEach(input => (input.disabled = !enabled));
      paramRow.style.opacity = enabled ? "1" : "0.5";
      paramRow.style.pointerEvents = enabled ? "auto" : "none";
    };

    const skipSwitchRow = createSwitchOptionRow({
      checked: skipOptions.enabled,
      label: "跳过无需处理的图片",
      labelClassName: "image-quickedit-switch-container",
      onChange: (checked) => {
        persistDocumentBatchSkipOptions({ enabled: checked });
        updateDisabledState(checked);
      },
      textClassName: "image-quickedit-switch-status",
    });

    skipHeader.appendChild(skipSwitchRow.element);

    const skipHint = document.createElement("div");
    skipHint.className = "image-quickedit-setting-hint";
    skipHint.textContent = "批量处理时，若图片文件大小小于设定值，或宽高之一小于设定值，则跳过不处理（设为 0 表示不限制）。";

    paramRow.append(sizeColControl.element, dimensionColControl.element);
    updateDisabledState(skipOptions.enabled);
    skipPanel.append(skipHeader, skipHint, paramRow);

    const applyModeBatchToggle = (mode: "insert" | "replace", checked: boolean) => {
      const checkboxes = mode === "insert" ? insertCheckboxes : replaceCheckboxes;
      const settingKey = mode === "insert" ? "documentInsertMenuCommands" : "documentReplaceMenuCommands";
      for (const checkbox of checkboxes) {
        syncCheckboxVisual(checkbox, checked);
      }
      context.persistSettings({
        [settingKey]: buildToggleMap(DOCUMENT_BATCH_COMMAND_ORDER, checked) as DocumentBatchCommandToggleMap,
      });
    };

    const toolbar = document.createElement("div");
    toolbar.className = "image-quickedit-toolbar";
    toolbar.append(
      createToolButton("全选新增", () => applyModeBatchToggle("insert", true)),
      createToolButton("清空新增", () => applyModeBatchToggle("insert", false)),
      createToolButton("全选替换", () => applyModeBatchToggle("replace", true)),
      createToolButton("清空替换", () => applyModeBatchToggle("replace", false)),
      createToolButton("恢复默认", () => {
        for (const checkbox of insertCheckboxes) {
          const id = checkbox.dataset.commandId as DocumentBatchCommandId;
          syncCheckboxVisual(checkbox, Boolean(DEFAULT_SETTINGS.documentInsertMenuCommands[id]));
        }
        for (const checkbox of replaceCheckboxes) {
          const id = checkbox.dataset.commandId as DocumentBatchCommandId;
          syncCheckboxVisual(checkbox, Boolean(DEFAULT_SETTINGS.documentReplaceMenuCommands[id]));
        }

        const defaultSkip = DEFAULT_SETTINGS.documentBatchSkipOptions;
        syncCheckboxVisual(skipSwitchRow.checkbox, defaultSkip.enabled);
        sizeColControl.syncValue(defaultSkip.minSizeKb);
        dimensionColControl.syncValue(defaultSkip.minDimensionPx);
        updateDisabledState(defaultSkip.enabled);

        context.persistSettings({
          documentBatchSkipOptions: { ...defaultSkip },
          documentInsertMenuCommands: { ...DEFAULT_SETTINGS.documentInsertMenuCommands },
          documentReplaceMenuCommands: { ...DEFAULT_SETTINGS.documentReplaceMenuCommands },
        });
      }),
    );

    wrapper.append(toolbar, grid, skipPanel);
    return wrapper;
  };

  const createImageMenuToggleGroup = (): HTMLElement => {
    const wrapper = document.createElement("div");
    wrapper.className = "image-quickedit-setting-group";

    const grid = document.createElement("div");
    grid.className = "image-quickedit-setting-grid";

    const settings = context.getSettings();
    const commandCheckboxes = new Map<CommandId, HTMLInputElement>();

    for (const commandId of COMMAND_ORDER) {
      const card = createCardCheckboxOption({
        checked: settings.imageMenuCommands[commandId],
        label: COMMAND_DEFINITIONS[commandId].label,
        onChange: (checked) => {
          const current = context.getSettings();
          context.persistSettings({
            imageMenuCommands: {
              ...current.imageMenuCommands,
              [commandId]: checked,
            },
          });
        },
      });
      const checkbox = card.querySelector("input");
      if (checkbox) {
        commandCheckboxes.set(commandId, checkbox);
      }
      grid.appendChild(card);
    }

    const addBorderCard = createCardCheckboxOption({
      checked: settings.showAddImageBorderMenuItem,
      label: "添加图像边框",
      onChange: (checked) => {
        context.persistSettings({
          showAddImageBorderMenuItem: checked,
        });
      },
    });

    const superBlockMergeCard = createCardCheckboxOption({
      checked: settings.showSuperBlockMergeMenuItem,
      label: "超级块图片合并",
      onChange: (checked) => {
        context.persistSettings({
          showSuperBlockMergeMenuItem: checked,
        });
      },
    });

    grid.append(addBorderCard, superBlockMergeCard);

    const notificationRow = document.createElement("div");
    notificationRow.className = "image-quickedit-notification-row";
    const notificationSwitch = createSwitchOptionRow({
      checked: settings.showImageInfoNotification,
      label: "右键显示图片信息通知",
      labelClassName: "image-quickedit-switch-container",
      onChange: (checked) => {
        context.persistSettings({
          showImageInfoNotification: checked,
        });
      },
      textClassName: "image-quickedit-switch-status",
    });
    notificationRow.appendChild(notificationSwitch.element);

    const addBorderCheckbox = addBorderCard.querySelector("input");
    const superBlockMergeCheckbox = superBlockMergeCard.querySelector("input");

    const applyAllImageToggles = (checked: boolean) => {
      for (const checkbox of commandCheckboxes.values()) {
        syncCheckboxVisual(checkbox, checked);
      }
      if (addBorderCheckbox) {
        syncCheckboxVisual(addBorderCheckbox, checked);
      }
      if (superBlockMergeCheckbox) {
        syncCheckboxVisual(superBlockMergeCheckbox, checked);
      }

      context.persistSettings({
        imageMenuCommands: buildToggleMap(COMMAND_ORDER, checked) as CommandToggleMap,
        showAddImageBorderMenuItem: checked,
        showSuperBlockMergeMenuItem: checked,
      });
    };

    const toolbar = document.createElement("div");
    toolbar.className = "image-quickedit-toolbar";
    toolbar.append(
      createToolButton("全选", () => applyAllImageToggles(true)),
      createToolButton("取消全选", () => applyAllImageToggles(false)),
      createToolButton("恢复默认", () => {
        for (const [commandId, checkbox] of commandCheckboxes) {
          syncCheckboxVisual(checkbox, Boolean(DEFAULT_SETTINGS.imageMenuCommands[commandId]));
        }
        if (addBorderCheckbox) {
          syncCheckboxVisual(addBorderCheckbox, DEFAULT_SETTINGS.showAddImageBorderMenuItem);
        }
        if (superBlockMergeCheckbox) {
          syncCheckboxVisual(superBlockMergeCheckbox, DEFAULT_SETTINGS.showSuperBlockMergeMenuItem);
        }
        syncCheckboxVisual(notificationSwitch.checkbox, DEFAULT_SETTINGS.showImageInfoNotification);

        context.persistSettings({
          imageMenuCommands: { ...DEFAULT_SETTINGS.imageMenuCommands },
          showAddImageBorderMenuItem: DEFAULT_SETTINGS.showAddImageBorderMenuItem,
          showImageInfoNotification: DEFAULT_SETTINGS.showImageInfoNotification,
          showSuperBlockMergeMenuItem: DEFAULT_SETTINGS.showSuperBlockMergeMenuItem,
        });
      }),
    );

    wrapper.append(toolbar, grid, notificationRow);
    return wrapper;
  };

  const createLocalEditorPathInput = (): HTMLElement => {
    const wrapper = document.createElement("div");
    wrapper.className = "image-quickedit-setting-path";

    const inputWrapper = document.createElement("div");
    inputWrapper.className = "image-quickedit-input-wrapper";

    const input = document.createElement("input");
    input.className = "b3-text-field fn__block";
    input.placeholder = "例如：C:\\Program Files\\paint.net\\PaintDotNet.exe";
    input.spellcheck = false;
    input.type = "text";
    input.value = context.getSettings().localEditorPath;

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "image-quickedit-input-clear";
    clearBtn.textContent = "✕";
    clearBtn.title = "清空路径";
    clearBtn.style.display = input.value ? "flex" : "none";

    const savePath = () => {
      const nextPath = input.value.trim();
      if (nextPath === context.getSettings().localEditorPath) {
        return;
      }

      context.persistSettings({
        localEditorPath: nextPath,
      });
    };

    input.addEventListener("input", () => {
      clearBtn.style.display = input.value ? "flex" : "none";
    });
    clearBtn.addEventListener("click", () => {
      input.value = "";
      clearBtn.style.display = "none";
      savePath();
      input.focus();
    });

    input.addEventListener("change", savePath);
    input.addEventListener("blur", savePath);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        savePath();
      }
    });

    inputWrapper.append(input, clearBtn);

    const hint = document.createElement("div");
    hint.className = "image-quickedit-setting-hint";
    hint.textContent = "可执行文件完整路径，不含外层引号。配置后可在图片右键菜单直接调用此软件编辑。";

    wrapper.append(inputWrapper, hint);
    return wrapper;
  };

  const createSuperBlockMergeOptionsGroup = (): HTMLElement => {
    const panel = document.createElement("div");
    panel.className = "image-quickedit-param-panel";
    const settings = context.getSettings();

    const row1 = document.createElement("div");
    row1.className = "image-quickedit-param-row";

    const gapCol = createSettingParamNumberCol({
      affix: "px",
      initialValue: settings.superBlockMergeOptions.gapPx,
      label: "图片间距",
      onChange: value => persistSuperBlockMergeOptions({ gapPx: value }),
    });

    const borderWidthCol = createSettingParamNumberCol({
      affix: "px",
      initialValue: settings.superBlockMergeOptions.borderWidthPx,
      label: "图片边框宽度",
      onChange: value => persistSuperBlockMergeOptions({ borderWidthPx: value }),
    });

    row1.append(gapCol, borderWidthCol);

    const row2 = createSettingColorPaletteRow({
      initialValue: settings.superBlockMergeOptions.borderColor,
      label: "边框颜色",
      onChange: value => persistSuperBlockMergeOptions({ borderColor: value }),
    });

    const row3 = createSwitchOptionRow({
      checked: settings.superBlockMergeOptions.cropToSameHeight,
      label: "裁剪一致高度（以合并块中最小高度为准）",
      labelClassName: "image-quickedit-crop-option",
      onChange: checked => persistSuperBlockMergeOptions({ cropToSameHeight: checked }),
      rowClassName: "text-first",
      textClassName: "image-quickedit-crop-desc",
    }).element;

    const row4 = createSwitchOptionRow({
      checked: settings.superBlockMergeBackupEnabled,
      label: "合并后备份原超级块到子文档",
      labelClassName: "image-quickedit-crop-option",
      onChange: checked => context.persistSettings({ superBlockMergeBackupEnabled: checked }),
      rowClassName: "text-first",
      textClassName: "image-quickedit-crop-desc",
      title: "开启后：合并图替换原超级块，原超级块（含图片）先完整备份为当前文档下的新子文档",
    }).element;

    panel.append(row1, row2, row3, row4);
    return panel;
  };

  const createCompressionStrategySelect = (): HTMLElement => {
    const wrapper = document.createElement("div");
    wrapper.className = "image-quickedit-setting-group";

    const cardsContainer = document.createElement("div");
    cardsContainer.className = "image-quickedit-strategy-cards";

    const cardElements: HTMLElement[] = [];
    const currentStrategy = context.getSettings().compressionStrategy;

    const updateActiveState = (selectedVal: CompressionStrategy) => {
      COMPRESSION_STRATEGIES.forEach((strat, idx) => {
        cardElements[idx]?.classList.toggle("is-active", strat.value === selectedVal);
      });
    };

    for (const strat of COMPRESSION_STRATEGIES) {
      const card = document.createElement("div");
      card.className = `image-quickedit-strategy-card${currentStrategy === strat.value ? " is-active" : ""}`;

      const radio = document.createElement("div");
      radio.className = "image-quickedit-strategy-radio";

      const body = document.createElement("div");
      body.className = "image-quickedit-strategy-body";

      const header = document.createElement("div");
      header.className = "image-quickedit-strategy-header";

      const name = document.createElement("span");
      name.className = "image-quickedit-strategy-name";
      name.textContent = strat.name;
      header.appendChild(name);

      if (strat.tag) {
        const tag = document.createElement("span");
        tag.className = "image-quickedit-strategy-tag";
        tag.textContent = strat.tag;
        header.appendChild(tag);
      }

      const desc = document.createElement("div");
      desc.className = "image-quickedit-strategy-desc";
      desc.textContent = strat.desc;

      body.append(header, desc);
      card.append(radio, body);

      card.addEventListener("click", () => {
        if (context.getSettings().compressionStrategy === strat.value) {
          return;
        }
        updateActiveState(strat.value);
        context.persistSettings({
          compressionStrategy: strat.value,
        });
      });

      cardElements.push(card);
      cardsContainer.appendChild(card);
    }

    wrapper.append(cardsContainer);
    return wrapper;
  };

  return {
    createCompressionStrategySelect,
    createDocumentBatchMenuToggleGroup,
    createImageMenuToggleGroup,
    createLocalEditorPathInput,
    createSuperBlockMergeOptionsGroup,
  };
}
