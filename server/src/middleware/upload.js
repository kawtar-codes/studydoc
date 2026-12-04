import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { httpError } from '../utils/httpError.js';

export const UPLOADS_DIR = path.resolve(process.env.UPLOADS_DIR || 'uploads');
export const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20 MB, same as the RAG service

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  // Never trust the client's file name: use a random one
  filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}.pdf`),
});

const fileFilter = (req, file, cb) => {
  if (file.mimetype !== 'application/pdf') {
    return cb(
      httpError(400, 'Seuls les fichiers PDF sont acceptés.', 'INVALID_FILE_TYPE')
    );
  }
  cb(null, true);
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: MAX_FILE_SIZE, files: 1 },
});

// The parser reads file names as Latin-1, but browsers send UTF-8.
// Re-decode so "résumé.pdf" is not stored as "rÃ©sumÃ©.pdf".
function fixFilenameEncoding(name) {
  if ([...name].some((ch) => ch.charCodeAt(0) > 255)) return name; // already decoded
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return decoded.includes('\uFFFD') ? name : decoded;
}

// Wrapper: translates Multer's own errors into our { status, code } errors,
// so React only ever sees our codes, never Multer's.
export function uploadPdf(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (!err) {
      if (req.file) req.file.originalname = fixFilenameEncoding(req.file.originalname);
      return next();
    }
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(
          httpError(413, 'Fichier trop volumineux (20 Mo maximum).', 'FILE_TOO_LARGE')
        );
      }
      return next(httpError(400, "Requête d'upload invalide.", 'INVALID_UPLOAD'));
    }
    next(err);
  });
}
