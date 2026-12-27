import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, ImageOff, ImagePlus, Pencil, Trash2 } from "lucide-react";
import { type ChangeEvent, type FormEvent, type KeyboardEvent, useRef, useState } from "react";
import { toRemoteErrorMessage } from "../../app/remoteError";
import { useConfirmationDialog } from "../../components/useConfirmationDialog";
import { queryKeys } from "../../lib/queryKeys";
import { OfflineDataUnavailableError } from "../../offline/apiFetch";
import { ApiRequestError } from "../../services/apiError";
import { deleteWellPhoto, fetchWellPhotos, renameWellPhoto, uploadWellPhoto } from "../../services/wellsApi";
import {
  cyclePhotoIndex,
  normalizeWellPhotoTitle,
  wellPhotoAccept,
  wellPhotoTitleMaxLength,
  wellPhotoTitleProblem,
  wellPhotoUploadProblem,
} from "./wellPhotoUpload";

type Notice = { tone: "status" | "error"; text: string };

const uploadErrorMessage = (name: string, error: unknown) => {
  if (error instanceof ApiRequestError && error.status === 413) return `${name}: supera el tamaño máximo por foto.`;
  if (error instanceof ApiRequestError && error.status === 415) return `${name}: solo se aceptan fotos JPG, PNG o WebP.`;
  return `${name}: ${toRemoteErrorMessage(error, "no se pudo subir.")}`;
};

/** Photos of a well, one at a time. Who can upload and delete is decided by the API too. */
export function WellPhotos({
  authIdToken,
  canManage,
  wellId,
  wellName,
}: {
  authIdToken: string | null;
  canManage: boolean;
  wellId: string;
  wellName: string;
}) {
  const queryClient = useQueryClient();
  const { confirm, confirmationDialog } = useConfirmationDialog();
  const fileInput = useRef<HTMLInputElement>(null);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  /** Title being edited for one photo; navigating away discards it. */
  const [titleDraft, setTitleDraft] = useState<{ photoId: string; value: string; problem: string | null } | null>(null);
  const queryKey = queryKeys.wells.photos(authIdToken, wellId);
  const photosQuery = useQuery({
    queryKey,
    queryFn: () => fetchWellPhotos(authIdToken, wellId),
    enabled: Boolean(authIdToken),
    // Signed links last 12 h; refresh them well before that.
    staleTime: 60 * 60 * 1000,
    refetchInterval: 6 * 60 * 60 * 1000,
    retry: (count, error) => !(error instanceof OfflineDataUnavailableError) && count < 2,
  });
  const photos = photosQuery.data ?? [];
  const current = photos.length ? photos[Math.min(index, photos.length - 1)] : undefined;
  const position = current ? photos.indexOf(current) : 0;

  const move = (step: number) => {
    setTitleDraft(null);
    setIndex(cyclePhotoIndex(position, step, photos.length));
  };
  const editing = current && titleDraft?.photoId === current.id ? titleDraft : null;

  const saveTitle = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!current || !editing) return;
    const problem = wellPhotoTitleProblem(editing.value);
    if (problem) {
      setTitleDraft({ ...editing, problem });
      return;
    }
    const title = normalizeWellPhotoTitle(editing.value)!;
    if (title === current.title) {
      setTitleDraft(null);
      return;
    }
    setBusy(true);
    try {
      const renamed = await renameWellPhoto(authIdToken, wellId, current.id, title);
      queryClient.setQueryData(queryKey, photos.map((photo) => (photo.id === renamed.id ? renamed : photo)));
      setTitleDraft(null);
      setNotice({ tone: "status", text: `Título actualizado a «${renamed.title}».` });
    } catch (error) {
      setTitleDraft({ ...editing, problem: toRemoteErrorMessage(error, "No se pudo cambiar el título.") });
    } finally {
      setBusy(false);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") move(-1);
    else if (event.key === "ArrowRight") move(1);
    else return;
    event.preventDefault();
  };

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    const problems: string[] = [];
    const valid = files.filter((file) => {
      const problem = wellPhotoUploadProblem(file);
      if (problem) problems.push(problem);
      return !problem;
    });
    setBusy(true);
    let uploaded = 0;
    for (const file of valid) {
      setNotice({ tone: "status", text: `Subiendo ${uploaded + 1} de ${valid.length}…` });
      try {
        await uploadWellPhoto(authIdToken, wellId, file);
        uploaded += 1;
      } catch (error) {
        problems.push(uploadErrorMessage(file.name, error));
      }
    }
    if (uploaded) {
      const before = photos.length;
      await queryClient.invalidateQueries({ queryKey });
      // Show the first photo just uploaded.
      setIndex(before);
    }
    setBusy(false);
    const done = uploaded ? `${uploaded === 1 ? "Se subió 1 foto" : `Se subieron ${uploaded} fotos`}.` : "";
    setNotice(problems.length
      ? { tone: "error", text: [done, ...problems].filter(Boolean).join(" ") }
      : { tone: "status", text: done });
  };

  const remove = async () => {
    if (!current) return;
    const confirmed = await confirm({
      title: "¿Eliminar esta foto?",
      description: `Se eliminará la foto «${current.title}» de ${wellName}. No se puede deshacer.`,
      confirmLabel: "Eliminar foto",
      destructive: true,
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await deleteWellPhoto(authIdToken, wellId, current.id);
      await queryClient.invalidateQueries({ queryKey });
      setNotice({ tone: "status", text: `Se eliminó la foto «${current.title}».` });
    } catch (error) {
      setNotice({ tone: "error", text: toRemoteErrorMessage(error, "No se pudo eliminar la foto.") });
    } finally {
      setBusy(false);
    }
  };

  const uploadButton = canManage && (
    <button
      type="button"
      className="well-action is-compact"
      disabled={busy}
      onClick={() => fileInput.current?.click()}
    >
      <ImagePlus size={16} aria-hidden="true" />
      Subir fotos
    </button>
  );

  let body;
  if (photosQuery.isPending && authIdToken) {
    body = <div className="well-photo-frame is-empty" role="status">Cargando fotos…</div>;
  } else if (photosQuery.isError && !photosQuery.data) {
    body = (
      <div className="well-photo-frame is-empty" role="status">
        <ImageOff size={32} aria-hidden="true" />
        {photosQuery.error instanceof OfflineDataUnavailableError
          ? "Las fotos no están disponibles sin conexión."
          : "No se pudieron cargar las fotos."}
      </div>
    );
  } else if (!current) {
    body = (
      <div className="well-photo-frame is-empty">
        <ImageOff size={32} aria-hidden="true" />
        Este pozo aún no tiene fotos
        {uploadButton}
      </div>
    );
  } else {
    body = (
      <>
        <div
          className="well-photo-frame"
          role="group"
          aria-roledescription="carrusel"
          aria-label={`Fotos de ${wellName}`}
          tabIndex={photos.length > 1 ? 0 : undefined}
          onKeyDown={photos.length > 1 ? onKeyDown : undefined}
        >
          <img key={current.id} src={current.url} alt={current.title} />
          {photos.length > 1 && (
            <>
              <button type="button" className="well-photo-nav is-prev" aria-label="Foto anterior" onClick={() => move(-1)}>
                <ChevronLeft size={20} aria-hidden="true" />
              </button>
              <button type="button" className="well-photo-nav is-next" aria-label="Foto siguiente" onClick={() => move(1)}>
                <ChevronRight size={20} aria-hidden="true" />
              </button>
              <span className="well-photo-counter" aria-live="polite">
                {position + 1} / {photos.length}
              </span>
            </>
          )}
        </div>
        {editing ? (
          <form className="well-photo-title-form" onSubmit={(event) => void saveTitle(event)} noValidate>
            <input
              aria-label="Título de la foto"
              aria-invalid={editing.problem ? true : undefined}
              aria-describedby={editing.problem ? "well-photo-title-problem" : undefined}
              autoFocus
              maxLength={wellPhotoTitleMaxLength}
              value={editing.value}
              disabled={busy}
              onChange={(event) => setTitleDraft({ ...editing, value: event.target.value, problem: null })}
              onKeyDown={(event) => {
                if (event.key === "Escape") setTitleDraft(null);
              }}
            />
            <button type="submit" className="well-action is-compact is-primary" disabled={busy}>Guardar</button>
            <button type="button" className="well-action is-compact" disabled={busy} onClick={() => setTitleDraft(null)}>Cancelar</button>
            {editing.problem && <p id="well-photo-title-problem" className="well-photo-notice is-error" role="alert">{editing.problem}</p>}
          </form>
        ) : (
          <div className="well-photo-caption">
            <strong title={current.title}>{current.title}</strong>
            {canManage && (
              <div className="well-photo-actions">
                <button
                  type="button"
                  className="well-action is-compact"
                  aria-label="Cambiar título de la foto"
                  title="Cambiar título"
                  disabled={busy}
                  onClick={() => setTitleDraft({ photoId: current.id, value: current.title, problem: null })}
                >
                  <Pencil size={16} aria-hidden="true" />
                </button>
                {uploadButton}
                <button
                  type="button"
                  className="well-action is-compact is-danger"
                  aria-label="Eliminar esta foto"
                  title="Eliminar esta foto"
                  disabled={busy}
                  onClick={() => void remove()}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        )}
      </>
    );
  }

  return (
    <section className="well-photos" aria-label="Fotos del pozo">
      {body}
      {canManage && (
        <input
          ref={fileInput}
          type="file"
          accept={wellPhotoAccept}
          multiple
          hidden
          onChange={(event) => void upload(event)}
        />
      )}
      {notice?.text && (
        <p className={`well-photo-notice${notice.tone === "error" ? " is-error" : ""}`} role={notice.tone === "error" ? "alert" : "status"}>
          {notice.text}
        </p>
      )}
      {confirmationDialog}
    </section>
  );
}
