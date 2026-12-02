import Document from '../models/Document.js';

export const INTERRUPTED_MESSAGE =
  'Indexation interrompue (redémarrage du serveur). Supprimez le document et réessayez.';

// Called once at startup, after the database connection and before listen().
// With a single Express instance, a document still "indexing" at this point
// belongs to a request that died with the previous process.
export async function failInterruptedIndexing() {
  const result = await Document.updateMany(
    { status: 'indexing' },
    { $set: { status: 'error', errorMessage: INTERRUPTED_MESSAGE } }
  );
  if (result.modifiedCount > 0) {
    console.log(`Marked ${result.modifiedCount} interrupted document(s) as error`);
  }
}
