import type { IEventBusMap } from "siyuan";
import {
  Plugin,
  Setting,
  showMessage,
} from "siyuan";

import "@/index.scss";
import {
  DEFAULT_SETTINGS,
  type PluginSettings,
  mergeSettings,
} from "@/core/command-settings.ts";
import { ensurePluginSetting } from "@/core/plugin-setting.ts";
import type { PowerButtonsCommandProvider } from "@/core/power-buttons-provider-types.ts";
import { ExecutionController } from "@/plugin/execution-controller.ts";
import { MenuController } from "@/plugin/menu-controller.ts";
import { PowerButtonsController } from "@/plugin/power-buttons-controller.ts";
import { createSettingsPanelBuilders } from "@/ui/settings-panel.ts";
import PluginInfo from "@/../plugin.json";

const SETTINGS_STORAGE = "settings.json";

export default class SiyuanImageQuickEditPlugin extends Plugin {
  private settings: PluginSettings = DEFAULT_SETTINGS;
  private isSavingSettings = false;
  private pendingSettingsSave = false;
  private unloaded = false;

  private readonly settingsPanelBuilders = createSettingsPanelBuilders({
    getSettings: () => this.settings,
    persistSettings: nextSettings => this.persistSettings(nextSettings),
  });

  private readonly executionController = new ExecutionController({
    getSettings: () => this.settings,
    onContentMutated: () => this.menuController.invalidateImageInfoCache(),
  });

  private readonly menuController = new MenuController({
    execution: this.executionController,
    getSettings: () => this.settings,
  });

  private readonly powerButtonsController = new PowerButtonsController({
    execution: this.executionController,
    pluginVersion: PluginInfo.version,
  });

  private readonly onImageMenu = (event: CustomEvent<IEventBusMap["open-menu-image"]>) => {
    this.menuController.decorateImageMenu(event.detail);
  };

  private readonly onBlockIcon = (event: CustomEvent<IEventBusMap["click-blockicon"]>) => {
    this.menuController.decorateBlockIconMenu(event.detail);
  };

  private readonly onEditorTitleIcon = (event: CustomEvent<IEventBusMap["click-editortitleicon"]>) => {
    this.menuController.decorateDocumentMenu(event.detail.protyle, event.detail.menu, event.detail.data);
  };

  public readonly version = PluginInfo.version;

  async onload() {
    this.unloaded = false;
    this.settings = mergeSettings(await this.loadData(SETTINGS_STORAGE));
    this.ensureSettingInitialized();

    this.eventBus.on("open-menu-image", this.onImageMenu);
    this.eventBus.on("click-blockicon", this.onBlockIcon);
    this.eventBus.on("click-editortitleicon", this.onEditorTitleIcon);
    this.addCommand({
      callback: () => this.openSetting(),
      hotkey: "",
      langKey: "openSetting",
    });
  }

  onunload() {
    this.unloaded = true;
    this.pendingSettingsSave = false;
    this.eventBus.off("open-menu-image", this.onImageMenu);
    this.eventBus.off("click-blockicon", this.onBlockIcon);
    this.eventBus.off("click-editortitleicon", this.onEditorTitleIcon);
    this.menuController.dispose();
    this.executionController.dispose();
  }

  async uninstall() {
    try {
      await this.removeData(SETTINGS_STORAGE);
    }
    catch (error) {
      const detail = error instanceof Error
        ? error.message
        : typeof error === "object" && error && "msg" in error
          ? String(error.msg)
          : String(error);
      showMessage(`uninstall [${this.name}] remove data [${SETTINGS_STORAGE}] fail: ${detail}`);
    }
  }

  openSetting() {
    this.ensureSettingInitialized().open(this.name);
  }

  public getPowerButtonsIntegration(): PowerButtonsCommandProvider {
    return this.powerButtonsController.provider;
  }

  private ensureSettingInitialized() {
    return ensurePluginSetting(
      this,
      Setting,
      this.settingsPanelBuilders.createImageMenuToggleGroup,
      this.settingsPanelBuilders.createDocumentBatchMenuToggleGroup,
      this.settingsPanelBuilders.createLocalEditorPathInput,
      this.settingsPanelBuilders.createSuperBlockMergeOptionsGroup,
      this.settingsPanelBuilders.createCompressionStrategySelect,
    );
  }

  private persistSettings(nextSettings: Partial<PluginSettings>): void {
    this.settings = mergeSettings({
      ...this.settings,
      ...nextSettings,
    });
    if (typeof this.saveData !== "function" || this.unloaded) {
      return;
    }

    if (this.isSavingSettings) {
      this.pendingSettingsSave = true;
      return;
    }

    this.flushSettingsSave();
  }

  private flushSettingsSave(): void {
    if (this.unloaded || typeof this.saveData !== "function") {
      this.isSavingSettings = false;
      this.pendingSettingsSave = false;
      return;
    }

    this.isSavingSettings = true;
    this.pendingSettingsSave = false;

    void Promise.resolve(this.saveData(SETTINGS_STORAGE, this.settings))
      .catch((error) => {
        console.error("[siyuan-image-quickedit] Failed to persist settings", error);
      })
      .finally(() => {
        if (this.pendingSettingsSave && !this.unloaded) {
          this.flushSettingsSave();
          return;
        }
        this.isSavingSettings = false;
        this.pendingSettingsSave = false;
      });
  }
}
