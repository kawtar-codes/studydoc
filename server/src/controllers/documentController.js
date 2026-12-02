import mongoose from 'mongoose';
import Document from '../models/Document.js';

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

export async function listDocuments(req, res) {
  const docs = await Document.find().sort({ createdAt: -1 });
  res.json(docs);
}

export async function getDocument(req, res) {
  res.json(await findOr404(req.params.id));
}

// TEMPORARY: will be replaced by the PDF upload route (Part 2)
export async function createDocument(req, res) {
  const { originalName, size } = req.body ?? {};
  const doc = await Document.create({ originalName, size });
  res.status(201).json(doc);
}

export async function deleteDocument(req, res) {
  const doc = await findOr404(req.params.id);
  await doc.deleteOne();
  res.status(204).end();
}
