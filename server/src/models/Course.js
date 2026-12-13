import mongoose from 'mongoose';

// The 8 colours a course can take. The server only stores the key;
// the client maps each key to a tested colour (client/src/styles/tokens.css).
export const COURSE_COLORS = [
  'indigo', 'teal', 'sage', 'ochre', 'terracotta', 'plum', 'rose', 'slate',
];

// Icons a course can show on its card. The server only stores the key;
// the client maps each key to an icon (client/src/utils/courseIcons.js).
export const COURSE_ICONS = [
  'book', 'network', 'code', 'database', 'cpu', 'calculator', 'sigma', 'chart',
  'flask', 'atom', 'leaf', 'stethoscope', 'brain', 'globe', 'landmark', 'scale',
  'briefcase', 'languages', 'palette',
];

const courseSchema = new mongoose.Schema(
  {
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Le nom du cours est obligatoire.'],
      trim: true,
      maxlength: [80, 'Le nom du cours est trop long (80 caractères maximum).'],
    },
    color: {
      type: String,
      enum: { values: COURSE_COLORS, message: 'Couleur inconnue.' },
      default: 'indigo',
    },
    icon: {
      type: String,
      enum: { values: COURSE_ICONS, message: 'Icône inconnue.' },
      default: 'book', // also what older courses read as
    },
    // Optional. Stored as a date at midnight UTC; only the day matters.
    examDate: { type: Date, default: null },
  },
  { timestamps: true }
);

courseSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

export default mongoose.model('Course', courseSchema);
