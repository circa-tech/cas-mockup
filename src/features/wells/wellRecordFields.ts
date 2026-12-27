import type { WellRegistryEntry } from "../../services/wellsApi";

export type WellRecordField = { label: string; value: string | null };
export type WellRecordGroup = { title: string; fields: WellRecordField[] };

const catchmentStatusLabels = {
  operativa: "Operativa",
  deshabilitada: "Deshabilitada",
  pozo_monitoreo: "Pozo de monitoreo",
} as const;

const present = (value: string | number | null | undefined) =>
  value === null || value === undefined || String(value).trim() === "" ? null : String(value).trim();

const numberFormat = (fractionDigits: number) =>
  new Intl.NumberFormat("es-CL", { maximumFractionDigits: fractionDigits });

const withUnit = (value: string | number | null | undefined, unit: string, fractionDigits = 2) => {
  const raw = present(value);
  if (raw === null) return null;
  const numeric = Number(raw);
  return Number.isFinite(numeric) ? `${numberFormat(fractionDigits).format(numeric)} ${unit}` : `${raw} ${unit}`;
};

const date = (value: string | null | undefined) => {
  const raw = present(value);
  const match = raw && /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : raw;
};

const field = (label: string, value: string | null): WellRecordField => ({ label, value });

/** Every registry field, grouped as the "Datos del pozo" dialog shows it. */
export function wellRecordGroups(entry: WellRegistryEntry): WellRecordGroup[] {
  const rights = entry.waterRights?.length ? entry.waterRights : [{}];
  const contacts = entry.ownerContacts?.length ? entry.ownerContacts : [];
  const numbered = (label: string, index: number, total: number) =>
    total > 1 ? `${label} (${index + 1})` : label;

  return [
    {
      title: "Identificación",
      fields: [
        field("Nombre", present(entry.name)),
        field("Código de obra", present(entry.codigoObra)),
        field("Titular", present(entry.titularName)),
        field("RUT del titular", present(entry.titularRut)),
        field("CAS", present(entry.casName) ?? present(entry.casCode)),
        field("SHAC", present(entry.shac)),
        field("Subsector SHAC", present(entry.shacSubsector)),
        field("Sector acuífero", present(entry.aquiferSector)),
        field("Estado de la captación", entry.catchmentStatus ? catchmentStatusLabels[entry.catchmentStatus] : null),
        field("Telemetría", entry.telemetryEnabled === true ? "Sí" : entry.telemetryEnabled === false ? "No" : null),
        field("Proveedor de telemetría", present(entry.provider)),
        field("RUT del centro de control", present(entry.centroControlRut)),
      ],
    },
    {
      title: "Construcción",
      fields: [
        field("Profundidad del pozo", withUnit(entry.wellDepth, "m")),
        field("Profundidad de la bomba", withUnit(entry.pumpDepth, "m")),
        field("Diámetro de habilitación", present(entry.habilitationDiameter)),
      ],
    },
    {
      title: "Ubicación",
      fields: [
        field("Latitud", Number.isFinite(entry.lat) ? `${numberFormat(6).format(entry.lat)}°` : null),
        field("Longitud", Number.isFinite(entry.lng) ? `${numberFormat(6).format(entry.lng)}°` : null),
        field("Este UTM", withUnit(entry.utmEasting, "m")),
        field("Norte UTM", withUnit(entry.utmNorthing, "m")),
        field("Huso", present(entry.huso)),
        field("Datum", present(entry.datum)),
        field("Referencia de ubicación", present(entry.locationReference)),
      ],
    },
    {
      title: "Derechos de agua",
      fields: [
        field("Caudal autorizado total", withUnit(entry.authorizedFlowRate, "L/s")),
        field("Volumen anual autorizado total", withUnit(entry.authorizedVolume, "m³/año", 0)),
        ...rights.flatMap((right, index) => [
          field(numbered("Titular del derecho", index, rights.length), present(right.holderName)),
          field(numbered("RUT del titular del derecho", index, rights.length), present(right.holderRut)),
          field(numbered("Caudal autorizado", index, rights.length), withUnit(right.authorizedFlowRate, "L/s")),
          field(numbered("Volumen anual autorizado", index, rights.length), withUnit(right.authorizedVolume, "m³/año", 0)),
          field(numbered("Inscripción (CBR, fojas, número, año)", index, rights.length),
            [right.cbr, right.fojas, right.numero, right.anio].map(present).filter(Boolean).join(" · ") || null),
        ]),
      ],
    },
    {
      title: "Instrumentos",
      fields: [
        field("Caudalímetro: marca", present(entry.flowmeterBrand)),
        field("Caudalímetro: modelo", present(entry.flowmeterModel)),
        field("Caudalímetro: diámetro", present(entry.flowmeterDiameter)),
        field("Caudalímetro: fecha de instalación", date(entry.flowmeterInstallationDate)),
        field("Sensor de nivel: marca", present(entry.levelProbeBrand)),
        field("Sensor de nivel: diámetro", present(entry.levelProbeDiameter)),
        field("Sensor de nivel: fecha de instalación", date(entry.levelProbeInstallationDate)),
        field("Sensor de nivel: profundidad de instalación", withUnit(entry.levelProbeInstallationDepth, "m")),
      ],
    },
    {
      title: "Contacto",
      fields: [
        field("Representante en terreno", present(entry.fieldContactRepresentative)),
        field("Teléfono en terreno", present(entry.fieldContactPhone)),
        field("Correo en terreno", present(entry.fieldContactEmail)),
        ...contacts.flatMap((contact, index) => [
          field(numbered("Contacto del titular", index, contacts.length),
            [contact.representative, contact.rut].map(present).filter(Boolean).join(" · ") || null),
          field(numbered("Teléfono del titular", index, contacts.length), present(contact.phone)),
          field(numbered("Correo del titular", index, contacts.length), present(contact.email)),
        ]),
      ],
    },
    {
      title: "Observaciones",
      fields: [field("Observaciones", present(entry.observations))],
    },
  ];
}

export const missingFieldCount = (groups: readonly WellRecordGroup[]) =>
  groups.reduce((count, group) => count + group.fields.filter((item) => item.value === null).length, 0);
