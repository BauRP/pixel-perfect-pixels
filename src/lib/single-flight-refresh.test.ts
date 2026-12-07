import { describe, expect, it, vi } from "vitest";
import { createBoundedSnapshotReader, createSingleFlightRefresh, createSystemBarRefresh, runCurrentSystemBarCommands } from "./single-flight-refresh";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("bounded native snapshot scheduling", () => {
  it("coalesces a burst into one running and one latest request", async () => {
    const finish: Array<() => void> = [];
    const task = vi.fn(() => new Promise<void>((resolve) => finish.push(resolve)));
    const refresh = createSingleFlightRefresh(task);

    for (let i = 0; i < 100; i++) refresh();
    await tick();
    expect(task).toHaveBeenCalledTimes(1);
    finish.shift()?.();
    await tick();
    expect(task).toHaveBeenCalledTimes(2);
    finish.shift()?.();
    await tick();
    expect(task).toHaveBeenCalledTimes(2);
    refresh();
    await tick();
    expect(task).toHaveBeenCalledTimes(3);
    finish.shift()?.();
  });

  it("does not permanently block after native rejection", async () => {
    const task = vi.fn().mockRejectedValueOnce(new Error("activity destroyed"))
      .mockResolvedValue(undefined);
    const refresh = createSingleFlightRefresh(task);
    refresh();
    refresh();
    await tick();
    await tick();
    expect(task).toHaveBeenCalledTimes(2);
    refresh();
    await tick();
    expect(task).toHaveBeenCalledTimes(3);
  });

  it("does not discard a pending latest event during a busy operation", async () => {
    let finish!: () => void;
    const task = vi.fn().mockImplementationOnce(() =>
      new Promise<void>((resolve) => { finish = resolve; }))
      .mockResolvedValue(undefined);
    const refresh = createSingleFlightRefresh(task);
    refresh();
    await tick();
    for (let i = 0; i < 200; i++) refresh();
    expect(task).toHaveBeenCalledTimes(1);
    finish();
    await tick();
    expect(task).toHaveBeenCalledTimes(2);
  });
});


it("keeps native navigation appearance responsive while an optional status bar call stalls",async()=>{
  let finish!:()=>void;
  let light=false;
  const native=vi.fn(async()=>light);
  const optional=vi.fn().mockImplementationOnce(()=>new Promise<void>(r=>{finish=r;})).mockResolvedValue(undefined);
  const refresh=createSystemBarRefresh(async()=>{await native();},optional);
  refresh();
  await tick();
  light=true;
  refresh();
  await tick();
  expect(native).toHaveBeenCalledTimes(2);
  expect(await native.mock.results[1].value).toBe(true);
  expect(optional).toHaveBeenCalledTimes(1);
  finish();
  await tick();
  expect(optional).toHaveBeenCalledTimes(2);
});


it("retires a missing native snapshot callback without unlimited outstanding bridge reads",async()=>{
  vi.useFakeTimers();
  try{
    let late!:(value:number)=>void;
    const read=vi.fn().mockImplementationOnce(()=>new Promise<number>(resolve=>{late=resolve;}))
      .mockImplementationOnce(()=>new Promise<number>(()=>{})).mockResolvedValueOnce(24);
    const snapshot=createBoundedSnapshotReader<number>(read,5000);
    const first=snapshot().catch(()=>null);
    await vi.advanceTimersByTimeAsync(5001);
    expect(await first).toBeNull();
    const second=snapshot().catch(()=>null);
    await vi.advanceTimersByTimeAsync(5001);
    expect(await second).toBeNull();
    await expect(snapshot()).rejects.toThrow("busy");
    expect(read).toHaveBeenCalledTimes(2);
    late(99);
    await vi.advanceTimersByTimeAsync(0);
    expect(await snapshot()).toBe(24);
    expect(vi.getTimerCount()).toBe(0);
  }finally{vi.useRealTimers();}
});

it("retires optional system bar commands when the visible frame or theme changes", async () => {
  let valid=true;
  let finish!:()=>void;
  const style=vi.fn(()=>new Promise<void>(resolve=>{finish=resolve;}));
  const background=vi.fn().mockResolvedValue(undefined);
  const show=vi.fn().mockResolvedValue(undefined);
  const task=runCurrentSystemBarCommands(()=>valid,[style,background,show]);
  expect(style).toHaveBeenCalledTimes(1);
  valid=false;
  finish();
  await task;
  expect(background).not.toHaveBeenCalled();
  expect(show).not.toHaveBeenCalled();
  valid=true;
  await runCurrentSystemBarCommands(()=>valid,[()=>Promise.reject(new Error("edge to edge")),background,show]);
  expect(background).toHaveBeenCalledTimes(1);
  expect(show).toHaveBeenCalledTimes(1);
});

it("wakes a fresh snapshot only when an expired read frees saturated capacity", async () => {
  vi.useFakeTimers();
  try {
    let late!: (v: number) => void;
    const wake = vi.fn();
    const read = vi.fn().mockImplementationOnce(() => new Promise<number>(r => { late = r; }))
      .mockImplementationOnce(() => new Promise<number>(() => {})).mockResolvedValue(24);
    const snapshot = createBoundedSnapshotReader<number>(read, 5000, 2, wake);
    const first = snapshot().catch(() => null);
    await vi.advanceTimersByTimeAsync(5001);
    const second = snapshot().catch(() => null);
    await vi.advanceTimersByTimeAsync(5001);
    expect(await first).toBeNull(); expect(await second).toBeNull();
    expect(wake).not.toHaveBeenCalled();
    late(99);
    await vi.advanceTimersByTimeAsync(0);
    expect(wake).toHaveBeenCalledTimes(1);
    expect(await snapshot()).toBe(24);
    expect(wake).toHaveBeenCalledTimes(1);
  } finally { vi.useRealTimers(); }
});
