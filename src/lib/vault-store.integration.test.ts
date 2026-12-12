import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const disk = vi.hoisted(() => ({
  blobs: new Map<string,string>(),
  publish: vi.fn(),
}));
vi.mock("@capacitor/core",()=>({
  Capacitor:{isNativePlatform:()=>true},
  registerPlugin:()=>({
    ensurePrivateDir:async()=>({path:"private",nomedia:true}),
    getStorageSpace:async()=>({availableBytes:1024*1024*1024}),
    restoreFile:disk.publish,
  }),
}));
vi.mock("@capacitor/filesystem",()=>({
  Directory:{Data:"DATA"}, Encoding:{UTF8:"utf8"},
  Filesystem:{
    mkdir:async()=>{},
    writeFile:async({path,data}:{path:string;data:string})=>{
      disk.blobs.set(path,data); return {uri:path};
    },
    readFile:async({path}:{path:string})=>{
      const data=disk.blobs.get(path);
      if(data===undefined) throw new Error("missing encrypted file");
      return {data};
    },
    deleteFile:async({path}:{path:string})=>{disk.blobs.delete(path);},
  },
}));
beforeEach(()=>{
  vi.resetModules();
  vi.stubGlobal("crypto",webcrypto);
  localStorage.clear();sessionStorage.clear();
  disk.blobs.clear();disk.publish.mockReset();
});
afterEach(()=>{vi.unstubAllGlobals();localStorage.clear();sessionStorage.clear();});
const KEY="vault.store.v3";
const original=[9,8,0,255,7,6];
const source={name:"photo.jpg",type:"image/jpeg",size:original.length,
  arrayBuffer:async()=>new Uint8Array(original).buffer} as File;

it("encrypts real bytes, survives restart, changes PIN and restores only after a verified publication",async()=>{
  let {vault}=await import("./vault-store");
  let {safePin}=await import("./pin-store");
  const {establishSafePin}=await import("./safe-pin-auth");
  let {unlockSafeWithPin,changeSafePin}=await import("./safe-pin-auth");
  expect(await establishSafePin("1234")).toBe(true);
  const folder=vault.createFolder("Private");
  await vault.addFiles(folder,[source],[{origPath:"DCIM/Camera/photo.jpg"}]);
  const entry=JSON.parse(localStorage.getItem(KEY)!).folders[0].files[0];
  const encrypted=disk.blobs.get(entry.blobPath)!;
  expect(encrypted).toBeTruthy();
  expect(encrypted).not.toBe(btoa(String.fromCharCode(...original)));
  expect(entry.cipher).toBeUndefined();
  expect(localStorage.getItem(KEY)).not.toContain(encrypted);
  safePin.lock();
  await expect(vault.decryptFile(entry)).rejects.toThrow("locked");
  vi.resetModules();
  ({vault}=await import("./vault-store"));
  ({safePin}=await import("./pin-store"));
  ({unlockSafeWithPin,changeSafePin}=await import("./safe-pin-auth"));
  expect(safePin.isUnlocked()).toBe(false);
  expect(await unlockSafeWithPin("0000")).toBe(false);
  expect(await unlockSafeWithPin("1234")).toBe(true);
  expect(await changeSafePin("1234","5678")).toBe(true);
  safePin.lock();
  expect(await unlockSafeWithPin("1234")).toBe(false);
  expect(await unlockSafeWithPin("5678")).toBe(true);
  const {readFileBytes}=await import("./file-bytes");
  const {encodeSafeRestoreBlob}=await import("./safe-restore-encode");
  const {restoreToPublic}=await import("./native-vault");
  const release=vault.beginFileRestore(folder,entry.id);
  const blob=await vault.decryptFile(entry);
  expect([...new Uint8Array(await readFileBytes(blob))]).toEqual(original);
  const base64=await encodeSafeRestoreBlob(blob);
  const request={base64,name:entry.name,mime:entry.type,relativePath:"DCIM/Camera",expectedBytes:original.length};
  disk.publish.mockResolvedValueOnce({path:"content://media/external/images/media/42",bytesWritten:1});
  await expect(restoreToPublic(request)).rejects.toThrow("complete published");
  expect(disk.blobs.get(entry.blobPath)).toBe(encrypted);
  expect(()=>vault.deleteFile(folder,entry.id)).toThrow("being restored");
  disk.publish.mockResolvedValueOnce({path:"content://media/external/images/media/42",bytesWritten:original.length});
  expect(await restoreToPublic(request)).toBe("content://media/external/images/media/42");
  expect([...atob(disk.publish.mock.calls[1][0].base64)].map(c=>c.charCodeAt(0))).toEqual(original);
  release();
  vault.deleteFile(folder,entry.id);
  await vi.waitFor(()=>expect(disk.blobs.has(entry.blobPath)).toBe(false));
  expect(JSON.parse(localStorage.getItem(KEY)!).folders[0].files).toEqual([]);
},20000);

it("rejects tampered ciphertext after a verified import without discarding its index",async()=>{
  const {vault}=await import("./vault-store");
  await vault.setInitialPassword("1234");
  const folder=vault.createFolder("Private");
  await vault.addFiles(folder,[source]);
  const entry=JSON.parse(localStorage.getItem(KEY)!).folders[0].files[0];
  const cipher=disk.blobs.get(entry.blobPath)!;
  disk.blobs.set(entry.blobPath,(cipher[0]==="A"?"B":"A")+cipher.slice(1));
  await expect(vault.decryptFile(entry)).rejects.toThrow();
  expect(JSON.parse(localStorage.getItem(KEY)!).folders[0].files).toHaveLength(1);
  disk.blobs.set(entry.blobPath,cipher);
  expect((await vault.decryptFile(entry)).size).toBe(original.length);
},15000);

it("repairs corrupt UI PIN metadata only with the real AES PIN and preserves ciphertext",async()=>{
  let {vault}=await import("./vault-store");
  let {safePin}=await import("./pin-store");
  const {establishSafePin}=await import("./safe-pin-auth");
  let {unlockSafeWithPin}=await import("./safe-pin-auth");
  expect(await establishSafePin("1234")).toBe(true);
  const folder=vault.createFolder("Private");
  await vault.addFiles(folder,[source]);
  const index=localStorage.getItem(KEY)!;
  const entry=JSON.parse(index).folders[0].files[0];
  const ciphertext=disk.blobs.get(entry.blobPath);
  safePin.lock();
  localStorage.setItem("vault.safe.pin.v1",JSON.stringify({salt:42,hash:"bad"}));
  vi.resetModules();
  ({vault}=await import("./vault-store"));
  ({safePin}=await import("./pin-store"));
  ({unlockSafeWithPin}=await import("./safe-pin-auth"));
  expect(safePin.hasPin()).toBe(true);
  expect(await unlockSafeWithPin("0000")).toBe(false);
  expect(safePin.isUnlocked()).toBe(false);
  expect(await unlockSafeWithPin("1234")).toBe(true);
  expect(safePin.isUnlocked()).toBe(true);
  expect(localStorage.getItem(KEY)).toBe(index);
  expect(disk.blobs.get(entry.blobPath)).toBe(ciphertext);
  expect((await vault.decryptFile(entry)).size).toBe(original.length);
},20000);

it("recovers the correct authentication path after a transient initial Safe index read failure",async()=>{
  let {vault}=await import("./vault-store");
  let {safePin}=await import("./pin-store");
  const {establishSafePin}=await import("./safe-pin-auth");
  expect(await establishSafePin("1234")).toBe(true);
  const folder=vault.createFolder("Private");
  await vault.addFiles(folder,[source]);
  const index=localStorage.getItem(KEY)!;
  safePin.lock();
  vi.resetModules();
  const originalGet=Storage.prototype.getItem;
  let blocked=true;
  const get=vi.spyOn(Storage.prototype,"getItem").mockImplementation(function(this:Storage,key:string){
    if(blocked&&key===KEY)throw new Error("storage unavailable");
    return originalGet.call(this,key);
  });
  try{
    ({vault}=await import("./vault-store"));
    ({safePin}=await import("./pin-store"));
    const {unlockSafeWithPin}=await import("./safe-pin-auth");
    await expect(unlockSafeWithPin("1234")).rejects.toThrow("Safe metadata could not be read");
    blocked=false;
    expect(await unlockSafeWithPin("1234")).toBe(true);
    expect(safePin.isUnlocked()).toBe(true);
    expect(localStorage.getItem(KEY)).toBe(index);
    expect((await vault.decryptFile(JSON.parse(index).folders[0].files[0])).size).toBe(original.length);
  }finally{get.mockRestore();}
},20000);

it("does not treat a damaged legacy PIN record as permission to create a fresh encryption key",async()=>{
  localStorage.setItem("vault.safe.pin.v1","broken");
  const {safePin}=await import("./pin-store");
  const {establishSafePin,changeSafePin}=await import("./safe-pin-auth");
  expect(safePin.hasPin()).toBe(true);
  expect(await establishSafePin("1234")).toBe(false);
  expect(await changeSafePin("1234","5678")).toBe(false);
  expect(localStorage.getItem(KEY)).toBeNull();
  expect(localStorage.getItem("vault.safe.pin.v1")).toBe("broken");
});
