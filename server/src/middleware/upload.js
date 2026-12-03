import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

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
    const err = new Error('Only PDF files are allowed');
    err.status = 400;
    return cb(err);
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

// Wrapper: turns Multer errors into errors with an HTTP status
export function uploadPdf(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (!err) {
      if (req.file) req.file.originalname = fixFilenameEncoding(req.file.originalname);
      return next();
    }
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        err.status = 413;
        err.message = 'File too large (max 20 MB)';
      } else {
        err.status = 400;
      }
    }
    next(err);
  });
}
