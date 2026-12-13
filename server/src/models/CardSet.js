import mongoose from 'mongoose';

export const MAX_SET_TITLE = 120;
export const SET_ORIGINS = ['manual', 'conversation', 'ai'];

// A named group of question cards in a course ("Série du 13 déc. – TCP"),
// so a revision set can be saved, browsed and deleted as a unit.
// A card belongs to at most one set; cards without a set are still shown.
const cardSetSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
    title: {
      type: String,
      required: [true, 'Le titre de la série est obligatoire.'],
      trim: true,
      maxlength: [MAX_SET_TITLE, `Le titre est trop long (${MAX_SET_TITLE} caractères maximum).`],
    },
    // Optional: the document the set was made from. Cleared if it is deleted.
    document: { type: mongoose.Schema.Types.ObjectId, ref: 'Document', default: null },
    // How it was made: by hand, from the conversation, or by the AI service
    origin: { type: String, enum: SET_ORIGINS, default: 'manual' },
  },
  { timestamps: true }
);

cardSetSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

export default mongoose.model('CardSet', cardSetSchema);
