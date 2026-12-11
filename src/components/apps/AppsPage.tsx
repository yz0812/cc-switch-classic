import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  GripVertical,
  Info,
  LayoutGrid,
  Loader2,
  MoreHorizontal,
  RefreshCw,
  Stethoscope,
  Trash2,
} from "lucide-react";
import { settingsApi, type AppId } from "@/lib/api";
import { providersApi } from "@/lib/api/providers";
import { CLAUDE_DESKTOP_STATUS_QUERY_KEY } from "@/lib/query/queries";
import type { ToolInstallationOverview } from "@/lib/api/settings";
import type { VisibleApps } from "@/types";
import { DEFAULT_VISIBLE_APPS, orderAppIds } from "@/config/appConfig";
import {
  getDesktopAppStatus,
  isToolPresent,
  useAppDisplayOrder,
} from "@/hooks/useAppDisplayOrder";
import { useSettings } from "@/hooks/useSettings";
import { qoderEdition, qoderToolId, type QoderEdition } from "@/config/qoder";
import {
  workbuddyAppName,
  workbuddyEdition,
  type WorkBuddyEdition,
} from "@/config/workbuddy";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { isUpdateAvailable } from "@/lib/version";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { HelpTip } from "@/components/ui/help-tip";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AppPageHeader } from "@/components/shell/AppPageHeader";
import { APP_DISPLAY_NAME, AppGlyph } from "@/components/shell/AppGlyph";
import { ToolUpgradeConfirmDialog } from "@/components/settings/ToolUpgradeConfirmDialog";
import { ToolInstallRow } from "@/components/settings/ToolInstallRow";
import { ToolErrorMessage } from "@/components/settings/ToolErrorMessage";
import { ToolUninstallConfirmDialog } from "./ToolUninstallConfirmDialog";
import { ManualUninstallDialog } from "./ManualUninstallDialog";
import {
  ENV_BADGE_CONFIG,
  installCommandsFor,
  isDesktopManagedTool,
  TOOL_APP_IDS,
  TOOL_NAMES,
  toolDisplayName,
  useToolManagement,
  WSL_SHELL_FLAG_OPTIONS,
  WSL_SHELL_OPTIONS,
  type ToolLifecycleAction,
  type ToolName,
} from "./useToolManagement";

/** 安装来源的显示名：只标认得出的，认不出（system）就不标，免得标错。 */
const SOURCE_LABEL: Record<string, string> = {
  homebrew: "Homebrew",
  nvm: "npm",
  volta: "npm",
  fnm: "npm",
  mise: "npm",
  bun: "bun",
  pnpm: "pnpm",
  scoop: "Scoop",
  pip: "pip",
  desktop: "OpenCode Desktop",
};

// WorkBuddy 是桌面应用、自己负责更新，这里和 Claude Desktop 一样只管侧栏显示
type Row =
  | { kind: "tool"; tool: ToolName }
  | { kind: "desktop" }
  | { kind: "workbuddy" }
  | { kind: "zcode" };

const ROW_BY_APP = Object.fromEntries([
  ["claude-desktop", { kind: "desktop" }],
  ["workbuddy", { kind: "workbuddy" }],
  ["zcode", { kind: "zcode" }],
  ...TOOL_NAMES.map((tool) => [TOOL_APP_IDS[tool], { kind: "tool", tool }]),
]) as Record<AppId, Row>;

type RowSection = {
  key: "all" | "installed" | "notInstalled";
  title: string;
  rows: Row[];
};

const rowKey = (row: Row): AppId =>
  row.kind === "desktop"
    ? "claude-desktop"
    : row.kind === "workbuddy"
      ? "workbuddy"
      : row.kind === "zcode"
        ? "zcode"
        : TOOL_APP_IDS[row.tool];

const CARD_CLASS =
  "flex h-full min-h-[9.5rem] flex-col rounded-panel border border-border bg-surface p-4";

function formatCheckedAt(timestamp: number, locale: string): string {
  const date = new Date(timestamp);
  const now = new Date();
  const time = date.toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
  });
  return date.toDateString() === now.toDateString()
    ? time
    : `${date.toLocaleDateString(locale, { month: "numeric", day: "numeric" })} ${time}`;
}

/**
 * 「应用」页（第三版卡片网格形态）：每个工具一张圆角卡 = 图标 + 名称 + 环境徽章 +
 * 「当前版本 / 最新版本」两行 + 「安装 / 升级」按钮；「显示」开关和 ⋯ 菜单
 * （手动命令、来源与路径、卸载）在卡片右上角。
 * 隐藏一个应用只影响界面（侧栏、MCP / Skills 的列、提示词和会话的下拉），配置照常同步。
 */
interface AppsPageProps {
  /**
   * 关于页内嵌形态（第三版本地环境检查）：不渲染独立页头，
   * 页头操作改为节内标题行，由「设置 → 关于」承载。
   */
  embedded?: boolean;
}

export function AppsPage({ embedded = false }: AppsPageProps = {}) {
  const { t, i18n } = useTranslation();
  const { settings, updateSettings, autoSaveSettings } = useSettings({
    loadDirectories: false,
    loadMetadata: false,
  });
  // Qoder CLI 的国际版 / 国内版是同一个应用，这里只显示设置里选的那个版本
  const edition = qoderEdition(settings, i18n.language);
  const qoderTool = qoderToolId(edition);
  const tools = useToolManagement(qoderTool);
  const [savingEdition, setSavingEdition] = useState(false);
  const changeQoderEdition = async (next: QoderEdition) => {
    if (!settings || savingEdition || next === edition) return;
    const previous = settings.qoderEdition;
    setSavingEdition(true);
    updateSettings({ qoderEdition: next });
    try {
      await autoSaveSettings({ qoderEdition: next });
    } catch {
      updateSettings({ qoderEdition: previous });
    } finally {
      setSavingEdition(false);
    }
  };
  const qoderEditionSubRow = (
    <div className="ms-9 mt-2">
      <SegmentedControl
        size="sm"
        aria-label={t("qoder.edition")}
        className="w-[260px] max-w-full [&>button]:flex-1"
        value={edition}
        onValueChange={(next) => void changeQoderEdition(next)}
        items={(["global", "cn"] as const).map((value) => ({
          value,
          label: t(
            value === "cn" ? "qoder.chinaEdition" : "qoder.globalEdition",
          ),
          disabled:
            !settings ||
            savingEdition ||
            tools.busyTools.has("qoder") ||
            tools.busyTools.has("qodercn"),
        }))}
      />
    </div>
  );
  const wbEdition = workbuddyEdition(settings, i18n.language);
  const [savingWorkBuddyEdition, setSavingWorkBuddyEdition] = useState(false);
  const changeWorkBuddyEdition = async (next: WorkBuddyEdition) => {
    if (!settings || savingWorkBuddyEdition || next === wbEdition) return;
    const previous = settings.workbuddyEdition;
    setSavingWorkBuddyEdition(true);
    updateSettings({ workbuddyEdition: next });
    try {
      await autoSaveSettings({ workbuddyEdition: next });
    } catch {
      updateSettings({ workbuddyEdition: previous });
    } finally {
      setSavingWorkBuddyEdition(false);
    }
  };
  const workbuddyEditionSubRow = (
    <div className="ms-9 mt-2">
      <SegmentedControl
        size="sm"
        aria-label={t("workbuddy.edition")}
        className="w-[260px] max-w-full [&>button]:flex-1"
        value={wbEdition}
        onValueChange={(next) => void changeWorkBuddyEdition(next)}
        items={(["global", "cn"] as const).map((value) => ({
          value,
          label: t(
            value === "cn"
              ? "workbuddy.chinaEdition"
              : "workbuddy.globalEdition",
          ),
          disabled: !settings || savingWorkBuddyEdition,
        }))}
      />
    </div>
  );
  const { data: desktopStatus } = useQuery({
    queryKey: CLAUDE_DESKTOP_STATUS_QUERY_KEY,
    queryFn: () => providersApi.getClaudeDesktopStatus(),
    staleTime: 30_000,
  });
  const workbuddyStatusEnabled = Boolean(settings) && !savingWorkBuddyEdition;
  const { data: workbuddyStatus } = useQuery({
    queryKey: ["config-status", "workbuddy", wbEdition],
    queryFn: () => getDesktopAppStatus("workbuddy"),
    enabled: workbuddyStatusEnabled,
    staleTime: 30_000,
  });
  const activeWorkbuddyStatus = workbuddyStatusEnabled
    ? workbuddyStatus
    : undefined;
  const { data: zcodeStatus } = useQuery({
    queryKey: ["config-status", "zcode"],
    queryFn: () => getDesktopAppStatus("zcode"),
    staleTime: 30_000,
  });
  const {
    data: agyDesktopStatus,
    isPending: isAgyDesktopStatusPending,
    refetch: refetchAgyDesktopStatus,
  } = useQuery({
    queryKey: ["agy-desktop-status"],
    queryFn: () => settingsApi.getAgyDesktopStatus(),
    staleTime: 30_000,
  });

  // 与侧栏、应用配置共用探测结果及冷启动缓存，避免查询尚未完成时顺序不同。
  const { orderedApps, installedApps, notInstalledApps, hasInstalledGrouping } =
    useAppDisplayOrder(settings, i18n.language, { workbuddyStatusEnabled });
  // 拖动仍更新完整的基准顺序，分组只影响展示。
  const appOrder = orderAppIds(settings?.appOrder);
  const toRow = (app: AppId): Row =>
    app === "qoder" ? { kind: "tool", tool: qoderTool } : ROW_BY_APP[app];
  const sections: RowSection[] = !hasInstalledGrouping
    ? [
        {
          key: "all",
          title: t("appsPage.columnApp"),
          rows: orderedApps.map(toRow),
        },
      ]
    : (
        [
          { key: "installed", apps: installedApps },
          { key: "notInstalled", apps: notInstalledApps },
        ] as const
      )
        .map(({ key, apps }) => ({
          key,
          title: t(
            key === "installed"
              ? "appsPage.sectionInstalled"
              : "appsPage.sectionNotInstalled",
            { count: apps.length },
          ),
          rows: apps.map(toRow),
        }))
        .filter((section) => section.rows.length > 0);

  const dragSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  // 在整份顺序里移动：组内两卡之间夹着的别组应用相对次序不变
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!settings || !over || active.id === over.id) return;
    const oldIndex = appOrder.indexOf(active.id as AppId);
    const newIndex = appOrder.indexOf(over.id as AppId);
    if (oldIndex === -1 || newIndex === -1) return;
    const next = arrayMove(appOrder, oldIndex, newIndex);
    const previous = settings.appOrder;
    updateSettings({ appOrder: next });
    void autoSaveSettings({ appOrder: next }).catch(() =>
      updateSettings({ appOrder: previous }),
    );
  };

  const [showCommands, setShowCommands] = useState(false);
  const [showUninstallCommands, setShowUninstallCommands] = useState(false);
  const [pendingUninstall, setPendingUninstall] = useState<ToolName | null>(
    null,
  );
  const [expanded, setExpanded] = useState<Partial<Record<ToolName, boolean>>>(
    {},
  );
  // 「诊断安装冲突」（和升级后的自动补诊）有结果的卡片自动展开，否则点了诊断看起来没反应
  const diagnosedTools = Object.keys(tools.toolDiagnostics) as ToolName[];
  useEffect(() => {
    if (diagnosedTools.length === 0) return;
    setExpanded((prev) => {
      const next = { ...prev };
      for (const tool of diagnosedTools) next[tool] = true;
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tools.toolDiagnostics]);

  const visibleApps: VisibleApps = {
    ...DEFAULT_VISIBLE_APPS,
    ...settings?.visibleApps,
  };
  const visibleCount = Object.values(visibleApps).filter(Boolean).length;

  const setVisible = (app: AppId, visible: boolean) => {
    if (!settings) return;
    // 至少留一个应用在侧栏
    if (!visible && visibleCount <= 1) return;
    const next = { ...visibleApps, [app]: visible };
    const previous = settings.visibleApps;
    updateSettings({ visibleApps: next });
    void autoSaveSettings({ visibleApps: next }).catch(() =>
      updateSettings({ visibleApps: previous }),
    );
  };

  const visibilitySwitch = (app: AppId) => (
    <Switch
      size="sm"
      checked={visibleApps[app]}
      disabled={!settings || (visibleApps[app] && visibleCount <= 1)}
      onCheckedChange={(checked) => setVisible(app, checked)}
      aria-label={t("appsPage.showInSidebar", { name: APP_DISPLAY_NAME[app] })}
    />
  );

  // 检查更新时各工具逐个进入加载，可升级列表会先清零再逐个回来；页头沿用检查前的数，
  // 检查完再一次性更新，免得「全部升级」闪没又出现、数字逐个跳。
  const settledUpdatableCount = useRef(0);
  if (!tools.isLoadingTools) {
    settledUpdatableCount.current = tools.updatableToolNames.length;
  }
  const updatableCount = tools.isLoadingTools
    ? settledUpdatableCount.current
    : tools.updatableToolNames.length;

  const lastChecked = tools.lastCheckedAt
    ? t("appsPage.lastChecked", {
        time: formatCheckedAt(tools.lastCheckedAt, i18n.language),
      })
    : t("appsPage.neverChecked");

  const headerActions = (
    <>
      <span className="whitespace-nowrap text-caption text-fg-3">
        {lastChecked}
      </span>
      <Button
        variant="quiet"
        size="regular"
        className="shrink-0 gap-1.5 text-fg-2"
        disabled={
          tools.isLoadingTools || tools.isAnyBusy || tools.isDiagnosingAll
        }
        onClick={() => void tools.handleDiagnoseAll()}
      >
        {tools.isDiagnosingAll ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Stethoscope className="h-3.5 w-3.5" />
        )}
        {tools.isDiagnosingAll
          ? t("settings.toolDiagnosing")
          : t("settings.toolDiagnose")}
      </Button>
      {(updatableCount > 0 || tools.batchAction) && (
        <Button
          variant="neutral"
          size="regular"
          disabled={tools.isLoadingTools || Boolean(tools.batchAction)}
          aria-busy={Boolean(tools.batchAction)}
          onClick={() =>
            void tools.handleRunToolAction(tools.updatableToolNames, "update", {
              fromBatchEntry: true,
            })
          }
        >
          {tools.batchAction === "update" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <ArrowUpCircle className="h-3.5 w-3.5" />
          )}
          {t("settings.updateAllTools", { count: updatableCount })}
        </Button>
      )}
      <Button
        variant="neutral"
        size="regular"
        disabled={tools.isLoadingTools || tools.isAnyBusy}
        onClick={() => {
          void tools.checkForUpdates();
          // 桌面端的探测结果也一起刷新，免得 Antigravity Desktop 状态过期
          void refetchAgyDesktopStatus();
        }}
      >
        <RefreshCw
          className={cn("h-3.5 w-3.5", tools.isLoadingTools && "animate-spin")}
        />
        {/* 两种文案叠在同一格，按钮按较宽的那个定宽，切换时不改变宽度 */}
        <span className="grid justify-items-center [&>*]:col-start-1 [&>*]:row-start-1">
          <span
            aria-hidden={tools.isLoadingTools}
            className={cn(tools.isLoadingTools && "invisible")}
          >
            {t("appsPage.checkUpdates")}
          </span>
          <span
            aria-hidden={!tools.isLoadingTools}
            className={cn(!tools.isLoadingTools && "invisible")}
          >
            {t("appsPage.checking")}
          </span>
        </span>
      </Button>
      {/* 页面级「更多」：诊断、手动安装 / 卸载命令集中放在这里，
          卡片上的菜单仍可对单个工具做同样的操作 */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="quiet"
            size="icon-compact"
            className="h-8 w-8"
            aria-label={t("appsPage.moreActions")}
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            disabled={
              tools.isLoadingTools || tools.isAnyBusy || tools.isDiagnosingAll
            }
            onSelect={() => void tools.handleDiagnoseAll()}
          >
            {t("settings.toolDiagnose")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setShowCommands(true)}>
            {t("appsPage.manualCommands")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="text-danger-text focus:text-danger-text"
            onSelect={() => setShowUninstallCommands(true)}
          >
            {t("settings.manualUninstallCommands")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );

  // Antigravity Desktop 挂在 Antigravity CLI 下方：桌面端自己更新，只显示连没连上
  const agyDesktopSubRow = (
    <div
      data-agy-desktop-subrow
      className="mt-2.5 min-h-10 border-t border-border/60 pt-2.5"
    >
      <div className="flex min-w-0 items-center gap-2">
        <AppGlyph
          app="agy"
          size={16}
          badge="desktop"
          badgeClassName="bg-surface"
        />
        <span className="min-w-0 flex-1 truncate text-caption text-strong text-fg-1">
          Antigravity Desktop
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-caption text-fg-2">
          {isAgyDesktopStatusPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-fg-3" />
          ) : agyDesktopStatus?.supported === false ? (
            t("appsPage.desktopUnsupported")
          ) : agyDesktopStatus?.installed ? (
            agyDesktopStatus.version ? (
              <span className="font-mono text-body font-medium tabular-nums text-fg-1">
                {agyDesktopStatus.version}
              </span>
            ) : (
              t("appsPage.desktopConnected")
            )
          ) : (
            t("appsPage.notDetected")
          )}
          <HelpTip title="Antigravity Desktop" align="end">
            {t("appsPage.agyDesktopHelp")}
          </HelpTip>
        </span>
      </div>
      {agyDesktopStatus?.installPath && (
        <div
          className="mt-0.5 truncate font-mono text-caption text-fg-3"
          title={agyDesktopStatus.installPath}
        >
          {agyDesktopStatus.installPath}
        </div>
      )}
    </div>
  );

  // 没接入时：应用在本机写「未接入」，应用和配置文件都没找到写「未检测到」，免得被当成检测到了
  const notConnectedLabel = (section: RowSection["key"]) =>
    t(
      section === "notInstalled"
        ? "appsPage.notDetected"
        : "appsPage.desktopNotConnected",
    );

  const renderRow = (row: Row, section: RowSection["key"]) =>
    row.kind === "desktop" ? (
      <DesktopCard
        status={desktopStatus}
        disconnectedLabel={notConnectedLabel(section)}
        visibility={visibilitySwitch("claude-desktop")}
      />
    ) : row.kind === "workbuddy" ? (
      <SimpleAppCard
        app="workbuddy"
        connected={activeWorkbuddyStatus?.connected}
        name={workbuddyAppName(wbEdition)}
        disconnectedLabel={notConnectedLabel(section)}
        subRow={workbuddyEditionSubRow}
        helpKey="appsPage.workbuddyHelp"
        visibility={visibilitySwitch("workbuddy")}
      />
    ) : row.kind === "zcode" ? (
      <SimpleAppCard
        app="zcode"
        connected={zcodeStatus?.connected}
        disconnectedLabel={notConnectedLabel(section)}
        helpKey="appsPage.zcodeHelp"
        visibility={visibilitySwitch("zcode")}
      />
    ) : (
      <ToolCard
        tool={row.tool}
        tools={tools}
        onUninstall={() => setPendingUninstall(row.tool)}
        onOpenInstallCommands={() => setShowCommands(true)}
        onOpenUninstallCommands={() => setShowUninstallCommands(true)}
        expanded={expanded[row.tool] ?? false}
        onToggleExpanded={() =>
          setExpanded((prev) => ({
            ...prev,
            [row.tool]: !prev[row.tool],
          }))
        }
        visibility={visibilitySwitch(TOOL_APP_IDS[row.tool])}
        subRow={
          row.tool === qoderTool
            ? qoderEditionSubRow
            : row.tool === "agy" &&
                (section !== "installed" || agyDesktopStatus?.installed)
              ? agyDesktopSubRow
              : undefined
        }
      />
    );

  return (
    <>
      {embedded ? (
        /* 关于页内嵌：节内标题行（第三版本地环境检查形态），操作沿用页头同一组 */
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 pt-4">
          <div className="flex min-w-0 items-center gap-0.5">
            <h3 className="m-0 truncate text-strong font-semibold text-fg-1">
              {t("nav.apps")}
            </h3>
            <HelpTip title={t("appsPage.helpTitle")}>
              {t("appsPage.helpBody")}
            </HelpTip>
          </div>
          <div className="ms-auto flex flex-wrap items-center gap-2">
            {headerActions}
          </div>
        </div>
      ) : (
        <AppPageHeader
          icon={<LayoutGrid className="h-5 w-5" strokeWidth={1.5} />}
          title={t("nav.apps")}
          titleExtra={
            <HelpTip title={t("appsPage.helpTitle")}>
              {t("appsPage.helpBody")}
            </HelpTip>
          }
          actions={headerActions}
        />
      )}

      <div
        id={embedded ? undefined : "main-content"}
        className={cn(
          // 左右留同样的内边距（内嵌时与节标题的 px-5 对齐）；滚动条槽两边都留，
          // 免得右侧被 8px 滚动条吃掉、卡片左右看起来一边宽一边窄。
          "min-h-0 flex-1 overflow-y-auto scroll-stable pb-10 [scrollbar-gutter:stable_both-edges]",
          embedded ? "px-5" : "px-6",
        )}
      >
        <div className="space-y-5">
          {sections.map((section) => (
            <section key={section.key} aria-label={section.title}>
              {sections.length > 1 && (
                <h3 className="mb-2 text-caption font-semibold text-fg-2">
                  {section.title}
                </h3>
              )}
              {section.key === "installed" ? (
                // 只有已安装的能拖：未安装的排在哪无所谓；首次探测时还不知道装没装，也先不给拖
                <DndContext
                  sensors={dragSensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleDragEnd}
                >
                  <SortableContext
                    items={section.rows.map(rowKey)}
                    strategy={rectSortingStrategy}
                  >
                    <div className="grid auto-rows-fr gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      {section.rows.map((row) => (
                        <SortableAppCard
                          key={rowKey(row)}
                          id={rowKey(row)}
                          handleLabel={t("appsPage.dragHandle", {
                            name: APP_DISPLAY_NAME[rowKey(row)],
                          })}
                        >
                          {renderRow(row, section.key)}
                        </SortableAppCard>
                      ))}
                    </div>
                  </SortableContext>
                </DndContext>
              ) : (
                <div className="grid auto-rows-fr gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {section.rows.map((row) => (
                    <div key={rowKey(row)} className="h-full min-w-0">
                      {renderRow(row, section.key)}
                    </div>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      </div>

      <Dialog open={showCommands} onOpenChange={setShowCommands}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("settings.manualInstallCommands")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 px-6">
            <p className="text-body text-fg-2">
              {t("settings.oneClickInstallHint")}
            </p>
            <pre className="max-h-[50vh] overflow-auto rounded-control border border-border bg-subtle px-3 py-2.5 font-mono text-caption">
              {installCommandsFor(qoderTool)}
            </pre>
          </div>
          <DialogFooter>
            <Button
              variant="neutral"
              size="regular"
              onClick={() => setShowCommands(false)}
            >
              {t("common.close")}
            </Button>
            <Button
              variant="solid"
              size="regular"
              onClick={() => void tools.handleCopyInstallCommands()}
            >
              <Copy className="h-3.5 w-3.5" />
              {t("common.copy")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ManualUninstallDialog
        open={showUninstallCommands}
        onOpenChange={setShowUninstallCommands}
        toolVersionByName={tools.toolVersionByName}
        qoderTool={qoderTool}
      />

      {pendingUninstall && (
        <ToolUninstallConfirmDialog
          tool={pendingUninstall}
          wslShellByTool={tools.wslShellByTool}
          onConfirm={(uninstallPlan) => {
            void tools.handleRunToolAction([pendingUninstall], "uninstall", {
              uninstallPlan,
            });
            setPendingUninstall(null);
          }}
          onCancel={() => setPendingUninstall(null)}
          onManualUninstall={() => {
            setPendingUninstall(null);
            setShowUninstallCommands(true);
          }}
        />
      )}

      <ToolUpgradeConfirmDialog
        isOpen={tools.pendingUpgrade !== null}
        plans={tools.pendingUpgrade?.plans ?? []}
        displayName={toolDisplayName}
        onConfirm={tools.handleConfirmUpgrade}
        onCancel={tools.handleCancelUpgrade}
      />
    </>
  );
}

function DesktopCard({
  status,
  disconnectedLabel,
  visibility,
}: {
  status:
    | Awaited<ReturnType<typeof providersApi.getClaudeDesktopStatus>>
    | undefined;
  disconnectedLabel: string;
  visibility: React.ReactNode;
}) {
  const { t } = useTranslation();
  const label =
    status?.supported === false
      ? t("appsPage.desktopUnsupported")
      : status?.configured
        ? t("appsPage.desktopConnected")
        : disconnectedLabel;
  return (
    <div data-tool-row="claude-desktop" className={CARD_CLASS}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          <AppGlyph app="claude-desktop" size={20} badgeClassName="bg-subtle" />
          <div className="min-w-0">
            <div className="truncate text-body font-medium text-fg-1">
              <span>{APP_DISPLAY_NAME["claude-desktop"]}</span>
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">{visibility}</div>
      </div>
      <div className="mt-auto flex items-center gap-1.5 pt-3 text-caption text-fg-2">
        <span
          className={cn(
            "rounded-[5px] px-1.5 text-badge leading-5",
            status?.configured
              ? "bg-success-soft text-success-text"
              : "bg-subtle text-fg-2",
          )}
        >
          {label}
        </span>
        <HelpTip title={APP_DISPLAY_NAME["claude-desktop"]}>
          {t("appsPage.desktopHelp")}
        </HelpTip>
      </div>
    </div>
  );
}

/** 桌面型应用（WorkBuddy / ZCode）的卡片：没有命令行可探，只显示连没连上。 */
function SimpleAppCard({
  app,
  connected,
  name = APP_DISPLAY_NAME[app],
  disconnectedLabel,
  helpKey,
  visibility,
  subRow,
}: {
  app: AppId;
  connected: boolean | undefined;
  name?: string;
  disconnectedLabel: string;
  helpKey: string;
  visibility: React.ReactNode;
  subRow?: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div data-tool-row={app} className={CARD_CLASS}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          <AppGlyph app={app} size={20} badgeClassName="bg-subtle" />
          <div className="min-w-0">
            <div className="truncate text-body font-medium text-fg-1">
              <span>{name}</span>
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">{visibility}</div>
      </div>
      <div className="mt-auto flex items-center gap-1.5 pt-3 text-caption text-fg-2">
        <span
          className={cn(
            "rounded-[5px] px-1.5 text-badge leading-5",
            connected
              ? "bg-success-soft text-success-text"
              : "bg-subtle text-fg-2",
          )}
        >
          {connected ? t("appsPage.desktopConnected") : disconnectedLabel}
        </span>
        <HelpTip title={name}>{t(helpKey)}</HelpTip>
      </div>
      {subRow}
    </div>
  );
}

function ToolCard({
  tool,
  tools,
  onUninstall,
  onOpenInstallCommands,
  onOpenUninstallCommands,
  expanded,
  onToggleExpanded,
  visibility,
  subRow,
}: {
  tool: ToolName;
  tools: ReturnType<typeof useToolManagement>;
  onUninstall: () => void;
  onOpenInstallCommands: () => void;
  onOpenUninstallCommands: () => void;
  expanded: boolean;
  onToggleExpanded: () => void;
  visibility: React.ReactNode;
  subRow?: React.ReactNode;
}) {
  const { t } = useTranslation();
  const info = tools.toolVersionByName.get(tool);
  const report: ToolInstallationOverview | undefined =
    tools.installReports?.[tool];
  const defaultInstall =
    report?.installs.find((install) => install.is_path_default) ??
    report?.installs[0];
  const otherInstalls = (report?.installs.length ?? 0) - 1;
  // 「诊断安装冲突」的结果优先（升级后会重新诊断），否则用打开页面时探测到的安装分布
  const installs = tools.toolDiagnostics[tool] ?? report?.installs;

  const isVersionLoading =
    Boolean(tools.loadingTools[tool]) ||
    (tools.isLoadingTools && !tools.toolVersionByName.has(tool));
  const isOutdated = isUpdateAvailable(info?.version, info?.latest_version);
  const nodeGap = isOutdated ? info?.update_blocked_by_node : null;
  // OpenCode Desktop 自带的命令行随 Desktop 更新，这里不给升级，只说明一句
  const desktopManaged = isDesktopManagedTool(tool, tools.installReports);
  const broken = Boolean(info?.installed_but_broken);
  const isBusy = tools.busyTools.has(tool);
  const busyAction = tools.busyTools.get(tool);
  const canUninstall = isToolPresent(info, report);
  // 安装报告只枚举本机路径，不能据此判断 WSL 中是否已安装。
  const hasLocalInstall = Boolean(defaultInstall) && info?.env_type !== "wsl";
  const action: Exclude<ToolLifecycleAction, "uninstall"> | null =
    (busyAction !== "uninstall" ? busyAction : undefined) ??
    (isVersionLoading || broken || (!info?.version && hasLocalInstall)
      ? null
      : !info?.version
        ? "install"
        : isOutdated && !nodeGap && !desktopManaged
          ? "update"
          : null);
  const sourceLabel = defaultInstall
    ? SOURCE_LABEL[defaultInstall.source]
    : undefined;
  const envBadgeConfig = info?.env_type
    ? ENV_BADGE_CONFIG[info.env_type]
    : undefined;

  const currentVersion = isVersionLoading
    ? t("common.loading")
    : info?.version
      ? info.version
      : broken
        ? t("settings.installedNotRunnable")
        : t("appsPage.notDetected");
  const latestVersion = isVersionLoading
    ? t("common.loading")
    : (info?.latest_version ?? t("common.unknown"));
  const versionTitle = info?.version || info?.error || t("common.unknown");

  const installHint = t(`appsPage.installHint.${tool}`, { defaultValue: "" });

  // 执行期间多一行进度：排队中，或已用时间 + 命令最新一行输出
  const progress = isBusy ? tools.toolProgress.get(tool) : undefined;
  const progressLine =
    progress?.stage === "queued" ? (
      <div className="truncate text-fg-2">{t("appsPage.toolQueued")}</div>
    ) : progress?.stage === "running" ? (
      <div className="flex min-w-0 items-baseline gap-2 text-fg-2">
        <ElapsedTime since={progress.startedAt} />
        {progress.line && (
          <span className="min-w-0 truncate font-mono" title={progress.line}>
            {progress.line}
          </span>
        )}
      </div>
    ) : null;

  // OpenCode Desktop 自带的 CLI 只随 Desktop 更新，说明一句免得用户找不到升级按钮
  const desktopLine =
    !isVersionLoading && isOutdated && desktopManaged ? (
      <p className="flex items-start gap-1 text-fg-2">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {t("settings.toolUpgradeDesktopManagedDetail")}
      </p>
    ) : null;

  const actionButton = action ? (
    <Button
      variant={action === "install" ? "outline" : "default"}
      size="compact"
      onClick={() => void tools.handleRunToolAction([tool], action)}
      disabled={isVersionLoading || isBusy}
      aria-busy={isBusy}
    >
      {isBusy && busyAction !== "uninstall" ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : action === "install" ? (
        <Download className="h-3.5 w-3.5" />
      ) : (
        <ArrowUpCircle className="h-3.5 w-3.5" />
      )}
      {action === "install"
        ? t("settings.toolInstall")
        : t("settings.toolUpdate")}
    </Button>
  ) : null;

  const wslControls =
    info?.env_type === "wsl" || report?.is_wsl === true ? (
      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-caption text-fg-2">
        <span>Shell</span>
        <Select
          value={tools.wslShellByTool[tool]?.wslShell || "auto"}
          onValueChange={(value) =>
            void tools.handleToolShellChange(tool, value)
          }
          disabled={isVersionLoading || isBusy}
        >
          <SelectTrigger className="h-7 w-[82px] text-caption">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">{t("common.auto")}</SelectItem>
            {WSL_SHELL_OPTIONS.map((shell) => (
              <SelectItem key={shell} value={shell}>
                {shell}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span>{t("appsPage.wslFlag")}</span>
        <Select
          value={tools.wslShellByTool[tool]?.wslShellFlag || "auto"}
          onValueChange={(value) =>
            void tools.handleToolShellFlagChange(tool, value)
          }
          disabled={isVersionLoading || isBusy}
        >
          <SelectTrigger className="h-7 w-[82px] text-caption">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">{t("common.auto")}</SelectItem>
            {WSL_SHELL_FLAG_OPTIONS.map((flag) => (
              <SelectItem key={flag} value={flag}>
                {flag}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    ) : null;

  const errorLine =
    !isVersionLoading && !info?.version && info?.error ? (
      <ToolErrorMessage message={info.error} />
    ) : null;

  const nodeLine =
    !isVersionLoading && nodeGap ? (
      <p className="flex items-start gap-1 text-caption text-warning-text">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {t("appsPage.updateNeedsNode", {
          version: info?.latest_version,
          required: nodeGap.required,
          current: nodeGap.current,
        })}
      </p>
    ) : null;

  const conflictList =
    expanded && installs && installs.length > 1 ? (
      <div className="space-y-1.5 rounded-control bg-warning-soft p-2.5">
        <div className="text-caption font-medium text-warning-text">
          {t("appsPage.installsFound", { count: installs.length })}
        </div>
        <ul className="space-y-1">
          {installs.map((install) => (
            <li key={install.path}>
              <ToolInstallRow inst={install} />
            </li>
          ))}
        </ul>
      </div>
    ) : null;

  const statusIcon = isVersionLoading ? (
    <span
      role="status"
      aria-label={t("common.loading")}
      className="inline-flex"
    >
      <Loader2 className="h-4 w-4 animate-spin text-fg-3" />
    </span>
  ) : info?.version ? (
    isOutdated ? (
      <span className="rounded-full border border-yellow-500/20 bg-yellow-500/10 px-1.5 py-0.5 text-[10px] text-yellow-600 dark:text-yellow-400">
        {t("settings.updateAvailableShort")}
      </span>
    ) : (
      <CheckCircle2 className="h-4 w-4 shrink-0 text-green-500" />
    )
  ) : broken ? (
    <AlertTriangle className="h-4 w-4 shrink-0 text-yellow-500" />
  ) : null;

  // 没装、也没在卸载时没有可做的操作，就不出卡片菜单
  const menu =
    canUninstall || busyAction === "uninstall" ? (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="quiet"
            size="icon-compact"
            className="h-8 w-8"
            aria-label={t("appPage.moreActions", {
              name: toolDisplayName(tool),
            })}
            disabled={busyAction === "uninstall"}
            aria-busy={busyAction === "uninstall"}
          >
            {busyAction === "uninstall" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <MoreHorizontal className="h-4 w-4" strokeWidth={1.5} />
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-[200px]">
          {(sourceLabel || defaultInstall) && (
            <DropdownMenuLabel className="flex flex-col gap-0.5 font-normal">
              <span className="text-caption text-fg-2">
                {t("appsPage.sourceAndPath")}
              </span>
              <span className="font-mono text-caption text-fg-1">
                {sourceLabel ?? t("common.unknown")}
              </span>
              {defaultInstall && (
                <span
                  className="max-w-[280px] truncate font-mono text-caption text-fg-2"
                  title={defaultInstall.path}
                >
                  {defaultInstall.path}
                </span>
              )}
            </DropdownMenuLabel>
          )}
          <DropdownMenuItem onSelect={onOpenInstallCommands}>
            {t("appsPage.manualCommands")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onOpenUninstallCommands}>
            {t("settings.manualUninstallCommands")}
          </DropdownMenuItem>
          {canUninstall && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={onUninstall}
                className="text-danger-text focus:text-danger-text"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t("settings.toolUninstall")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    ) : null;

  return (
    <div data-tool-row={TOOL_APP_IDS[tool]} className={CARD_CLASS}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          <AppGlyph
            app={TOOL_APP_IDS[tool]}
            size={20}
            badge={tool === "agy" ? "terminal" : undefined}
            badgeClassName="bg-subtle"
          />
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="min-w-0 max-w-full truncate text-body font-medium text-fg-1">
              {toolDisplayName(tool)}
            </span>
            {sourceLabel && (
              <span className="inline-flex shrink-0 rounded-full border border-border px-1.5 py-0.5 text-[9px] leading-4 text-fg-2">
                {sourceLabel}
              </span>
            )}
            {envBadgeConfig && (
              <span
                className={cn(
                  "inline-flex shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] leading-4",
                  envBadgeConfig.className,
                )}
              >
                {t(envBadgeConfig.labelKey)}
                {info?.env_type === "wsl" && info.wsl_distro
                  ? ` · ${info.wsl_distro}`
                  : ""}
              </span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {statusIcon}
          {visibility}
          {menu}
        </div>
      </div>

      <div className="mt-2.5 space-y-1 text-caption">
        <div className="flex items-center justify-between gap-3">
          <span className="text-fg-2">{t("settings.currentVersion")}</span>
          <span
            className="min-w-0 truncate font-mono text-fg-1"
            title={versionTitle}
          >
            {currentVersion}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-fg-2">{t("settings.latestVersion")}</span>
          <span className="min-w-0 truncate font-mono text-fg-1">
            {latestVersion}
          </span>
        </div>
        {defaultInstall && (
          <div className="flex items-center justify-between gap-3">
            <span className="shrink-0 text-fg-2">
              {t("appsPage.sourceAndPath")}
            </span>
            <span
              className="min-w-0 truncate font-mono text-fg-1"
              title={defaultInstall.path}
            >
              {defaultInstall.path}
            </span>
          </div>
        )}
        {progressLine}
        {desktopLine}
        {!isVersionLoading && !info?.version && !info?.error && installHint && (
          <div className="truncate text-fg-3" title={installHint}>
            {installHint}
          </div>
        )}
        {errorLine}
        {nodeLine}
      </div>

      {wslControls}

      {subRow}

      {(otherInstalls > 0 || conflictList) && (
        <div className="mt-2.5 space-y-2">
          {otherInstalls > 0 && (
            <button
              type="button"
              onClick={onToggleExpanded}
              aria-expanded={expanded}
              className="inline-flex items-center gap-0.5 text-caption font-medium text-warning-text hover:underline"
            >
              {t("appsPage.otherInstalls", { count: otherInstalls })}
              <ChevronDown
                className={cn(
                  "h-3 w-3 transition-transform",
                  expanded && "rotate-180",
                )}
              />
            </button>
          )}
          {conflictList}
        </div>
      )}

      <div className="mt-auto pt-3">
        <div className="flex items-center justify-end gap-2 border-t border-border pt-2.5">
          {!info?.version && !isBusy && (
            <Button
              variant="neutral"
              size="icon-compact"
              aria-label={t("common.retry")}
              disabled={isVersionLoading}
              onClick={() => void tools.retryToolDetection(tool)}
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          )}
          {isVersionLoading ? (
            <span className="text-caption text-fg-2">
              {t("common.loading")}
            </span>
          ) : broken ? (
            // 已安装但跑不起来：重装无济于事，不给按钮，给一句指向环境的提示。
            <span className="text-caption text-warning-text">
              {t("settings.toolCheckEnv")}
            </span>
          ) : action ? (
            actionButton
          ) : (
            <span className="text-caption text-fg-2">
              {t("settings.toolReady")}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/** 可拖动的卡片：把手在左上角，悬停或聚焦时出现；拖动中描边高亮。 */
function SortableAppCard({
  id,
  handleLabel,
  children,
}: {
  id: AppId;
  /** 拖动把手的可访问名（带上应用名，键盘用户才知道在拖哪张卡） */
  handleLabel: string;
  children: React.ReactNode;
}) {
  const {
    setNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });
  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    position: "relative",
    zIndex: isDragging ? 10 : undefined,
  };
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "group relative h-full min-w-0 rounded-panel",
        isDragging && "border border-border shadow-v7-md",
      )}
    >
      {/* 拖动只挂在把手上：整卡可拖会和卡片上的按钮抢指针 */}
      <button
        type="button"
        aria-label={handleLabel}
        className={cn(
          "absolute start-1 top-1 z-10 flex h-6 w-5 cursor-grab items-center justify-center rounded text-fg-3 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 active:cursor-grabbing",
          isDragging && "cursor-grabbing opacity-100",
        )}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      {children}
    </div>
  );
}

/** 把毫秒格式化成 m:ss（超过一小时才带小时位）。 */
function formatElapsed(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

/** 每秒自增的已用时间，供执行中的工具副行使用。 */
function ElapsedTime({ since }: { since: number }) {
  const { t } = useTranslation();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span className="shrink-0 tabular-nums">
      {t("appsPage.toolElapsed", { time: formatElapsed(now - since) })}
    </span>
  );
}
