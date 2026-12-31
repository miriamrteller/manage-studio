import type { Cell } from '@/features/finance-admin/import/readSpreadsheet';
import { readDate, type DateOrder } from '@/features/import/sheetDates';
import { cellText, normalise } from '@/features/finance-admin/import/importRows';
import type { LeadChannel } from '@shared/leadChannels';
import { cleanSourceName, SENT_BY_NAME_MAX } from '@shared/clientSources';
import { OWN_LABEL_MAX, OWN_VALUE_MAX } from '@shared/ownColumns';
import type { Word } from '@shared/config/studio-words';
import { WORD_GRAMMAR } from '@shared/i18n/studio-word-grammar';

/**
 * Where a sheet column goes on the client import. 'skip' leaves it out. 'own' keeps it under the
 * sheet's own column name (the studio's own columns, owner 24 Dec 2026).
 */
export type ClientFieldKey =
  | 'name'
  | 'first_name'
  | 'last_name'
  | 'email'
  | 'phone'
  | 'student_name'
  | 'student_dob'
  | 'birthday'
  | 'shoot_name'
  | 'shoot_date'
  | 'shoot_gallery'
  | 'came_from'
  | 'referred_by'
  | 'own'
  | 'skip';

/**
 * Fields a column can go to, in the order the screen lists them. Student fields only at family
 * studios; past shoot fields only with Projects; the SmugMug gallery also needs the photo shop.
 * "Came from" and "Who sent them" (owner, 24 Dec 2026) for every studio once released, and
 * "Keep as <the column's name>" once own columns are released. The client's own birthday at
 * studios without families, once released (owner, 29 Dec 2026); a family studio's birthdays
 * are its students'.
 */
export function clientFieldKeys(
  families: boolean,
  projects = false,
  galleries = false,
  cameFrom = false,
  own = false,
  birthday = false,
): ClientFieldKey[] {
  const keys: ClientFieldKey[] = ['name', 'first_name', 'last_name', 'email', 'phone'];
  if (families) keys.push('student_name', 'student_dob');
  else if (birthday) keys.push('birthday');
  if (projects) keys.push('shoot_name', 'shoot_date');
  if (projects && galleries) keys.push('shoot_gallery');
  if (cameFrom) keys.push('came_from', 'referred_by');
  if (own) keys.push('own');
  keys.push('skip');
  return keys;
}

export interface ClientColumn {
  index: number;
  header: string;
  field: ClientFieldKey;
}

export interface ImportStudent {
  name: string;
  date_of_birth: string | null;
}

/** A past shoot for the client: marked Shot, on the package with this name. */
export interface ImportShoot {
  name: string;
  date: string | null;
  /** The SmugMug gallery to link to the shoot, by its name (the screen links it after import). */
  gallery?: string;
}

/**
 * One client as import_clients takes it. rowNumbers: the sheet rows it came from (1-based).
 * person_id: the existing client the screen matched (their shoots are added, they are not).
 */
export interface ImportClient {
  name: string;
  email: string | null;
  phone: string | null;
  family_name?: string;
  students?: ImportStudent[];
  shoots?: ImportShoot[];
  /** Where they came from, as the sheet says it (the database adds new names to the studio's list). */
  came_from?: string;
  /** Set instead of came_from when the sheet's words are one of our ready-made channels. */
  came_from_channel?: LeadChannel;
  /** Who sent them, as written: the database links it to a client with exactly that name. */
  referred_by?: string;
  /** The studio's own columns: the sheet's column name and this client's value. */
  own?: OwnValue[];
  /** The client's own birthday (YYYY-MM-DD), at studios without families. */
  date_of_birth?: string;
  person_id?: string;
  rowNumbers: number[];
}

/** One of the studio's own columns on a client: the sheet's column name and the value. */
export interface OwnValue {
  label: string;
  value: string;
}

export type ClientProblemCode = 'no_name' | 'bad_email' | 'repeat' | 'bad_dob' | 'bad_birthday' | 'bad_shoot_date';

export interface ClientProblem {
  rowNumber: number;
  code: ClientProblemCode;
}

export interface BuiltClients {
  clients: ImportClient[];
  students: number;
  /** Past shoots on the sheet (one per client and shoot). */
  shoots: number;
  problems: ClientProblem[];
  /** Rows not imported (no name, or a repeat of an earlier row). */
  leftOut: number;
}

/**
 * English and Hebrew header patterns, checked in order (first match wins). Student
 * patterns come first so "Student name" is never read as the client's name.
 */
const HEADER_RULES: Array<[ClientFieldKey, RegExp]> = [
  ['referred_by', /^(referr?ed|recommended|sent) by$|^referr?er( name)?$|^referr?al name$|^recommended$|^מי (המליץ|המליצה|הפנה|הפנתה|שלח|שלחה)$|^(ממליץ|ממליצה|מפנה|הומלץ על ידי|הומלצה על ידי)$/],
  ['came_from', /^(lead |client |customer )?source$|^(lead )?channel$|^referr?al( source| type)?$|^how did (they|you) (hear|find)( about us| us)?\??$|^heard (about us )?(from|via)$|^came from$|^where (did )?(they|you) (come|came) from\??$|^(ה)?מקור( (ה)?ליד| (ה)?פנייה| (ה)?לקוח)?$|^ערוץ( הגעה)?$|^איך (הגיעו|הגיע|הגיעה|שמעו|שמע|שמעה)( עלינו)?\??$|^מאיפה (הגיעו|הגיע|הגיעה)\??$|^(דרך|הגיעו דרך)$/],
  ['shoot_gallery', /smug ?mug|^(shoot |photo )?gallery( name)?$|^(שם )?(ה)?גלריה$|^גלריית (ה)?(צילום|תמונות)$/],
  ['shoot_date', /^(shoot|session|project)'?s? date$|^date of (the )?(shoot|session)$|^date$|^תאריך( (ה)?(צילום|פרויקט))?$/],
  ['shoot_name', /^(shoot|session|project|package)'?s?( name| type)?$|^(שם |סוג )?(ה)?(צילום|פרויקט|חבילה)$/],
  ['student_dob', /^((student|child|pupil|dancer)'?s? )?(date of birth|birth ?date|dob|birthday)$|^תאריך לידה( (של )?(התלמיד|התלמידה|הילד|הילדה))?$|^ת\.? ?לידה$/],
  ['student_name', /^(student|child|pupil|dancer|kid)'?s?( full)?( name)?$|^שם (התלמיד|התלמידה|התלמיד\/ה|הילד|הילדה|הילד\/ה|הרקדן|הרקדנית)$|^(תלמיד|תלמידה|תלמיד\/ה|ילד|ילדה|ילד\/ה)$/],
  ['email', /e-? ?mail|^mail$|אימייל|אי-?מייל|דוא"?ל|דואר אלקטרוני|^מייל$/],
  ['phone', /phone|mobile|cell|tel\b|whats ?app|טלפון|נייד|פלאפון|סלולרי|וואטסאפ|ווטסאפ/],
  ['first_name', /^(first|given)( name)?$|^שם פרטי$/],
  ['last_name', /^(last|family|sur)( ?name)?$|^שם משפחה$/],
  ['name', /^(full )?name$|^(client|customer|contact|parent|guardian|payer)'?s?( full)?( name)?$|^שם( מלא)?$|^שם (הלקוח|הלקוחה|לקוח|ההורה|הורה|איש קשר)$|^(לקוח|לקוחה|הורה|איש קשר)$/],
];

const SINGLE_USE = new Set<ClientFieldKey>([
  'name',
  'first_name',
  'last_name',
  'email',
  'phone',
  'student_name',
  'student_dob',
  'shoot_name',
  'shoot_date',
  'shoot_gallery',
  'came_from',
  'referred_by',
]);

/** Headings for the work's name and date in the studio's own word, English and Hebrew. */
function projectNameHeadings({ en, he }: Word): string[] {
  const the = WORD_GRAMMAR.he.the(he.one);
  return [en.one, en.many, `${en.one} name`, `${en.one} type`, he.one, the, he.many, `שם ${the}`, `שם ${he.one}`, `סוג ${the}`].map(normalise);
}
function projectDateHeadings({ en, he }: Word): string[] {
  return [`${en.one} date`, `${en.many} date`, `date of ${en.one}`, `date of the ${en.one}`, `תאריך ${WORD_GRAMMAR.he.the(he.one)}`, `תאריך ${he.one}`].map(normalise);
}

/**
 * The prefilled match for one column. A column OpalSwift has no place for (an unknown header, or
 * one for a field this studio doesn't use) is kept under its own name when `own` is on, so the
 * studio's whole sheet comes over (owner, 24 Dec 2026); before that it is left out.
 */
export function guessClientField(
  header: string,
  families: boolean,
  projects = false,
  galleries = false,
  cameFrom = false,
  own = false,
  projectWord?: Word,
  birthday = false,
): ClientFieldKey {
  const noPlace: ClientFieldKey = own && header.trim() ? 'own' : 'skip';
  const h = normalise(header);
  // The columns the page asks for carry the studio's own word ("Job", "Job date").
  if (projects && projectWord) {
    if (projectDateHeadings(projectWord).includes(h)) return 'shoot_date';
    if (projectNameHeadings(projectWord).includes(h)) return 'shoot_name';
  }
  for (const [field, re] of HEADER_RULES) {
    if (!re.test(h)) continue;
    if (!cameFrom && (field === 'came_from' || field === 'referred_by')) continue;
    // A birthday column is the client's own where there are no students.
    if (!families && field === 'student_dob' && birthday) return 'birthday';
    if (!families && (field === 'student_name' || field === 'student_dob')) return noPlace;
    if (!projects && (field === 'shoot_name' || field === 'shoot_date' || field === 'shoot_gallery')) return noPlace;
    if (!galleries && field === 'shoot_gallery') return noPlace;
    return field;
  }
  return noPlace;
}

/** Prefilled column matches: each field goes to the first column that fits. */
export function guessClientColumns(
  headers: string[],
  families: boolean,
  projects = false,
  galleries = false,
  cameFrom = false,
  own = false,
  projectWord?: Word,
  birthday = false,
): ClientColumn[] {
  const used = new Set<ClientFieldKey>();
  return headers.map((header, index) => {
    let field = guessClientField(header, families, projects, galleries, cameFrom, own, projectWord, birthday);
    if (SINGLE_USE.has(field)) {
      // A second email or phone column: kept as the studio's own, never lost.
      if (used.has(field)) field = own && header.trim() ? 'own' : 'skip';
      else used.add(field);
    }
    return { index, header, field };
  });
}

/** Pure: the first address in a cell that may hold several ("a@x.com, b@y.com"); else the cell. */
export function firstEmail(cell: string): string {
  const parts = cell.split(/[\s,;]+/).filter(Boolean);
  return parts.find((p) => looksLikeEmail(p)) ?? cell;
}

/** Simple shape check; the database checks again. */
export function looksLikeEmail(value: string): boolean {
  return value.length <= 320 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value);
}

/**
 * A phone as text. Excel stores numbers like 0501234567 as 501234567: a number of 8 or 9
 * digits gets its leading 0 back.
 */
export function phoneText(cell: Cell | undefined): string {
  if (typeof cell === 'number') {
    const s = String(Math.round(cell));
    return /^[1-9]\d{7,8}$/.test(s) ? `0${s}` : s;
  }
  return cellText(cell).slice(0, 40);
}

/** Digits only, +972 as 0: the same key the database matches on. */
export function phoneKey(phone: string): string {
  let d = phone.replace(/\D/g, '');
  if (d.startsWith('00972')) d = `0${d.slice(5)}`;
  else if (d.startsWith('972') && d.length >= 11) d = `0${d.slice(3)}`;
  return d.length >= 7 ? d : '';
}

export interface BuildClientOptions {
  columns: ClientColumn[];
  /** Family studios: rows with a student become a family. */
  families: boolean;
  /** 03/04/2025 is 3 April ('day') or 4 March ('month'). */
  dateOrder: DateOrder;
  /** Columns whose spreadsheet dates are turned back (SheetDates.turned). */
  turnedColumns?: ReadonlySet<number>;
  /** The family account name for a parent, e.g. "Dana Cohen family". */
  familyName: (parentName: string) => string;
  /** Studios with Projects: rows with a shoot name or date get a past shoot. */
  projects?: boolean;
  /** The shoot name for a row with a shoot date but no shoot name. */
  defaultShootName?: string;
  /** Today (YYYY-MM-DD): later shoot dates are left out. Defaults to the device's today. */
  today?: string;
  /** The ready-made channel a "came from" name stands for, if any (channelForName). */
  channelFor?: (name: string) => LeadChannel | null;
}

/**
 * Sheet rows → clients to import. Rows for the same person (same email, else phone, else
 * name) become one client; at family studios their students are gathered together.
 */
export function buildClients(rows: Cell[][], headerRow: number, opts: BuildClientOptions): BuiltClients {
  const col = (field: ClientFieldKey) => opts.columns.find((c) => c.field === field)?.index;
  const cName = col('name');
  const cFirst = col('first_name');
  const cLast = col('last_name');
  const cEmail = col('email');
  const cPhone = col('phone');
  const cStudent = opts.families ? col('student_name') : undefined;
  const cDob = opts.families ? col('student_dob') : undefined;
  const cBirthday = opts.families ? undefined : col('birthday');
  const cShoot = opts.projects ? col('shoot_name') : undefined;
  const cShootDate = opts.projects ? col('shoot_date') : undefined;
  const cGallery = opts.projects ? col('shoot_gallery') : undefined;
  const cCameFrom = col('came_from');
  const cReferredBy = col('referred_by');
  const ownColumns = opts.columns.filter((c) => c.field === 'own' && c.header.trim());
  const today = opts.today ?? localToday();
  const text = (row: Cell[], c: number | undefined) => (c === undefined ? '' : cellText(row[c]));
  const dateIn = (row: Cell[], c: number | undefined) =>
    c === undefined ? null : readDate(row[c], opts.dateOrder, opts.turnedColumns?.has(c));

  const clients: ImportClient[] = [];
  const byKey = new Map<string, ImportClient>();
  const problems: ClientProblem[] = [];
  let leftOut = 0;
  let students = 0;
  let shoots = 0;

  rows.slice(headerRow + 1).forEach((row, i) => {
    const rowNumber = headerRow + i + 2;
    if (!row.some((c) => cellText(c) !== '')) return;

    // A cell with several emails keeps the first good one (24 Dec 2026: both were dropped).
    let email = firstEmail(text(row, cEmail).toLowerCase());
    const phone = cPhone === undefined ? '' : phoneText(row[cPhone]);
    // No name but an email or a phone: that is the name, so the row is never lost (24 Dec 2026).
    const name = (
      text(row, cName) ||
      [text(row, cFirst), text(row, cLast)].filter(Boolean).join(' ') ||
      (looksLikeEmail(email) ? email : '') ||
      (phoneKey(phone) ? phone : '')
    ).slice(0, 200);
    const studentName = text(row, cStudent).slice(0, 200);

    if (!name) {
      problems.push({ rowNumber, code: 'no_name' });
      leftOut++;
      return;
    }
    if (email && !looksLikeEmail(email)) {
      problems.push({ rowNumber, code: 'bad_email' });
      email = '';
    }

    let student: ImportStudent | null = null;
    if (studentName) {
      const rawDob = cDob === undefined ? undefined : row[cDob];
      const dob = rawDob === undefined || cellText(rawDob) === '' ? null : dateIn(row, cDob);
      if (rawDob !== undefined && cellText(rawDob) !== '' && !dob) problems.push({ rowNumber, code: 'bad_dob' });
      student = { name: studentName, date_of_birth: dob };
    }

    // A past shoot: the shoot name, or the default name for a row with only a shoot date.
    let shoot: ImportShoot | null = null;
    const rawShootDate = cShootDate === undefined ? undefined : row[cShootDate];
    const hasShootDate = rawShootDate !== undefined && cellText(rawShootDate) !== '';
    const shootName = text(row, cShoot).slice(0, 200);
    const gallery = text(row, cGallery).slice(0, 200);
    if (shootName || ((hasShootDate || gallery) && opts.defaultShootName)) {
      let date = hasShootDate ? dateIn(row, cShootDate) : null;
      if (hasShootDate && (!date || date > today)) {
        problems.push({ rowNumber, code: 'bad_shoot_date' });
        date = null;
      }
      shoot = { name: shootName || opts.defaultShootName!.slice(0, 200), date };
      if (gallery) shoot.gallery = gallery;
    }

    // The client's own birthday: a cell that isn't a date is reported, never a reason to leave the row out.
    const rawBirthday = cBirthday === undefined ? undefined : row[cBirthday];
    let birthday: string | null = null;
    if (rawBirthday !== undefined && cellText(rawBirthday) !== '') {
      birthday = dateIn(row, cBirthday);
      if (!birthday || birthday > today) {
        problems.push({ rowNumber, code: 'bad_birthday' });
        birthday = null;
      }
    }

    // Where they came from and who sent them: never a reason to leave a row out.
    const cameFrom = cleanSourceName(text(row, cCameFrom));
    const referredBy = cleanSourceName(text(row, cReferredBy), SENT_BY_NAME_MAX);
    const own = ownValues(row, ownColumns);

    const key = email ? `e:${email}` : phoneKey(phone) ? `p:${phoneKey(phone)}` : `n:${normalise(name)}`;
    const earlier = byKey.get(key);
    if (earlier) {
      // The person's first row with an answer gives it.
      if (cameFrom && !earlier.came_from && !earlier.came_from_channel) setCameFrom(earlier, cameFrom, opts.channelFor);
      if (referredBy && !earlier.referred_by) earlier.referred_by = referredBy;
      if (birthday && !earlier.date_of_birth) earlier.date_of_birth = birthday;
      // Own columns too: the first row with a value gives it.
      for (const item of own) {
        if (!(earlier.own ?? []).some((o) => o.label === item.label)) earlier.own = [...(earlier.own ?? []), item];
      }
      // The same person on another row: add their student or their other shoot.
      // Anything else is a repeat.
      let added = false;
      if (student && earlier.students && !earlier.students.some((s) => normalise(s.name) === normalise(student!.name))) {
        earlier.students.push(student);
        students++;
        added = true;
      }
      if (shoot && !(earlier.shoots ?? []).some((s) => sameShoot(s, shoot!))) {
        earlier.shoots = [...(earlier.shoots ?? []), shoot];
        shoots++;
        added = true;
      }
      if (added) {
        earlier.rowNumbers.push(rowNumber);
        return;
      }
      problems.push({ rowNumber, code: 'repeat' });
      leftOut++;
      return;
    }

    const client: ImportClient = { name, email: email || null, phone: phone || null, rowNumbers: [rowNumber] };
    if (opts.families && cStudent !== undefined) {
      client.students = student ? [student] : [];
      client.family_name = opts.familyName(name).slice(0, 200);
      if (student) students++;
    }
    if (shoot) {
      client.shoots = [shoot];
      shoots++;
    }
    if (cameFrom) setCameFrom(client, cameFrom, opts.channelFor);
    if (referredBy) client.referred_by = referredBy;
    if (birthday) client.date_of_birth = birthday;
    if (own.length) client.own = own;
    byKey.set(key, client);
    clients.push(client);
  });

  return { clients, students, shoots, problems, leftOut };
}

/** The row's values in the studio's own columns (empty cells left out). */
function ownValues(row: Cell[], columns: readonly ClientColumn[]): OwnValue[] {
  const out: OwnValue[] = [];
  for (const c of columns) {
    const value = cellText(row[c.index]).slice(0, OWN_VALUE_MAX);
    const label = c.header.trim().replace(/\s+/g, ' ').slice(0, OWN_LABEL_MAX);
    if (value && label && !out.some((o) => o.label === label)) out.push({ label, value });
  }
  return out;
}

function setCameFrom(client: ImportClient, name: string, channelFor?: (name: string) => LeadChannel | null) {
  const channel = channelFor?.(name) ?? null;
  if (channel) client.came_from_channel = channel;
  else client.came_from = name;
}

/** The studio's own names a list of clients brings that it does not have yet (case and spaces ignored). */
export function newSourceNames(clients: readonly ImportClient[], existing: readonly string[]): string[] {
  const seen = new Set(existing.map((n) => cleanSourceName(n).toLocaleLowerCase()));
  const out: string[] = [];
  for (const c of clients) {
    if (!c.came_from) continue;
    const k = cleanSourceName(c.came_from).toLocaleLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(cleanSourceName(c.came_from));
  }
  return out;
}

/** Same package name (case and spaces ignored) and the same day, or either undated: the database's rule. */
function sameShoot(a: ImportShoot, b: ImportShoot): boolean {
  if (normalise(a.name) !== normalise(b.name)) return false;
  return a.date === null || b.date === null || a.date === b.date;
}

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
