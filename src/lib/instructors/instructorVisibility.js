/**
 * Where an instructor is shown — three states over two stored booleans.
 *
 *   state          is_active   masterclass_only
 *   'all'          true        false     shown everywhere (the old "Active")
 *   'masterclass'  false       true      guest instructor: pickable in the
 *                                        Masterclass course form only
 *   'hidden'       false       false     not published (the old "Inactive")
 *
 * ── WHY A MASTERCLASS-ONLY INSTRUCTOR IS is_active: false ─────────────────
 * Every other reader (/about-us, the page builder, the writer picker) selects
 * `is_active: true` — and so does the production code already deployed, which
 * reads the same database. Storing this state as is_active: false hides the
 * instructor from all of them with no change to any of them. Only the
 * Masterclass picker asks for masterclassPickerFilter().
 *
 * `masterclass_only` is Genesis-local, like `specialties`: never sent to MSDB,
 * never written by the instructor sync or webhook.
 *
 * Pure: no database, no React. Both directions live here so the modal, the
 * save action and the list cannot disagree.
 */

export const VISIBILITY = Object.freeze({
  ALL: 'all',
  MASTERCLASS: 'masterclass',
  HIDDEN: 'hidden',
});

/** The form field the instructor modal submits. */
export const VISIBILITY_FIELD = 'visibility';

/** Options in display order — the modal's radio group. */
export const VISIBILITY_OPTIONS = Object.freeze([
  { value: VISIBILITY.ALL, label: 'แสดงทุกหน้า (Active)' },
  {
    value: VISIBILITY.MASTERCLASS,
    label: 'เฉพาะ Masterclass',
    hint: 'สำหรับอาจารย์รับเชิญ เลือกได้ในหลักสูตร Masterclass เท่านั้น ไม่แสดงในหน้าเกี่ยวกับเรา',
  },
  { value: VISIBILITY.HIDDEN, label: 'ไม่เผยแพร่ (Inactive)' },
]);

export const MASTERCLASS_ONLY_LABEL = 'เฉพาะ Masterclass';

/**
 * Stored row → state.
 *
 * `is_active` wins: a row with both flags true is shown everywhere, because
 * every reader that filters on is_active already shows it. A row without the
 * new field behaves as today — `is_active !== false` is the rule the admin
 * list and modal have always used (the schema defaults it to true).
 */
export function visibilityOf(row) {
  if (row?.is_active !== false) return VISIBILITY.ALL;
  if (row?.masterclass_only === true) return VISIBILITY.MASTERCLASS;
  return VISIBILITY.HIDDEN;
}

/** Is this a submitted value we accept? Returns the value, or null. */
export function parseVisibility(value) {
  const v = typeof value === 'string' ? value.trim() : '';
  return Object.values(VISIBILITY).includes(v) ? v : null;
}

/** State → the two stored fields, or null for an unknown state. */
export function visibilityFields(state) {
  switch (parseVisibility(state)) {
    case VISIBILITY.ALL:         return { is_active: true,  masterclass_only: false };
    case VISIBILITY.MASTERCLASS: return { is_active: false, masterclass_only: true };
    case VISIBILITY.HIDDEN:      return { is_active: false, masterclass_only: false };
    default:                     return null;
  }
}

/**
 * The Masterclass course form's picker: shown-everywhere AND
 * Masterclass-only instructors. Never the unpublished ones.
 *
 * A function, not a shared constant: Mongoose casts a filter in place, so each
 * query gets its own object.
 */
export function masterclassPickerFilter() {
  return { $or: [{ is_active: true }, { masterclass_only: true }] };
}
