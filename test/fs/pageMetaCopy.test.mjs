import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSource } from '../sourceScan.mjs';

import { FAQ_META_TITLE, FAQ_META_DESCRIPTION } from '@/lib/seo/faqMeta';
import {
  TRAINING_COURSE_META_TITLE,
  TRAINING_COURSE_META_DESCRIPTION,
} from '@/lib/seo/courseListJsonLd';

/**
 * Web audit round A — requested copy for /faq and /training-course, emitted
 * VERBATIM: absolute titles (an explicit exception to the ` | 9Expert Training`
 * template) and 160-character descriptions that must not pass through
 * toMetaDescription / truncateForMeta.
 */

const FAQ_DESC =
  'รวมคำตอบสำหรับข้อสงสัยเกี่ยวกับการอบรมกับ 9Expert ทั้งการลงทะเบียน การชำระเงิน รูปแบบการฝึกอบรม การเดินทาง ภาษีมูลค่าเพิ่ม และบริการต่างๆ พร้อมข้อมูลสำคัญควรรู้';
const TC_DESC =
  'รวมคอร์สเรียน 7 ทักษะดิจิทัลสำหรับคนทำงาน เน้นการฝึกปฏิบัติผ่าน Workshop เพื่อพัฒนาความรู้และนำไปประยุกต์ใช้ต่อยอดการทำงานได้จริง ช่วยเพิ่มประสิทธิภาพในการทำงาน';

test('/faq title and description are the requested copy, unchanged', () => {
  assert.equal(FAQ_META_TITLE, 'คำถามที่พบบ่อยเกี่ยวกับการอบรมและบริการ | 9Expert');
  assert.equal(FAQ_META_DESCRIPTION, FAQ_DESC);
  assert.equal([...FAQ_META_DESCRIPTION].length, 160);
  assert.ok(!FAQ_META_DESCRIPTION.includes('…') && !FAQ_META_DESCRIPTION.endsWith('...'));
});

test('/training-course title and description are the requested copy, unchanged', () => {
  assert.equal(TRAINING_COURSE_META_TITLE, 'รวมคอร์สเรียนทักษะดิจิทัลสำหรับคนทำงาน | 9Expert');
  assert.equal(TRAINING_COURSE_META_DESCRIPTION, TC_DESC);
  assert.equal([...TRAINING_COURSE_META_DESCRIPTION].length, 160);
  assert.ok(!TRAINING_COURSE_META_DESCRIPTION.includes('…') && !TRAINING_COURSE_META_DESCRIPTION.endsWith('...'));
});

for (const [page, T, D] of [
  ['faq', 'FAQ_META_TITLE', 'FAQ_META_DESCRIPTION'],
  ['training-course', 'TRAINING_COURSE_META_TITLE', 'TRAINING_COURSE_META_DESCRIPTION'],
]) {
  test(`/${page} emits them as { absolute } + a raw description, og included`, () => {
    const { code } = readSource(`src/app/(public)/${page}/page.jsx`);
    assert.ok(code.includes(`title: { absolute: ${T} }`), 'title is not absolute');
    assert.ok(code.includes(`description: ${D},`), 'description is not the constant, raw');
    assert.ok(code.includes('openGraph: pageOpenGraph(') && code.includes(`title: ${T},`), 'og title missing');
    assert.ok(!/toMetaDescription|truncateForMeta/.test(code), 'routed through the meta truncation helpers');
  });
}
