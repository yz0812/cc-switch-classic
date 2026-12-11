import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { APP_DISPLAY_NAME } from "@/components/shell/AppGlyph";
import {
  UsageDashboard,
  resetUsageSyncClockForTests,
} from "@/components/usage/UsageDashboard";
import { APP_IDS } from "@/config/appSpecs";
import { writeInstalledAppsCache } from "@/hooks/useAppDisplayOrder";
import type { AppId } from "@/lib/api/types";
import type { VisibleApps } from "@/types";
import { KNOWN_APP_TYPES, type UsageRangeSelection } from "@/types/usage";
import { setSettings } from "../msw/state";
import { createTestQueryClient } from "../utils/testQueryClient";

const useProviderStatsMock = vi.hoisted(() => vi.fn());
const useModelStatsMock = vi.hoisted(() => vi.fn());
const useSummaryByAppMock = vi.hoisted(() => vi.fn());
const usageHeroMock = vi.hoisted(() => vi.fn());
const requestLogTableMock = vi.hoisted(() => vi.fn());
const detailPanelMock = vi.hoisted(() => vi.fn());
const usageApiMock = vi.hoisted(() => ({
  getUsageSummary: vi.fn(),
  syncSessionUsage: vi.fn(),
  getSessionUsageLastSync: vi.fn(),
  rebuildCodexUsage: vi.fn(),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: unknown) => {
      if (typeof options === "string") return options;
      if (options && typeof options === "object") {
        const values = Object.entries(options as Record<string, unknown>)
          .filter(([name]) => name !== "defaultValue")
          .map(([, value]) => String(value));
        return values.length ? `${key}:${values.join(",")}` : key;
      }
      return key;
    },
    i18n: {
      resolvedLanguage: "en",
      language: "en",
    },
  }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));

vi.mock("@/hooks/useUsageEventBridge", () => ({
  useUsageEventBridge: () => {},
}));

vi.mock("@/lib/api/usage", () => ({ usageApi: usageApiMock }));

vi.mock("@/lib/query/usage", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/query/usage")>(
      "@/lib/query/usage",
    );
  return {
    ...actual,
    useProviderStats: (...args: unknown[]) => useProviderStatsMock(...args),
    useModelStats: (...args: unknown[]) => useModelStatsMock(...args),
    useUsageSummaryByApp: (...args: unknown[]) => useSummaryByAppMock(...args),
  };
});

vi.mock("@/components/usage/UsageHero", () => ({
  UsageHero: (props: unknown) => {
    usageHeroMock(props);
    return <div data-testid="usage-hero" />;
  },
}));

vi.mock("@/components/usage/UsageTrendChart", () => ({
  UsageTrendChart: () => <div data-testid="usage-trend" />,
}));

vi.mock("@/components/usage/UsageHeatmap", () => ({
  UsageHeatmap: () => <div data-testid="usage-heatmap" />,
}));

vi.mock("@/components/usage/RequestLogTable", () => ({
  RequestLogTable: (props: { onOpenDetail?: (id: string) => void }) => {
    requestLogTableMock(props);
    return (
      <button type="button" onClick={() => props.onOpenDetail?.("req-1")}>
        open-row
      </button>
    );
  },
}));

vi.mock("@/components/usage/RequestDetailPanel", () => ({
  RequestDetailPanel: (props: { requestId: string | null }) => {
    detailPanelMock(props);
    return props.requestId ? (
      <div data-testid="request-detail">{props.requestId}</div>
    ) : null;
  },
}));

vi.mock("@/components/usage/ProviderStatsTable", () => ({
  ProviderStatsTable: () => <div data-testid="provider-stats-table" />,
}));

vi.mock("@/components/usage/ModelStatsTable", () => ({
  ModelStatsTable: () => <div data-testid="model-stats-table" />,
}));

vi.mock("@/components/usage/PricingConfigPanel", () => ({
  PricingConfigPanel: () => <div data-testid="pricing-config-panel" />,
}));

vi.mock("@/components/usage/UsageDateRangePicker", () => ({
  UsageDateRangePicker: ({
    triggerLabel,
    onApply,
  }: {
    triggerLabel: string;
    onApply: (selection: UsageRangeSelection) => void;
  }) => (
    <>
      <button type="button">{triggerLabel}</button>
      <button type="button" onClick={() => onApply({ preset: "all" })}>
        pick-all
      </button>
      <button
        type="button"
        onClick={() =>
          onApply({
            preset: "custom",
            customStartDate: 1_700_000_000,
            customEndDate: 1_700_086_400,
          })
        }
      >
        pick-custom
      </button>
    </>
  ),
}));

vi.mock("@/lib/query/proxy", () => ({
  useGlobalProxyConfig: () => ({
    data: { enableLogging: true },
    isLoading: false,
  }),
}));

const renderDashboard = (props: ComponentProps<typeof UsageDashboard> = {}) => {
  const queryClient = createTestQueryClient();
  return {
    ...render(
      <QueryClientProvider client={queryClient}>
        <UsageDashboard {...props} />
      </QueryClientProvider>,
    ),
    queryClient,
  };
};

describe("UsageDashboard", () => {
  beforeEach(() => {
    resetUsageSyncClockForTests();
    writeInstalledAppsCache({});
    useProviderStatsMock.mockReset();
    useModelStatsMock.mockReset();
    useSummaryByAppMock.mockReset();
    usageHeroMock.mockReset();
    requestLogTableMock.mockReset();
    detailPanelMock.mockReset();
    useProviderStatsMock.mockReturnValue({
      data: [
        {
          providerId: "p1",
          appType: "claude",
          providerName: "DeepSeek",
          requestCount: 12,
          totalTokens: 100,
          totalCost: "1",
          successRate: 100,
          avgLatencyMs: 0,
        },
      ],
    });
    useModelStatsMock.mockReturnValue({ data: [] });
    useSummaryByAppMock.mockReturnValue({ data: [] });
    usageApiMock.getUsageSummary.mockResolvedValue({ totalRequests: 5 });
    usageApiMock.getSessionUsageLastSync.mockReset().mockResolvedValue(null);
    usageApiMock.syncSessionUsage.mockResolvedValue({
      imported: 2,
      skipped: 0,
      filesScanned: 3,
      suspectedDuplicates: 0,
      deferredFiles: 0,
      errors: [],
    });
  });

  it("swaps the trend chart for the heatmap on the all-time range", async () => {
    const user = userEvent.setup();
    renderDashboard();

    expect(await screen.findByTestId("usage-trend")).toBeInTheDocument();
    expect(screen.queryByTestId("usage-heatmap")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "pick-all" }));

    expect(await screen.findByTestId("usage-heatmap")).toBeInTheDocument();
    expect(screen.queryByTestId("usage-trend")).not.toBeInTheDocument();
    expect(usageHeroMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ range: { preset: "all" } }),
    );
  });

  it("reopens on the last tab and preset range, but not on a custom range", async () => {
    const user = userEvent.setup();
    const first = renderDashboard();

    await user.click(screen.getByRole("button", { name: "pick-all" }));
    await user.click(screen.getByRole("tab", { name: "usage.tabs.models" }));
    first.unmount();

    const second = renderDashboard();
    expect(await screen.findByTestId("usage-heatmap")).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: "usage.tabs.models" }),
    ).toHaveAttribute("aria-selected", "true");

    // 自定义范围不记：下次还是上一个预设
    await user.click(screen.getByRole("button", { name: "pick-custom" }));
    expect(usageHeroMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        range: expect.objectContaining({ preset: "custom" }),
      }),
    );
    second.unmount();

    renderDashboard();
    expect(usageHeroMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ range: { preset: "all" } }),
    );
  });

  it("ignores a remembered tab or range it does not recognise", () => {
    localStorage.setItem("cc-switch.usage.tab", "pricing");
    localStorage.setItem("cc-switch.usage.rangePreset", "custom");
    renderDashboard();

    expect(
      screen.getByRole("tab", { name: "usage.requestLogs" }),
    ).toHaveAttribute("aria-selected", "true");
    expect(usageHeroMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ range: { preset: "today" } }),
    );
  });

  it("shows the saved refresh interval in the header menu", () => {
    renderDashboard({ refreshIntervalMs: 5000 });

    expect(
      screen.getByRole("button", {
        name: "usage.refreshInterval: usage.refreshMenu.label:5",
      }),
    ).toBeInTheDocument();
  });

  it("treats a legacy 'off' interval as the 60 second default", () => {
    renderDashboard({ refreshIntervalMs: 0 });

    expect(
      screen.getByRole("button", {
        name: "usage.refreshInterval: usage.refreshMenu.label:60",
      }),
    ).toBeInTheDocument();
  });

  it("defaults to today", () => {
    renderDashboard();

    expect(
      screen.getByRole("button", { name: "usage.presetToday" }),
    ).toBeInTheDocument();
    expect(usageHeroMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ range: { preset: "today" } }),
    );
  });

  it("filters usage queries to an app from its icon chip", async () => {
    const user = userEvent.setup();
    renderDashboard();

    await user.click(screen.getByRole("button", { name: "Pi" }));

    await waitFor(() =>
      expect(useProviderStatsMock).toHaveBeenLastCalledWith(
        expect.anything(),
        { appType: "pi" },
        expect.anything(),
      ),
    );
    expect(useModelStatsMock).toHaveBeenLastCalledWith(
      expect.anything(),
      { appType: "pi", providerName: undefined },
      expect.anything(),
    );
    expect(usageHeroMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ appType: "pi" }),
    );
    // 芯片只有图标，名字由 aria-label 提供
    expect(
      screen.getByRole("button", { name: "Pi", pressed: true }),
    ).toBeInTheDocument();
  });

  it("filters to Oh My Pi separately from Pi", async () => {
    const user = userEvent.setup();
    renderDashboard();

    // Two products, two filters: the chip must query appType "omp" and must
    // not be confused with Pi's.
    await user.click(screen.getByRole("button", { name: "Oh My Pi" }));

    await waitFor(() =>
      expect(useProviderStatsMock).toHaveBeenLastCalledWith(
        expect.anything(),
        { appType: "omp" },
        expect.anything(),
      ),
    );
    expect(usageHeroMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ appType: "omp" }),
    );
    expect(screen.getByRole("button", { name: "Pi" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Oh My Pi", pressed: true }),
    ).toBeInTheDocument();
  });

  it("starts with the app filter passed in from an app page", () => {
    renderDashboard({ initialAppType: "codex" });

    expect(
      screen.getByRole("button", { name: /Codex/, pressed: true }),
    ).toBeInTheDocument();
    expect(usageHeroMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ appType: "codex" }),
    );
  });

  it("lists only the apps shown on the Apps page, keeping the selected one", async () => {
    setSettings({
      visibleApps: {
        claude: false,
        "claude-desktop": true,
        codex: true,
        gemini: false,
        grokbuild: false,
        opencode: false,
        openclaw: true,
        hermes: true,
        pi: false,
        mcode: false,
        kimi: false,
        dsh: false,
        agy: false,
        omp: false,
        copilot: false,
        workbuddy: false,
        codebuddy: false,
        zcode: false,
        qoder: false,
      },
    });
    renderDashboard({ initialAppType: "gemini" });

    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Pi" }),
      ).not.toBeInTheDocument(),
    );
    // Claude Desktop 显示时 Claude Code 的用量也列；选中的 Gemini 虽被隐藏也留着
    expect(
      screen.getByRole("button", { name: "Claude Code" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Codex" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Gemini/, pressed: true }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Grok/ }),
    ).not.toBeInTheDocument();
  });

  const onlyVisibleApps = (...shown: AppId[]): VisibleApps =>
    Object.fromEntries(
      APP_IDS.map((id) => [id, shown.includes(id)]),
    ) as VisibleApps;

  const appFilterNames = () => {
    const group = screen.getByRole("group", { name: "usage.appFilter.label" });
    return within(group)
      .getAllByRole("button")
      .slice(1)
      .map((button) => button.getAttribute("aria-label"));
  };

  it("orders app filter chips in the default sidebar order before appOrder is customized", async () => {
    setSettings({
      visibleApps: onlyVisibleApps(
        "claude",
        "codex",
        "grokbuild",
        "opencode",
        "agy",
        "omp",
        "workbuddy",
        "codebuddy",
      ),
    });
    renderDashboard();

    const expectedAll = APP_IDS.filter((id) =>
      (KNOWN_APP_TYPES as readonly string[]).includes(id),
    ).map((id) => APP_DISPLAY_NAME[id]);
    expect(appFilterNames()).toEqual(expectedAll);

    await waitFor(() =>
      expect(appFilterNames()).toEqual([
        "Claude Code",
        "Codex",
        "Grok Build",
        "OpenCode",
        "Antigravity",
        "Oh My Pi",
        "WorkBuddy",
        "CodeBuddy",
      ]),
    );
  });

  it("follows the app order dragged on the Apps page", async () => {
    const moved = new Set(["agy", "workbuddy", "codebuddy", "claude"]);
    setSettings({
      visibleApps: onlyVisibleApps(
        "claude",
        "codex",
        "grokbuild",
        "opencode",
        "agy",
        "omp",
        "workbuddy",
        "codebuddy",
      ),
      appOrder: [
        "future-app",
        "agy",
        "workbuddy",
        "codebuddy",
        ...APP_IDS.filter((app) => !moved.has(app)),
        "claude",
      ],
    });
    renderDashboard();

    // Claude Desktop 已隐藏时，Claude Code 跟着自己被拖到的末尾位置走，不被隐藏的 Claude Desktop 钉在前面
    await waitFor(() =>
      expect(appFilterNames()).toEqual([
        "Antigravity",
        "WorkBuddy",
        "CodeBuddy",
        "Codex",
        "Grok Build",
        "OpenCode",
        "Oh My Pi",
        "Claude Code",
      ]),
    );
  });

  it("places the folded Claude chip at the visible Claude Desktop position when Claude Code is hidden", async () => {
    setSettings({
      visibleApps: onlyVisibleApps("claude-desktop", "codex", "agy"),
      appOrder: [
        "claude",
        "codex",
        "agy",
        "claude-desktop",
        ...APP_IDS.filter(
          (app) => !["claude", "codex", "agy", "claude-desktop"].includes(app),
        ),
      ],
    });
    renderDashboard();

    await waitFor(() =>
      expect(appFilterNames()).toEqual(["Codex", "Antigravity", "Claude Code"]),
    );
  });

  it("places the folded Claude chip at the earlier visible Claude entry when both are shown", async () => {
    setSettings({
      visibleApps: onlyVisibleApps("claude", "claude-desktop", "codex", "agy"),
      appOrder: [
        "codex",
        "claude-desktop",
        "agy",
        "claude",
        ...APP_IDS.filter(
          (app) => !["codex", "claude-desktop", "agy", "claude"].includes(app),
        ),
      ],
    });
    renderDashboard();

    await waitFor(() =>
      expect(appFilterNames()).toEqual(["Codex", "Claude Code", "Antigravity"]),
    );
  });

  it("keeps a hidden folded Claude selection at its earliest configured Claude position", async () => {
    setSettings({
      visibleApps: onlyVisibleApps("codex", "agy"),
      appOrder: [
        "codex",
        "claude-desktop",
        "agy",
        "claude",
        ...APP_IDS.filter(
          (app) => !["codex", "claude-desktop", "agy", "claude"].includes(app),
        ),
      ],
    });
    renderDashboard({ initialAppType: "claude" });

    await waitFor(() =>
      expect(appFilterNames()).toEqual(["Codex", "Claude Code", "Antigravity"]),
    );
    expect(
      screen.getByRole("button", { name: "Claude Code", pressed: true }),
    ).toBeInTheDocument();
  });

  it("uses installed-first app ordering within the Classic usage filters", async () => {
    writeInstalledAppsCache(
      Object.fromEntries(APP_IDS.map((app) => [app, app === "codex"])),
    );
    setSettings({ visibleApps: onlyVisibleApps("claude", "codex", "agy") });
    renderDashboard();
    await waitFor(() =>
      expect(appFilterNames()).toEqual(["Codex", "Claude Code", "Antigravity"]),
    );
  });

  it("renders only the All chip when no usage apps are visible", async () => {
    setSettings({
      visibleApps: onlyVisibleApps("openclaw", "hermes"),
    });
    renderDashboard();

    await waitFor(() => expect(appFilterNames()).toEqual([]));
    expect(
      screen.getByRole("button", {
        name: "usage.appFilter.all",
        pressed: true,
      }),
    ).toBeInTheDocument();
  });

  it("re-measures the sliding indicator when appOrder moves the active chip", async () => {
    const offsetLeftSpy = vi
      .spyOn(HTMLElement.prototype, "offsetLeft", "get")
      .mockImplementation(function (this: HTMLElement) {
        if (this.tagName !== "BUTTON" || !this.parentElement) return 0;
        const buttons = Array.from(
          this.parentElement.querySelectorAll("button"),
        );
        const index = buttons.indexOf(this as HTMLButtonElement);
        return index >= 0 ? index * 32 : 0;
      });
    try {
      setSettings({
        appOrder: ["agy", ...APP_IDS.filter((app) => app !== "agy")],
      });
      const { queryClient } = renderDashboard({ initialAppType: "agy" });

      const group = screen.getByRole("group", {
        name: "usage.appFilter.label",
      });
      const thumb = () => group.querySelector("span[aria-hidden='true']");
      const defaultAgyLeft = (KNOWN_APP_TYPES.indexOf("agy") + 1) * 32;
      // settings 未回来前 agy 处于默认顺序位置；
      // settings 回来后 agy 移到紧跟「全部」的第 1 个（1 * 32 = 32px），滑块需同步更新
      expect(thumb()).toHaveStyle({ left: `${defaultAgyLeft}px` });
      await waitFor(() => {
        expect(appFilterNames()[0]).toBe("Antigravity");
        expect(thumb()).toHaveStyle({ left: "32px" });
      });

      // 挂载后 appOrder 再次变化（如设置刷新），滑块也要跟着重算到第 2 个（2 * 32 = 64px）
      setSettings({
        appOrder: [
          "codex",
          "agy",
          ...APP_IDS.filter((app) => app !== "codex" && app !== "agy"),
        ],
      });
      await act(() =>
        queryClient.invalidateQueries({ queryKey: ["settings"] }),
      );
      await waitFor(() => {
        expect(appFilterNames().slice(0, 2)).toEqual(["Codex", "Antigravity"]);
        expect(thumb()).toHaveStyle({ left: "64px" });
      });
    } finally {
      offsetLeftSpy.mockRestore();
    }
  });

  it("filters by provider and lists request counts", async () => {
    const user = userEvent.setup();
    renderDashboard();

    await user.click(
      screen.getByRole("button", { name: "usage.providerFilter.label" }),
    );
    const item = await screen.findByRole("menuitem", { name: /DeepSeek/ });
    expect(item).toHaveTextContent("12");
    await user.click(item);

    await waitFor(() =>
      expect(usageHeroMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ providerName: "DeepSeek" }),
      ),
    );
  });

  it("persists refresh interval changes", async () => {
    const user = userEvent.setup();
    const onRefreshIntervalChange = vi.fn().mockResolvedValue(true);
    renderDashboard({ onRefreshIntervalChange });

    await user.click(
      screen.getByRole("button", {
        name: "usage.refreshInterval: usage.refreshMenu.label:60",
      }),
    );
    await user.click(
      await screen.findByRole("menuitem", {
        name: "usage.refreshMenu.seconds:5",
      }),
    );

    await waitFor(() =>
      expect(onRefreshIntervalChange).toHaveBeenCalledWith(5000),
    );
    expect(
      screen.getByRole("button", {
        name: "usage.refreshInterval: usage.refreshMenu.label:5",
      }),
    ).toBeInTheDocument();
  });

  it("rolls back optimistic interval changes when persistence fails", async () => {
    const user = userEvent.setup();
    const onRefreshIntervalChange = vi.fn().mockResolvedValue(false);
    renderDashboard({ onRefreshIntervalChange });

    await user.click(
      screen.getByRole("button", {
        name: "usage.refreshInterval: usage.refreshMenu.label:60",
      }),
    );
    await user.click(
      await screen.findByRole("menuitem", {
        name: "usage.refreshMenu.seconds:5",
      }),
    );

    await waitFor(() =>
      expect(onRefreshIntervalChange).toHaveBeenCalledWith(5000),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "usage.refreshInterval: usage.refreshMenu.label:60",
        }),
      ).toBeInTheDocument(),
    );
  });

  it("syncs session logs from the header and shows when it last synced", async () => {
    const user = userEvent.setup();
    renderDashboard();

    expect(screen.getByRole("status")).toHaveTextContent(
      "usage.syncStatus.auto",
    );
    // 打开页面会先自动扫一次，等它结束后再手动同步
    await waitFor(() =>
      expect(usageApiMock.syncSessionUsage).toHaveBeenCalledTimes(1),
    );
    // 页头与数据来源卡各有一个「立即同步」按钮，这里点页头的（DOM 顺序在前）
    await user.click(
      screen.getAllByRole("button", { name: "usage.sessionSync.syncNow" })[0],
    );

    await waitFor(() =>
      expect(usageApiMock.syncSessionUsage).toHaveBeenCalledTimes(2),
    );
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "usage.syncStatus.justNow",
      ),
    );
  });

  it("shows when the background scan last finished", async () => {
    usageApiMock.getSessionUsageLastSync.mockResolvedValue(
      Date.now() - 5 * 60_000 - 1_000,
    );
    renderDashboard();

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "usage.syncStatus.minutesAgo:5",
      ),
    );
  });

  it("prefers a manual sync that is newer than the last background scan", async () => {
    const user = userEvent.setup();
    usageApiMock.getSessionUsageLastSync.mockResolvedValue(
      Date.now() - 30 * 60_000,
    );
    renderDashboard();
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "usage.syncStatus.minutesAgo:30",
      ),
    );

    // 页头与数据来源卡各有一个「立即同步」按钮，这里点页头的（DOM 顺序在前）
    await user.click(
      screen.getAllByRole("button", { name: "usage.sessionSync.syncNow" })[0],
    );

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "usage.syncStatus.justNow",
      ),
    );
  });

  it("does not scan until settings load, and never once they say scanning is off", async () => {
    const client = createTestQueryClient();
    const view = render(
      <QueryClientProvider client={client}>
        <UsageDashboard settingsReady={false} />
      </QueryClientProvider>,
    );
    await act(async () => {});
    expect(usageApiMock.syncSessionUsage).not.toHaveBeenCalled();
    view.rerender(
      <QueryClientProvider client={client}>
        <UsageDashboard settingsReady sessionAutoSyncEnabled={false} />
      </QueryClientProvider>,
    );
    await act(async () => {});
    expect(usageApiMock.syncSessionUsage).not.toHaveBeenCalled();
  });

  it("says when automatic scanning is off and hides the scan interval", () => {
    renderDashboard({ sessionAutoSyncEnabled: false });

    expect(screen.getByRole("status")).toHaveTextContent(
      "usage.syncStatus.off",
    );
    expect(
      screen.queryByRole("button", { name: /usage\.refreshInterval/ }),
    ).not.toBeInTheDocument();
    expect(usageApiMock.syncSessionUsage).not.toHaveBeenCalled();
  });

  it("opens the request detail drawer from a log row", async () => {
    const user = userEvent.setup();
    renderDashboard();

    await user.click(screen.getByRole("button", { name: "open-row" }));

    expect(await screen.findByTestId("request-detail")).toHaveTextContent(
      "req-1",
    );
  });

  it("switches tabs and filters logs by status code", async () => {
    const user = userEvent.setup();
    renderDashboard();

    await user.click(
      screen.getByRole("button", {
        name: "usage.statusCode: usage.statusFilter.all",
      }),
    );
    await user.click(await screen.findByRole("menuitem", { name: "429" }));
    await waitFor(() =>
      expect(requestLogTableMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ statusCode: 429 }),
      ),
    );

    await user.click(screen.getByRole("tab", { name: "usage.tabs.settings" }));
    expect(screen.getByTestId("pricing-config-panel")).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: "usage.tabs.settings" }),
    ).toHaveAttribute("aria-selected", "true");
  });

  it("draws the request log with the columns picked in settings", () => {
    renderDashboard({
      usageDisplay: { currency: "CNY", requestLogColumns: { app: false } },
    });

    // 改过的列按设置走，没改过的按默认（新列默认不显示），时间列总在
    const columns = requestLogTableMock.mock.lastCall?.[0].columns;
    expect(columns).toContain("time");
    expect(columns).not.toContain("app");
    expect(columns).not.toContain("statusCode");
  });

  it("puts the amount display above pricing in the settings tab", async () => {
    const user = userEvent.setup();
    renderDashboard({
      usageDisplay: { currency: "CNY" },
      onUsageDisplayChange: vi.fn(),
    });

    // 头部不再有单独的显示按钮
    expect(
      screen.queryByRole("button", { name: "usage.display.title" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "usage.tabs.settings" }));
    const display = screen.getByRole("heading", {
      name: "usage.display.title",
    });
    const pricing = screen.getByRole("heading", { name: "usage.tabs.pricing" });
    expect(
      display.compareDocumentPosition(pricing) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByRole("textbox")).toHaveValue("6.8");
    expect(screen.getByTestId("pricing-config-panel")).toBeInTheDocument();
  });

  it("wires the tabs to the tabpanel and supports arrow / Home / End keys", async () => {
    const user = userEvent.setup();
    renderDashboard();

    const logsTab = screen.getByRole("tab", { name: "usage.requestLogs" });
    expect(logsTab).toHaveAttribute("id", "usage-tab-logs");
    expect(logsTab).toHaveAttribute("aria-controls", "usage-tabpanel");
    expect(screen.getByRole("tabpanel")).toHaveAttribute(
      "aria-labelledby",
      "usage-tab-logs",
    );

    logsTab.focus();
    await user.keyboard("{ArrowRight}");
    const providersTab = screen.getByRole("tab", {
      name: "usage.tabs.providers",
    });
    expect(providersTab).toHaveAttribute("aria-selected", "true");
    expect(providersTab).toHaveFocus();
    expect(screen.getByRole("tabpanel")).toHaveAttribute(
      "aria-labelledby",
      "usage-tab-providers",
    );

    await user.keyboard("{End}");
    expect(
      screen.getByRole("tab", { name: "usage.tabs.settings" }),
    ).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(logsTab).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowLeft}");
    expect(
      screen.getByRole("tab", { name: "usage.tabs.settings" }),
    ).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Home}");
    expect(logsTab).toHaveFocus();
  });

  it("toggles session scanning and links to routing settings from the inline data source cards", async () => {
    const user = userEvent.setup();
    const onSessionAutoSyncEnabledChange = vi.fn();
    const onOpenRoutingSettings = vi.fn();
    renderDashboard({ onSessionAutoSyncEnabledChange, onOpenRoutingSettings });

    await user.click(
      await screen.findByRole("switch", { name: "usage.sources.scanTitle" }),
    );
    expect(onSessionAutoSyncEnabledChange).toHaveBeenCalledWith(false);

    await user.click(
      screen.getByRole("button", { name: /usage.sources.editLogging/ }),
    );
    expect(onOpenRoutingSettings).toHaveBeenCalledTimes(1);
  });

  it("shows the empty state when there is no usage at all", async () => {
    usageApiMock.getUsageSummary.mockResolvedValue({ totalRequests: 0 });
    renderDashboard();

    expect(await screen.findByText("usage.empty.title")).toBeInTheDocument();
    expect(screen.queryByTestId("usage-hero")).not.toBeInTheDocument();
  });

  it("still lets the pricing tab be opened from the empty state", async () => {
    usageApiMock.getUsageSummary.mockResolvedValue({ totalRequests: 0 });
    const user = userEvent.setup();
    renderDashboard();

    await screen.findByText("usage.empty.title");
    expect(
      screen.queryByTestId("pricing-config-panel"),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "usage.empty.configurePricing" }),
    );
    expect(
      await screen.findByTestId("pricing-config-panel"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: "usage.tabs.settings" }),
    ).toHaveAttribute("aria-selected", "true");
    // 空库里没有可看的概览，不画全是 0 的卡
    expect(screen.queryByTestId("usage-hero")).not.toBeInTheDocument();
  });
});
