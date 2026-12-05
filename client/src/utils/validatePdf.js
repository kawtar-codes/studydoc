// Courtesy check only: it saves the student a long upload that would fail.
// Express repeats every check (mimetype, size, %PDF- signature).

export const MAX_FILE_SIZE = 20 * 1024 * 1024 // 20 MB

// Returns a French error message, or null when the file looks fine.
export function validatePdf(file) {
  if (file.type !== 'application/pdf') {
    return 'Seuls les fichiers PDF sont acceptés.'
  }
  if (file.size === 0) {
    return 'Ce fichier est vide.'
  }
  if (file.size > MAX_FILE_SIZE) {
    return 'Ce fichier dépasse la taille maximale de 20 Mo.'
  }
  return null
}
