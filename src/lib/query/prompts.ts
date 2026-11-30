import { useQuery } from "@tanstack/react-query";
import { promptsApi, type AppId } from "@/lib/api";
import { APP_IDS_WITH } from "@/config/appSpecs";

/**
 * 提示词查询的 key。提示词页自己的列表走 usePromptActions；写完后 invalidate
 * `promptKeys.all`，其余读提示词的查询跟着刷新。
 */
export const promptKeys = {
  all: ["prompts"] as const,
  list: (app: AppId) => ["prompts", "list", app] as const,
  location: (app: AppId) => ["prompts", "location", app] as const,
};

/** 支持提示词的应用，按侧栏顺序（能力表见 appSpecs）。 */
export const PROMPT_APP_IDS: AppId[] = APP_IDS_WITH.prompts;

/** 应用页对应的提示词应用；不支持提示词的返回 null。Claude Desktop 用 Claude Code 的。 */
export function promptAppOf(app: AppId): AppId | null {
  if (app === "claude-desktop") return "claude";
  return PROMPT_APP_IDS.includes(app) ? app : null;
}

export function usePromptFileLocationQuery(app: AppId) {
  return useQuery({
    queryKey: promptKeys.location(app),
    queryFn: () => promptsApi.getFileLocation(app),
    staleTime: 30_000,
  });
}
