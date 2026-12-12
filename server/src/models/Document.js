import mongoose from 'mongoose';

const documentSchema = new mongoose.Schema(
  {
    // The student who uploaded it. Every query filters on it.
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    // The course it belongs to (same owner). Required since Phase 3;
    // older documents are moved into a course by src/scripts/migrate.js.
    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Course',
      required: true,
      index: true,
    },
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

// storedName is the internal file name on disk: the browser never needs it
documentSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.storedName;
    delete ret.__v;
    return ret;
  },
});

export default mongoose.model('Document', documentSchema);
