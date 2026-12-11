import { type Mock, beforeEach, describe, expect, test, vi } from "vitest";
import { resetTabTimesAfterTimedPause, shiftTabTimes, unwrangleTabs } from "./localStorageActions";
import settings from "../settings";

beforeEach(async () => {
  await chrome.storage.local.clear();
});

describe("shiftTabTimes", () => {
  const pausedAtMs = 1_000;
  const unpausedAtMs = 46_000; // paused for 45 seconds

  test("shifts a tabTime that predates the pause forward by the pause duration", async () => {
    settings.stayOpen = vi.fn(() => 3_600_000); // large stayOpen so clamping never kicks in
    vi.spyOn(Date, "now").mockReturnValue(unpausedAtMs);

    await chrome.storage.local.set({ tabTimes: { "1": 500 } }); // tabTime predates the pause

    await shiftTabTimes(pausedAtMs);

    const { tabTimes } = await chrome.storage.local.get("tabTimes");
    expect(tabTimes["1"]).toBe(500 + (unpausedAtMs - pausedAtMs));
  });

  test("gives a tabTime that postdates the pause a full timer", async () => {
    settings.stayOpen = vi.fn(() => 3_600_000);
    vi.spyOn(Date, "now").mockReturnValue(unpausedAtMs);

    // Tab was activated while paused (`onActivated` updates tabTimes even when paused). No time
    // counts down while paused, so it resumes with none of its timer elapsed.
    await chrome.storage.local.set({ tabTimes: { "1": 30_000 } });

    await shiftTabTimes(pausedAtMs);

    const { tabTimes } = await chrome.storage.local.get("tabTimes");
    expect(tabTimes["1"]).toBe(unpausedAtMs);
  });

  test("clamps a shifted tabTime to `now - stayOpen` when stayOpen shrinks during the pause", async () => {
    settings.stayOpen = vi.fn(() => 0);
    vi.spyOn(Date, "now").mockReturnValue(unpausedAtMs);

    await chrome.storage.local.set({ tabTimes: { "1": 500 } }); // predates the pause

    await shiftTabTimes(pausedAtMs);

    const { tabTimes } = await chrome.storage.local.get("tabTimes");
    expect(tabTimes["1"]).toBe(unpausedAtMs);
  });
});

describe("resetTabTimesAfterTimedPause", () => {
  const resumedAtMs = 900_000;
  const pausedTabUrls = ["https://example.com/before", "https://example.com/also-before"];

  function mockOpenTabs(tabs: Array<Partial<chrome.tabs.Tab>>) {
    (chrome.tabs.query as Mock).mockResolvedValue(tabs);
  }

  beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(resumedAtMs);
  });

  test("gives a tab that was open when the pause began a full timer", async () => {
    mockOpenTabs([{ id: 1, url: "https://example.com/before" }]);
    await chrome.storage.local.set({ tabTimes: { "1": 500 } });

    await resetTabTimesAfterTimedPause(pausedTabUrls);

    const { tabTimes } = await chrome.storage.local.get("tabTimes");
    expect(tabTimes["1"]).toBe(resumedAtMs);
  });

  test("gives it a full timer even when it was used during the pause", async () => {
    mockOpenTabs([{ id: 1, url: "https://example.com/before" }]);
    await chrome.storage.local.set({ tabTimes: { "1": 600_000 } });

    await resetTabTimesAfterTimedPause(pausedTabUrls);

    const { tabTimes } = await chrome.storage.local.get("tabTimes");
    expect(tabTimes["1"]).toBe(resumedAtMs);
  });

  test("ages a tab opened during the pause from when it was last used", async () => {
    mockOpenTabs([
      { id: 1, url: "https://example.com/before" },
      { id: 2, url: "https://example.com/opened-early-in-the-pause" },
      { id: 3, url: "https://example.com/used-just-now" },
    ]);
    await chrome.storage.local.set({ tabTimes: { "1": 500, "2": 100_000, "3": 899_000 } });

    await resetTabTimesAfterTimedPause(pausedTabUrls);

    const { tabTimes } = await chrome.storage.local.get("tabTimes");
    expect(tabTimes).toEqual({ "1": resumedAtMs, "2": 100_000, "3": 899_000 });
  });

  test("treats a tab it can't place like one from before the pause", async () => {
    mockOpenTabs([
      { id: 1 }, // no URL
      { id: 2, url: "https://example.com/opened-during" }, // no time
      { url: "https://example.com/no-id" },
    ]);
    await chrome.storage.local.set({ tabTimes: { "1": 500 } });

    await resetTabTimesAfterTimedPause(pausedTabUrls);

    const { tabTimes } = await chrome.storage.local.get("tabTimes");
    expect(tabTimes).toEqual({ "1": resumedAtMs, "2": resumedAtMs });
  });

  test("leaves the times of tabs that are no longer open alone", async () => {
    mockOpenTabs([]);
    await chrome.storage.local.set({ tabTimes: { "9": 500 } });

    await resetTabTimesAfterTimedPause(pausedTabUrls);

    const { tabTimes } = await chrome.storage.local.get("tabTimes");
    expect(tabTimes).toEqual({ "9": 500 });
  });
});

describe("unwrangleTabs", () => {
  const existingGroupId = 7;

  function createSavedTab(overrides: Partial<chrome.tabs.Tab> = {}): chrome.tabs.Tab {
    return {
      active: false,
      autoDiscardable: true,
      discarded: false,
      frozen: false,
      groupId: -1,
      highlighted: false,
      id: 1,
      incognito: false,
      index: 0,
      pinned: false,
      selected: false,
      url: "https://example.com",
      windowId: 1,
      // @ts-expect-error `closedAt` is a TW expando property on tabs
      closedAt: 2000,
      ...overrides,
    };
  }

  const tabsCreateMock = vi.fn(() => Promise.resolve(createSavedTab({ id: 100 })));
  const groupMock = vi.fn(() => Promise.resolve(existingGroupId));
  const tabGroupsGetMock = vi.fn((groupId: number) =>
    groupId === existingGroupId
      ? Promise.resolve({ id: groupId })
      : Promise.reject(new Error(`No group with id: ${groupId}.`)),
  );
  const sessionsRestoreMock = vi.fn(() =>
    Promise.resolve({ lastModified: 0, tab: createSavedTab({ id: 200, groupId: -1 }) }),
  );

  beforeEach(async () => {
    await chrome.storage.local.set({ browserStartedAt: 1000 });
    Object.assign(chrome.tabs, { create: tabsCreateMock, group: groupMock });
    Object.assign(chrome, {
      sessions: { restore: sessionsRestoreMock },
      tabGroups: { get: tabGroupsGetMock },
    });
  });

  test("adds a restored tab to its group when the group still exists", async () => {
    await unwrangleTabs([
      { session: undefined, tab: createSavedTab({ groupId: existingGroupId }) },
    ]);
    expect(groupMock).toHaveBeenCalledWith({ groupId: existingGroupId, tabIds: 100 });
  });

  test("leaves a restored tab ungrouped when its group no longer exists", async () => {
    await unwrangleTabs([{ session: undefined, tab: createSavedTab({ groupId: 99 }) }]);
    expect(tabsCreateMock).toHaveBeenCalled();
    expect(groupMock).not.toHaveBeenCalled();
  });

  test("leaves a restored tab ungrouped when it was not in a group", async () => {
    await unwrangleTabs([{ session: undefined, tab: createSavedTab({ groupId: -1 }) }]);
    expect(tabGroupsGetMock).not.toHaveBeenCalled();
    expect(groupMock).not.toHaveBeenCalled();
  });

  test("adds a tab restored from a session to its group when the group still exists", async () => {
    const tab = createSavedTab({ groupId: existingGroupId });
    await unwrangleTabs([{ session: { lastModified: 0, tab: { ...tab, sessionId: "abc" } }, tab }]);
    expect(sessionsRestoreMock).toHaveBeenCalledWith("abc");
    expect(groupMock).toHaveBeenCalledWith({ groupId: existingGroupId, tabIds: 200 });
  });

  test("opens the tab by URL when its session is no longer valid", async () => {
    sessionsRestoreMock.mockRejectedValueOnce(new Error('Invalid session id: "abc".'));
    const tab = createSavedTab({ groupId: existingGroupId });
    await unwrangleTabs([{ session: { lastModified: 0, tab: { ...tab, sessionId: "abc" } }, tab }]);
    expect(tabsCreateMock).toHaveBeenCalledWith({ active: false, pinned: false, url: tab.url });
    expect(groupMock).toHaveBeenCalledWith({ groupId: existingGroupId, tabIds: 100 });
  });

  test("does not regroup a tab the browser already restored into a group", async () => {
    sessionsRestoreMock.mockResolvedValueOnce({
      lastModified: 0,
      tab: createSavedTab({ id: 200, groupId: 3 }),
    });
    const tab = createSavedTab({ groupId: existingGroupId });
    await unwrangleTabs([{ session: { lastModified: 0, tab: { ...tab, sessionId: "abc" } }, tab }]);
    expect(groupMock).not.toHaveBeenCalled();
  });

  test("leaves a restored tab ungrouped when it was closed before the browser started", async () => {
    await unwrangleTabs([
      // @ts-expect-error `closedAt` is a TW expando property on tabs
      { session: undefined, tab: createSavedTab({ closedAt: 500, groupId: existingGroupId }) },
    ]);
    expect(groupMock).not.toHaveBeenCalled();
  });

  test("leaves a restored tab ungrouped when the tabGroups API is unavailable", async () => {
    Object.assign(chrome, { tabGroups: undefined });
    await unwrangleTabs([
      { session: undefined, tab: createSavedTab({ groupId: existingGroupId }) },
    ]);
    expect(groupMock).not.toHaveBeenCalled();
  });

  test("opens a tab pinned when it was pinned when it was closed", async () => {
    const tab = createSavedTab({ pinned: true });
    await unwrangleTabs([{ session: undefined, tab }]);
    expect(tabsCreateMock).toHaveBeenCalledWith({ active: false, pinned: true, url: tab.url });
  });
});
