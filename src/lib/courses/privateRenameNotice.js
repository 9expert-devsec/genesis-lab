/**
 * The one explanation shown wherever the MSDB rename meets a PRIVATE course's
 * code — the rename screen's notice, its preview, and renameCourseCode's
 * refusal. No imports at all, so the read-only preview can use it without its
 * import closure reaching anything that writes (test/fs/renamePreviewReadOnly).
 */

/** The private edit page for a `private_courses` `_id`. */
export function privateEditPath(id) {
  return `/admin/courses/private/${encodeURIComponent(String(id ?? ''))}/edit`;
}

export function privateRenameExplanation(code) {
  return (
    `"${code}" เป็น Private Course ซึ่งไม่มีอยู่ใน MSDB — `
    + 'เปลี่ยนรหัสได้จากหน้าแก้ไขหลักสูตรนั้น (ปุ่ม "เปลี่ยนรหัส" ข้างช่องรหัสหลักสูตร) '
    + 'ไม่ใช่จากหน้านี้ และไม่ต้องรันคำสั่ง backfill ใด ๆ'
  );
}
