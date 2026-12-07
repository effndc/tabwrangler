import { ButtonGroup, Dropdown, OverlayTrigger, Tooltip } from "react-bootstrap";
import { pauseExtension, unpauseExtension } from "./storage";
import Button from "react-bootstrap/Button";
import { formatActiveHoursChange } from "./activeHours";
import useActiveHoursState from "./useActiveHoursState";
import { useMutation } from "@tanstack/react-query";
import usePauseTimesQuery from "./api/usePauseTimesQuery";
import { useState } from "react";
import { useStorageSyncPersistQuery } from "./storage";
import useTimerPausingTab from "./useTimerPausingTab";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

type PauseUnit = "days" | "hours";

const PAUSE_PRESETS: Array<{ count: number; unit: PauseUnit }> = [
  { count: 1, unit: "hours" },
  { count: 4, unit: "hours" },
  { count: 1, unit: "days" },
  { count: 3, unit: "days" },
  { count: 7, unit: "days" },
];

function pauseDurationMs(count: number, unit: PauseUnit): number {
  return count * (unit === "days" ? DAY_MS : HOUR_MS);
}

function formatPauseDuration(count: number, unit: PauseUnit): string {
  const message = unit === "days" ? "duration_day" : "duration_hour";
  return chrome.i18n.getMessage(`options_option_timeInactive_${message}${count === 1 ? "" : "s"}`, [
    count.toLocaleString(),
  ]);
}

/** Formats when a timed pause ends, leaving out the date when it is today. */
export function formatPausedUntil(untilMs: number, nowMs: number): string {
  const until = new Date(untilMs);
  const isToday = until.toDateString() === new Date(nowMs).toDateString();
  return new Intl.DateTimeFormat(undefined, {
    day: isToday ? undefined : "numeric",
    hour: "numeric",
    minute: "2-digit",
    month: isToday ? undefined : "short",
  }).format(until);
}

export default function PauseButton() {
  const { data: storageSyncPersistData } = useStorageSyncPersistQuery();
  const { data: pauseTimes } = usePauseTimesQuery();
  const activeHoursState = useActiveHoursState();
  const timerPausingTab = useTimerPausingTab();
  const pausedMutation = useMutation({
    mutationFn: (nextPaused: boolean) => (nextPaused ? pauseExtension() : unpauseExtension()),
  });
  const pauseForMutation = useMutation({
    mutationFn: (durationMs: number) => pauseExtension(Date.now() + durationMs),
  });
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [customCount, setCustomCount] = useState("2");
  const [customUnit, setCustomUnit] = useState<PauseUnit>("days");
  const customCountValue = Number(customCount);
  const isCustomValid = Number.isInteger(customCountValue) && customCountValue >= 1;

  function pause() {
    pausedMutation.mutate(true);
  }

  function play() {
    pausedMutation.mutate(false);
  }

  // Outside active hours the schedule pauses Tab Wrangler, and only editing it resumes early. A
  // manual pause outlasts active hours, so it keeps its own Resume button.
  if (!activeHoursState.active && !storageSyncPersistData?.paused) {
    // A disabled button gets no pointer events, so the wrapper shows the tooltip.
    return (
      <OverlayTrigger
        overlay={
          <Tooltip>
            {activeHoursState.nextChangeAt == null
              ? chrome.i18n.getMessage("activeHours_noActiveHours")
              : chrome.i18n.getMessage(
                  "activeHours_pausedUntil",
                  formatActiveHoursChange(activeHoursState.nextChangeAt, activeHoursState.now),
                )}
          </Tooltip>
        }
        placement="bottom"
      >
        <span className="d-inline-block" tabIndex={0}>
          <Button
            disabled
            size="sm"
            style={{ pointerEvents: "none" }}
            type="button"
            variant="secondary"
          >
            <i className="fas fa-play" /> {chrome.i18n.getMessage("extension_resume")}
          </Button>
        </span>
      </OverlayTrigger>
    );
  }

  const paused = storageSyncPersistData?.paused === true;
  // Only while paused: resuming from another browser does not remove the end time here.
  const pausedUntil = paused ? pauseTimes?.pausedUntil : null;
  const pausedUntilText =
    pausedUntil == null
      ? null
      : chrome.i18n.getMessage(
          "extension_pausedUntil",
          formatPausedUntil(pausedUntil, activeHoursState.now),
        );
  // A Tab Rule is pausing all timers. The button still pauses by hand, which outlasts the rule.
  const pausedByRuleText =
    paused || timerPausingTab == null
      ? null
      : chrome.i18n.getMessage(
          "extension_pausedByRule_tooltip",
          timerPausingTab.title || timerPausingTab.url || "",
        );
  const variant = pausedByRuleText == null ? "secondary" : "warning";

  return (
    <Dropdown align="end" as={ButtonGroup} onToggle={setIsMenuOpen} show={isMenuOpen} size="sm">
      <Button
        disabled={storageSyncPersistData == null}
        onClick={paused ? play : pause}
        size="sm"
        title={pausedUntilText ?? pausedByRuleText ?? undefined}
        type="button"
        variant={variant}
      >
        {paused ? (
          <>
            <i className="fas fa-play" /> {chrome.i18n.getMessage("extension_resume")}
          </>
        ) : pausedByRuleText != null ? (
          <>
            <i className="fas fa-pause-circle" /> {chrome.i18n.getMessage("extension_pausedByRule")}
          </>
        ) : (
          <>
            <i className="fas fa-pause" /> {chrome.i18n.getMessage("extension_pause")}
          </>
        )}
      </Button>
      <Dropdown.Toggle
        aria-label={chrome.i18n.getMessage("extension_pauseFor")}
        disabled={storageSyncPersistData == null}
        split
        title={chrome.i18n.getMessage("extension_pauseFor")}
        variant={variant}
      />
      <Dropdown.Menu style={{ minWidth: "17rem" }}>
        {pausedUntilText != null && (
          <>
            <Dropdown.ItemText>
              <i className="fas fa-clock me-1" />
              {pausedUntilText}
            </Dropdown.ItemText>
            <Dropdown.Divider />
          </>
        )}
        {pausedByRuleText != null && (
          <>
            <Dropdown.ItemText className="text-wrap">
              <i className="fas fa-pause-circle me-1" />
              {pausedByRuleText}
            </Dropdown.ItemText>
            <Dropdown.Divider />
          </>
        )}
        <Dropdown.Header>{chrome.i18n.getMessage("extension_pauseFor")}</Dropdown.Header>
        {PAUSE_PRESETS.map(({ count, unit }) => (
          <Dropdown.Item
            as="button"
            key={`${count}${unit}`}
            onClick={() => {
              pauseForMutation.mutate(pauseDurationMs(count, unit));
            }}
            type="button"
          >
            {formatPauseDuration(count, unit)}
          </Dropdown.Item>
        ))}
        <form
          className="d-flex gap-1 px-3 py-1"
          onSubmit={(event) => {
            event.preventDefault();
            if (!isCustomValid) return;
            pauseForMutation.mutate(pauseDurationMs(customCountValue, customUnit));
            setIsMenuOpen(false);
          }}
        >
          <input
            aria-label={chrome.i18n.getMessage("extension_pauseFor_amount")}
            className="form-control form-control-sm"
            min="1"
            onChange={(event) => {
              setCustomCount(event.target.value);
            }}
            step="1"
            style={{ width: "4.5rem" }}
            type="number"
            value={customCount}
          />
          <select
            aria-label={chrome.i18n.getMessage("extension_pauseFor_unit")}
            className="form-select form-select-sm"
            onChange={(event) => {
              setCustomUnit(event.target.value === "hours" ? "hours" : "days");
            }}
            value={customUnit}
          >
            <option value="hours">{chrome.i18n.getMessage("extension_pauseFor_unit_hours")}</option>
            <option value="days">{chrome.i18n.getMessage("extension_pauseFor_unit_days")}</option>
          </select>
          <Button disabled={!isCustomValid} size="sm" type="submit" variant="primary">
            {chrome.i18n.getMessage("extension_pause")}
          </Button>
        </form>
        <Dropdown.Divider />
        <Dropdown.ItemText className="small text-body-secondary">
          {chrome.i18n.getMessage("extension_pauseFor_help")}
        </Dropdown.ItemText>
      </Dropdown.Menu>
    </Dropdown>
  );
}
