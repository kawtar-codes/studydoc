// One-off migration for data created before accounts and courses existed.
//   1. Gives every document and message that has no owner to one user.
//   2. Puts every document without a course into a course named
//      "Mes documents" (one per owner, created if needed).
//
//   Local:   MONGO_URI=mongodb://localhost:27017/studydoc node src/scripts/migrate.js sara@univ.fr
//   Docker:  docker compose exec server node src/scripts/migrate.js sara@univ.fr
//
// Safe to run twice: the second run finds nothing left to change.
import mongoose from 'mongoose';
import User from '../models/User.js';
import Course from '../models/Course.js';

const email = process.argv[2]?.trim().toLowerCase();
if (!email || !process.env.MONGO_URI) {
  console.error('Usage: MONGO_URI=... node src/scripts/migrate.js <email>');
  process.exit(1);
}

await mongoose.connect(process.env.MONGO_URI);
try {
  const user = await User.findOne({ email });
  if (!user) {
    console.error(`No account with the e-mail ${email}. Register it in the app first.`);
    process.exitCode = 1;
  } else {
    // Raw collections: the models now require owner and course,
    // so the old records would fail validation through Mongoose.
    const db = mongoose.connection.db;
    const documents = db.collection('documents');
    const noOwner = { owner: { $exists: false } };
    const docs = await documents.updateMany(noOwner, { $set: { owner: user._id } });
    const msgs = await db.collection('messages').updateMany(noOwner, { $set: { owner: user._id } });
    console.log(`Owner ${email}: ${docs.modifiedCount} document(s), ${msgs.modifiedCount} message(s)`);

    const owners = await documents.distinct('owner', { course: { $exists: false } });
    for (const owner of owners) {
      let course = await Course.findOne({ owner, name: 'Mes documents' });
      course ??= await Course.create({ owner, name: 'Mes documents', color: 'slate' });
      const moved = await documents.updateMany(
        { owner, course: { $exists: false } },
        { $set: { course: course._id } }
      );
      console.log(`Moved ${moved.modifiedCount} document(s) of ${owner} into "Mes documents"`);
    }
  }
} finally {
  await mongoose.disconnect();
}
