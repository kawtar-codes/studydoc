import mongoose from 'mongoose';

const documentSchema = new mongoose.Schema(
  {
    originalName: { type: String, required: true, trim: true },
    storedName: { type: String }, // file name on disk (set by Multer)
    size: { type: Number, required: true, min: 0 },
    mimeType: { type: String, default: 'application/pdf' },
    status: {
      type: String,
      enum: ['indexing', 'ready', 'error'],
      default: 'indexing',
    },
    nbPages: { type: Number, min: 0 }, // set by the RAG service after indexing
    nbChunks: { type: Number, min: 0 }, // set by the RAG service after indexing
    errorMessage: { type: String },
  },
  { timestamps: true }
);

export default mongoose.model('Document', documentSchema);
