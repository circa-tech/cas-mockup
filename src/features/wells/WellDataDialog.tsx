import { Pencil, X } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import type { WellRegistryEntry } from "../../services/wellsApi";
import { missingFieldCount, wellRecordGroups } from "./wellRecordFields";

export function WellDataDialog({
  canEditWell,
  entry,
  onClose,
  onEditWell,
}: {
  canEditWell: boolean;
  entry: WellRegistryEntry;
  onClose: () => void;
  onEditWell: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const groups = wellRecordGroups(entry);
  const missing = missingFieldCount(groups);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previousOverflow = document.body.style.overflow;
    const opener = document.activeElement;
    document.body.style.overflow = "hidden";
    element.showModal();
    return () => {
      element.close();
      document.body.style.overflow = previousOverflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  return createPortal(
    <dialog
      ref={dialog}
      className="well-data-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="well-data-dialog-head">
        <div>
          <h2 id={titleId}>Datos del pozo · {entry.name}</h2>
          <p className={missing > 0 ? "is-missing" : ""}>
            {missing === 0
              ? "Todos los datos están completos"
              : `${missing} ${missing === 1 ? "dato sin completar" : "datos sin completar"}`}
          </p>
        </div>
        <button type="button" className="well-data-dialog-close" aria-label="Cerrar" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="well-data-dialog-body">
        {groups.map((group) => (
          <section key={group.title} aria-label={group.title}>
            <h3>{group.title}</h3>
            <dl>
              {group.fields.map((field) => (
                <div key={field.label}>
                  <dt>{field.label}</dt>
                  <dd className={field.value === null ? "is-missing" : ""}>{field.value ?? "Sin dato"}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <footer className="well-data-dialog-actions">
        <button type="button" className="well-action" onClick={onClose}>Cerrar</button>
        {canEditWell && missing > 0 && (
          <button type="button" className="well-action is-primary" onClick={onEditWell}>
            <Pencil size={16} aria-hidden="true" />
            Completar datos
          </button>
        )}
      </footer>
    </dialog>,
    document.body,
  );
}
