import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import Document from '../models/Document.js';
import { UPLOADS_DIR } from '../middleware/upload.js';

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function findOr404(id) {
  if (!mongoose.isValidObjectId(id)) throw httpError(400, 'Invalid document id');
  const doc = await Document.findById(id);
  if (!doc) throw httpError(404, 'Document not found');
  return doc;
}

// Real PDFs start with the bytes "%PDF-" (the client-sent mimetype can be faked)
async function isPdf(filePath) {
  const handle = await fs.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(5);
    await handle.read(buf, 0, 5, 0);
    return buf.toString('latin1') === '%PDF-';
  } finally {
    await handle.close();
  }
}

const removeFile = (storedName) =>
  fs.rm(path.join(UPLOADS_DIR, storedName), { force: true });

export async function listDocuments(req, res) {
  const docs = await Document.find().sort({ createdAt: -1 });
  res.json(docs);
}

export async function getDocument(req, res) {
  res.json(await findOr404(req.params.id));
}

// Runs after the uploadPdf middleware: the file is already saved on disk
export async function uploadDocument(req, res) {
  if (!req.file) {
    throw httpError(400, 'No file received (the field name must be "file")');
  }
  const { filename, originalname, size, path: filePath } = req.file;

  let doc;
  try {
    if (!(await isPdf(filePath))) throw httpError(400, 'File is not a valid PDF');
    doc = await Document.create({
      originalName: originalname,
      storedName: filename,
      size,
    });
  } catch (err) {
    await removeFile(filename); // no orphan file if anything failed
    throw err;
  }
  res.status(201).json(doc);
}

export async function deleteDocument(req, res) {
  const doc = await findOr404(req.params.id);
  if (doc.storedName) await removeFile(doc.storedName);
  await doc.deleteOne();
  res.status(204).end();
}
