import { findTimerPausingTab } from "./tabRules";
import frontWindow from "./frontWindow";
import tabGroupTitles from "./tabGroupTitles";
import useSetting from "./useSetting";
import { useSyncExternalStore } from "react";
import useTabsQuery from "./api/useTabsQuery";

/**
 * The open tab whose Tab Rule is pausing all tab timers, or null when no rule is. Read from the
 * open tabs rather than from storage so it shows as soon as a tab matches, before the background's
 * next check.
 */
export default function useTimerPausingTab(): chrome.tabs.Tab | null {
  const tabRules = useSetting("tabRules");
  const tabsQuery = useTabsQuery();
  // Rules can match group titles and the tab in view, which change without the tabs changing.
  useSyncExternalStore(
    (onStoreChange) => tabGroupTitles.subscribe(onStoreChange),
    () => tabGroupTitles.getVersion(),
  );
  useSyncExternalStore(
    (onStoreChange) => frontWindow.subscribe(onStoreChange),
    () => frontWindow.getVersion(),
  );
  return findTimerPausingTab(tabsQuery.data ?? [], tabRules);
}
