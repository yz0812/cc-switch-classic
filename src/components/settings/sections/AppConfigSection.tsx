import { useTranslation } from "react-i18next";
import { APP_DISPLAY_NAME } from "@/components/shell/AppGlyph";
import { MonitorUp } from "lucide-react";
import type {
  ResolvedDirectories,
  SettingsFormState,
} from "@/hooks/useSettings";
import type { Settings } from "@/types";
import { DirectoryInput } from "@/components/settings/DirectorySettings";
import {
  DIRECTORY_APP,
  DIRECTORY_APPS,
  directoryFieldForApp,
  type DirectoryAppId,
  sanitizeDir,
} from "@/config/directoryApps";
import { qoderEdition } from "@/config/qoder";
import { workbuddyEdition } from "@/config/workbuddy";
import { ToggleRow } from "@/components/ui/toggle-row";
import { CopilotVscodeSettings } from "@/components/settings/CopilotVscodeSettings";
import {
  SettingsCard,
  SettingsRow,
} from "@/components/settings/SettingsLayout";

interface AppConfigSectionProps {
  settings: SettingsFormState;
  resolvedDirs: ResolvedDirectories;
  /** CC Switch 数据目录草稿；与下面九个目录一起点底部「保存」才写入 */
  appConfigDir?: string;
  orderedApps?: readonly DirectoryAppId[];
  isSaving: boolean;
  onAutoSave: (updates: Partial<SettingsFormState>) => Promise<boolean>;
  onAppConfigChange: (value?: string) => void;
  onBrowseAppConfig: () => Promise<void>;
  onResetAppConfig: () => Promise<void>;
  onDirectoryChange: (app: DirectoryAppId, value?: string) => void;
  onBrowseDirectory: (app: DirectoryAppId) => Promise<void>;
  onResetDirectory: (app: DirectoryAppId) => Promise<void>;
}

/** 计算当前存在未保存目录修改的应用集合。 */
export function getDirtyDirectoryApps(
  settings: SettingsFormState,
  savedSettings?: Settings,
  language?: string,
): Set<DirectoryAppId> {
  const dirty = new Set<DirectoryAppId>();
  for (const { app } of DIRECTORY_APPS) {
    const field = directoryFieldForApp(app, settings, language);
    if (sanitizeDir(settings[field]) !== sanitizeDir(savedSettings?.[field])) {
      dirty.add(app);
    }
  }
  return dirty;
}

/**
 * 设置 → 应用配置（第三版紧凑单列）：「CC Switch 配置目录」一张卡 +
 * 「配置目录覆盖（高级）」一列 9 行紧凑输入；目录改动点底部「保存」才写入。
 * Claude 目录行保留第四版的两个插件开关（附加开关行）。
 */
export function AppConfigSection({
  settings,
  resolvedDirs,
  appConfigDir,
  orderedApps,
  isSaving,
  onAutoSave,
  onAppConfigChange,
  onBrowseAppConfig,
  onResetAppConfig,
  onDirectoryChange,
  onBrowseDirectory,
  onResetDirectory,
}: AppConfigSectionProps) {
  const { t, i18n } = useTranslation();

  const appList = orderedApps ?? DIRECTORY_APPS.map(({ app }) => app);

  const fieldForApp = (app: DirectoryAppId) =>
    directoryFieldForApp(app, settings, i18n?.language);

  const placeholderForApp = (app: DirectoryAppId) => {
    const text = t(DIRECTORY_APP[app].placeholderKey);
    if (app === "qoder" && qoderEdition(settings, i18n?.language) === "cn") {
      return text.replace(/\.qoder\b/, ".qoder-cn");
    }
    if (
      app === "workbuddy" &&
      workbuddyEdition(settings, i18n?.language) === "global"
    ) {
      return text.replace(/\.workbuddy\b/, ".workbuddy-ai");
    }
    return text;
  };

  return (
    <>
      <SettingsCard>
        <SettingsRow
          label={t("settings.appConfigDir")}
          help={{
            title: t("settings.appConfigDir"),
            body: t("settings.appConfigDirDescription"),
          }}
        >
          <DirectoryInput
            label=""
            value={appConfigDir}
            resolvedValue={resolvedDirs.appConfig}
            placeholder={t("settings.browsePlaceholderApp")}
            onChange={onAppConfigChange}
            onBrowse={onBrowseAppConfig}
            onReset={onResetAppConfig}
          />
        </SettingsRow>
      </SettingsCard>

      <section className="space-y-3">
        <header className="space-y-1">
          <h3 className="text-sm font-medium">
            {t("settings.configDirectoryOverride")}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t("settings.configDirectoryDescription")}
          </p>
        </header>

        {appList.map((app) => (
          <div key={app} id={`app-config-${app}`} className="space-y-2">
            <DirectoryInput
              label={APP_DISPLAY_NAME[app]}
              value={settings[fieldForApp(app)] as string | undefined}
              resolvedValue={resolvedDirs[app]}
              placeholder={placeholderForApp(app)}
              onChange={(value) => onDirectoryChange(app, value)}
              onBrowse={() => onBrowseDirectory(app)}
              onReset={() => onResetDirectory(app)}
            />
            {app === "claude" && (
              <div className="space-y-2">
                <ToggleRow
                  icon={<MonitorUp className="h-4 w-4 text-cyan-500" />}
                  title={t("settings.enableClaudePluginIntegration")}
                  description={t(
                    "settings.enableClaudePluginIntegrationDescription",
                  )}
                  checked={!!settings.enableClaudePluginIntegration}
                  onCheckedChange={(value) =>
                    void onAutoSave({ enableClaudePluginIntegration: value })
                  }
                />
                <ToggleRow
                  icon={<MonitorUp className="h-4 w-4 text-purple-500" />}
                  title={t("settings.skipClaudeOnboarding")}
                  description={t("settings.skipClaudeOnboardingDescription")}
                  checked={!!settings.skipClaudeOnboarding}
                  onCheckedChange={(value) =>
                    void onAutoSave({ skipClaudeOnboarding: value })
                  }
                />
              </div>
            )}
            {app === "copilot" && (
              <CopilotVscodeSettings
                settings={settings}
                isSaving={isSaving}
                onAutoSave={onAutoSave}
              />
            )}
          </div>
        ))}
      </section>
    </>
  );
}
