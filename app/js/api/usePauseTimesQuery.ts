import {
  CLOCK_STATE_DEFAULTS,
  type ClockState,
  TIMED_PAUSE_STATE_DEFAULTS,
  type TimedPauseState,
} from "../storage";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

const PAUSE_TIMES_QUERY_KEY = ["pauseTimesQuery"] as const;

/**
 * Returns when the extension was paused on this device and when the browser became idle. Tab
 * timers do not count down after either time. Also returns how far tab times exclude time outside
 * active hours and time paused by a Tab Rule, and when a timed pause ends.
 */
export default function usePauseTimesQuery() {
  const queryClient = useQueryClient();

  useEffect(() => {
    function handleChanged(
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: chrome.storage.AreaName,
    ) {
      if (
        areaName === "local" &&
        ("clockCheckedAt" in changes ||
          "idleAt" in changes ||
          "pausedAt" in changes ||
          "pausedUntil" in changes ||
          "rulePauseCheckedAt" in changes)
      )
        queryClient.invalidateQueries({ queryKey: PAUSE_TIMES_QUERY_KEY });
    }
    chrome.storage.onChanged.addListener(handleChanged);
    return () => chrome.storage.onChanged.removeListener(handleChanged);
  }, [queryClient]);

  return useQuery({
    queryFn: () =>
      chrome.storage.local.get<
        ClockState & Pick<TimedPauseState, "pausedUntil"> & { rulePauseCheckedAt: number | null }
      >({
        ...CLOCK_STATE_DEFAULTS,
        pausedUntil: TIMED_PAUSE_STATE_DEFAULTS.pausedUntil,
        rulePauseCheckedAt: null,
      }),
    queryKey: PAUSE_TIMES_QUERY_KEY,
  });
}
