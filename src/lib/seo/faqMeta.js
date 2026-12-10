/**
 * /faq's <title> and meta description. PURE (no I/O) so a test can import it;
 * the page itself pulls in the FAQ data layer.
 *
 * Requested copy (web audit round A). An explicit exception to the site's
 * ` | 9Expert Training` suffix: `{ absolute }` so the root template does not
 * apply. The description is exactly 160 characters and goes out as written —
 * NOT through toMetaDescription / truncateForMeta.
 */
export const FAQ_META_TITLE = 'คำถามที่พบบ่อยเกี่ยวกับการอบรมและบริการ | 9Expert';
export const FAQ_META_DESCRIPTION =
  'รวมคำตอบสำหรับข้อสงสัยเกี่ยวกับการอบรมกับ 9Expert ทั้งการลงทะเบียน การชำระเงิน รูปแบบการฝึกอบรม การเดินทาง ภาษีมูลค่าเพิ่ม และบริการต่างๆ พร้อมข้อมูลสำคัญควรรู้';
