import mongoose from 'mongoose';

const documentSchema = new mongoose.Schema(
  {
    originalName: { type: String, required: true, trim: true },
    storedName: { type: String }, // filled in Part 2 (Multer)
    size: { type: Number, required: true, min: 0 },
    mimeType: { type: String, default: 'application/pdf' },
    status: {
      type: String,
      enum: ['indexing', 'ready', 'error'],
      default: 'indexing',
    },
    errorMessage: { type: String },
  },
  { timestamps: true }
);

export default mongoose.model('Document', documentSchema);
