import type { Express, Request, Response } from "express";
import express from "express";
import heicConvert from "heic-convert";
import { sdk } from "./_core/sdk";
import { storagePut } from "./storage";
import { assertOperationAccess, toAccessUser } from "./operationAccess";
import { detectFaceBoxes } from "./faceRecognition";
import {
  autoLinkAttachmentToRowAddresses,
  autoLinkAttachmentToRowMemberIfSingle,
  createAuditLog,
  createRowAttachment,
  getRowById,
  getRunningSheetById,
  setAttachmentFaceCount,
  beginSealedChange,
  recordSealedChange,
  recordQuietly,
  sha256Hex,
} from "./db";

// Best-effort, silent, fully on-device (RetinaFace — no network call, see
// server/faceRecognition/detect.ts) — counts faces so the Governance
// "Imagery" check can require a photo containing a person to actually be
// linked to one (see requiresPersonLink in Governance.tsx), instead of
// accepting any link at all, including the address auto-link above. Not
// awaited by callers: face detection is real inference, not a cheap regex,
// and shouldn't hold up the upload response.
async function runFaceDetectionForAttachment(
  attachmentId: number,
  buffer: Buffer
): Promise<void> {
  // Detection only: a face count needs the boxes, not an embedding per face.
  const faces = await detectFaceBoxes(buffer);
  await setAttachmentFaceCount(attachmentId, faces.length);
}

const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const EXT_TO_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
};

export class AttachmentUploadError extends Error {
  constructor(
    public status: 400 | 404,
    message: string
  ) {
    super(message);
  }
}

/**
 * Size/mimeType/HEIC handling shared by every upload entry point — row-
 * attached, manual, tRPC, and the raw binary route — so none of them can
 * drift from each other on what counts as a valid photo.
 */
export async function normalizeAndValidateImage(params: {
  buffer: Buffer;
  reportedMimeType: string;
  fileName?: string;
}): Promise<{ buffer: Buffer; mimeType: string }> {
  let buffer = params.buffer;
  if (buffer.byteLength > MAX_ATTACHMENT_BYTES) {
    throw new AttachmentUploadError(400, "Photo must be under 25 MB.");
  }

  const fileExt = (params.fileName ?? "").split(".").pop()?.toLowerCase();
  let mimeType = /^image\//.test(params.reportedMimeType)
    ? params.reportedMimeType
    : (fileExt && EXT_TO_MIME[fileExt]) || params.reportedMimeType;

  // No trailing $ — iOS reports variants like "image/heic-sequence" for
  // Portrait/Burst/Live photos, which are still HEIC containers heicConvert
  // can read.
  const isHeic =
    /^image\/hei[cf]/i.test(mimeType) ||
    /\.hei[cf]$/i.test(params.fileName ?? "");
  if (isHeic) {
    try {
      buffer = await heicConvert({ buffer, format: "JPEG", quality: 0.9 });
    } catch (err) {
      console.error("HEIC conversion failed:", err);
      throw new AttachmentUploadError(
        400,
        "Could not read that HEIC/HEIF photo."
      );
    }
    mimeType = "image/jpeg";
  }

  if (!/^image\/(jpeg|png|webp|gif)$/.test(mimeType)) {
    throw new AttachmentUploadError(
      400,
      "Only JPEG, PNG, WebP, GIF, or HEIC/HEIF images are allowed."
    );
  }

  return { buffer, mimeType };
}

/**
 * Core logic shared by the tRPC (base64/JSON) upload mutation and the raw
 * binary upload route below, for photos attached to a running sheet row.
 */
export async function processAttachmentUpload(params: {
  rowId: number;
  buffer: Buffer;
  reportedMimeType: string;
  fileName?: string;
  caption?: string;
  userId: number;
  userCIN?: string;
}): Promise<{ id: number; url: string }> {
  const row = await getRowById(params.rowId);
  if (!row) throw new AttachmentUploadError(404, "Row not found.");
  const sheet = await getRunningSheetById(row.sheetId);
  if (!sheet) throw new AttachmentUploadError(404, "Running sheet not found.");
  // A new photo is part of the same evidentiary record as the row's
  // observation text -- row.update already refuses to touch a row once
  // it's locked (fully certified), and the attachment-entity-link
  // mutations (server/routers.ts) refuse to relabel an existing photo on
  // one for the same reason. Covers both upload entry points (the tRPC
  // mutation and the raw binary route below) since they both funnel
  // through here.
  if (row.isLocked) {
    throw new AttachmentUploadError(
      400,
      "This row is certified/locked. Uncertify it to add a new image."
    );
  }
  if (sheet.closedAt) {
    throw new AttachmentUploadError(
      400,
      "This row's running sheet is closed. Reopen it to add a new image."
    );
  }

  const { buffer, mimeType } = await normalizeAndValidateImage(params);

  // A photo added to a row that has been certified before is on the record
  // (row history): the row as it was, then with the photo and its fingerprint.
  const sealedBefore =
    row.sealedAt != null ? await beginSealedChange(row.id) : null;
  const ext = mimeType.split("/")[1];
  const keyBase = `row-attachments/sheet-${row.sheetId}/row-${row.id}/${Date.now()}.${ext}`;
  const { key, url } = await storagePut(keyBase, buffer, mimeType);
  const id = await createRowAttachment({
    rowId: row.id,
    operationId: sheet.operationId,
    key,
    url,
    mimeType,
    caption: params.caption,
    uploadedBy: params.userId,
    uploadedByCIN: params.userCIN,
    sha256: sha256Hex(buffer),
  });
  if (sealedBefore)
    await recordQuietly("photo added", () =>
      recordSealedChange(
        row.id,
        { userId: params.userId, cin: params.userCIN ?? "Unknown" },
        "photo_added",
        sealedBefore
      )
    );
  await createAuditLog({
    sheetId: row.sheetId,
    rowId: row.id,
    userId: params.userId,
    userName: params.userCIN ?? "Unknown",
    userCIN: params.userCIN,
    action: "attachment_added",
    details: `Photo attached to row`,
    createdAt: Date.now(),
  });

  // Best-effort, silent — a photo taken at an address named in this row
  // (or an earlier row of the same sheet, via the same resolution the map
  // uses) gets linked to that "location" entity automatically (see the
  // map's Images popup button). Not awaited — it resolves the whole
  // sheet's entities to find the right one, which shouldn't hold up the
  // upload response for what's a background convenience either way.
  autoLinkAttachmentToRowAddresses(id, row.id).catch(err => {
    console.error("[attachmentUpload] auto-link to row address failed:", err);
  });
  // Same background/best-effort treatment as the address auto-link above —
  // a row with exactly one member gets this photo attributed to that CIN
  // without the officer having to do it manually (see its own comment in
  // db.ts for the 0/2+ member cases, which are left alone here).
  autoLinkAttachmentToRowMemberIfSingle(id, row.id).catch(err => {
    console.error("[attachmentUpload] auto-link to row CIN failed:", err);
  });
  runFaceDetectionForAttachment(id, buffer).catch(err => {
    console.error("[attachmentUpload] face detection failed:", err);
  });

  return { id, url };
}

/**
 * Manual upload from the Images folder — no running sheet row required.
 * Always belongs to an Operation directly; a Running Sheet row is optional.
 */
export async function processManualAttachmentUpload(params: {
  operationId: number;
  rowId?: number;
  buffer: Buffer;
  reportedMimeType: string;
  fileName?: string;
  caption?: string;
  userId: number;
  userCIN?: string;
}): Promise<{ id: number; url: string }> {
  let row: Awaited<ReturnType<typeof getRowById>> = undefined;
  if (params.rowId != null) {
    row = await getRowById(params.rowId);
    if (!row)
      throw new AttachmentUploadError(404, "Running sheet row not found.");
    // Same rule as processAttachmentUpload -- a manual upload tagged to a
    // row is still becoming part of that row's evidentiary record, so it
    // shouldn't be able to bypass the lock/closed check just by going
    // through the Images-folder upload path instead of the row's own.
    if (row.isLocked) {
      throw new AttachmentUploadError(
        400,
        "This row is certified/locked. Uncertify it to add a new image."
      );
    }
    const sheet = await getRunningSheetById(row.sheetId);
    if (sheet?.closedAt) {
      throw new AttachmentUploadError(
        400,
        "This row's running sheet is closed. Reopen it to add a new image."
      );
    }
  }

  const { buffer, mimeType } = await normalizeAndValidateImage(params);

  const sealedBefore =
    row && row.sealedAt != null ? await beginSealedChange(row.id) : null;
  const ext = mimeType.split("/")[1];
  const keyBase = `manual-uploads/operation-${params.operationId}/${Date.now()}.${ext}`;
  const { key, url } = await storagePut(keyBase, buffer, mimeType);
  const id = await createRowAttachment({
    rowId: params.rowId ?? null,
    operationId: params.operationId,
    isManualUpload: true,
    key,
    url,
    mimeType,
    caption: params.caption,
    uploadedBy: params.userId,
    uploadedByCIN: params.userCIN,
    sha256: sha256Hex(buffer),
  });
  if (row && sealedBefore)
    await recordQuietly("photo added", () =>
      recordSealedChange(
        row.id,
        { userId: params.userId, cin: params.userCIN ?? "Unknown" },
        "photo_added",
        sealedBefore
      )
    );
  await createAuditLog({
    sheetId: 0,
    rowId: params.rowId ?? 0,
    userId: params.userId,
    userName: params.userCIN ?? "Unknown",
    userCIN: params.userCIN,
    action: "attachment_added",
    details: `Photo manually uploaded to operation`,
    createdAt: Date.now(),
  });

  if (row) {
    autoLinkAttachmentToRowAddresses(id, row.id).catch(err => {
      console.error("[attachmentUpload] auto-link to row address failed:", err);
    });
    autoLinkAttachmentToRowMemberIfSingle(id, row.id).catch(err => {
      console.error("[attachmentUpload] auto-link to row CIN failed:", err);
    });
  }
  runFaceDetectionForAttachment(id, buffer).catch(err => {
    console.error("[attachmentUpload] face detection failed:", err);
  });

  return { id, url };
}

// Plain (non-tRPC) route that accepts the raw photo bytes as the request
// body, instead of base64-encoding it into a JSON payload. A base64 JSON
// blob for a several-MB Portrait-mode iPhone photo (the source format
// doesn't downscale as reliably client-side) is what was intermittently
// failing on weak mobile connections with a cryptic browser error — raw
// binary avoids both the ~33% base64 size inflation and the giant
// in-memory JSON string that triggered it.
/** Why this person may not add a photo to this row, or null when they may. */
async function rawUploadAccessProblem(
  user: Parameters<typeof toAccessUser>[0],
  rowId: number
): Promise<{ status: number; error: string } | null> {
  const row = await getRowById(rowId);
  if (!row) return { status: 404, error: "Running sheet row not found." };
  const sheet = await getRunningSheetById(row.sheetId);
  if (!sheet || sheet.deletedAt)
    return { status: 404, error: "Running sheet not found." };
  try {
    await assertOperationAccess(toAccessUser(user), sheet.operationId, 2);
  } catch {
    return { status: 403, error: "You don't have access to that operation." };
  }
  return null;
}

export function registerRawAttachmentUploadRoute(app: Express) {
  app.post(
    "/api/attachments/upload-raw",
    express.raw({ type: () => true, limit: "26mb" }),
    async (req: Request, res: Response) => {
      let user;
      try {
        user = await sdk.authenticateRequest(req);
      } catch {
        return res.status(401).json({ error: "Unauthorized" });
      }
      // Observer is view + export only — this raw route bypasses the tRPC
      // middleware stack (see the observer check in requireUser,
      // _core/trpc.ts), so it needs its own copy of the same check.
      if (user.role === "observer") {
        return res
          .status(403)
          .json({ error: "Observers have view and export access only." });
      }

      // The same gates every tRPC call goes through (requireUser in
      // _core/trpc.ts); this route sits outside that stack, so it repeats them.
      if (user.mustChangePassword) {
        return res
          .status(403)
          .json({ error: "You must set a new password before continuing." });
      }
      if (user.role === "investigator") {
        return res
          .status(403)
          .json({ error: "Investigator accounts have map-only access." });
      }

      const rowId = Number(req.query.rowId);
      if (!Number.isInteger(rowId) || rowId <= 0) {
        return res.status(400).json({ error: "Invalid rowId." });
      }
      // Adding a photo to a row is logging on its operation: the person needs
      // Log access there, and the sheet must still exist.
      const accessDenied = await rawUploadAccessProblem(user, rowId);
      if (accessDenied) {
        return res
          .status(accessDenied.status)
          .json({ error: accessDenied.error });
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: "Empty photo." });
      }

      const fileName =
        typeof req.query.fileName === "string" ? req.query.fileName : undefined;
      const mimeType =
        typeof req.query.mimeType === "string" ? req.query.mimeType : "";

      try {
        const result = await processAttachmentUpload({
          rowId,
          buffer: req.body,
          reportedMimeType: mimeType,
          fileName,
          userId: user.id,
          userCIN: user.cin ?? undefined,
        });
        res.json(result);
      } catch (err) {
        if (err instanceof AttachmentUploadError) {
          return res.status(err.status).json({ error: err.message });
        }
        console.error("Attachment upload failed:", err);
        res.status(500).json({ error: "Upload failed." });
      }
    }
  );
}
