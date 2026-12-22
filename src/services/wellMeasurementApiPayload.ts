import { normalizeMeasurementNumber } from "../features/wells/measurementNumbers";
import type { IngestWellMeasurementPayload } from "./wellsApi";

const blank = (value: string | null | undefined) => value === null || value === undefined || value.trim() === "";

export const toApiMeasurement = (payload: IngestWellMeasurementPayload) => ({
  credentials: {
    userRut: payload.userRut.trim().replace(/[.\s-]/g, "").toUpperCase().replace(/(.+)(.)$/, "$1-$2"),
  },
  groundwaterMeasurement: {
    conductivity:
      payload.conductivity === null || payload.conductivity.trim() === ""
        ? null
        : toDecimalString(payload.conductivity),
    flowRate: blank(payload.flowRate) ? null : toDecimalString(payload.flowRate!),
    isOperating: payload.isOperating,
    measurementDate: payload.measurementDate,
    measurementTime: normalizeTime(payload.measurementTime),
    observations: payload.observations,
    ph:
      payload.ph === null || payload.ph.trim() === ""
        ? null
        : toDecimalString(payload.ph),
    pressure:
      payload.pressure === null || payload.pressure.trim() === ""
        ? null
        : toDecimalString(payload.pressure),
    totalizer: blank(payload.totalizer) ? null : toIntegerString(payload.totalizer!),
    waterTableDepth:
      payload.waterTableDepth === null || payload.waterTableDepth.trim() === ""
        ? null
        : toDecimalString(payload.waterTableDepth),
    waterLevelCondition: payload.waterLevelCondition,
    ...(payload.qualitySampledAt ? { qualitySampledAt: payload.qualitySampledAt } : {}),
    ...(payload.staticWaterTableDepth !== undefined || payload.dynamicWaterTableDepth !== undefined
      ? {
          staticWaterTableDepth: payload.staticWaterTableDepth ? toDecimalString(payload.staticWaterTableDepth) : null,
          dynamicWaterTableDepth: payload.dynamicWaterTableDepth ? toDecimalString(payload.dynamicWaterTableDepth) : null,
        }
      : {}),
  },
});

const toDecimalString = (value: string): string => {
  const normalized = normalizeMeasurementNumber(value);
  if (normalized === null || normalized.startsWith("-")) throw new Error("Escribe un número mayor o igual a cero.");
  if ((normalized.split(".")[1]?.length ?? 0) > 16383) throw new Error("El número supera el máximo de 16.383 decimales.");
  return normalized;
};

const toIntegerString = (value: string): string => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error("El totalizador debe ser un numero entero positivo.");
  }
  return String(parsed);
};

const normalizeTime = (value: string): string => {
  if (/^\d{2}:\d{2}$/.test(value)) {
    return `${value}:00`;
  }
  return value;
};
