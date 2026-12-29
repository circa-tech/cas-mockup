import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cyclePhotoIndex,
  normalizeWellPhotoDescription,
  wellPhotoAccept,
  wellPhotoAltText,
  wellPhotoDescriptionMaxLength,
  wellPhotoDescriptionProblem,
  wellPhotoMaxBytes,
  wellPhotoUploadedLabel,
  wellPhotoUploadProblem,
} from "../src/features/wells/wellPhotoUpload.ts";

const file = (name: string, type: string, size = 1024) => ({ name, type, size });

test("accepts JPG, PNG and WebP photos up to the limit", () => {
  assert.equal(wellPhotoUploadProblem(file("Vista.jpg", "image/jpeg")), null);
  assert.equal(wellPhotoUploadProblem(file("Caseta.png", "image/png")), null);
  assert.equal(wellPhotoUploadProblem(file("Medidor.webp", "image/webp", wellPhotoMaxBytes)), null);
  // Some pickers report no type: the extension decides here, the API checks the content.
  assert.equal(wellPhotoUploadProblem(file("Boca.JPEG", "")), null);
});

test("explains why a photo cannot be uploaded", () => {
  assert.match(wellPhotoUploadProblem(file("anim.gif", "image/gif")) ?? "", /^anim\.gif: solo se aceptan fotos JPG, PNG o WebP/);
  assert.match(wellPhotoUploadProblem(file("foto.heic", "")) ?? "", /solo se aceptan/);
  assert.match(wellPhotoUploadProblem(file("grande.jpg", "image/jpeg", wellPhotoMaxBytes + 1)) ?? "", /supera el máximo de 10 MB/);
  assert.match(wellPhotoUploadProblem(file("vacia.png", "image/png", 0)) ?? "", /vacío/);
});

test("the picker offers the accepted formats", () => {
  for (const type of ["image/jpeg", "image/png", "image/webp", ".jpg", ".webp"]) {
    assert.ok(wellPhotoAccept.split(",").includes(type));
  }
});

test("arrows wrap around the photos", () => {
  assert.equal(cyclePhotoIndex(0, -1, 3), 2);
  assert.equal(cyclePhotoIndex(2, 1, 3), 0);
  assert.equal(cyclePhotoIndex(1, 1, 3), 2);
  assert.equal(cyclePhotoIndex(0, 1, 0), 0);
});

test("descriptions are trimmed, optional and limited like the API", () => {
  assert.equal(normalizeWellPhotoDescription("  Válvula con fuga\nse reporta a mantención  "), "Válvula con fuga\nse reporta a mantención");
  assert.equal(normalizeWellPhotoDescription("   "), null);
  assert.equal(wellPhotoDescriptionProblem(""), null);
  assert.equal(wellPhotoDescriptionProblem("Ruta C:\\pozos / norte"), null);
  assert.equal(wellPhotoDescriptionProblem(`  ${"x".repeat(wellPhotoDescriptionMaxLength)}  `), null);
  assert.match(wellPhotoDescriptionProblem("x".repeat(wellPhotoDescriptionMaxLength + 1)) ?? "", /hasta 1\.000 caracteres/);
});

test("shows when and by whom a photo was uploaded, in Chile's time", () => {
  assert.equal(wellPhotoUploadedLabel("2026-12-12T15:00:00Z", "Juana Pérez"), "12 dic 2026 · Juana Pérez");
  assert.equal(wellPhotoUploadedLabel("2026-09-01T02:00:00Z", null), "31 ago 2026");
  assert.equal(wellPhotoUploadedLabel("2026-09-01T12:00:00Z", "  "), "1 sept 2026");
});

test("photos without a description never fall back to the file name", () => {
  assert.equal(wellPhotoAltText("Caseta", 0, 3, "Pozo 1"), "Caseta");
  assert.equal(wellPhotoAltText(null, 1, 3, "Pozo 1"), "Foto 2 de 3 del pozo Pozo 1");
  assert.equal(wellPhotoAltText("  ", 0, 1, "Pozo 1"), "Foto 1 de 1 del pozo Pozo 1");
});
