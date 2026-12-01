import { publicMediaRowKey } from "./native-media-normalize";

/** MediaStore item IDs include size/mtime, which change when the original
 * file is edited. Protection and display-name overrides must follow the
 * same public MediaStore row across rescans, without changing gallery IDs. */
const NATIVE_MEDIA_VERSIONED_ID = /^(content:\/\/media\/external(?:_[A-Za-z0-9_-]+)?\/(?:file|(?:images|video)\/media)\/[1-9][0-9]*):[0-9]+:[0-9]+$/;

export function persistentPhotoFlagKey(id: string): string {
  // Previous releases persisted both versioned IDs and native:<URI> keys.
  // Canonicalize both, so existing protection survives a provider alias
  // change. Keep the volume and never merge unrelated browser identifiers.
  const match = NATIVE_MEDIA_VERSIONED_ID.exec(id);
  const uri = id.startsWith("native:") ? id.slice(7) : match?.[1];
  if (!uri || (match && match[0] !== id)) return id;
  const row = publicMediaRowKey(uri);
  return row === null ? id : `native:${row}`;
}
