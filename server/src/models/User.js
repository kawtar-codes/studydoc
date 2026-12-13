import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Le nom est obligatoire.'],
      trim: true,
      maxlength: [80, 'Le nom est trop long (80 caractères maximum).'],
    },
    email: {
      type: String,
      required: [true, 'L’adresse e-mail est obligatoire.'],
      trim: true,
      lowercase: true, // "Sara@Univ.fr" and "sara@univ.fr" are the same account
      unique: true, // MongoDB index: two accounts can never share an e-mail
      maxlength: 254,
    },
    // Never the password itself: a bcrypt hash (salt included), see authController
    passwordHash: { type: String, required: true },
    // Display choices that follow the student on every device.
    // Defaults apply to accounts created before the field existed.
    preferences: {
      // Show the source excerpts under each answer. Display only: the AI
      // always answers from the document, whatever this says.
      showSources: { type: Boolean, default: false },
    },
  },
  { timestamps: true }
);

// The hash never leaves the server, even by accident in res.json(user)
userSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.passwordHash;
    delete ret.__v;
    return ret;
  },
});

export default mongoose.model('User', userSchema);
