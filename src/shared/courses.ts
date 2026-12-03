export const LICENCE_CLASSES = [
  'A1',
  'B',
  'C1',
  'ASSESSMENT',
  'HIGHWAY_CODE',
  'INSTRUCTORS',
  'KABAZA',
  'OTHER',
] as const;
export type LicenceClass = (typeof LICENCE_CLASSES)[number];

/** Price generations seen in the old workbook's PRICE_LIST / CODE column. */
export type PriceGeneration = 'ORIGINAL' | 'NEW' | 'NEW_DASH' | 'CURRENT';

export interface NormalisedCourse {
  licenceClass: LicenceClass;
  durationDays: number | null;
  generation: PriceGeneration;
  /** Stable identity of the course, independent of the price generation, e.g. "C1-40", "ASSESSMENT". */
  key: string;
  /** Human readable name, e.g. "C1 - 40 days". */
  name: string;
}

const CLASS_LABEL: Record<LicenceClass, string> = {
  A1: 'A1',
  B: 'B',
  C1: 'C1',
  ASSESSMENT: 'Assessment',
  HIGHWAY_CODE: 'Highway Code',
  INSTRUCTORS: 'Instructors',
  KABAZA: 'Kabaza Programme',
  OTHER: 'Other',
};

export function courseKey(licenceClass: LicenceClass, durationDays: number | null): string {
  return durationDays ? `${licenceClass}-${durationDays}` : licenceClass;
}

export function courseName(licenceClass: LicenceClass, durationDays: number | null): string {
  const label = CLASS_LABEL[licenceClass];
  return durationDays ? `${label} - ${durationDays} days` : label;
}

/**
 * Map a CODE from the old workbook (e.g. "CURRENT C1 40 DAYS", "New-B 20 DAYS", "NEW B 30 DAYS",
 * "HIGHWAYCODE*", "New Assessment") onto a course identity. Returns null when unrecognised.
 */
export function normaliseCourseCode(code: string): NormalisedCourse | null {
  let s = code.trim().toUpperCase().replace(/\s+/g, ' ').replace(/\*+$/, '').trim();
  if (!s) return null;

  let generation: PriceGeneration = 'ORIGINAL';
  if (s.startsWith('CURRENT ')) {
    generation = 'CURRENT';
    s = s.slice(8);
  } else if (s.startsWith('NEW-')) {
    generation = 'NEW_DASH';
    s = s.slice(4);
  } else if (s.startsWith('NEW ') || s.startsWith('NEW*')) {
    generation = 'NEW';
    s = s.slice(4);
  }
  s = s.trim();

  let licenceClass: LicenceClass | null = null;
  let durationDays: number | null = null;

  const m = /^(A1|B|C1)(?:\s*(\d+)\s*DAYS?)?$/.exec(s);
  if (m) {
    licenceClass = m[1] as LicenceClass;
    durationDays = m[2] ? Number(m[2]) : null;
  } else if (/^ASSESS?MENT$/.test(s)) licenceClass = 'ASSESSMENT';
  else if (/^HIGHWAY\s*CODE$/.test(s)) licenceClass = 'HIGHWAY_CODE';
  else if (/^INSTRUCTORS?$/.test(s)) licenceClass = 'INSTRUCTORS';
  else if (/^KABAZA(\s*PROG(RAMME)?)?$/.test(s)) licenceClass = 'KABAZA';

  if (!licenceClass) return null;
  return {
    licenceClass,
    durationDays,
    generation,
    key: courseKey(licenceClass, durationDays),
    name: courseName(licenceClass, durationDays),
  };
}
