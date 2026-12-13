import mongoose from 'mongoose';
import { BOX_COUNT } from '../services/leitner.js';

export const MAX_FRONT = 500;
export const MAX_BACK = 5000;
export const CARD_ORIGINS = ['manual', 'answer', 'conversation', 'ai'];

// One answer given during a review session
const reviewSchema = new mongoose.Schema(
  {
    at: { type: Date, required: true },
    known: { type: Boolean, required: true },
    fromBox: { type: Number, required: true },
    toBox: { type: Number, required: true },
  },
  { _id: false }
);

const cardSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
    // Optional source, like notes: cleared if the document is deleted
    document: { type: mongoose.Schema.Types.ObjectId, ref: 'Document', default: null },
    page: { type: Number, min: 1, default: null },
    sourceMessage: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null },
    // Optional revision set (models/CardSet.js). Deleting a set can keep its cards.
    cardSet: { type: mongoose.Schema.Types.ObjectId, ref: 'CardSet', default: null, index: true },
    // How the card was made. Older cards have no value and read as "manual".
    origin: { type: String, enum: CARD_ORIGINS, default: 'manual' },
    front: {
      type: String,
      required: [true, 'La question de la fiche est obligatoire.'],
      trim: true,
      maxlength: [MAX_FRONT, `La question est trop longue (${MAX_FRONT} caractères maximum).`],
    },
    back: {
      type: String,
      required: [true, 'La réponse de la fiche est obligatoire.'],
      trim: true,
      maxlength: [MAX_BACK, `La réponse est trop longue (${MAX_BACK} caractères maximum).`],
    },
    // Leitner state (see services/leitner.js)
    box: { type: Number, min: 1, max: BOX_COUNT, default: 1 },
    dueAt: { type: Date, default: () => new Date() }, // a new card is due at once
    lapses: { type: Number, default: 0 }, // how many times it was missed
    reviews: { type: [reviewSchema], default: [] },
  },
  { timestamps: true }
);

// "Which of my cards are due?" is the most frequent query: one compound
// index answers it without scanning every card.
cardSchema.index({ owner: 1, dueAt: 1 });

cardSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

export default mongoose.model('Card', cardSchema);
