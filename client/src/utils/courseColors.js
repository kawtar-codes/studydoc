// Same keys as COURSE_COLORS in server/src/models/Course.js
export const COURSE_COLORS = [
  { key: 'indigo', label: 'Indigo' },
  { key: 'teal', label: 'Sarcelle' },
  { key: 'sage', label: 'Sauge' },
  { key: 'ochre', label: 'Ocre' },
  { key: 'terracotta', label: 'Terre cuite' },
  { key: 'plum', label: 'Prune' },
  { key: 'rose', label: 'Rose' },
  { key: 'slate', label: 'Ardoise' },
]

// A CSS custom property any element can use as `color: var(--course)`.
// Inline style is the simplest way to give one element a per-course value.
export function courseStyle(course) {
  return { '--course': `var(--course-${course?.color ?? 'slate'})` }
}
