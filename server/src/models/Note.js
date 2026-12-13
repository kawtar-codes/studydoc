import mongoose from 'mongoose';

export const MAX_NOTE_TITLE = 160;
export const MAX_NOTE_BODY = 20_000;
export const NOTE_ORIGINS = ['manual', 'answer', 'conversation', 'ai'];

const noteSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
    // Optional link back to where the note comes from. Cleared (not the note)
    // when that document is deleted: the student's own text is kept.
    document: { type: mongoose.Schema.Types.ObjectId, ref: 'Document', default: null },
    page: { type: Number, min: 1, default: null },
    sourceMessage: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null },
    // Notes made from several turns of a conversation keep the list of them
    sourceMessages: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Message' }], default: [] },
    // How the note was made. Older notes have no value: a note linked to a
    // question came from an answer, any other was written by hand.
    origin: {
      type: String,
      enum: NOTE_ORIGINS,
      default() {
        return this.sourceMessage ? 'answer' : 'manual';
      },
    },
    title: {
      type: String,
      required: [true, 'Le titre est obligatoire.'],
      trim: true,
      maxlength: [MAX_NOTE_TITLE, `Le titre est trop long (${MAX_NOTE_TITLE} caractères maximum).`],
    },
    // Markdown text, shown with react-markdown (which never renders raw HTML)
    body: {
      type: String,
      default: '',
      maxlength: [MAX_NOTE_BODY, `La note est trop longue (${MAX_NOTE_BODY} caractères maximum).`],
    },
  },
  { timestamps: true }
);

noteSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

export default mongoose.model('Note', noteSchema);
