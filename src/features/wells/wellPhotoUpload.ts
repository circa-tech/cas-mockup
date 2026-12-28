export const wellPhotoAcceptedTypes = ["image/jpeg", "image/png", "image/webp"] as const;
/** Same limit as the API (WELL_PHOTO_MAX_BYTES). */
export const wellPhotoMaxBytes = 10 * 1024 * 1024;

const acceptedExtensions = /\.(jpe?g|png|webp)$/i;

/** For the file picker: iOS turns HEIC photos into JPG when JPG is accepted. */
export const wellPhotoAccept = [...wellPhotoAcceptedTypes, ".jpg", ".jpeg", ".png", ".webp"].join(",");

const formatMegabytes = (bytes: number) =>
  `${Math.round(bytes / (1024 * 1024)).toLocaleString("es-CL")} MB`;

/** Why a file cannot be uploaded, or null. The API checks again from the content. */
export function wellPhotoUploadProblem(file: Pick<File, "name" | "size" | "type">): string | null {
  const acceptedType = file.type
    ? (wellPhotoAcceptedTypes as readonly string[]).includes(file.type)
    : acceptedExtensions.test(file.name);
  if (!acceptedType) return `${file.name}: solo se aceptan fotos JPG, PNG o WebP.`;
  if (file.size > wellPhotoMaxBytes) {
    return `${file.name}: supera el máximo de ${formatMegabytes(wellPhotoMaxBytes)} por foto.`;
  }
  if (file.size === 0) return `${file.name}: el archivo está vacío.`;
  return null;
}

/** Same limit as the API. */
export const wellPhotoTitleMaxLength = 200;

/** The title as the API will store it (spaces collapsed), or null when empty. */
export const normalizeWellPhotoTitle = (title: string) => title.split(/\s+/).filter(Boolean).join(" ") || null;

/** Why a title cannot be saved, or null. */
export function wellPhotoTitleProblem(title: string): string | null {
  const normalized = normalizeWellPhotoTitle(title);
  if (!normalized) return "Escribe un título para la foto.";
  if (normalized.length > wellPhotoTitleMaxLength) return `El título puede tener hasta ${wellPhotoTitleMaxLength} caracteres.`;
  if (/[\\/]/.test(normalized)) return "El título no puede tener / ni \\.";
  return null;
}

/** Index after moving by step, wrapping around at both ends. */
export function cyclePhotoIndex(index: number, step: number, count: number): number {
  if (count <= 0) return 0;
  return (((index + step) % count) + count) % count;
}
