import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ check: vi.fn(), request: vi.fn(), items: vi.fn() }));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => true, convertFileSrc: (s: string) => s },
  registerPlugin: () => ({
    checkMediaPermission: mock.check, requestMediaPermission: mock.request, getMediaItems: mock.items,
  }),
}));
vi.mock("@capacitor/filesystem", () => ({Directory: {}, Filesystem: {}}));
const row = {uri:"content://media/external/file/1", name:"photo.jpg", mime:"image/jpeg", relativePath:"DCIM", size:3, mtime:1};
beforeEach(() => { vi.resetModules(); vi.resetAllMocks(); mock.items.mockResolvedValue({items:[row]}); });
describe("native permission changes", () => {
  it("can retry a failed first permission request rather than disabling it forever", async () => {
    mock.check.mockResolvedValue({state:"prompt"});
    mock.request.mockRejectedValueOnce(new Error("bridge unavailable")).mockResolvedValueOnce({state:"granted"});
    const { deviceScan } = await import("./device-scan");
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
    await deviceScan.scan();
    expect(mock.request).toHaveBeenCalledTimes(2);
    expect(deviceScan.getAlbum("DCIM")?.items).toHaveLength(1);
  });
  it("drops previously granted albums on confirmed narrower access even if the new scan fails", async () => {
    mock.check.mockResolvedValue({state:"granted"});
    const { deviceScan } = await import("./device-scan");
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")?.items).toHaveLength(1);
    mock.check.mockResolvedValue({state:"partial"});
    mock.items.mockRejectedValueOnce(new Error("query unavailable"));
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
  });
  it("rejects malformed permission replies without treating them as deletion", async () => {
    mock.check.mockResolvedValue({state:"granted"});
    const { deviceScan } = await import("./device-scan");
    await deviceScan.scan();
    mock.check.mockResolvedValue({state:"garbage"});
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")?.items).toHaveLength(1);
    expect(mock.items).toHaveBeenCalledTimes(1);
  });
});
