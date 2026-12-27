import assert from "node:assert/strict";
import { test } from "node:test";
import { cyclePhotoIndex, normalizeWellPhotoTitle, wellPhotoAccept, wellPhotoMaxBytes, wellPhotoTitleProblem, wellPhotoUploadProblem } from "../src/features/wells/wellPhotoUpload.ts";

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

test("photo titles are trimmed and checked like the API", () => {
  assert.equal(normalizeWellPhotoTitle("  Vista   norte v1.2 "), "Vista norte v1.2");
  assert.equal(normalizeWellPhotoTitle("   "), null);
  assert.equal(wellPhotoTitleProblem("Vista norte"), null);
  assert.match(wellPhotoTitleProblem("  ") ?? "", /Escribe un título/);
  assert.match(wellPhotoTitleProblem("a/b") ?? "", /no puede tener/);
  assert.match(wellPhotoTitleProblem("a\\b") ?? "", /no puede tener/);
  assert.match(wellPhotoTitleProblem("x".repeat(201)) ?? "", /hasta 200/);
});
