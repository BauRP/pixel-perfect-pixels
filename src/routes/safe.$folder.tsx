import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AppShell, ScreenHeader } from "@/components/AppShell";
import { useVault, vault, fmtBytes, type EncryptedFile } from "@/lib/vault-store";
import { useT, useLang } from "@/lib/i18n";
import { safeOriginalsUnconfirmedCopy } from "@/lib/media-access-copy";
import {
  ArrowLeft, FileIcon, MoreVertical, Plus, Pencil, Trash2,
  ImageIcon, FileText, Film, Loader2, ArrowLeftToLine, X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type UIEvent } from "react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { safePin, useSafePin } from "@/lib/pin-store";
import { SafePinGate } from "@/components/SafePinGate";
import { ViewerVideo } from "@/components/ViewerVideo";
import { encodeSafeRestoreBlob } from "@/lib/safe-restore-encode";
import { liveSafePickerIds, nextSafePickerPage } from "@/lib/safe-picker-pagination";
import { useBackHandler } from "@/lib/back-handler";
import { toast } from "sonner";
import { useDeviceScan, materializeFile, deviceScan, type ScannedItem } from "@/lib/device-scan";
import { photoFlags } from "@/lib/photo-flags";
import { partitionDeletableMedia } from "@/lib/media-delete-protection";
import { isCompleteMediaForSafeMove, currentSecuredNativePaths } from "@/lib/safe-move-integrity";
import { safeImportHasSpace } from "@/lib/safe-import-space";
import {
  isNative, deleteOriginals, ensurePrivateVaultDir,
  restoreToPublic, shareNative, getNativeStorageFreeBytes,
} from "@/lib/native-vault";
import { ConfirmSheet } from "./gallery.$folder";
import {
  Dialog as PickerDialog, DialogContent as PickerDialogContent,
  DialogHeader as PickerDialogHeader, DialogTitle as PickerDialogTitle,
  DialogFooter as PickerDialogFooter,
} from "@/components/ui/dialog";
import { Check } from "lucide-react";

export const Route = createFileRoute("/safe/$folder")({
  head: () => ({
    meta: [
      { title: "Private Folder — Vault" },
      { name: "description", content: "View encrypted photos and videos in a private Safe folder." },
      { property: "og:title", content: "Private Folder — Vault" },
      { property: "og:description", content: "View encrypted photos and videos in a private Safe folder." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SafeFolderView,
});

function SafeFolderView() {
  const { folder: folderId } = Route.useParams();
  const navigate = useNavigate();
  const t = useT();
  const [lang] = useLang();
  const pin = useSafePin();
  const vaultUnlocked = useVault((s) => s.unlocked);
  const folder = useVault((s) => s.folders.find((f) => f.id === folderId));
  const fileInput = useRef<HTMLInputElement>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [busy, setBusy] = useState(false);
  // Synchronous guard: state updates alone cannot stop two simultaneous
  // Safe imports or a restore racing with an import.
  const operationPending = useRef(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [viewer, setViewer] = useState<{ file: EncryptedFile; url: string } | null>(null);
  const [confirmFile, setConfirmFile] = useState<EncryptedFile | null>(null);
  // Closing a Safe preview also invalidates any slower previous decrypt.
  // Authorization by key epoch alone does not detect an ordinary Close tap.
  const previewGeneration = useRef(0);
  const closeViewer = useCallback(() => {
    previewGeneration.current++;
    setViewer(null);
  }, []);
  useEffect(() => () => { previewGeneration.current++; }, []);

  // Hardware back: fullscreen media first, then the picker, then one level
  // up from the Safe folder to the Safe root.
  useBackHandler(viewer !== null, useCallback(() => { closeViewer(); return true; }, [closeViewer]));
  useBackHandler(viewer === null && pickerOpen,
    useCallback(() => { setPickerOpen(false); return true; }, []));
  useBackHandler(viewer === null && !pickerOpen,
    useCallback(() => { navigate({ to: "/safe" }); return true; }, [navigate]));

  // Guarantee the private, non-indexable vault directory exists for ANY
  // user-created folder (never hardcoded to one album).
  useEffect(() => { void ensurePrivateVaultDir(); }, []);

  // Revoke object URL when viewer closes to avoid keeping plaintext in memory.
  useEffect(() => () => { if (viewer) URL.revokeObjectURL(viewer.url); }, [viewer]);

  // Require BOTH the UI PIN session flag AND an in-memory vault key. The
  // vault key is process-scoped (never persisted) so any cold restart
  // must round-trip through the PIN gate to re-derive it, otherwise
  // vault.addFiles() throws "Vault is locked".
  const gate = !pin.unlocked || !vaultUnlocked;

  // A lock must immediately obscure a previously decrypted image/video,
  // not leave the z-80 viewer above the z-70 PIN gate. The existing URL
  // cleanup effect revokes plaintext object URLs after viewer closes.
  useEffect(() => {
    if (!gate) return;
    closeViewer();
    setConfirmFile(null);
    setPickerOpen(false);
  }, [gate, closeViewer]);

  // Async operations are authorized for one key epoch only. A later lock or
  // password change invalidates the token, including an immediate re-unlock.
  const requireSafeSession = (token: number | null) => {
    if (!safePin.isUnlocked() || !vault.isAccessTokenCurrent(token))
      throw new Error("Safe was locked during operation");
  };

  if (!folder) {
    return (
      <AppShell>
        <ScreenHeader title={t("not_found")} />
        <div className="px-5 py-8 text-sm text-muted-foreground">{t("folder_not_found")}</div>
      </AppShell>
    );
  }

  const onPick = async (files: File[]) => {
    if (files.length === 0 || operationPending.current) return;
    operationPending.current = true;
    const accessToken = vault.captureAccessToken();
    setBusy(true);
    try {
      requireSafeSession(accessToken);
      await vault.addFiles(folder.id, files);
      requireSafeSession(accessToken);
      toast.success(t("encrypted_count", { n: files.length }));
    } catch (e) {
      toast.error((e as Error).message ?? t("encryption_failed"));
    } finally {
      operationPending.current = false;
      setBusy(false);
    }
  };

  const addFromGallery = async (items: ScannedItem[]) => {
    if (items.length === 0 || operationPending.current) return;
    operationPending.current = true;
    const accessToken = vault.captureAccessToken();
    setBusy(true);
    try {
      requireSafeSession(accessToken);
      // Scoped MediaStore owns deletion; no unrestricted all-files access
      // needs to be requested just to move media into the Safe.

      // Moving a photo into Safe requires deleting its public original.
      // A protection flag forbids that deletion in every other gallery
      // flow; enforce the SAME policy before any encryption/import starts.
      // Protected selections remain intact in the public library.
      photoFlags.refreshProtection();
      const { allowed: movable, protectedItems } = partitionDeletableMedia(
        items, photoFlags.isProtected,
      );
      if (protectedItems.length > 0) toast.warning(t("protected_toast"));
      if (movable.length === 0) return;

      // Resolve the picker against the live authorized index before any
      // private read. Retain only exact, unambiguous native source rows.
      const nativePaths = isNative() ? new Set(currentSecuredNativePaths(
        movable, deviceScan.authorizedNativeRows(), photoFlags.isProtected,
      )) : null;
      const uniqueMovable = [...new Set(movable)].filter(item =>
        nativePaths === null || (!!item.nativeUri && nativePaths.has(item.nativeUri)));
      if (uniqueMovable.length === 0) throw new Error(t("no_readable_files"));

      // 1. Read + encrypt each permitted item into the app's private,
      //    .nomedia-guarded internal directory (one at a time).
      const secured: ScannedItem[] = [];
      for (const it of uniqueMovable) {
        requireSafeSession(accessToken);
        try {
          // Re-read native media rather than moving a cached preview of an older file.
          if (isNative()) {
            const free = await getNativeStorageFreeBytes();
            requireSafeSession(accessToken);
            if (!safeImportHasSpace(free, [it.size]))
              throw new Error("Not enough device storage to safely import into Safe");
          }
          const file = await materializeFile(it, {
            fresh: true, assertCurrent: () => requireSafeSession(accessToken),
          });
          requireSafeSession(accessToken);
          if (!isCompleteMediaForSafeMove(it.size, file.size)) {
            throw new Error("Selected media could not be read completely");
          }
          // Remember where the original lived so "Restore" can put it back
          // in exactly the same public folder later on.
          await vault.addFiles(folder.id, [file], [{ origPath: it.path }]);
          requireSafeSession(accessToken);
          secured.push(it);
        } catch {
          // Stop the batch immediately after locking. The Safe index is
          // preserved and public originals are never deleted on this path.
          requireSafeSession(accessToken);
          // Private filenames and native exception messages may include personal
          // paths; log a non-identifying counter/status only.
          console.warn("[Vault] one selected item could not be secured");
        }
      }
      requireSafeSession(accessToken);
      if (secured.length === 0) throw new Error(t("no_readable_files"));

      // 2. Only AFTER the encrypted copy is safely written do we delete the
      //    originals from public storage, so the media disappears from the
      //    system gallery and every third-party file manager.
      let removed = 0;
      if (isNative()) {
        requireSafeSession(accessToken);
        // Encryption can take seconds or minutes. Revalidate the live gallery
        // row and protection flag, rather than deleting a stale selection.
        photoFlags.refreshProtection();
        const paths = currentSecuredNativePaths(
          secured, deviceScan.authorizedNativeRows(), photoFlags.isProtected,
        );
        if (paths.length > 0) {
          const res = await deleteOriginals(paths, batch => {
            requireSafeSession(accessToken);
            if (!photoFlags.refreshProtection()) return false;
            const current = new Set(currentSecuredNativePaths(
              secured, deviceScan.authorizedNativeRows(), photoFlags.isProtected,
            ));
            return batch.every(path => current.has(path));
          });
          removed = res.deleted.length;
          deviceScan.removeByPaths(res.deleted);
        }
        const unconfirmed = secured.length - removed;
        if (unconfirmed > 0) {
          toast.warning(safeOriginalsUnconfirmedCopy[lang].replace("{n}", String(unconfirmed)));
        }
        // A cancelled or unconfirmed system receipt can also reflect a
        // permission change. Refresh the public index without dropping the
        // successfully encrypted copies.
        deviceScan.requestRescan();
      }
      toast.success(
        isNative()
          ? t("moved_to_safe", { n: secured.length, removed })
          : t("encrypted_count", { n: secured.length }),
      );
    } catch (e) {
      toast.error((e as Error).message ?? t("encryption_failed"));
    } finally {
      operationPending.current = false;
      setBusy(false);
    }
  };

  const openFile = async (f: EncryptedFile) => {
    if (operationPending.current) return;
    const request = ++previewGeneration.current;
    const accessToken = vault.captureAccessToken();
    try {
      requireSafeSession(accessToken);
      const blob = await vault.decryptFile(f);
      requireSafeSession(accessToken);
      // A user may close, select another file, or lock the Safe while the
      // older decrypt was running. Never revive a stale plaintext preview.
      if (request !== previewGeneration.current) return;
      const url = URL.createObjectURL(blob);
      if (request !== previewGeneration.current) URL.revokeObjectURL(url);
      else setViewer({ file: f, url });
    } catch {
      if (request === previewGeneration.current) toast.error(t("decryption_failed"));
    }
  };

  /**
   * Decrypt a vaulted file and write it back to its original public folder,
   * then drop it from the Safe. The media becomes visible to the system
   * gallery and to every other app again.
   */
  const restoreFromSafe = async (f: EncryptedFile) => {
    if (operationPending.current) return;
    operationPending.current = true;
    const accessToken = vault.captureAccessToken();
    let releaseRestore: (() => void) | null = null;
    setBusy(true);
    try {
      requireSafeSession(accessToken);
      releaseRestore = vault.beginFileRestore(folder.id, f.id);
      const blob = await vault.decryptFile(f);
      requireSafeSession(accessToken);
      if (blob.size !== f.size || blob.size <= 0) throw new Error(t("restore_failed"));
      if (isNative()) {
        const base64 = await encodeSafeRestoreBlob(blob, () => requireSafeSession(accessToken));
        requireSafeSession(accessToken);
        const publishedPath = await restoreToPublic({
          base64,
          name: f.name,
          mime: f.type,
          relativePath: publicRelativeDir(f),
          expectedBytes: blob.size,
        });
        // Never delete the only encrypted original when a broken bridge
        // acknowledges a restore but provides no published public media.
        if (!publishedPath) throw new Error(t("restore_failed"));
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = f.name; a.click();
        // Browsers do not expose whether a Save dialog was cancelled or the
        // download was blocked. Keep the only encrypted copy in the Safe.
        setTimeout(() => URL.revokeObjectURL(url), 30_000);
      }
      // If the Safe locks while Android is writing the restored file,
      // preserve the encrypted original. A duplicate is recoverable; a
      // deleted only copy is not.
      requireSafeSession(accessToken);
      if (isNative()) {
        // The original is removed only AFTER native publication and session
        // validation. Release the deletion lease immediately before the
        // synchronous metadata commit; another UI event cannot interleave.
        releaseRestore?.();
        releaseRestore = null;
        vault.deleteFile(folder.id, f.id);
        void deviceScan.scan();
      }
      closeViewer();
      toast.success(t("restored"));
    } catch (e) {
      toast.error((e as Error).message ?? t("restore_failed"));
    } finally {
      releaseRestore?.();
      operationPending.current = false;
      setBusy(false);
    }
  };

  const doDeleteFolder = () => {
    if (operationPending.current) return;
    try {
      vault.deleteFolder(folder.id);
      navigate({ to: "/safe" });
    } catch (e) {
      toast.error((e as Error).message ?? t("delete"));
    }
  };

  const openRename = () => {
    setRenameValue(folder.name);
    setRenameOpen(true);
  };
  const doRename = () => {
    const n = renameValue.trim();
    if (!n || operationPending.current) return;
    try {
      vault.renameFolder(folder.id, n);
      setRenameOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("encryption_failed"));
    }
  };

  return (
    <AppShell>
      <ScreenHeader
        title={folder.name}
        subtitle={`${folder.files.length} ${t("items")} · ${fmtBytes(folder.files.reduce((a, x) => a + x.size, 0))}`}
        back={
          <button
            onClick={() => navigate({ to: "/safe" })}
            className="tap -ml-2 grid place-items-center rounded-full"
            aria-label={t("back")}
          >
            <ArrowLeft size={22} />
          </button>
        }
        right={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="tap grid h-10 w-10 place-items-center rounded-full"
                style={{ background: "var(--color-surface)" }}
                aria-label={t("menu")}
              >
                <MoreVertical size={20} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="rounded-2xl min-w-[180px]">
              <DropdownMenuItem onClick={() => setPickerOpen(true)}>
                <Plus size={16} className="mr-2" /> {t("add")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => fileInput.current?.click()}>
                <FileIcon size={16} className="mr-2" /> {t("browse_files")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={openRename}>
                <Pencil size={16} className="mr-2" /> {t("rename")}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={busy}
                onClick={() => { if (!operationPending.current) setConfirmDelete(true); }}
                className="text-destructive focus:text-destructive"
              >
                <Trash2 size={16} className="mr-2" /> {t("delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />

      <div className="px-4 pt-4">
        {folder.files.length === 0 ? (
          <div
            className="rounded-3xl p-8 text-center animate-fade-up"
            style={{ background: "var(--color-surface)", border: "1px dashed var(--color-border)" }}
          >
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl" style={{ background: "var(--color-muted)" }}>
              <FileIcon size={22} className="text-muted-foreground" />
            </div>
            <p className="mt-4 text-sm text-muted-foreground">{t("empty_folder")}</p>
            <button
              onClick={() => setPickerOpen(true)}
              disabled={busy}
              className="mt-5 tap rounded-full px-5 py-2.5 text-sm font-semibold disabled:opacity-60"
              style={{ background: "var(--color-accent)", color: "var(--color-accent-foreground)" }}
            >
              {busy ? <Loader2 size={14} className="inline mr-1.5 animate-spin" /> : <Plus size={14} className="inline mr-1.5" />}
              {t("add")}
            </button>
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {folder.files.map((f, i) => (
              <li
                key={f.id}
                className="flex items-center gap-3 rounded-2xl p-3 animate-fade-up"
                style={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", animationDelay: `${Math.min(i, 20) * 25}ms` }}
              >
                <button
                  onClick={() => openFile(f)}
                  data-safe-private-file={f.name}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left tap"
                >
                  <span className="grid h-11 w-11 place-items-center rounded-xl shrink-0" style={{ background: "var(--color-muted)" }}>
                    <FileKindIcon type={f.type} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{f.name}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {fmtBytes(f.size)} · AES-256-GCM
                    </div>
                  </div>
                </button>
                <button
                  onClick={() => { if (!operationPending.current) setConfirmFile(f); }}
                  disabled={busy}
                  className="tap grid place-items-center rounded-full text-destructive disabled:opacity-50"
                  aria-label={t("delete")}
                >
                  <Trash2 size={18} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <input
        ref={fileInput}
        data-safe-file-input
        type="file"
        multiple
        accept="image/*,video/*"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? []);
          // Reset after copying. Selecting the same file again must work,
          // including after a denied permission or a failed import.
          e.currentTarget.value = "";
          void onPick(files);
        }}
      />

      <GalleryPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        onConfirm={async (items) => {
          setPickerOpen(false);
          await addFromGallery(items);
        }}
      />

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent className="rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("delete_folder")}?</AlertDialogTitle>
            <AlertDialogDescription>
              {t("delete_folder_files_confirm", { name: folder.name, n: folder.files.length })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={doDeleteFolder} className="bg-destructive text-destructive-foreground">
              {t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogContent className="rounded-3xl">
          <DialogHeader>
            <DialogTitle>{t("rename")}</DialogTitle>
          </DialogHeader>
          <Input
            autoFocus
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && doRename()}
            className="h-12 rounded-2xl"
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRenameOpen(false)}>{t("cancel")}</Button>
            <Button onClick={doRename} disabled={!renameValue.trim()}>{t("save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/*
        Decrypted media viewer.

        Plain fullscreen layer instead of a Radix dialog: the dialog put
        `pointer-events: none` on <body> and focus-trapped the tree, which
        broke the delete confirmation, and its header crammed the action
        buttons into the title row so Close overlapped Delete.
      */}
      {viewer && !gate && (
        <div
          className="fixed inset-0 z-[80] flex flex-col bg-black text-white"
          style={{ paddingLeft: "var(--app-safe-left)", paddingRight: "var(--app-safe-right)" }}
        >
          <div
            className="flex min-w-0 flex-wrap items-center gap-2 px-3 pb-3"
            style={{
              background: "linear-gradient(180deg, rgba(0,0,0,.85), transparent)",
              paddingTop: "calc(var(--app-safe-top) + 0.5rem)",
            }}
          >
            <span className="min-w-0 flex-1 truncate text-sm font-medium">
              {viewer.file.name}
            </span>
            {/* Restore · Delete · Close — evenly spaced, never overlapping. */}
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => void restoreFromSafe(viewer.file)}
                data-safe-restore
                disabled={busy}
                className="tap grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 disabled:opacity-50"
                aria-label={t("restore")}
                title={t("restore")}
              >
                {busy ? <Loader2 size={18} className="animate-spin" /> : <ArrowLeftToLine size={18} />}
              </button>
              <button
                type="button"
                onClick={() => { if (!operationPending.current) setConfirmFile(viewer.file); }}
                disabled={busy}
                className="tap grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 text-red-400 disabled:opacity-50"
                aria-label={t("delete")}
                title={t("delete")}
              >
                <Trash2 size={18} />
              </button>
              <button
                type="button"
                onClick={closeViewer}
                className="tap grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10"
                aria-label={t("close")}
                title={t("close")}
              >
                <X size={18} />
              </button>
            </div>
          </div>

          <div className="flex flex-1 items-center justify-center overflow-hidden px-2"
            style={{ paddingBottom: "calc(var(--app-safe-bottom) + 0.5rem)" }}>
            {viewer.file.type.startsWith("video/") ? (
              <ViewerVideo src={viewer.url} transform="" onDimensions={() => {}} />
            ) : viewer.file.type.startsWith("image/") ? (
              <img
                data-safe-decrypted-image
                src={viewer.url}
                alt={viewer.file.name}
                className="max-h-full max-w-full object-contain"
              />
            ) : (
              <div className="p-8 text-sm text-white/80">{viewer.file.type}</div>
            )}
          </div>
        </div>
      )}

      {confirmFile && !gate && (
        <ConfirmSheet
          message={
            confirmFile.type.startsWith("video/")
              ? t("confirm_delete_video")
              : t("confirm_delete_photo")
          }
          confirmLabel={t("yes")}
          cancelLabel={t("cancel")}
          onCancel={() => setConfirmFile(null)}
          onConfirm={() => {
            if (operationPending.current) return;
            try {
              vault.deleteFile(folder.id, confirmFile.id);
              setConfirmFile(null);
              closeViewer();
              toast.success(t("deleted"));
            } catch (e) {
              toast.error((e as Error).message ?? t("delete"));
            }
          }}
        />
      )}

      {gate && (
        <SafePinGate
          onCancel={() => navigate({ to: "/safe" })}
          onSuccess={() => { /* pin session handled internally */ }}
        />
      )}
    </AppShell>
  );
}

function FileKindIcon({ type }: { type: string }) {
  if (type.startsWith("image/")) return <ImageIcon size={18} />;
  if (type.startsWith("video/")) return <Film size={18} />;
  return <FileText size={18} />;
}

/**
 * Full-screen picker that lets the user select photos/videos from their
 * already-scanned device gallery to encrypt into a Safe folder.
 */
function GalleryPicker({
  open, onOpenChange, onConfirm,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onConfirm: (items: ScannedItem[]) => void;
}) {
  const t = useT();
  const albums = useDeviceScan((s) => s.albums);
  const scanning = useDeviceScan((s) => s.scanning);
  const scanned = useDeviceScan((s) => s.scanned);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pageSize, setPageSize] = useState(90);
  const pickerScrollRef = useRef<HTMLDivElement | null>(null);
  // Render just a bounded initial page even with thousands of gallery files.
  // Further files remain reachable by scrolling without losing selection.
  const flat = useMemo(() => albums.flatMap(a => a.items), [albums]);
  const availableIds = useMemo(() => new Set(flat.map(item => item.id)), [flat]);
  const liveSelected = useMemo(() => liveSafePickerIds(selected, availableIds), [selected, availableIds]);
  const shown = useMemo(() => flat.slice(0, pageSize), [flat, pageSize]);

  useEffect(() => {
    if (!open) { setSelected(new Set()); setPageSize(90); }
  }, [open]);

  useEffect(() => {
    // The Safe can be opened directly after a cold Android start, without
    // visiting the Gallery root that normally starts the MediaStore scan.
    if (open && isNative() && !scanned && !scanning) void deviceScan.scan();
  }, [open, scanned, scanning]);

  const revealNextPage = (event: UIEvent<HTMLDivElement>) => {
    const list = event.currentTarget;
    if (list.scrollHeight - list.scrollTop - list.clientHeight <
        Math.max(200, list.clientHeight / 2)) {
      setPageSize(count => nextSafePickerPage(flat.length, count));
    }
  };

  useEffect(() => {
    if (!open || pageSize >= flat.length) return;
    // The first 90 items might not overflow a large tablet window. In that
    // case no scroll event fires and all later files become unreachable.
    // Reveal another bounded page only when the layout cannot scroll.
    const frame = requestAnimationFrame(() => {
      const list = pickerScrollRef.current;
      if (list && list.clientHeight > 0 &&
          list.scrollHeight <= list.clientHeight + 2) {
        setPageSize(count => nextSafePickerPage(flat.length, count));
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [open, pageSize, flat.length]);

  const toggle = (id: string) => setSelected((prev) => {
    const n = new Set(prev);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  return (
    <PickerDialog open={open} onOpenChange={onOpenChange}>
      <PickerDialogContent className="rounded-3xl max-w-md p-0 overflow-hidden">
        <PickerDialogHeader className="px-4 pt-4 pb-2">
          <PickerDialogTitle className="text-base">
            {t("select_media", { n: liveSelected.size })}
          </PickerDialogTitle>
        </PickerDialogHeader>
        <div ref={pickerScrollRef} className="max-h-[60vh] overflow-y-auto px-2" onScroll={revealNextPage}>
          {flat.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              {scanning ? t("scanning_device") : t("no_media_found")}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1 pb-3">
              {shown.map((it) => {
                const isSel = liveSelected.has(it.id);
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => toggle(it.id)}
                    className="relative aspect-square overflow-hidden rounded-lg"
                    style={{ background: "var(--color-muted)" }}
                  >
                    {it.kind === "image" ? (
                      <img src={it.url} alt="" className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
                    ) : (
                      <div className="absolute inset-0 grid place-items-center">
                        <Film size={20} className="text-white/80" />
                      </div>
                    )}
                    <span
                      className="absolute top-1 right-1 grid h-5 w-5 place-items-center rounded-full border-2"
                      style={{
                        background: isSel ? "var(--color-accent)" : "rgba(0,0,0,.45)",
                        borderColor: isSel ? "var(--color-accent)" : "rgba(255,255,255,.85)",
                      }}
                    >
                      {isSel && <Check size={12} className="text-white" strokeWidth={3} />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <PickerDialogFooter className="px-4 pb-3">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{t("cancel")}</Button>
          <Button
            onClick={() => onConfirm(flat.filter((f) => liveSelected.has(f.id)))}
            disabled={liveSelected.size === 0}
          >
            {liveSelected.size > 0 ? t("add_with_count", { n: liveSelected.size }) : t("add")}
          </Button>
        </PickerDialogFooter>
      </PickerDialogContent>
    </PickerDialog>
  );
}

/**
 * Derive the public relative directory ("DCIM/Camera", "Pictures/Screenshots")
 * from the absolute path the file was originally imported from.
 */
function publicRelativeDir(f: EncryptedFile): string {
  const abs = f.origPath ?? "";
  const dir = abs.slice(0, abs.lastIndexOf("/"));
  const m = dir.match(/(?:emulated\/\d+|sdcard|storage\/[^/]+)\/(.+)$/);
  if (m && m[1]) return m[1];
  // MediaStore records a RELATIVE_PATH instead of an absolute filesystem path.
  // Restore to the same gallery album rather than generic Pictures/Movies.
  if (dir && !dir.startsWith("/") && !dir.startsWith("content:")) return dir;
  return f.type.startsWith("video/") ? "Movies" : "Pictures";
}
