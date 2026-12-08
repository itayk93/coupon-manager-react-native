import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  registered: false,
  refreshResult: 1,
  refreshWidget: vi.fn(async () => mocks.refreshResult),
  registerTaskAsync: vi.fn(async () => {
    mocks.registered = true;
  }),
  task: undefined as undefined | ((arg: { error?: unknown }) => Promise<number>),
}));

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("expo-background-task", () => ({
  BackgroundTaskResult: { Success: 1, Failed: 2 },
}));
vi.mock("expo-notifications", () => ({
  BackgroundNotificationTaskResult: { NewData: 0, NoData: 1, Failed: 2 },
  registerTaskAsync: mocks.registerTaskAsync,
}));
vi.mock("expo-task-manager", () => ({
  defineTask: (_name: string, task: (arg: { error?: unknown }) => Promise<number>) => {
    mocks.task = task;
  },
  isTaskDefined: () => false,
  isTaskRegisteredAsync: async () => mocks.registered,
}));
vi.mock("../../modules/coupon-widget", () => ({ isWidgetSupported: true }));
vi.mock("./widgetBackgroundTask", () => ({ refreshWidget: mocks.refreshWidget }));

const { onWidgetNotificationRefresh, registerWidgetNotificationTask } = await import("./widgetNotificationTask");

beforeEach(() => {
  mocks.registered = false;
  mocks.refreshResult = 1;
  mocks.refreshWidget.mockClear();
  mocks.registerTaskAsync.mockClear();
});

describe("widgetNotificationTask", () => {
  it("registers only when not already registered", async () => {
    await registerWidgetNotificationTask();
    await registerWidgetNotificationTask();
    expect(mocks.registerTaskAsync).toHaveBeenCalledTimes(1);
    expect(mocks.registerTaskAsync).toHaveBeenCalledWith("coupon-widget-notification-refresh");
  });

  it("refreshes widget, notifies foreground listeners, and returns NewData on success", async () => {
    const listener = vi.fn();
    const unsubscribe = onWidgetNotificationRefresh(listener);

    const result = await mocks.task!({});
    expect(result).toBe(0);
    expect(mocks.refreshWidget).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
  });

  it("returns Failed on task error or refresh failure", async () => {
    expect(await mocks.task!({ error: new Error("boom") })).toBe(2);
    expect(mocks.refreshWidget).not.toHaveBeenCalled();

    mocks.refreshResult = 2;
    expect(await mocks.task!({})).toBe(2);
  });
});
