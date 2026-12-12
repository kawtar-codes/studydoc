// One-off migration for data created before accounts existed.
// Gives every document and message that has no owner to one existing user.
//
//   Local:   MONGO_URI=mongodb://localhost:27017/studydoc node src/scripts/assign-owner.js sara@univ.fr
//   Docker:  docker compose exec server node src/scripts/assign-owner.js sara@univ.fr
//
// Safe to run twice: the second run finds nothing left to assign.
import mongoose from 'mongoose';
import User from '../models/User.js';

const email = process.argv[2]?.trim().toLowerCase();
if (!email || !process.env.MONGO_URI) {
  console.error('Usage: MONGO_URI=... node src/scripts/assign-owner.js <email>');
  process.exit(1);
}

await mongoose.connect(process.env.MONGO_URI);
try {
  const user = await User.findOne({ email });
  if (!user) {
    console.error(`No account with the e-mail ${email}. Register it in the app first.`);
    process.exitCode = 1;
  } else {
    // Raw collections: the models now require owner, so we bypass validation
    const db = mongoose.connection.db;
    const noOwner = { owner: { $exists: false } };
    const docs = await db.collection('documents').updateMany(noOwner, { $set: { owner: user._id } });
    const msgs = await db.collection('messages').updateMany(noOwner, { $set: { owner: user._id } });
    console.log(`Assigned to ${email}: ${docs.modifiedCount} document(s), ${msgs.modifiedCount} message(s)`);
  }
} finally {
  await mongoose.disconnect();
}
