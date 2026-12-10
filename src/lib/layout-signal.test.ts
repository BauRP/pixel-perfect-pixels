import { describe, expect, it, vi } from "vitest";
import { createLayoutSignalPublisher, type NativeLayoutSignal } from "./layout-signal";

const evidence: NativeLayoutSignal = {
  viewportWidth: 360,
  viewportHeight: 780,
  navBottom: 780,
  navWidth: 360,
  navHeight: 72,
  navInnerBottom: 756,
  navInnerLeft: 0,
  navInnerRight: 360,
  links: 3,
  minLinkWidth: 48,
  minLinkHeight: 48,
  maxLinkBottom: 756,
  minLinkLeft: 0,
  maxLinkRight: 360,
  contentTop: 24,
  safeTop: 24,
  nativeInsetsReady: true,
  imeOpen: false,
  layoutIssue: "OK",
};

describe("Android layout evidence bridge rate limiting", () => {
  it("sends the first reading but coalesces unchanged observer/watchdog readings", () => {
    let now = 1_000;
    const send = vi.fn();
    const publish = createLayoutSignalPublisher(send, 10_000, () => now);
    expect(publish(evidence)).toBe(true);
    for (let i = 0; i < 200; i++) expect(publish({ ...evidence })).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
    now += 9_999;
    expect(publish(evidence)).toBe(false);
    now++;
    expect(publish(evidence)).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("immediately reports changed insets, screen size and failure states", () => {
    const send = vi.fn();
    const publish = createLayoutSignalPublisher(send, 10_000, () => 100);
    expect(publish(evidence)).toBe(true);
    expect(publish({ ...evidence, navHeight: 73 })).toBe(true);
    expect(publish({ ...evidence, viewportWidth: 320 })).toBe(true);
    expect(publish({ ...evidence, layoutIssue: "BOTTOM_NAV_MISSING" })).toBe(true);
    expect(send).toHaveBeenCalledTimes(4);
  });

  it("does not permanently hide a reading after a synchronous publishing error", () => {
    const send = vi.fn().mockImplementationOnce(() => { throw new Error("bridge unavailable"); });
    const publish = createLayoutSignalPublisher(send, 10_000, () => 100);
    expect(() => publish(evidence)).toThrow("bridge unavailable");
    expect(publish(evidence)).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("does not rate limit a new measurement even after a previously healthy layout", () => {
    const send = vi.fn();
    const publish = createLayoutSignalPublisher(send, 10_000, () => 100);
    expect(publish(evidence)).toBe(true);
    expect(publish({ ...evidence, nativeInsetsReady: false })).toBe(true);
    expect(publish({ ...evidence, nativeInsetsReady: true })).toBe(true);
    expect(send).toHaveBeenCalledTimes(3);
  });
});

describe("native layout bridge acknowledgement", () => {
  it("does not mark a rejected native callback as delivered and retries identical geometry", async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error("bridge unavailable")).mockResolvedValue(undefined);
    const publish = createLayoutSignalPublisher(send);
    expect(publish(evidence)).toBe(true);
    expect(publish.isAcknowledged(evidence)).toBe(false);
    expect(publish(evidence)).toBe(false);
    await vi.waitFor(() => expect(publish(evidence)).toBe(true));
    await vi.waitFor(() => expect(publish.isAcknowledged(evidence)).toBe(true));
    expect(send).toHaveBeenCalledTimes(2);
  });
  it("never sends simultaneous native callbacks and does not acknowledge changed geometry", async () => {
    let finish!: () => void;
    const send = vi.fn().mockImplementationOnce(() => new Promise<void>(resolve => {finish = resolve;}))
      .mockResolvedValue(undefined);
    const publish = createLayoutSignalPublisher(send);
    const changed = {...evidence, viewportHeight: 640};
    expect(publish(evidence)).toBe(true);
    expect(publish(changed)).toBe(false);
    finish();
    await vi.waitFor(() => expect(publish.isAcknowledged(evidence)).toBe(true));
    expect(publish.isAcknowledged(changed)).toBe(false);
    expect(publish(changed)).toBe(true);
    await vi.waitFor(() => expect(publish.isAcknowledged(changed)).toBe(true));
    expect(send).toHaveBeenCalledTimes(2);
  });
});

it("notifies the frame only after a real asynchronous acknowledgement", async () => {
  let finish!:()=>void;
  const notify=vi.fn();
  const publish=createLayoutSignalPublisher(
    ()=>new Promise<void>(resolve=>{finish=resolve;}),10000,()=>100,notify);
  expect(publish(evidence)).toBe(true);
  expect(notify).not.toHaveBeenCalled();
  finish();
  await vi.waitFor(()=>expect(notify).toHaveBeenCalledTimes(1));
  expect(notify).toHaveBeenCalledWith(evidence);
  expect(publish.isAcknowledged(evidence)).toBe(true);
  const rejected=vi.fn();
  const retry=createLayoutSignalPublisher(
    ()=>Promise.reject(new Error("bridge unavailable")),10000,()=>100,rejected);
  retry(evidence);
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  expect(rejected).not.toHaveBeenCalled();
  expect(retry.isAcknowledged(evidence)).toBe(false);
});


describe("lost native layout acknowledgements", () => {
  it("retires a lost reply and accepts only the new measured geometry", async () => {
    vi.useFakeTimers();
    try {
      let finishOld!: () => void;
      let finishNew!: () => void;
      const send = vi.fn()
        .mockImplementationOnce(() => new Promise<void>(resolve => { finishOld = resolve; }))
        .mockImplementationOnce(() => new Promise<void>(resolve => { finishNew = resolve; }));
      const notify = vi.fn();
      const publish = createLayoutSignalPublisher(send, 10_000, () => Date.now(), notify, 5000);
      const changed = {...evidence, viewportHeight: 640};
      expect(publish(evidence)).toBe(true);
      expect(publish(changed)).toBe(false);
      await vi.advanceTimersByTimeAsync(5000);
      expect(publish.isAcknowledged(evidence)).toBe(false);
      expect(publish(changed)).toBe(true);
      finishOld();
      await Promise.resolve();
      expect(notify).not.toHaveBeenCalled();
      expect(publish.isAcknowledged(evidence)).toBe(false);
      expect(publish.isAcknowledged(changed)).toBe(false);
      finishNew();
      await Promise.resolve();
      expect(publish.isAcknowledged(changed)).toBe(true);
      expect(notify).toHaveBeenCalledTimes(1);
      publish.dispose();
    } finally { vi.useRealTimers(); }
  });
  it("caps unanswered bridge messages and resumes only when a physical slot frees", async () => {
    vi.useFakeTimers();
    try {
      let finishOld!: () => void;
      const send = vi.fn()
        .mockImplementationOnce(() => new Promise<void>(resolve => { finishOld = resolve; }))
        .mockImplementationOnce(() => new Promise<void>(() => {}))
        .mockResolvedValue(undefined);
      const publish = createLayoutSignalPublisher(send, 10_000, () => Date.now(), undefined, 5000);
      expect(publish(evidence)).toBe(true);
      await vi.advanceTimersByTimeAsync(5000);
      expect(publish(evidence)).toBe(true);
      await vi.advanceTimersByTimeAsync(5000);
      for (let i=0;i<30;i++) expect(publish(evidence)).toBe(false);
      expect(send).toHaveBeenCalledTimes(2);
      finishOld();
      await Promise.resolve();
      expect(publish.isAcknowledged(evidence)).toBe(false);
      expect(publish(evidence)).toBe(true);
      await Promise.resolve();
      expect(publish.isAcknowledged(evidence)).toBe(true);
      publish.dispose();
    } finally { vi.useRealTimers(); }
  });
  it("discards pending acknowledgements and timers on frame disposal", async () => {
    vi.useFakeTimers();
    try {
      let finish!: () => void;
      const send = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
      const notify = vi.fn();
      const publish = createLayoutSignalPublisher(send, 10_000, () => Date.now(), notify);
      expect(publish(evidence)).toBe(true);
      publish.dispose();
      finish();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(publish(evidence)).toBe(false);
      expect(publish.isAcknowledged(evidence)).toBe(false);
      expect(notify).not.toHaveBeenCalled();
      expect(send).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
});

it("allows an immediate acknowledgement recheck but never certifies changed DOM geometry", async () => {
  let firstFinish!: () => void;
  let secondFinish!: () => void;
  const changed = {...evidence, viewportHeight: 640, navBottom: 640};
  let current = evidence;
  let ready = false;
  const send = vi.fn()
    .mockImplementationOnce(() => new Promise<void>(resolve => { firstFinish = resolve; }))
    .mockImplementationOnce(() => new Promise<void>(resolve => { secondFinish = resolve; }));
  const publish = createLayoutSignalPublisher(send, 10000, () => 100, () => {
    ready = publish.isAcknowledged(current);
    if (!ready) publish(current);
  });
  publish(current);
  current = changed;
  firstFinish();
  await Promise.resolve();
  expect(ready).toBe(false);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenLastCalledWith(changed);
  secondFinish();
  await Promise.resolve();
  expect(ready).toBe(true);
  publish.dispose();
});

it("retires background acknowledgements without releasing physical bridge slots", async () => {
  let oldReply!: () => void;
  let newReply!: () => void;
  const notify = vi.fn();
  const send = vi.fn()
    .mockImplementationOnce(() => new Promise<void>(resolve => { oldReply = resolve; }))
    .mockImplementationOnce(() => new Promise<void>(resolve => { newReply = resolve; }));
  const publish = createLayoutSignalPublisher(send, 10000, () => 100, notify);
  expect(publish(evidence)).toBe(true);
  publish.invalidate();
  expect(publish.isAcknowledged(evidence)).toBe(false);
  expect(publish(evidence)).toBe(true);
  publish.invalidate();
  expect(publish(evidence)).toBe(false);
  oldReply();
  await Promise.resolve();
  expect(notify).not.toHaveBeenCalled();
  newReply();
  await Promise.resolve();
  expect(notify).not.toHaveBeenCalled();
  expect(publish.isAcknowledged(evidence)).toBe(false);
  send.mockResolvedValueOnce(undefined);
  expect(publish(evidence)).toBe(true);
  await Promise.resolve();
  expect(publish.isAcknowledged(evidence)).toBe(true);
  expect(notify).toHaveBeenCalledTimes(1);
  publish.invalidate();
  expect(publish.isAcknowledged(evidence)).toBe(false);
  publish.dispose();
});

it("requires a new native receipt after a transient invalid route even if geometry returns unchanged", async () => {
  let finishOld!:()=>void;
  let finishNew!:()=>void;
  const send=vi.fn()
    .mockImplementationOnce(()=>new Promise<void>(resolve=>{finishOld=resolve;}))
    .mockImplementationOnce(()=>new Promise<void>(resolve=>{finishNew=resolve;}));
  const notify=vi.fn();
  const publish=createLayoutSignalPublisher(send,10000,()=>100,notify);
  const invalid={...evidence,layoutIssue:"ROUTE_CONTENT_NOT_MOUNTED"};
  publish.observe(evidence);
  expect(publish(evidence)).toBe(true);
  publish.observe(invalid);
  publish.observe(invalid);
  publish.observe(evidence);
  expect(publish(evidence)).toBe(true);
  finishOld();
  await Promise.resolve();
  expect(publish.isAcknowledged(evidence)).toBe(false);
  expect(notify).not.toHaveBeenCalled();
  finishNew();
  await Promise.resolve();
  expect(publish.isAcknowledged(evidence)).toBe(true);
  publish.observe(invalid);
  publish.observe(evidence);
  expect(publish.isAcknowledged(evidence)).toBe(false);
  expect(send).toHaveBeenCalledTimes(2);
  publish.dispose();
});

it("requires fresh native evidence after a valid A-B-A geometry transition", async () => {
  let finishOld!: () => void;
  let finishCurrent!: () => void;
  const send = vi.fn()
    .mockImplementationOnce(() => new Promise<void>(resolve => { finishOld = resolve; }))
    .mockImplementationOnce(() => new Promise<void>(resolve => { finishCurrent = resolve; }));
  const publish = createLayoutSignalPublisher(send);
  publish.observe(evidence);
  expect(publish(evidence)).toBe(true);
  publish.observe({...evidence, viewportHeight: 640, navBottom: 640});
  publish.observe(evidence);
  expect(publish(evidence)).toBe(true);
  finishOld();
  await Promise.resolve();
  expect(publish.isAcknowledged(evidence)).toBe(false);
  finishCurrent();
  await Promise.resolve();
  expect(publish.isAcknowledged(evidence)).toBe(true);
  publish.dispose();
});

it("retires an unresolved negative report when the first valid frame appears", async () => {
  let negativeReply!: () => void;
  let validReply!: () => void;
  const notify = vi.fn();
  const send = vi.fn()
    .mockImplementationOnce(() => new Promise<void>(resolve => { negativeReply = resolve; }))
    .mockImplementationOnce(() => new Promise<void>(resolve => { validReply = resolve; }));
  const publish = createLayoutSignalPublisher(send, 10000, () => 100, notify);
  const invalid = {...evidence, nativeInsetsReady: false, layoutIssue: "NATIVE_INSETS_PENDING"};
  publish.observe(invalid);
  expect(publish(invalid)).toBe(true);
  publish.observe(evidence);
  expect(publish(evidence)).toBe(true);
  negativeReply();
  await Promise.resolve();
  expect(publish.isAcknowledged(evidence)).toBe(false);
  expect(notify).not.toHaveBeenCalled();
  validReply();
  await Promise.resolve();
  expect(publish.isAcknowledged(evidence)).toBe(true);
  expect(notify).toHaveBeenCalledWith(evidence);
  publish.dispose();
});

it("wakes current measurement when a retired physical slot frees without accepting its receipt", async () => {
  let finish!: () => void;
  const wake = vi.fn();
  const notify = vi.fn();
  const publish = createLayoutSignalPublisher(() => new Promise<void>(resolve => { finish = resolve; }), 10000, () => 100, notify, 5000, wake);
  publish(evidence);
  publish.invalidate();
  finish();
  await Promise.resolve();
  expect(wake).toHaveBeenCalledTimes(1);
  expect(notify).not.toHaveBeenCalled();
  expect(publish.isAcknowledged(evidence)).toBe(false);
  publish.dispose();
});

it("never certifies a synchronous submission as a native receipt", async () => {
  let now = 100;
  const send = vi.fn().mockReturnValueOnce(undefined).mockResolvedValueOnce(undefined);
  const notify = vi.fn();
  const publish = createLayoutSignalPublisher(send, 10000, () => now, notify);
  expect(publish(evidence)).toBe(true);
  expect(publish.isAcknowledged(evidence)).toBe(false);
  expect(notify).not.toHaveBeenCalled();
  expect(publish(evidence)).toBe(false);
  now += 10000;
  expect(publish(evidence)).toBe(true);
  await Promise.resolve();
  expect(publish.isAcknowledged(evidence)).toBe(true);
  publish.dispose();
});

it("reserves a physical slot for the first valid layout when a negative receipt is lost", async () => {
  vi.useFakeTimers();
  try {
    let oldReply!: () => void;
    const send = vi.fn()
      .mockImplementationOnce(() => new Promise<void>(resolve => { oldReply = resolve; }))
      .mockResolvedValue(undefined);
    const publish = createLayoutSignalPublisher(send);
    const invalid = {...evidence, nativeInsetsReady: false, layoutIssue: "NATIVE_INSETS_PENDING"};
    publish.observe(invalid);
    expect(publish(invalid)).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(publish({...invalid, layoutIssue:"BOTTOM_NAV_MISSING"})).toBe(false);
    publish.observe(evidence);
    expect(publish(evidence)).toBe(true);
    await Promise.resolve();
    expect(publish.isAcknowledged(evidence)).toBe(true);
    oldReply();
    await Promise.resolve();
    expect(publish.isAcknowledged(evidence)).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
    publish.dispose();
  } finally { vi.useRealTimers(); }
});
