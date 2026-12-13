import {
  Atom,
  BookOpen,
  Brain,
  Briefcase,
  Calculator,
  ChartLine,
  Code,
  Cpu,
  Database,
  FlaskConical,
  Globe,
  Landmark,
  Languages,
  Leaf,
  Network,
  Palette,
  Scale,
  Sigma,
  Stethoscope,
} from 'lucide-react'

// Same keys as COURSE_ICONS in server/src/models/Course.js
export const COURSE_ICONS = [
  { key: 'book', label: 'Livre', Icon: BookOpen },
  { key: 'network', label: 'Réseaux', Icon: Network },
  { key: 'code', label: 'Programmation', Icon: Code },
  { key: 'database', label: 'Bases de données', Icon: Database },
  { key: 'cpu', label: 'Informatique', Icon: Cpu },
  { key: 'calculator', label: 'Calcul', Icon: Calculator },
  { key: 'sigma', label: 'Mathématiques', Icon: Sigma },
  { key: 'chart', label: 'Statistiques', Icon: ChartLine },
  { key: 'flask', label: 'Chimie', Icon: FlaskConical },
  { key: 'atom', label: 'Physique', Icon: Atom },
  { key: 'leaf', label: 'Biologie', Icon: Leaf },
  { key: 'stethoscope', label: 'Médecine', Icon: Stethoscope },
  { key: 'brain', label: 'Psychologie', Icon: Brain },
  { key: 'globe', label: 'Géographie', Icon: Globe },
  { key: 'landmark', label: 'Histoire', Icon: Landmark },
  { key: 'scale', label: 'Droit', Icon: Scale },
  { key: 'briefcase', label: 'Gestion', Icon: Briefcase },
  { key: 'languages', label: 'Langues', Icon: Languages },
  { key: 'palette', label: 'Arts', Icon: Palette },
]

// Unknown or missing key (older data): the book
export function iconFor(key) {
  return (COURSE_ICONS.find((icon) => icon.key === key) ?? COURSE_ICONS[0]).Icon
}
