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
export const wellPhotoDescriptionMaxLength = 1000;

/** The description as the API will store it (trimmed), or null when empty. */
export const normalizeWellPhotoDescription = (description: string) => description.trim() || null;

/** Why a description cannot be saved, or null. An empty one removes the description. */
export function wellPhotoDescriptionProblem(description: string): string | null {
  const length = normalizeWellPhotoDescription(description)?.length ?? 0;
  if (length > wellPhotoDescriptionMaxLength) {
    return `La descripción puede tener hasta ${wellPhotoDescriptionMaxLength.toLocaleString("es-CL")} caracteres.`;
  }
  return null;
}

/** "12 dic 2026 · Juana Pérez": when and by whom a photo was uploaded. */
export function wellPhotoUploadedLabel(createdAt: string, createdByName?: string | null): string {
  const date = new Date(createdAt);
  const parts = Number.isNaN(date.getTime())
    ? []
    : [
        new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Santiago" })
          .format(date)
          .replace(/\./g, "")
          .replace(/-/g, " "),
      ];
  if (createdByName?.trim()) parts.push(createdByName.trim());
  return parts.join(" · ");
}

/** Text for screen readers: the description, or the photo's place in the well's photos. */
export function wellPhotoAltText(description: string | null | undefined, position: number, count: number, wellName: string): string {
  return description?.trim() || `Foto ${position + 1} de ${count} del pozo ${wellName}`;
}

/** Index after moving by step, wrapping around at both ends. */
export function cyclePhotoIndex(index: number, step: number, count: number): number {
  if (count <= 0) return 0;
  return (((index + step) % count) + count) % count;
}
