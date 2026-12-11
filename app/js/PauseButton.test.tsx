import PauseButton, { formatPausedUntil } from "./PauseButton";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const HOUR_MS = 60 * 60 * 1000;
const NOW = new Date(2026, 10, 12, 9, 30).getTime();

const { mockPauseExtension, mockState, mockUnpauseExtension } = vi.hoisted(() => {
  const mockState: {
    paused: boolean;
    pausedUntil: number | null;
    timerPausingTab: Partial<chrome.tabs.Tab> | null;
  } = {
    paused: false,
    pausedUntil: null,
    timerPausingTab: null,
  };
  return {
    mockPauseExtension: vi.fn((untilMs?: number) => Promise.resolve(untilMs)),
    mockState,
    mockUnpauseExtension: vi.fn(() => Promise.resolve()),
  };
});

vi.mock("./storage", () => ({
  pauseExtension: (untilMs?: number) => mockPauseExtension(untilMs),
  unpauseExtension: () => mockUnpauseExtension(),
  useStorageSyncPersistQuery: () => ({ data: { paused: mockState.paused, theme: "system" } }),
}));
vi.mock("./api/usePauseTimesQuery", () => ({
  default: () => ({ data: { pausedUntil: mockState.pausedUntil } }),
}));
vi.mock("./useTimerPausingTab", () => ({ default: () => mockState.timerPausingTab }));
vi.mock("./useActiveHoursState", () => ({
  default: () => ({ active: true, nextChangeAt: null, now: Date.now() }),
}));

beforeEach(() => {
  Object.assign(mockState, { paused: false, pausedUntil: null, timerPausingTab: null });
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  Object.assign(chrome.i18n, {
    getMessage: (key: string, substitutions?: string | string[]) =>
      substitutions == null ? key : `${key}:${[substitutions].flat().join(",")}`,
  });
});

function renderPauseButton() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <PauseButton />
    </QueryClientProvider>,
  );
}

// The menu positions itself after it opens, in an update of its own.
async function openMenu() {
  await act(async () => {
    fireEvent.click(screen.getByLabelText("extension_pauseFor"));
    await Promise.resolve();
  });
}

describe("PauseButton", () => {
  test("pauses without an end from the Pause button", async () => {
    renderPauseButton();
    fireEvent.click(screen.getByText("extension_pause"));
    await waitFor(() => expect(mockPauseExtension).toHaveBeenCalledWith(undefined));
  });

  test("pauses for a length of time chosen from the menu", async () => {
    renderPauseButton();
    await openMenu();
    fireEvent.click(screen.getByText("options_option_timeInactive_duration_days:3"));
    await waitFor(() => expect(mockPauseExtension).toHaveBeenCalledWith(NOW + 3 * 24 * HOUR_MS));
  });

  test("lists hours and days, with one of each in the singular", async () => {
    renderPauseButton();
    await openMenu();
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(
      expect.arrayContaining([
        "options_option_timeInactive_duration_hour:1",
        "options_option_timeInactive_duration_hours:4",
        "options_option_timeInactive_duration_day:1",
        "options_option_timeInactive_duration_days:3",
        "options_option_timeInactive_duration_days:7",
      ]),
    );
  });

  test("pauses for a custom length of time", async () => {
    renderPauseButton();
    await openMenu();
    const amount = screen.getByLabelText("extension_pauseFor_amount");
    fireEvent.change(amount, { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("extension_pauseFor_unit"), {
      target: { value: "hours" },
    });
    fireEvent.submit(amount);
    await waitFor(() => expect(mockPauseExtension).toHaveBeenCalledWith(NOW + 10 * HOUR_MS));
  });

  test.each(["0", "", "1.5", "-2"])("does not pause for a custom length of %p", async (value) => {
    renderPauseButton();
    await openMenu();
    const amount = screen.getByLabelText("extension_pauseFor_amount");
    fireEvent.change(amount, { target: { value } });
    fireEvent.submit(amount);
    expect(mockPauseExtension).not.toHaveBeenCalled();
  });

  test("shows when a timed pause ends, and resumes it early", async () => {
    Object.assign(mockState, { paused: true, pausedUntil: NOW + 3 * 24 * HOUR_MS });
    renderPauseButton();
    const pausedUntil = `extension_pausedUntil:${formatPausedUntil(NOW + 3 * 24 * HOUR_MS, NOW)}`;
    const resume = screen.getByText("extension_resume").closest("button")!;
    expect(resume.title).toBe(pausedUntil);

    await openMenu();
    expect(screen.getByText(pausedUntil)).toBeTruthy();

    fireEvent.click(resume);
    await waitFor(() => expect(mockUnpauseExtension).toHaveBeenCalled());
  });

  test("shows no end for a pause without one", () => {
    Object.assign(mockState, { paused: true });
    renderPauseButton();
    expect(screen.getByText("extension_resume").closest("button")!.title).toBe("");
  });

  test("ignores an end time left over from a pause resumed in another browser", () => {
    Object.assign(mockState, { paused: false, pausedUntil: NOW + HOUR_MS });
    renderPauseButton();
    expect(screen.getByText("extension_pause").closest("button")!.title).toBe("");
  });
});

describe("PauseButton while a Tab Rule pauses all timers", () => {
  const TOOLTIP = "extension_pausedByRule_tooltip:Module 4";

  beforeEach(() => {
    mockState.timerPausingTab = { id: 7, title: "Module 4", url: "https://learn.example.com/4" };
  });

  test("says so in place of Pause, and still pauses by hand", async () => {
    renderPauseButton();
    expect(screen.queryByText("extension_pause")).toBeNull();
    const button = screen.getByText("extension_pausedByRule");
    expect(button.closest("button")?.title).toBe(TOOLTIP);
    fireEvent.click(button);
    await waitFor(() => expect(mockPauseExtension).toHaveBeenCalledWith(undefined));
  });

  test("names the tab in the menu", async () => {
    renderPauseButton();
    await openMenu();
    expect(screen.getByText(TOOLTIP)).toBeTruthy();
  });

  test("falls back to the tab's address when it has no title", () => {
    mockState.timerPausingTab = { id: 7, title: "", url: "https://learn.example.com/4" };
    renderPauseButton();
    expect(screen.getByText("extension_pausedByRule").closest("button")?.title).toBe(
      "extension_pausedByRule_tooltip:https://learn.example.com/4",
    );
  });

  test("shows Resume, not the rule, once paused by hand", () => {
    mockState.paused = true;
    renderPauseButton();
    expect(screen.getByText("extension_resume")).toBeTruthy();
    expect(screen.queryByText("extension_pausedByRule")).toBeNull();
  });
});

describe("formatPausedUntil", () => {
  test("gives only the time when the pause ends today", () => {
    const formatted = formatPausedUntil(NOW + 4 * HOUR_MS, NOW);
    expect(formatted).toMatch(/1:30/);
    expect(formatted).not.toMatch(/Nov/);
  });

  test("gives the date too when it ends on another day", () => {
    const formatted = formatPausedUntil(NOW + 7 * 24 * HOUR_MS, NOW);
    expect(formatted).toMatch(/Nov 19/);
    expect(formatted).toMatch(/9:30/);
  });
});
