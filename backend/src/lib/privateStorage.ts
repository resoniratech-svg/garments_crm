import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { BadRequestError, NotFoundError } from "./errors.js";

const PRIVATE_STORAGE_ROOT = path.resolve(process.cwd(), "storage", "private");
const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB

const ALLOWED_IMAGE_MIME: Record<string, { ext: string }> = {
  "image/jpeg": { ext: "jpg" },
  "image/jpg": { ext: "jpg" },
  "image/png": { ext: "png" },
  "image/webp": { ext: "webp" },
};

const ALLOWED_LOGO_MIME: Record<string, { ext: string }> = {
  ...ALLOWED_IMAGE_MIME,
  "image/svg+xml": { ext: "svg" },
};

export interface StoredPrivateFileMeta {
  objectKey: string;
  bucket: string;
  storageProvider: string;
  originalFileName: string;
  storedFileName: string;
  mimeType: string;
  sizeBytes: bigint;
  checksum: string;
}

function validateImageSignature(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 12) return false;
  if (mimeType === "image/jpeg" || mimeType === "image/jpg") {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimeType === "image/webp") {
    return (
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  if (mimeType === "image/svg+xml") {
    const text = buffer.toString("utf8").trim().toLowerCase();
    return text.includes("<svg") && !text.includes("<script");
  }
  return false;
}

function resolveSafePath(objectKey: string): string {
  const normalized = objectKey.replace(/\\/g, "/").replace(/^\/+/, "");
  const fullPath = path.resolve(PRIVATE_STORAGE_ROOT, normalized);
  if (!fullPath.startsWith(PRIVATE_STORAGE_ROOT + path.sep)) {
    throw new BadRequestError("Invalid storage object key");
  }
  return fullPath;
}

async function savePrivateImageByFolder(input: {
  tenantId: string;
  folder: "products" | "logos";
  fileName?: string;
  defaultBaseName: string;
  mimeType?: string;
  dataBase64: string;
  allowedMap: Record<string, { ext: string }>;
  errorLabel: string;
}): Promise<StoredPrivateFileMeta> {
  let detectedMime = input.mimeType?.trim().toLowerCase();
  let rawBase64 = input.dataBase64.trim();

  const dataUrlMatch = /^data:([^;]+);base64,(.+)$/i.exec(rawBase64);
  if (dataUrlMatch) {
    detectedMime = dataUrlMatch[1].toLowerCase();
    rawBase64 = dataUrlMatch[2];
  }

  if (!detectedMime || !input.allowedMap[detectedMime]) {
    throw new BadRequestError(input.errorLabel);
  }

  const canonicalMime = detectedMime === "image/jpg" ? "image/jpeg" : detectedMime;
  const { ext } = input.allowedMap[canonicalMime];

  const buffer = Buffer.from(rawBase64, "base64");
  if (buffer.length === 0) {
    throw new BadRequestError("Uploaded image data is empty");
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new BadRequestError("Image size must not exceed 2 MB");
  }
  if (!validateImageSignature(buffer, canonicalMime)) {
    throw new BadRequestError("File contents do not match the declared image format");
  }

  const fileId = crypto.randomUUID();
  const storedFileName = `${fileId}.${ext}`;
  const objectKey = `tenants/${input.tenantId}/${input.folder}/${storedFileName}`;
  const fullPath = resolveSafePath(objectKey);

  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, buffer);

  const checksum = crypto.createHash("sha256").update(buffer).digest("hex");
  const safeOriginalName = path
    .basename(input.fileName?.trim() || `${input.defaultBaseName}.${ext}`)
    .slice(0, 255);

  return {
    objectKey,
    bucket: "local-private",
    storageProvider: "LOCAL_PRIVATE_DISK",
    originalFileName: safeOriginalName,
    storedFileName,
    mimeType: canonicalMime,
    sizeBytes: BigInt(buffer.length),
    checksum,
  };
}

/**
 * Decodes a base64 or Data URL payload and saves a validated product image
 * into private tenant-isolated disk storage (never exposed as a public static path).
 */
export async function savePrivateProductImage(input: {
  tenantId: string;
  fileName?: string;
  mimeType?: string;
  dataBase64: string;
}): Promise<StoredPrivateFileMeta> {
  return savePrivateImageByFolder({
    ...input,
    folder: "products",
    defaultBaseName: "product-image",
    allowedMap: ALLOWED_IMAGE_MIME,
    errorLabel: "Only JPG, PNG, and WebP images are supported",
  });
}

/**
 * Saves a validated company logo (PNG, JPG, WebP, or script-free SVG)
 * into private tenant-isolated disk storage.
 */
export async function savePrivateTenantLogo(input: {
  tenantId: string;
  fileName?: string;
  mimeType?: string;
  dataBase64: string;
}): Promise<StoredPrivateFileMeta> {
  return savePrivateImageByFolder({
    ...input,
    folder: "logos",
    defaultBaseName: "company-logo",
    allowedMap: ALLOWED_LOGO_MIME,
    errorLabel: "Only PNG, JPG, WebP, and SVG logo images are supported",
  });
}

/** Reads an authenticated tenant's private object bytes from disk. */
export async function readPrivateObject(objectKey: string): Promise<Buffer> {
  const fullPath = resolveSafePath(objectKey);
  try {
    return await fs.readFile(fullPath);
  } catch {
    throw new NotFoundError("Stored image file not found");
  }
}

/** Deletes a private object from disk safely (ignores already-missing files). */
export async function deletePrivateObject(objectKey: string): Promise<void> {
  const fullPath = resolveSafePath(objectKey);
  await fs.unlink(fullPath).catch(() => undefined);
}
