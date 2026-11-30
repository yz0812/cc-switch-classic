import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSettingsQuery } from "@/lib/query";
import {
  DEFAULT_LANGUAGE,
  isTraditionalChineseTag,
  normalizeLanguageTag,
  type Language,
} from "@/i18n/languages";
import type { Settings } from "@/types";
import {
  sanitizeDir,
  sanitizeDirectoryFields,
} from "@/config/directoryApps";

export const DIRECTORY_KEYS = [
  "claudeConfigDir",
  "codexConfigDir",
  "geminiConfigDir",
  "grokConfigDir",
  "opencodeConfigDir",
  "openclawConfigDir",
  "hermesConfigDir",
  "piConfigDir",
  "ompConfigDir",
  "dshConfigDir",
  "zcodeConfigDir",
] as const;

export type SettingsFormState = Omit<Settings, "language"> & {
  language: Language;
};

/**
 * 把设置里的语言码收敛到界面实际提供的四种语言。classic 只出 zh / zh-TW /
 * en / ja，缓存或旧设置里的其它值一律回落中文；已停维护的土耳其语回落英文。
 */
const normalizeLanguage = (lang?: string | null): Language => {
  if (!lang) return DEFAULT_LANGUAGE;
  const normalized = normalizeLanguageTag(lang);

  if (normalized === "zh") {
    return "zh";
  }

  if (isTraditionalChineseTag(normalized)) {
    return "zh-TW";
  }

  if (normalized === "en" || normalized === "ja") {
    return normalized;
  }

  // 土耳其语已停止维护：旧设置里的 "tr" 落到英文，别把人扔进看不懂的中文
  if (normalized === "tr" || normalized.startsWith("tr-")) {
    return "en";
  }

  return DEFAULT_LANGUAGE;
};

/** 缓存里的语言码是否是 classic 认得的语言（zh 变体按前缀宽匹配）。 */
const isSupportedLanguage = (lang?: string | null): boolean => {
  if (!lang) return false;
  const normalized = normalizeLanguageTag(lang);
  return (
    normalized === "en" || normalized === "ja" || normalized.startsWith("zh")
  );
};

function normalizeSettings(
  data: Settings,
  readPersistedLanguage: () => Language,
): SettingsFormState {
  return {
    ...data,
    showInTray: data.showInTray ?? true,
    minimizeToTrayOnClose: data.minimizeToTrayOnClose ?? true,
    useAppWindowControls: data.useAppWindowControls ?? false,
    enableClaudePluginIntegration: data.enableClaudePluginIntegration ?? false,
    silentStartup: data.silentStartup ?? false,
    skipClaudeOnboarding: data.skipClaudeOnboarding ?? false,
    preserveCodexOfficialAuthOnSwitch:
      data.preserveCodexOfficialAuthOnSwitch ?? false,
    unifyCodexSessionHistory: data.unifyCodexSessionHistory ?? false,
    codexStackClassicTools: data.codexStackClassicTools ?? true,
    ...sanitizeDirectoryFields(data),
    language: normalizeLanguage(data.language ?? readPersistedLanguage()),
  };
}

export interface UseSettingsFormResult {
  settings: SettingsFormState | null;
  isLoading: boolean;
  initialLanguage: Language;
  updateSettings: (updates: Partial<SettingsFormState>) => void;
  resetSettings: (serverData: Settings | null) => void;
  readPersistedLanguage: () => Language;
  syncLanguage: (lang: Language) => void;
}

/**
 * useSettingsForm - 表单状态管理
 * 负责：
 * - 表单数据状态
 * - 表单字段更新
 * - 语言同步
 * - 表单重置
 */
export function useSettingsForm(): UseSettingsFormResult {
  const { i18n } = useTranslation();
  const { data, isLoading } = useSettingsQuery();

  const readPersistedLanguage = useCallback((): Language => {
    if (typeof window !== "undefined") {
      const stored = window.localStorage.getItem("language");
      if (isSupportedLanguage(stored)) {
        return normalizeLanguage(stored);
      }
    }
    return normalizeLanguage(i18n.language);
  }, [i18n]);

  const savedSettings = useMemo(
    () => (data ? normalizeSettings(data, readPersistedLanguage) : null),
    [data, readPersistedLanguage],
  );
  const [settingsState, setSettingsState] = useState(savedSettings);
  const initialLanguageRef = useRef(
    savedSettings?.language ?? DEFAULT_LANGUAGE,
  );
  // 上一次服务端设置，用于识别并保留用户尚未保存的目录编辑
  const savedSettingsRef = useRef<SettingsFormState | null>(null);

  const syncLanguage = useCallback(
    (lang: Language) => {
      const current = normalizeLanguage(i18n.language);
      if (current !== lang) {
        void i18n.changeLanguage(lang);
      }
    },
    [i18n],
  );

  // 后续查询返回新设置时同步表单；用户改过但还没保存的目录字段不被覆盖。
  useEffect(() => {
    if (!savedSettings) return;
    const previousSaved = savedSettingsRef.current;
    savedSettingsRef.current = savedSettings;
    setSettingsState((current) => {
      if (!current || !previousSaved) return savedSettings;
      const next = { ...savedSettings };
      for (const key of DIRECTORY_KEYS) {
        if (sanitizeDir(current[key]) !== sanitizeDir(previousSaved[key])) {
          next[key] = current[key];
        }
      }
      return next;
    });
    initialLanguageRef.current = savedSettings.language;
    syncLanguage(savedSettings.language);
  }, [savedSettings, syncLanguage]);

  const updateSettings = useCallback(
    (updates: Partial<SettingsFormState>) => {
      setSettingsState((prev) => {
        const base =
          prev ??
          ({
            showInTray: true,
            minimizeToTrayOnClose: true,
            useAppWindowControls: false,
            enableClaudePluginIntegration: false,
            skipClaudeOnboarding: false,
            preserveCodexOfficialAuthOnSwitch: false,
            unifyCodexSessionHistory: false,
            codexStackClassicTools: true,
            language: readPersistedLanguage(),
          } as SettingsFormState);

        const next: SettingsFormState = {
          ...base,
          ...updates,
        };

        if (updates.language) {
          const normalized = normalizeLanguage(updates.language);
          next.language = normalized;
          syncLanguage(normalized);
        }

        return next;
      });
    },
    [readPersistedLanguage, syncLanguage],
  );

  const resetSettings = useCallback(
    (serverData: Settings | null) => {
      if (!serverData) return;

      const normalized = normalizeSettings(serverData, readPersistedLanguage);
      savedSettingsRef.current = normalized;
      setSettingsState(normalized);
      syncLanguage(initialLanguageRef.current);
    },
    [readPersistedLanguage, syncLanguage],
  );

  return {
    settings: settingsState,
    isLoading,
    initialLanguage: initialLanguageRef.current,
    updateSettings,
    resetSettings,
    readPersistedLanguage,
    syncLanguage,
  };
}
