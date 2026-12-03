import { formatInvoiceBranchLabel } from '@/lib/registration/branchLabel';
import { orNotSpecified } from '@/lib/orNotSpecified';
import { scheduleTypeLabel } from '@/lib/email/models/labels';
import { esc } from '@/lib/email/escapeHtml';
/**
 * Email to the user confirming their registration was received.
 * Returns { html, text } — the caller decides which to send.
 */
export function userConfirmationEmail({
  referenceNumber,
  firstName,
  courseName,
  classDate,
  attendanceMode,
  scheduleType,
  requestInvoice = false,
  invoice = null,
  invoiceCountry = 'TH',
  invoiceAddress = '',
  attendeesListProvided = false,
  attendees = [],
  coordinatorIsAttending = false,
  attendeesCount = 1,
}) {
  /**
   * ประเภทการอบรม — THE SAME FUNCTION AND THE SAME SENTENCE AS THE POSTMARK
   * MODEL. This fallback used to resolve its own `modeLabel` inline
   * (`=== 'teams'` → the bare Teams/Classroom word) and show it on hybrid
   * rounds only. decideSendPlan sends THIS html whenever the alias is unset OR
   * the template send fails — silently, by design — so a fallback that spells
   * the mode differently from the model means a mistyped alias ships the old
   * wording with nothing to notice it. The inline copy is deleted; the row
   * is always present, as it is on the template path.
   */
  const trainingTypeLabel = scheduleTypeLabel(scheduleType, attendanceMode);

  // ── Invoice display helpers ──────────────────────────────────────
  const showInvoice = requestInvoice && invoice;

  // ── Attendees display helpers ────────────────────────────────────
  const showAttendees = attendeesListProvided && attendees.length > 0;

  const attendeesHtml = showAttendees ? `
              <!-- Attendees block -->
              <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 24px;">
                <tr>
                  <td>
                    <p style="margin: 0 0 12px; font-size: 14px; font-weight: 700; color: #0d1b2a;">
                      รายชื่อผู้เข้าอบรม (${attendeesCount} ท่าน)
                    </p>
                    <table width="100%" cellpadding="6" cellspacing="0" style="border-collapse: collapse; font-size: 13px;">
                      <thead>
                        <tr style="background: #f1f5f9;">
                          <th style="text-align: left; padding: 8px; border: 1px solid #e2e8f0; width: 40px;">#</th>
                          <th style="text-align: left; padding: 8px; border: 1px solid #e2e8f0;">ชื่อ-นามสกุล</th>
                          <th style="text-align: left; padding: 8px; border: 1px solid #e2e8f0;">อีเมล</th>
                          <th style="text-align: left; padding: 8px; border: 1px solid #e2e8f0;">เบอร์โทร</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${attendees.map((a, i) => `
                        <tr style="background: ${i % 2 === 0 ? '#ffffff' : '#f8fafd'};">
                          <td style="padding: 8px; border: 1px solid #e2e8f0; color: #6b7280;">${i + 1}</td>
                          <td style="padding: 8px; border: 1px solid #e2e8f0; font-weight: ${i === 0 && coordinatorIsAttending ? '600' : '400'};">
                            ${esc(a.firstName)} ${esc(a.lastName)}${i === 0 && coordinatorIsAttending ? ' <span style="color:#6b7280;font-size:11px;">(ผู้ประสานงาน)</span>' : ''}
                          </td>
                          <td style="padding: 8px; border: 1px solid #e2e8f0;">${esc(orNotSpecified(a.email))}</td>
                          <td style="padding: 8px; border: 1px solid #e2e8f0;">${esc(orNotSpecified(a.phone))}</td>
                        </tr>`).join('')}
                      </tbody>
                    </table>
                  </td>
                </tr>
              </table>` : attendeesListProvided === false ? `
              <p style="margin: 0 0 24px; font-size: 13px; color: #6b7280; font-style: italic;">
                * รายชื่อผู้เข้าอบรมจะแจ้งภายหลัง ทีมขายจะติดต่อเพื่อเก็บข้อมูล
              </p>` : '';

  // Derived, never stored: `invoice.branch` is a legacy read-only path that a
  // registration written by the current form leaves empty. Same formatter as the
  // Postmark model, so the two spellings of this row cannot drift.
  const invoiceBranchLabel = formatInvoiceBranchLabel(invoice);

  const invoiceNameLine =
    invoice?.type === 'corporate'
      ? invoice.companyName || ''
      : `${invoice?.firstName ?? ''} ${invoice?.lastName ?? ''}`.trim();

  const invoiceTypeThai =
    invoice?.type === 'corporate' ? 'นิติบุคคล / บริษัท' : 'บุคคลทั่วไป';

  const invoiceCountryLabel = invoiceCountry === 'TH' ? 'ไทย' : 'ต่างประเทศ';

  // ── HTML ─────────────────────────────────────────────────────────
  const html = `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="utf-8">
  <title>ยืนยันการสมัครอบรม - 9Expert Training</title>
</head>
<body style="margin: 0; padding: 0; font-family: 'Sarabun', 'Arial', sans-serif; background: #f5f7fa; color: #0d1b2a;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background: #f5f7fa; padding: 40px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background: #ffffff; border-radius: 12px; overflow: hidden;">
          <tr>
            <td style="background: linear-gradient(135deg, #005CFF, #2486FF); padding: 32px 40px; color: #ffffff;">
              <h1 style="margin: 0; font-size: 24px; font-weight: 700;">9Expert Training</h1>
              <p style="margin: 8px 0 0; font-size: 14px; opacity: 0.9;">Universe of Learning Technology</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 40px;">
              <h2 style="margin: 0 0 16px; font-size: 20px;">เรียนคุณ ${esc(firstName)}</h2>
              <p style="margin: 0 0 20px; font-size: 16px; line-height: 1.7;">
                ขอบคุณสำหรับการสมัครเข้าร่วมการอบรมกับ 9Expert Training เราได้รับข้อมูลของคุณเรียบร้อยแล้ว
              </p>

              <!-- Course summary block -->
              <table width="100%" cellpadding="0" cellspacing="0" style="background: #f8fafd; border-left: 4px solid #2486FF; padding: 20px; border-radius: 4px; margin-bottom: 24px;">
                <tr>
                  <td>
                    <p style="margin: 0 0 4px; font-size: 13px; color: #6b7280; text-transform: uppercase; letter-spacing: 0.5px;">เลขอ้างอิง</p>
                    <p style="margin: 0 0 16px; font-size: 18px; font-weight: 700; color: #005CFF;">${referenceNumber}</p>
                    <p style="margin: 0 0 4px; font-size: 13px; color: #6b7280;">หลักสูตร</p>
                    <p style="margin: 0 0 16px; font-size: 16px; font-weight: 600;">${courseName}</p>
                    <p style="margin: 0 0 4px; font-size: 13px; color: #6b7280;">วันที่อบรม</p>
                    <p style="margin: 0 0 8px; font-size: 16px; font-weight: 600;">${classDate || 'ตามรอบที่เลือก'}</p>
                    <p style="margin: 0 0 4px; font-size: 13px; color: #6b7280;">ประเภทการอบรม</p>
                    <p style="margin: 0; font-size: 14px; font-weight: 600;">${trainingTypeLabel}</p>
                  </td>
                </tr>
              </table>

              ${showInvoice ? `
              <!-- Invoice summary block -->
              <table width="100%" cellpadding="0" cellspacing="0" style="background: #f8fafd; border-left: 4px solid #D4F73F; padding: 20px; border-radius: 4px; margin-bottom: 24px;">
                <tr>
                  <td>
                    <p style="margin: 0 0 12px; font-size: 14px; font-weight: 700; color: #0d1b2a;">ข้อมูลสำหรับออกใบเสนอราคา</p>
                    <p style="margin: 0 0 4px; font-size: 13px; color: #6b7280;">ประเภท</p>
                    <p style="margin: 0 0 10px; font-size: 14px;">${invoiceTypeThai} · ${invoiceCountryLabel}</p>
                    <p style="margin: 0 0 4px; font-size: 13px; color: #6b7280;">${invoice?.type === 'corporate' ? 'ชื่อบริษัท' : 'ชื่อ-นามสกุล'}</p>
                    <p style="margin: 0 0 10px; font-size: 14px;">${esc(invoiceNameLine)}</p>
                    ${invoiceBranchLabel ? `<p style="margin: 0 0 4px; font-size: 13px; color: #6b7280;">สาขา</p><p style="margin: 0 0 10px; font-size: 14px;">${esc(invoiceBranchLabel)}</p>` : ''}
                    ${invoice?.taxId ? `<p style="margin: 0 0 4px; font-size: 13px; color: #6b7280;">เลขประจำตัวผู้เสียภาษี</p><p style="margin: 0 0 10px; font-size: 14px;">${esc(invoice.taxId)}</p>` : ''}
                    ${invoiceAddress ? `<p style="margin: 0 0 4px; font-size: 13px; color: #6b7280;">ที่อยู่</p><p style="margin: 0; font-size: 14px; line-height: 1.6;">${esc(invoiceAddress)}</p>` : ''}
                  </td>
                </tr>
              </table>
              <p style="margin: 0 0 24px; font-size: 13px; color: #6b7280;">
                ทีมขายจะจัดส่งใบเสนอราคาให้ทางอีเมลหลังจากได้รับการยืนยัน
              </p>` : ''}

              ${attendeesHtml}

              <h3 style="margin: 0 0 12px; font-size: 16px;">ขั้นตอนถัดไป</h3>
              <ol style="margin: 0 0 24px; padding-left: 20px; line-height: 1.8;">
                <li>ทีมขายจะติดต่อกลับภายใน 1-2 วันทำการเพื่อยืนยันและแจ้งรายละเอียดการชำระเงิน</li>
                <li>เมื่อได้รับการยืนยันและชำระเงินแล้ว จะได้รับอีเมลพร้อมข้อมูลห้องเรียนและเอกสารประกอบ</li>
                <li>หากมีข้อสงสัย ติดต่อได้ที่ 02-219-4304 หรือ LINE: @9expert</li>
              </ol>

              <p style="margin: 32px 0 0; font-size: 14px; color: #6b7280;">
                9EXPERT COMPANY LIMITED<br>
                318 อาคารเอเวอร์กรีน เพลส ชั้น 2 ห้อง 2B<br>
                ซอยวรฤทธิ์ ถนนพญาไท เขตราชเทวี กรุงเทพฯ 10400
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  // ── Plain text ────────────────────────────────────────────────────
  const text = `เรียนคุณ ${firstName}

ขอบคุณสำหรับการสมัครเข้าร่วมการอบรมกับ 9Expert Training

เลขอ้างอิง: ${referenceNumber}
หลักสูตร: ${courseName}
วันที่อบรม: ${classDate || 'ตามรอบที่เลือก'}
ประเภทการอบรม: ${trainingTypeLabel}
${showInvoice ? `
ข้อมูลออกใบเสนอราคา:
  ประเภท: ${invoiceTypeThai} · ${invoiceCountryLabel}
  ${invoice?.type === 'corporate' ? 'ชื่อบริษัท' : 'ชื่อ-นามสกุล'}: ${invoiceNameLine}${invoiceBranchLabel ? `\n  สาขา: ${invoiceBranchLabel}` : ''}${invoice?.taxId ? `\n  เลขผู้เสียภาษี: ${invoice.taxId}` : ''}${invoiceAddress ? `\n  ที่อยู่: ${invoiceAddress}` : ''}
` : ''}${showAttendees ? `
รายชื่อผู้เข้าอบรม (${attendeesCount} ท่าน):
${attendees.map((a, i) => `  ${i + 1}. ${a.firstName} ${a.lastName} | ${orNotSpecified(a.email)} | ${orNotSpecified(a.phone)}${i === 0 && coordinatorIsAttending ? ' (ผู้ประสานงาน)' : ''}`).join('\n')}
` : !attendeesListProvided ? '\n* รายชื่อผู้เข้าอบรมจะแจ้งภายหลัง\n' : ''}
ทีมขายจะติดต่อกลับภายใน 1-2 วันทำการเพื่อยืนยันการสมัครและแจ้งรายละเอียดการชำระเงิน

หากมีข้อสงสัย:
โทร: 02-219-4304
LINE: @9expert

9EXPERT COMPANY LIMITED`;

  return { html, text };
}