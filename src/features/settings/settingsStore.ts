import { create } from "zustand";
import { bridge } from "../../lib/bridge";
import { defaultSettings, loadSettings, saveSettings } from "../../lib/data/repository";
import type { Settings } from "../../lib/data/types";

type SettingsState = {
  settings: Settings;
  loaded: boolean;
  loadError: string | null;
  load(): Promise<void>;
  update(patch: Partial<Settings>): Promise<void>;
};

export const useSettings = create<SettingsState>((set, get) => ({
  settings: defaultSettings,
  loaded: false,
  loadError: null,
  async load() {
    try {
      const settings = await loadSettings();
      // 未設定の項目は、同梱のエンジンと、見つかった Claude Code で埋める
      const enginePath = settings.enginePath ?? (await bridge().defaultEnginePath());
      const claudePath = settings.claudePath ?? (await bridge().findClaude());
      set({ settings: { ...settings, enginePath, claudePath }, loaded: true });
    } catch (error) {
      set({ loadError: error instanceof Error ? error.message : String(error), loaded: true });
    }
  },
  async update(patch) {
    const settings = { ...get().settings, ...patch };
    set({ settings });
    await saveSettings(settings);
  },
}));
