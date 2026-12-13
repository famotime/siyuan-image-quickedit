import type { IProtyle, IWebSocketData } from "siyuan";

declare module "siyuan" {
  export function getActiveEditor(): { protyle?: IProtyle } | undefined;

  export function fetchSyncPost(
    url: string,
    data?: unknown,
    callback?: unknown,
    showError?: boolean,
  ): Promise<IWebSocketData>;
}
