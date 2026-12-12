import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseUpgrade } from "@/components/DatabaseUpgrade";
import { RELEASES_URL } from "@/lib/repo";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

describe("DatabaseUpgrade", () => {
  beforeEach(() => {
    invoke.mockReset();
  });

  it("offers the Classic releases page instead of an installer in portable mode", async () => {
    invoke.mockImplementation(async (command: string) => {
      if (command === "is_portable_mode") return true;
      if (command === "get_classic_update") return { version: "1.9.0" };
    });
    render(
      <DatabaseUpgrade payload={{ db_version: 8, supported_version: 7 }} />,
    );

    expect(await screen.findByText(/v1\.9\.0/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "打开发布页" }));
    expect(invoke).toHaveBeenCalledWith("open_external", { url: RELEASES_URL });
    expect(invoke).not.toHaveBeenCalledWith("check_app_update_available");
    expect(screen.queryByRole("button", { name: "升级应用" })).toBeNull();
  });

  it("falls back to manual releases when only a ZIP is published", async () => {
    invoke
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error("no manifest"))
      .mockResolvedValueOnce({ version: "1.9.0" });
    render(<DatabaseUpgrade payload={{}} />);

    expect(await screen.findByText(/v1\.9\.0/)).toBeVisible();
    expect(screen.getByRole("button", { name: "打开发布页" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "升级应用" })).toBeNull();
  });

  it("keeps manual recovery available when the manifest and release checks fail", async () => {
    invoke.mockRejectedValue(new Error("offline"));
    render(<DatabaseUpgrade payload={{}} />);

    expect(
      await screen.findByRole("button", { name: "打开发布页" }),
    ).toBeVisible();
    expect(screen.getByText("检查更新失败，请稍后重试。")).toBeVisible();
    expect(screen.queryByRole("button", { name: "升级应用" })).toBeNull();
  });

  it("keeps the signed upgrade action when the installer finds an update", async () => {
    invoke.mockResolvedValueOnce(false).mockResolvedValueOnce("1.9.0");
    render(<DatabaseUpgrade payload={{}} />);

    expect(
      await screen.findByRole("button", { name: "升级应用" }),
    ).toBeVisible();
    expect(invoke).toHaveBeenCalledWith("check_app_update_available");
    expect(invoke).not.toHaveBeenCalledWith("get_classic_update");
  });

  it("distinguishes a confirmed latest version from an offline check", async () => {
    invoke.mockResolvedValueOnce(true).mockResolvedValueOnce(null);
    render(<DatabaseUpgrade payload={{}} />);

    expect(await screen.findByText("升级也无法解决")).toBeVisible();
    expect(invoke).toHaveBeenCalledWith("get_classic_update");
  });
});
