import mongoose from 'mongoose';

// One source excerpt returned by the RAG service.
const sourceSchema = new mongoose.Schema(
  {
    page: { type: Number, required: true, min: 1 },
    text: { type: String, required: true },
    score: { type: Number },
  },
  { _id: false } // a source has no identity of its own, so no _id
);

const messageSchema = new mongoose.Schema(
  {
    // Same owner as the document. Stored here too so per-student statistics
    // (questions this week, last question) need no join.
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      required: true,
      index: true,
    },
    question: { type: String, required: true, trim: true, maxlength: 1000 },
    answer: { type: String, required: true },
    refused: { type: Boolean, default: false },
    sources: { type: [sourceSchema], default: [] },
  },
  // Only createdAt: a message is never edited after it is saved.
  { timestamps: { createdAt: true, updatedAt: false } }
);

export default mongoose.model('Message', messageSchema);