import { pageOpenGraph } from '@/lib/seo/ogImage';
import Link from 'next/link';
import { SiYoutube, SiGoogleanalytics, SiGoogleads, SiMeta, SiOpenai } from 'react-icons/si';
import { PolicyLayout } from '@/components/policies/PolicyLayout';
import { PolicyAccordion } from '@/components/policies/PolicyAccordion';
import { PolicyIcon } from '@/components/policies/PolicyIcon';
import { POLICY_HUB, POLICY_ENTITY, findPolicy } from '@/config/policies';

const policy = findPolicy('cookie-policy');

export const metadata = {
  title: `${policy.title} (${policy.titleEn})`,
  description: policy.blurb,
  alternates: { canonical: `${process.env.NEXT_PUBLIC_SITE_URL}/cookie-policy` },
  openGraph: pageOpenGraph({ url: `${process.env.NEXT_PUBLIC_SITE_URL}/cookie-policy` }),
};

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  SOURCE: cookie-policy-9expert.docx  (4 sections, 1 table)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * The document's four sections replace the whole previous body, and its
 * cookie-type table replaces the FABRICATED inventory table that stood at §03.
 * That table listed named cookies (_ga, _gid, theme, session) with invented
 * retention periods; none of it was derived from an audit. It is gone.
 *
 * The placeholder accordions that surrounded it — third-party, retention,
 * consent, contact — were also written by us to fill the Figma's shape. The
 * document does not cover them, and leaving invented prose interleaved with
 * real document text is worse than either alone, so they are gone too. What
 * remains is the document, plus a contact block pointing at channels that
 * genuinely exist.
 *
 * The source closes with the same note as the privacy document: a starting
 * point under PDPA, not legal advice, counsel to review before publication.
 * That is an instruction to us and is not rendered.
 *
 * ── WHAT WAS DROPPED, AND WHY ───────────────────────────────────────────────
 *
 * 1. THE EFFECTIVE DATE ([DD/MM/YYYY]). Same reasoning as the privacy page:
 *    the site is not in production, so the policy has never taken effect.
 *    `updated` is null and no stamp renders.
 *
 * 2. THE COOKIE BANNER SENTENCE. §3 of the document reads "ท่านสามารถจัดการ
 *    หรือปฏิเสธคุกกี้ที่ไม่จำเป็นได้ผ่านแบนเนอร์ตั้งค่าคุกกี้บนเว็บไซต์ในครั้งแรก
 *    ที่เข้าใช้งาน หรือผ่านการตั้งค่าเบราว์เซอร์ของท่านในภายหลัง."
 *
 *    THERE IS NO COOKIE BANNER IN THIS REPO. No consent manager, no preference
 *    centre, no toggle. The clause is cut to the browser route, which is the
 *    only one that works today.
 *
 *    RESTORED in CB-C: the banner and the footer's "ตั้งค่าคุกกี้" exist, so the
 *    "วิธีจัดการคุกกี้" section names the site's own control first and the
 *    browser route second. The privacy page's §4 marketing row got the same
 *    edit in the same round.
 *
 * 3. THE PROVIDER AND RETENTION CELLS THAT WERE BRACKETED. See COOKIE_TYPES.
 *
 * ── THE DOCUMENT'S OWN CAVEAT, WHICH IS NOT YET SATISFIED ───────────────────
 * The source is headed "[ร่างฉบับปรับปรุง — ต้องยืนยันรายชื่อ Cookie/Pixel ที่ใช้
 * จริงกับทีม IDev ก่อนเผยแพร่]" — the real cookie and pixel list must be
 * confirmed with the IDev team before publication. That has NOT happened. In
 * particular the Targeting/Advertising category is declared here without any
 * evidence that this site sets such a cookie; if it does not, the row should be
 * removed rather than left as a category we merely might use.
 */

/**
 * §2 — cookie categories.
 *
 * The document's table had four columns: ประเภท | วัตถุประสงค์ |
 * ตัวอย่างผู้ให้บริการ | อายุการเก็บ.
 *
 * THE RETENTION COLUMN IS NOT RENDERED. Three of its four cells were [ระบุ],
 * and the fourth ("ตลอดช่วง Session / [ระบุ]") was half a value. A retention
 * column that is three-quarters blank invites the reader to believe the blanks
 * mean something. The one real fact in it — that strictly-necessary cookies
 * last only for the session — is stated in that row's purpose text instead.
 *
 * THE PROVIDER COLUMN IS RENDERED, but only two of its cells hold a real value:
 * 9Expert's own system, and Google Analytics. The other two were "[ระบุถ้ามี]"
 * and "[ระบุ — เช่น Meta Pixel, TikTok Pixel ถ้ามีการใช้งานจริง]", i.e. the
 * document asking us a question, not answering one. Those render as an explicit
 * "ยังไม่ระบุ" rather than an empty cell: a blank reads as "none", which would
 * be a claim, and this is honestly an open question.
 */
const COOKIE_TYPES = [
  {
    icon: 'shield',
    name: 'จำเป็นต่อการทำงาน',
    nameEn: 'Strictly Necessary',
    /*
     * CB-C: "ฟังก์ชันการใช้งาน" merged in here (owner's ruling). Its contents —
     * next-themes' localStorage['theme'], the dismissed-popup/topbar keys —
     * remember a choice the visitor made themselves, which is what this
     * category is for. The old "โดยจัดเก็บเฉพาะช่วงที่ใช้งาน (Session)" was
     * dropped with it: the consent cookie (180 days) and the theme key outlive
     * a session, so the clause would now be untrue.
     *
     * The second sentence is localStorage['9e_attribution']
     * (src/lib/attribution/attributionStore.js): link parameters and a
     * referrer host, kept first-party for 90 days and sent only inside a form
     * the visitor submits. Listed here, not under การตลาด, for that reason
     * (plan D3) — the wording is pending legal review.
     */
    purpose: 'ทำให้เว็บไซต์ทำงานได้ปกติ เช่น การเข้าสู่ระบบ ตะกร้าสินค้า และจดจำสิ่งที่ท่านเลือกเอง เช่น การตั้งค่าคุกกี้ และโหมดการแสดงผลสว่าง/มืดที่ท่านเลือกไว้ รวมถึงบันทึกช่องทางที่ท่านเข้าสู่เว็บไซต์ (เช่น ลิงก์แคมเปญหรือชื่อเว็บไซต์ต้นทาง) ไว้ในเบราว์เซอร์ของท่านไม่เกิน 90 วัน เพื่อแนบไปกับใบสมัครเฉพาะเมื่อท่านกดส่งเอง โดยไม่เปิดเผยให้บุคคลภายนอก',
    provider: 'ระบบของ 9Expert เอง',
  },
  {
    icon: 'listChecks',
    name: 'วิเคราะห์การใช้งาน',
    nameEn: 'Analytics',
    purpose: 'วิเคราะห์พฤติกรรมผู้เข้าชมเพื่อปรับปรุงเว็บไซต์',
    provider: 'Google Analytics',
  },
  // The "ฟังก์ชันการใช้งาน" (Functional) card was here until CB-C. CB-B had
  // measured its contents — next-themes' localStorage['theme'] and the
  // dismissed-popup/topbar keys, all first-party — and CB-C's ruling moved
  // them under จำเป็นต่อการทำงาน above, because each remembers a choice the
  // visitor made themselves. It is no longer a consent choice in the banner.
  {
    icon: 'cookie',
    name: 'การตลาด/โฆษณา',
    nameEn: 'Targeting-Advertising',
    purpose: 'นำเสนอโฆษณาที่ตรงกับความสนใจของท่าน',
    /*
     * ── META ADDED WHEN THE PIXEL SHIPPED ─────────────────────────────────
     * The document's bracketed cell here was "[ระบุ — เช่น Meta Pixel,
     * TikTok Pixel ถ้ามีการใช้งานจริง]" — it was asking whether we ran one.
     * Half of that question now has an answer: the Meta Pixel is real, gated
     * on this exact category. There is still no TikTok pixel and none is
     * named, for the reason the header gives about listing trackers we do
     * not run.
     *
     * This is the category the pixel is gated on, so the cell and the gate
     * must agree. If the pixel is ever moved to a different category, or
     * ungated, this line is wrong the same day.
     */
    provider: 'Google Ads, Meta (Facebook Pixel), OpenAI (ChatGPT Ads)',
  },
];

/**
 * §3 — third-party services whose code runs on our pages.
 *
 * ── WHAT IS ACTUALLY LOADED, MEASURED FROM THIS CODEBASE ────────────────────
 * Re-verified against src/ in round C-A: the difference between "we link to
 * them" and "their code runs on our page" is exactly what decides whether a
 * cookie gets set.
 *
 *   YouTube            IN USE. youtube.com/iframe_api is injected as a script
 *                      and youtube.com/embed/ iframes are rendered on the
 *                      masterclass and course pages. Note the embeds use
 *                      youtube.com, NOT youtube-nocookie.com, so they do set
 *                      cookies.
 *   Google Analytics   IN USE. Analytics.jsx loads gtag.js and configures
 *                      G-ZBWWCS7B6D; it is rendered site-wide from
 *                      src/app/layout.jsx. Confirmed, not pending — an
 *                      earlier pass here missed this loader entirely.
 *   Google Ads         IN USE. The same Analytics.jsx call also configures
 *                      AW-1060453366 for conversion tracking — a distinct
 *                      product from Analytics, sharing the same gtag.js load.
 *                      Named generically here: this AW- id doesn't match the
 *                      one Ads account formally linked to the GA4 property, so
 *                      its exact ownership is unconfirmed. No account or
 *                      conversion ID is stated on the page for that reason.
 *   Google Tag Manager NOT FOUND. Not rendered at all — a different product
 *                      from the gtag.js loader above; confirmed absent.
 *   Meta / Facebook    IN USE — AND ON DIFFERENT TERMS FROM EVERYTHING ELSE
 *                      IN THIS LIST. This entry read "NO PIXEL" until the
 *                      pixel round; it is now real.
 *                      src/components/analytics/MetaPixel.jsx loads
 *                      connect.facebook.net/en_US/fbevents.js and initialises
 *                      the pixel — but ONLY once the visitor has granted the
 *                      marketing category. Someone who declines, or who has
 *                      not answered yet, causes no request to Meta at all:
 *                      not a denied tag, not a stub, nothing.
 *                      That distinction is written into the entry's purpose
 *                      text below rather than left to this comment. Every
 *                      other service on this page loads for everyone, so a
 *                      reader who assumed this one did too would have the
 *                      wrong idea of what declining actually buys them —
 *                      which is the one thing a cookie policy exists to tell
 *                      them accurately.
 *                      (The Facebook PAGE link in siteConfig is unchanged and
 *                      is still just an outbound link, setting nothing.)
 *   LINE               NO SDK. line.me appears only as outbound href links and
 *                      a social-plugins share URL the visitor clicks. No LINE
 *                      code executes on our pages.
 *
 * LINE and GTM are therefore not rendered. Listing a tracker we do not run is
 * the same class of error as omitting one we do — it is a false statement
 * about what happens on the visitor's device, just in the flattering
 * direction. Meta moved across that line the day the pixel shipped, which is
 * exactly when this list had to move with it.
 *
 * The trademarks are rendered from react-icons/si rather than committed image
 * files: the monochrome set inherits currentColor, so one icon works on both
 * themes, and we avoid holding copies of other companies' marks in public/.
 */
const THIRD_PARTY = [
  {
    Icon: SiYoutube,
    name: 'YouTube',
    purpose: 'ฝังวิดีโอประกอบหลักสูตรและ Masterclass บนหน้าเว็บไซต์',
    confirmed: true,
  },
  {
    Icon: SiGoogleanalytics,
    name: 'Google Analytics',
    purpose: 'วิเคราะห์ภาพรวมการใช้งานเว็บไซต์',
    confirmed: true,
  },
  {
    Icon: SiGoogleads,
    name: 'Google Ads',
    purpose: 'ติดตามผลลัพธ์จากโฆษณาและวัดผล conversion',
    confirmed: true,
  },
  {
    Icon: SiMeta,
    name: 'Meta (Facebook)',
    /*
     * The ONLY entry whose purpose text states when it loads, because it is
     * the only one whose answer is not "always". Saying so here is not
     * decoration: the sentence is the difference between a visitor knowing
     * that declining stops the request and assuming, correctly for every
     * other row on this page, that it merely stops a cookie.
     */
    purpose:
      'วัดผลโฆษณาและ conversion บน Facebook และ Instagram '
      + 'โดยจะเริ่มทำงานเมื่อท่านให้ความยินยอมคุกกี้ประเภทการตลาดแล้วเท่านั้น '
      + 'หากท่านไม่ให้ความยินยอม เว็บไซต์จะไม่เรียกใช้งานสคริปต์ของ Meta เลย',
    confirmed: true,
  },
  {
    Icon: SiOpenai,
    name: 'OpenAI Ads Pixel',
    purpose:
      'ใช้วัดผลโฆษณาของเราบน ChatGPT เช่น การลงทะเบียนที่มาจากโฆษณา โหลดเฉพาะเมื่อท่านยินยอมคุกกี้ด้านการตลาดเท่านั้น ข้อมูลที่เก็บจะถูกประมวลผลโดย OpenAI ตามนโยบายความเป็นส่วนตัวของ OpenAI',
    confirmed: true,
  },
];

const TOC = [
  { id: 'about-cookies', title: 'คุกกี้คืออะไร' },
  { id: 'cookie-types', title: 'ประเภทคุกกี้ที่เราใช้' },
  { id: 'third-party', title: 'คุกกี้จากบุคคลที่สาม' },
  { id: 'manage', title: 'วิธีจัดการคุกกี้' },
  { id: 'changes', title: 'การปรับปรุงนโยบาย' },
  { id: 'contact', title: 'ช่องทางติดต่อ' },
];

function Section({ id, number, title, children }) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="flex items-center gap-3 text-[18px] font-bold text-[var(--text-primary)]">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-9e-action/10 text-[13px] text-9e-action dark:bg-[#48B0FF]/10 dark:text-[#48B0FF]">
          {number}
        </span>
        {title}
      </h2>
      <div className="mt-3 text-[14px] leading-[1.8] text-[var(--text-secondary)]">
        {children}
      </div>
    </section>
  );
}

export default function CookiePolicyPage() {
  return (
    <PolicyLayout
      breadcrumb={[
        { label: 'หน้าหลัก', href: '/' },
        { label: POLICY_HUB.title, href: POLICY_HUB.href },
        { label: policy.title },
      ]}
      illustration={policy.illustration}
      title={policy.title}
      titleEn={policy.titleEn}
      lede={`เอกสารนี้เป็นส่วนเสริมของนโยบายคุ้มครองข้อมูลส่วนบุคคลของ ${POLICY_ENTITY} (9Expert) อธิบายประเภทคุกกี้ที่เว็บไซต์ใช้งาน วัตถุประสงค์ และวิธีที่ท่านจัดการคุกกี้ได้`}
      updated={policy.updated}
      toc={TOC}
      numbered={false}
      currentSlug={policy.slug}
      help={{
        icon: 'settings',
        title: 'จัดการคุกกี้ของท่าน',
        blurb: 'ดูวิธีปรับหรือปฏิเสธคุกกี้ผ่านการตั้งค่าเบราว์เซอร์',
        href: '#manage',
        cta: 'ไปที่วิธีจัดการคุกกี้',
      }}
    >
      <div className="space-y-10">
        <Section id="about-cookies" number="01" title="คุกกี้คืออะไร">
          <p>
            คุกกี้ (Cookies) คือ ไฟล์ข้อมูลขนาดเล็กที่เว็บไซต์บันทึกไว้บนอุปกรณ์ของท่าน
            เพื่อจดจำการตั้งค่า และพฤติกรรมการใช้งาน
            ช่วยให้เว็บไซต์ทำงานได้อย่างมีประสิทธิภาพ
            และมอบประสบการณ์การใช้งานที่เหมาะสมกับท่านมากขึ้น
          </p>
        </Section>

        <Section id="cookie-types" number="02" title="ประเภทคุกกี้ที่เราใช้">
          <ul className="mt-4 grid grid-cols-2 gap-4 max-md:grid-cols-1">
            {COOKIE_TYPES.map((type) => (
              <li
                key={type.nameEn}
                className="rounded-2xl border border-[var(--surface-border)] bg-[var(--surface)] p-5"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-9e-action/10 text-9e-action dark:bg-[#48B0FF]/10 dark:text-[#48B0FF]">
                  <PolicyIcon name={type.icon} className="h-5 w-5" />
                </span>
                <p className="mt-3 text-[15px] font-bold text-[var(--text-primary)]">
                  {type.name}
                </p>
                <p className="text-[13px] font-semibold text-[var(--text-muted)]">
                  ({type.nameEn})
                </p>
                <p className="mt-2 text-[13px] leading-[1.7]">{type.purpose}</p>
                <p className="mt-3 border-t border-[var(--surface-border)] pt-3 text-[12px] text-[var(--text-muted)]">
                  ผู้ให้บริการ:{' '}
                  <span
                    className={
                      type.provider
                        ? 'font-semibold text-[var(--text-secondary)]'
                        : 'italic'
                    }
                  >
                    {type.provider ?? 'ยังไม่ระบุ'}
                  </span>
                </p>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="third-party" number="03" title="คุกกี้จากบุคคลที่สาม">
          <p>
            เว็บไซต์ของเรามีการฝังบริการจากผู้ให้บริการภายนอกบางราย
            ซึ่งอาจตั้งคุกกี้บนอุปกรณ์ของท่านตามนโยบายของผู้ให้บริการนั้นเอง
          </p>
          <ul className="mt-4 space-y-3">
            {THIRD_PARTY.map((svc) => (
              <li
                key={svc.name}
                className="flex items-start gap-4 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface)] p-4"
              >
                {/* Trademarks, coloured with the body text token so the same
                    glyph works on both themes. Decorative — the name is
                    written out beside it. */}
                <svc.Icon
                  aria-hidden="true"
                  className="mt-0.5 h-6 w-6 shrink-0 text-[var(--text-secondary)]"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-bold text-[var(--text-primary)]">
                    {svc.name}
                  </p>
                  <p className="text-[13px] leading-[1.7]">{svc.purpose}</p>
                </div>
                {!svc.confirmed && (
                  <span className="shrink-0 rounded-full border border-[var(--surface-border)] px-3 py-1 text-[12px] font-semibold text-[var(--text-muted)]">
                    รอการยืนยัน
                  </span>
                )}
              </li>
            ))}
          </ul>
          {/*
            ── THE FOOTNOTE NOW REPORTS A COMPLETED REVIEW, NOT A PENDING ONE ──
            ROUND C-A/C-B resolved YouTube, Google Analytics and Google Ads by
            code search. The one row it could not resolve was §02's
            "ฟังก์ชันการใช้งาน", so the footnote narrowed to saying that row's
            provider was "ยังไม่ได้ระบุ และยังไม่ได้ตรวจสอบกับทีมพัฒนาระบบ".

            CB-B resolved it: next-themes writes localStorage['theme'] when the
            dark-mode toggle is used, which is first-party functional storage,
            so the row now names 9Expert. That made the old sentence false in
            the same way the blanket "ยังไม่ได้ตรวจสอบ" before it was false —
            it claimed a review was outstanding after the review had happened.

            THE RULE, TWICE LEARNED: never claim a review that is not
            happening, and never keep claiming one is pending once it is done.
            A date and a method is a statement that can be checked; "อยู่ระหว่าง
            การตรวจสอบ" is one that quietly never expires.
          */}
          <p className="mt-3 text-[13px] font-semibold text-[var(--text-muted)]">
            * ตรวจสอบรายชื่อคุกกี้และสคริปต์ที่ทำงานจริงบนเว็บไซต์นี้แล้วเมื่อ 9 กันยายน 2569
            โดยตรวจจากซอร์สโค้ดของระบบโดยตรง
          </p>
        </Section>

        <PolicyAccordion
          items={[
            {
              id: 'manage',
              icon: 'settings',
              title: 'วิธีจัดการคุกกี้',
              defaultOpen: true,
              /*
                The document offered two routes — a first-visit cookie banner
                and browser settings. Until CB-C only the second existed. The
                banner and the footer's "ตั้งค่าคุกกี้" now do, so both routes
                are stated, the site's own first.
              */
              body: (
                <>
                  <p>
                    ท่านสามารถเลือก เปลี่ยน หรือถอนความยินยอมสำหรับคุกกี้วิเคราะห์และคุกกี้การตลาดได้ทุกเมื่อ
                    ผ่าน &quot;ตั้งค่าคุกกี้&quot; ที่ท้ายทุกหน้าของเว็บไซต์
                    หรือจัดการและปฏิเสธคุกกี้ผ่านการตั้งค่าเบราว์เซอร์ของท่าน
                    ทั้งนี้
                    การปิดใช้งานคุกกี้บางประเภทอาจส่งผลกระทบต่อการใช้งานฟังก์ชันบางส่วนของเว็บไซต์
                  </p>
                  <ul className="mt-4 space-y-2">
                    {[
                      'Google Chrome: การตั้งค่า → ความเป็นส่วนตัวและความปลอดภัย → คุกกี้และข้อมูลเว็บไซต์อื่นๆ',
                      'Microsoft Edge: การตั้งค่า → คุกกี้และสิทธิ์ของไซต์',
                      'Safari: การตั้งค่า → ความเป็นส่วนตัว → จัดการข้อมูลเว็บไซต์',
                      'Mozilla Firefox: การตั้งค่า → ความเป็นส่วนตัวและความปลอดภัย → คุกกี้และข้อมูลเว็บไซต์',
                    ].map((line) => (
                      <li key={line} className="flex gap-2">
                        <PolicyIcon
                          name="chevronRight"
                          className="mt-1 h-3.5 w-3.5 shrink-0 text-9e-action dark:text-[#48B0FF]"
                        />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ),
            },
            {
              id: 'changes',
              icon: 'calendar',
              title: 'การปรับปรุงนโยบาย',
              body: (
                <p>
                  บริษัทอาจปรับปรุงนโยบายฉบับนี้เป็นครั้งคราว
                  และจะแจ้งวันที่มีผลบังคับใช้ล่าสุดไว้ที่ด้านบนของเอกสาร
                </p>
              ),
            },
            {
              id: 'contact',
              icon: 'mail',
              title: 'ช่องทางติดต่อ',
              body: (
                <p>
                  หากมีคำถามเกี่ยวกับการใช้คุกกี้ของเรา
                  โปรดติดต่อเจ้าหน้าที่คุ้มครองข้อมูลส่วนบุคคล (DPO) ที่{' '}
                  <a
                    href="mailto:dpo@9expert.co.th"
                    className="font-semibold text-9e-action hover:underline dark:text-[#48B0FF]"
                  >
                    dpo@9expert.co.th
                  </a>{' '}
                  หรือดูช่องทางทั้งหมดใน{' '}
                  <Link
                    href="/privacy-policy#section-14"
                    className="font-semibold text-9e-action hover:underline dark:text-[#48B0FF]"
                  >
                    นโยบายคุ้มครองข้อมูลส่วนบุคคล ข้อ 14
                  </Link>
                </p>
              ),
            },
          ]}
        />
      </div>
    </PolicyLayout>
  );
}
