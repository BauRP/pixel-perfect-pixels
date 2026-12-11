import { expect,it,vi } from "vitest";
const mock=vi.hoisted(()=>({read:vi.fn(),register:vi.fn(),signal:vi.fn()}));
vi.mock("@capacitor/core",()=>({
  Capacitor:{isNativePlatform:()=>true},
  registerPlugin:()=>({getInsets:mock.read,addListener:mock.register,signalUiReady:mock.signal}),
}));
it("does not publish inset reads captured before orientation or window size changes",async()=>{
  vi.useFakeTimers();
  try{
    const good={measured:true,top:26,bottom:32,left:0,right:0,keyboardVisible:false};
    let push!:(value:typeof good & {revision?:number})=>void;
    mock.register.mockImplementation(async(_name,callback)=>{push=callback;return {remove:async()=>{}};});
    mock.read.mockResolvedValue(good);
    const {initSystemInsets,ensureSystemInsetsForLayout,refreshSystemInsetsForViewport,signalGalleryUiReady}=await import("./system-insets");
    // Supply a controllable visual viewport before registering listeners.
    const viewportDescriptor = Object.getOwnPropertyDescriptor(window, "visualViewport");
    const visualViewport = new EventTarget();
    Object.defineProperty(window, "visualViewport", { configurable:true, value:visualViewport });
    try {
      initSystemInsets();
      await vi.advanceTimersByTimeAsync(200);
      expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("32px");
      const beforeScroll = mock.read.mock.calls.length;
      for (let i=0;i<3;i++) {
        visualViewport.dispatchEvent(new Event("scroll"));
        await vi.advanceTimersByTimeAsync(200);
      }
      expect(mock.read).toHaveBeenCalledTimes(beforeScroll);
      // A scroll that also reflects a real size change must still obtain
      // a new native snapshot, even if resize has not arrived yet.
      const viewportWidth = Object.getOwnPropertyDescriptor(window, "innerWidth");
      try {
        Object.defineProperty(window,"innerWidth",{configurable:true,value:window.innerWidth-15});
        visualViewport.dispatchEvent(new Event("scroll"));
        expect(document.documentElement.dataset.novaInsetsReady).toBe("pending");
        await vi.advanceTimersByTimeAsync(200);
        expect(mock.read.mock.calls.length).toBeGreaterThan(beforeScroll);
        expect(document.documentElement.dataset.novaInsetsReady).toBe("true");
      } finally {
        if(viewportWidth) Object.defineProperty(window,"innerWidth",viewportWidth);
        else Reflect.deleteProperty(window,"innerWidth");
      }
      window.dispatchEvent(new Event("resize"));
      await vi.advanceTimersByTimeAsync(200);
    } finally {
      if(viewportDescriptor) Object.defineProperty(window,"visualViewport",viewportDescriptor);
      else Reflect.deleteProperty(window,"visualViewport");
    }
    let finish!:(value:typeof good)=>void;
    mock.read.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    refreshSystemInsetsForViewport();
    await vi.advanceTimersByTimeAsync(1);
    const pendingEvents:string[]=[];
    const observePending=()=>pendingEvents.push(document.documentElement.dataset.novaInsetsReady ?? "");
    document.addEventListener("nova-native-insets", observePending);
    window.dispatchEvent(new Event("orientationchange"));
    document.removeEventListener("nova-native-insets", observePending);
    expect(pendingEvents).toContain("pending");
    expect(document.documentElement.dataset.novaInsetsReady).toBe("pending");
    mock.read.mockResolvedValue({...good,bottom:18});
    finish({...good,bottom:99});
    await vi.advanceTimersByTimeAsync(1);
    expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("32px");
    await vi.advanceTimersByTimeAsync(200);
    expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("18px");
    let finishResize!:(value:typeof good)=>void;
    mock.read.mockImplementationOnce(()=>new Promise(resolve=>{finishResize=resolve;}));
    refreshSystemInsetsForViewport();
    await vi.advanceTimersByTimeAsync(1);
    const descriptor = Object.getOwnPropertyDescriptor(window, "innerWidth");
    const width = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable:true, value:width - 20 });
    try {
      window.dispatchEvent(new Event("resize"));
      expect(document.documentElement.dataset.novaInsetsReady).toBe("pending");
      mock.read.mockResolvedValue({...good,bottom:24});
      finishResize({...good,bottom:88});
      await vi.advanceTimersByTimeAsync(1);
      expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("18px");
      await vi.advanceTimersByTimeAsync(200);
      expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("24px");
    } finally {
      if (descriptor) Object.defineProperty(window, "innerWidth", descriptor);
      else Reflect.deleteProperty(window, "innerWidth");
    }
    // Restore a real measurement for the restored viewport before testing
    // ordering independently from window retirement.
    window.dispatchEvent(new Event("resize"));
    mock.read.mockResolvedValue({...good,bottom:24,revision:10});
    await vi.advanceTimersByTimeAsync(200);
    let newest!:(value:typeof good & {revision:number})=>void;
    mock.read.mockImplementationOnce(()=>new Promise(resolve=>{newest=resolve;}));
    refreshSystemInsetsForViewport();
    await vi.advanceTimersByTimeAsync(1);
    push({...good,bottom:25,revision:11});
    newest({...good,bottom:26,revision:12});
    await vi.advanceTimersByTimeAsync(1);
    expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("26px");
    push({...good,bottom:99});
    expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("26px");

    // The real dimensions can change before the resize notification.
    let beforeResize!:(value:typeof good & {revision:number})=>void;
    mock.read.mockImplementationOnce(()=>new Promise(resolve=>{beforeResize=resolve;}));
    refreshSystemInsetsForViewport();
    await vi.advanceTimersByTimeAsync(1);
    const originalWidth=Object.getOwnPropertyDescriptor(window,"innerWidth");
    Object.defineProperty(window,"innerWidth",{configurable:true,value:window.innerWidth-30});
    try {
      // Explicit refresh is immediate; keep the new read pending so the
      // assertion isolates the stale response rather than racing a good one.
      let currentReply!: (value: typeof good & {revision: number}) => void;
      mock.read.mockImplementationOnce(() => new Promise(resolve => { currentReply = resolve; }));
      mock.read.mockResolvedValue({...good,bottom:20,revision:14});
      refreshSystemInsetsForViewport();
      expect(document.documentElement.dataset.novaInsetsReady).toBe("pending");
      push({...good,bottom:97,revision:13});
      expect(document.documentElement.dataset.novaInsetsReady).toBe("pending");
      expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("26px");
      beforeResize({...good,bottom:95,revision:13});
      await vi.advanceTimersByTimeAsync(1);
      expect(document.documentElement.dataset.novaInsetsReady).toBe("pending");
      expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("26px");
      currentReply({...good,bottom:20,revision:14});
      await vi.advanceTimersByTimeAsync(200);
      expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("20px");
      expect(document.documentElement.dataset.novaInsetsReady).toBe("true");
      // A permission dialog can return focus at exactly the same size.
      let beforeFocus!: (value: typeof good & {revision: number}) => void;
      mock.read.mockImplementationOnce(() => new Promise(resolve => { beforeFocus = resolve; }));
      refreshSystemInsetsForViewport();
      await vi.advanceTimersByTimeAsync(1);
      window.dispatchEvent(new Event("blur"));
      expect(document.documentElement.dataset.novaInsetsReady).toBe("pending");
      // A WebView can miss focus completely. A fresh explicit measurement
      // must still recover; the old response/push cannot certify it.
      let afterBlur!: (value: typeof good & {revision: number}) => void;
      mock.read.mockImplementationOnce(() => new Promise(resolve => { afterBlur = resolve; }));
      mock.read.mockResolvedValue({...good,bottom:22,revision:16});
      push({...good,bottom:97,revision:15});
      beforeFocus({...good,bottom:98,revision:15});
      await vi.advanceTimersByTimeAsync(1);
      expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("20px");
      expect(document.documentElement.dataset.novaInsetsReady).toBe("pending");
      await vi.advanceTimersByTimeAsync(200);
      afterBlur({...good,bottom:22,revision:16});
      await vi.advanceTimersByTimeAsync(1);
      expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("22px");
      expect(document.documentElement.dataset.novaInsetsReady).toBe("true");
      // An eventual real focus event retires even that measurement.
      mock.read.mockResolvedValue({...good,bottom:22,revision:17});
      window.dispatchEvent(new Event("focus"));
      expect(document.documentElement.dataset.novaInsetsReady).toBe("pending");
      await vi.advanceTimersByTimeAsync(200);
      expect(document.documentElement.dataset.novaInsetsReady).toBe("true");
      let beforePageRestore!: (value: typeof good & {revision: number}) => void;
      mock.read.mockImplementationOnce(() => new Promise(resolve => { beforePageRestore = resolve; }));
      refreshSystemInsetsForViewport();
      await vi.advanceTimersByTimeAsync(1);
      const restored = new Event("pageshow");
      Object.defineProperty(restored, "persisted", {value: true});
      window.dispatchEvent(restored);
      expect(document.documentElement.dataset.novaInsetsReady).toBe("pending");
      mock.read.mockResolvedValue({...good,bottom:24,revision:19});
      beforePageRestore({...good,bottom:99,revision:18});
      await vi.advanceTimersByTimeAsync(1);
      expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("22px");
      await vi.advanceTimersByTimeAsync(200);
      expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("24px");
      expect(document.documentElement.dataset.novaInsetsReady).toBe("true");

      // Native focus can change with no JS focus/resize event and equal bars.
      // The new window stamp must retire the old acknowledgement first.
      const same = {...good,bottom:24,revision:20,windowGeneration:7};
      mock.read.mockResolvedValue(same);
      refreshSystemInsetsForViewport();
      await vi.advanceTimersByTimeAsync(200);
      expect(document.documentElement.dataset.novaInsetsWindow).toBe("7");
      let nextWindow!: (value: typeof same) => void;
      mock.read.mockImplementationOnce(() => new Promise(resolve => { nextWindow = resolve; }));
      push({...same,revision:21,windowGeneration:8} as typeof same);
      expect(document.documentElement.dataset.novaInsetsReady).toBe("pending");
      expect(document.documentElement.dataset.novaInsetsWindow).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      push({...same,bottom:99,revision:22,windowGeneration:7} as typeof same);
      expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("24px");
      nextWindow({...same,revision:23,windowGeneration:8});
      await vi.advanceTimersByTimeAsync(1);
      expect(document.documentElement.dataset.novaInsetsReady).toBe("true");
      expect(document.documentElement.dataset.novaInsetsWindow).toBe("8");
      push({...same,bottom:99,revision:24,windowGeneration:7} as typeof same);
      expect(document.documentElement.dataset.novaInsetsWindow).toBe("8");
      expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("24px");

      // No JS focus event or native push: an explicit native rejection
      // still renews the old inset measurement once, without guessing.
      const evidence = { viewportWidth:360,viewportHeight:780,navBottom:780,
        navWidth:360,navHeight:72,navInnerBottom:756,navInnerLeft:0,navInnerRight:360,
        links:3,minLinkWidth:48,minLinkHeight:48,maxLinkBottom:756,minLinkLeft:0,
        maxLinkRight:360,contentTop:24,safeTop:24,nativeInsetsReady:true,
        imeOpen:false,layoutIssue:"OK",nativeWindowGeneration:8 };
      const stale = {code:"LAYOUT_WINDOW_STALE"};
      mock.signal.mockRejectedValue(stale);
      let pendingWindow!: (value: typeof same) => void;
      mock.read.mockImplementationOnce(() => new Promise(resolve => { pendingWindow=resolve; }));
      await expect(signalGalleryUiReady(evidence)).rejects.toEqual(stale);
      expect(document.documentElement.dataset.novaInsetsReady).toBe("pending");
      expect(document.documentElement.dataset.novaInsetsWindow).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      pendingWindow({...same,measured:false,revision:25,windowGeneration:9});
      mock.read.mockResolvedValue({...same,bottom:30,revision:26,windowGeneration:9});
      await vi.advanceTimersByTimeAsync(1000);
      expect(document.documentElement.dataset.novaInsetsWindow).toBe("9");
      expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("30px");
      const beforeLateRejection=mock.read.mock.calls.length;
      await expect(signalGalleryUiReady(evidence)).rejects.toEqual(stale);
      await vi.advanceTimersByTimeAsync(1);
      expect(mock.read).toHaveBeenCalledTimes(beforeLateRejection);
      expect(document.documentElement.dataset.novaInsetsWindow).toBe("9");
      const beforeFrameCommit = mock.read.mock.calls.length;
      ensureSystemInsetsForLayout();
      await vi.advanceTimersByTimeAsync(200);
      expect(mock.read).toHaveBeenCalledTimes(beforeFrameCommit);
      // Even before resize notification, a real viewport change must
      // retire the cached geometry and request a new native snapshot.
      Object.defineProperty(window,"innerWidth",{configurable:true,value:window.innerWidth-10});
      mock.read.mockResolvedValue({...same,bottom:31,revision:27,windowGeneration:10});
      ensureSystemInsetsForLayout();
      expect(document.documentElement.dataset.novaInsetsReady).toBe("pending");
      await vi.advanceTimersByTimeAsync(200);
      expect(mock.read).toHaveBeenCalledTimes(beforeFrameCommit+1);
      expect(document.documentElement.dataset.novaInsetsWindow).toBe("10");
      expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("31px");
    } finally {
      if(originalWidth) Object.defineProperty(window,"innerWidth",originalWidth);
      else Reflect.deleteProperty(window,"innerWidth");
    }
  }finally{vi.useRealTimers();}
});
