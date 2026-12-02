import { useEffect, useRef, useState } from "react";
import type { ScannedItem } from "@/lib/device-scan";
import { getThumb, thumbnailSourceKey } from "@/lib/thumbnails";

/** The grid is already virtualized. A WebView without IntersectionObserver
 * can safely decode its mounted tiles without blocking the entire album. */
export function LazyThumb({ item, albumCover = false }: { item: ScannedItem; albumCover?: boolean }) {
  const sourceKey = thumbnailSourceKey(item);
  const [result, setResult] = useState<{ key: string; url: string } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let cancelled = false;
    let requested = false;
    let observer: IntersectionObserver | undefined;
    const disconnect = () => {
      try { observer?.disconnect(); } catch { /* legacy observer detached */ }
    };
    const load = () => {
      if (cancelled || requested) return;
      requested = true;
      disconnect();
      void getThumb(item).then(url => {
        if (!cancelled) setResult({ key: sourceKey, url });
      }).catch(() => {
        // Leave the tile empty rather than displaying a stale photo.
      });
    };
    // Album overview is not virtualized: preserve its existing lazy original
    // image fallback if a legacy browser cannot observe visibility.
    const fallback = () => {
      if (albumCover && item.kind === "image") {
        disconnect();
        requested = true;
        if (!cancelled) setResult({ key: sourceKey, url: item.url });
      } else load();
    };
    try {
      if (typeof IntersectionObserver === "function") {
        observer = new IntersectionObserver(entries => {
          if (entries.some(entry => entry.isIntersecting)) load();
        }, { rootMargin: "200px" });
        observer.observe(el);
      } else fallback();
    } catch { fallback(); }
    return () => { cancelled = true; disconnect(); };
  }, [item, sourceKey, albumCover]);
  // Never show the previous source even for one frame when MediaStore reuses
  // a row ID or a browser scan replaces a Blob URL.
  const src = result?.key === sourceKey ? result.url : null;
  return (
    <div ref={ref} className="absolute inset-0">
      {src && (
        <img src={src} alt="" loading="lazy" decoding="async"
          onError={() => {
            // A long-lived album cover may outlive the bounded thumbnail
            // cache. Recover its original image if an evicted blob fails.
            if (item.kind === "image" && src !== item.url)
              setResult(current => current?.key === sourceKey && current.url === src
                ? { key: sourceKey, url: item.url } : current);
          }}
          className="absolute inset-0 h-full w-full object-cover" />
      )}
    </div>
  );
}
