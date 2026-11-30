import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({
  native: false, register: vi.fn(), permission: vi.fn(), items: vi.fn(),
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: {isNativePlatform: () => mock.native},
  registerPlugin: mock.register,
}));
beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  mock.native = false;
  mock.register.mockReturnValue({checkMediaPermission: mock.permission, getMediaItems: mock.items});
  mock.permission.mockResolvedValue({state:"partial"});
  mock.items.mockResolvedValue({items:[{uri:"content://media/external/file/1"}]});
});
describe("late Android media bridge", () => {
  it("does not permanently retain the browser stub after native injection", async () => {
    const {SecureVault} = await import("./native-vault");
    expect(await SecureVault.getMediaItems()).toEqual({items:[]});
    expect(mock.register).not.toHaveBeenCalled();
    mock.native = true;
    expect(await SecureVault.checkMediaPermission()).toEqual({state:"partial"});
    expect(await SecureVault.getMediaItems()).toEqual({items:[{uri:"content://media/external/file/1"}]});
    expect(mock.register).toHaveBeenCalledTimes(1);
  });
  it("keeps real browser calls free from native plugin registration", async () => {
    const {SecureVault} = await import("./native-vault");
    expect(await SecureVault.checkMediaPermission()).toEqual({state:"granted"});
    expect(await SecureVault.shareFile({path:"a"})).toEqual({success:false});
    expect(mock.register).not.toHaveBeenCalled();
  });
});
