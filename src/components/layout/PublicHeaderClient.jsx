'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Image from 'next/image';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  GraduationCap,
  ImageIcon,
  Layers,
  Menu,
  Monitor,
  Puzzle,
  Search,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { Logo } from '@/components/brand/Logo';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { mainNav, skills, careerPaths, siteConfig } from '@/config/site';
import { cn, programHref, skillHref } from '@/lib/utils';
import { courseLinkHref } from '@/lib/courses/courseLinkHref';
import {
  HERO_OVERLAY_SENTINEL_ID,
  OVERLAY_SUBPIXEL_TOLERANCE_PX,
  isHeaderTransparent,
} from '@/lib/heroOverlay';
import { sortSkillsByAdminOrder } from '@/lib/navmenu/skillOrder';
import { composeCoursePreview } from '@/lib/navmenu/coursePreview';
import { col4Default, createLatestGate } from '@/lib/navmenu/defaultCover';
import { DesktopSkillRows, MobileSkillRows } from '@/components/layout/SkillMenuRows';
import {
  getCoursesByProgram,
  getCoursesBySkill,
  getCoursePreview,
} from '@/lib/actions/nav-course-preview';

/**
 * Normalize career paths to `{ label, href }` rows for the mega menu's
 * Career Path section. Prefers the live DB list; falls back to the
 * static config so the section is never empty.
 */
function careerPathRows(dynamicCareerPaths) {
  if (Array.isArray(dynamicCareerPaths) && dynamicCareerPaths.length > 0) {
    return dynamicCareerPaths
      .filter((cp) => cp.api_slug)
      .map((cp) => ({
        label: cp.title || cp.api_slug,
        href: `/${cp.api_slug}`,
        hero_image_url: cp.hero_image_url ?? '',
      }));
  }
  return careerPaths
    .filter((c) => c.slug)
    .map((c) => ({ label: c.label, href: `/${c.slug}-career-path`, hero_image_url: '' }));
}

/**
 * Public site header — interactive shell.
 * - Desktop: three-zone flex (logo · nav · actions) with hover dropdowns
 *   driven by Tailwind's `group` variant (no JS state per item)
 * - Mobile (< lg): hamburger drawer; dropdowns become accordions
 *
 * The top-level nav is หลักสูตร · ตารางฝึกอบรม · โปรโมชัน · บทความ ·
 * ผลงานของเรา · ติดต่อเรา. Career Path, TNHS, and หลักสูตรออนไลน์ are NOT
 * top-level items — they live only inside the หลักสูตร mega panel, fed by
 * the `tnhsCourses` / `navOnlineCourses` / `dynamicCareerPaths` props
 * fetched by the parent Server Component (PublicHeader). Each may be an
 * empty array on upstream failure — every consumer degrades gracefully.
 *
 * `overlay` (default FALSE) is the per-page opt-in for the transparent
 * treatment used over the Home hero. Off, this component renders exactly what
 * it always has. See the overlayActive effect below.
 */
export function PublicHeaderClient({
  programs = [],
  dynamicCareerPaths = [],
  tnhsCourses = [],
  navOnlineCourses = [],
  navMenuData = { programs: {}, skills: {}, programSlugs: {}, skillSlugs: {}, skillOrder: {} },
  navMasterclasses = [],
  overlay = false,
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  // D25 — where focus returns when the drawer closes.
  const menuButtonRef = useRef(null);

  // Is the header currently sitting ON the hero artwork?
  //
  // Seeded from the prop so the SSR markup and the first client render agree —
  // an overlay page is at the top of its hero before anything scrolls. The
  // observer below corrects it on mount (it fires once immediately), which
  // covers a restored scroll position.
  const [overlayActive, setOverlayActive] = useState(overlay);

  // ── IS ANYTHING HANGING OFF THE BAR? ───────────────────────────────────────
  // Every panel that drops out of the header keeps its OWN `isOpen` — the mega
  // menu and each dropdown open on hover and close themselves on a route
  // change, and that behaviour belongs to them. What does NOT belong to them is
  // knowing what the bar looks like. So each one REPORTS through the single
  // hook below and the answer is derived here, once.
  //
  // A Set rather than a boolean per panel: the nav is built from a config array,
  // so the number of dropdowns is not fixed. OR-ing a fixed list of flags at
  // each use site is how the fourth panel gets forgotten.
  const [openPanels, setOpenPanels] = useState(() => new Set());
  const setPanelOpen = useCallback((key, open) => {
    setOpenPanels((prev) => {
      if (open === prev.has(key)) return prev; // no-op → no re-render
      const next = new Set(prev);
      if (open) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  // THE one value, and the rule behind it lives in lib/heroOverlay so it can be
  // stated and tested once. Everything that follows the overlay — the bar's own
  // background AND the forced-light nav text — reads THIS, never `overlayActive`
  // directly: if the bar goes opaque and the links stay white, the nav is
  // white-on-white.
  const overlayTransparent = isHeaderTransparent({
    overlayActive,
    openPanelCount: openPanels.size,
  });

  // THE SKILL LIST IS SORTED ONCE, HERE, and handed to both menus as a prop.
  //
  // Not inside DesktopMega and MobileMegaAccordion separately: two call sites
  // applying "the same" sort is how the desktop and mobile menus end up in
  // different orders, and nobody tests both on the same commit. Label, icon
  // and slug still come from the config entry — only ORDER and VISIBILITY come
  // from the database. See lib/navmenu/skillOrder.js.
  const orderedSkills = useMemo(
    () => sortSkillsByAdminOrder(skills, navMenuData?.skillOrder ?? {}),
    [navMenuData?.skillOrder]
  );
  // Gate the portal until after first client render — `document.body`
  // doesn't exist on the server, and the SSR markup must match.
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Transparent ONLY while the page is at rest on the hero — read from a
  // sentinel element at the hero's TOP edge, never from a scroll offset.
  //
  // NOT `scrollY > n`: TopNotificationBar renders or renders null depending on
  // what an admin has scheduled, so the header's own distance from the top of
  // the document is not a constant and no threshold is right in both cases.
  //
  // WHY THE RULE IS "the sentinel is at or below the viewport top". The hero
  // pulls itself up by exactly this header's height, so the hero's top edge and
  // the header's top edge are THE SAME document position. While that point is
  // still at or below the top of the viewport, the header is sitting on hero
  // artwork and nothing else. One pixel further and the hero is passing
  // underneath it — which is the state that put the hero's CTAs on top of the
  // nav links when this was anchored to the hero's BOTTOM instead.
  //
  // The header's own height does not enter the comparison any more, and that is
  // why PUBLIC_HEADER_HEIGHT_PX is no longer imported here: it would have to be
  // added to both sides. It remains the source of the hero's pull-up.
  useEffect(() => {
    if (!overlay) return undefined;
    const sentinel = document.getElementById(HERO_OVERLAY_SENTINEL_ID);
    if (!sentinel) {
      // Opted in, but no hero on the page. Fail back to the opaque header
      // rather than leaving a permanently transparent one over ordinary
      // content, which would be unreadable.
      setOverlayActive(false);
      return undefined;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        // Read the geometry, not `isIntersecting`: that is false both before
        // the marker scrolls in and after it scrolls out, and only one of those
        // is the transparent state. The observer's job is just to deliver a
        // callback at the crossing (and once immediately on observe, which is
        // what makes a restored scroll position correct on load).
        //
        // The comparison is against -TOLERANCE, never 0: at a fractional device
        // pixel ratio the hero's 81px pull-up rounds to whole device pixels and
        // leaves this a sub-pixel NEGATIVE number at scroll 0. See the measured
        // table on OVERLAY_SUBPIXEL_TOLERANCE_PX in lib/heroOverlay.
        setOverlayActive(
          entry.boundingClientRect.top >= -OVERLAY_SUBPIXEL_TOLERANCE_PX
        );
      },
      { threshold: 0 }
    );
    io.observe(sentinel);
    return () => io.disconnect();
  }, [overlay]);

  // Lock the page underneath while the drawer is open so iOS rubber-band
  // and laptop trackpad scroll don't leak through the backdrop.
  useEffect(() => {
    if (!drawerOpen) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [drawerOpen]);

  return (
    <>
    {/* The opaque branch is byte-for-byte the class string this header has
        always carried — the split is placed so cn() re-joins it unchanged, and
        a render test pins the exact string. The transparent branch also drops
        `backdrop-blur-md` (the point is to see the artwork sharply) and makes
        the border transparent, or a hairline draws across it. */}
    <header
      className={cn(
        'sticky top-0 left-0 right-0 z-60 border-b',
        overlayTransparent
          ? 'border-transparent bg-transparent transition-colors'
          : 'border-[var(--surface-border)] bg-white backdrop-blur-md transition-colors dark:bg-9e-navy'
      )}
    >
      <div className="mx-auto flex h-20 max-w-[1200px] items-center gap-4 max-md:px-4">
        {/* ── Logo ─────────────────────────────────────────────── */}
        <div className="flex-none">
          <Logo priority />
        </div>

        {/* ── Desktop nav (center) ─────────────────────────────── */}
        <nav
          className="font-thai hidden flex-1 items-center justify-center gap-1 lg:flex"
          aria-label="Primary"
        >
          {mainNav.map((item) => {
            if (item.type === 'mega') {
              return (
                <DesktopMega
                  key={item.label}
                  item={item}
                  programs={programs}
                  orderedSkills={orderedSkills}
                  dynamicCareerPaths={dynamicCareerPaths}
                  tnhsCourses={tnhsCourses}
                  navOnlineCourses={navOnlineCourses}
                  navMenuData={navMenuData}
                  navMasterclasses={navMasterclasses}
                  overlay={overlayTransparent}
                  onPanelOpenChange={setPanelOpen}
                />
              );
            }
            if (item.children) {
              return (
                <DesktopDropdown
                  key={item.label}
                  item={item}
                  overlay={overlayTransparent}
                  onPanelOpenChange={setPanelOpen}
                />
              );
            }
            return <DesktopLink key={item.label} item={item} overlay={overlayTransparent} />;
          })}
        </nav>

        {/* ── Right-side actions ───────────────────────────────── */}
        <div className="ml-auto flex flex-none items-center gap-2 lg:ml-0">
          <Link
            href="/search"
            aria-label="ค้นหา"
            className={cn(
              'inline-flex h-10 w-10 items-center justify-center rounded-full',
              overlayTransparent
                ? 'text-white transition-colors duration-9e-micro ease-9e hover:bg-white/10 hover:text-white'
                : 'text-[var(--text-secondary)] transition-colors duration-9e-micro ease-9e hover:bg-[var(--surface-muted)] hover:text-9e-brand'
            )}
          >
            <Search className="h-5 w-5" strokeWidth={1.75} />
          </Link>

          <ThemeToggle />

          {/* Hamburger — mobile only */}
          <button
            ref={menuButtonRef}
            type="button"
            aria-label={drawerOpen ? 'ปิดเมนู' : 'เปิดเมนู'}
            aria-expanded={drawerOpen}
            aria-controls="mobile-drawer"
            onClick={() => setDrawerOpen((v) => !v)}
            className={cn(
              'inline-flex h-10 w-10 items-center justify-center rounded-full',
              overlayTransparent
                ? 'text-white transition-colors duration-9e-micro ease-9e hover:bg-white/10 lg:hidden'
                : 'text-[var(--text-primary)] transition-colors duration-9e-micro ease-9e hover:bg-[var(--surface-muted)] lg:hidden'
            )}
          >
            {drawerOpen ? (
              <X className="h-5 w-5" strokeWidth={1.75} />
            ) : (
              <Menu className="h-5 w-5" strokeWidth={1.75} />
            )}
          </button>
        </div>
      </div>

    </header>

    {/* ── Mobile drawer ──────────────────────────────────────────
        Rendered through a portal into <body> so the fixed-positioned
        backdrop and panel escape any stacking context created by the
        sticky header (z:60) or by transformed/will-changed page
        sections (carousels, etc.). The drawer's own z-[9999] then
        only competes with body-level siblings, not with nested
        contexts that would otherwise cap us at z:60. */}
    {mounted &&
      createPortal(
        <MobileDrawer
          open={drawerOpen}
          programs={programs}
          orderedSkills={orderedSkills}
          dynamicCareerPaths={dynamicCareerPaths}
          tnhsCourses={tnhsCourses}
          navOnlineCourses={navOnlineCourses}
          navMenuData={navMenuData}
          navMasterclasses={navMasterclasses}
          returnFocusRef={menuButtonRef}
          onClose={() => setDrawerOpen(false)}
        />,
        document.body
      )}
    </>
  );
}

// ── Desktop sub-components ──────────────────────────────────────

/**
 * THE ONE WAY a panel tells the header it is open.
 *
 * Every element that drops out of the bar calls this and nothing else: no
 * component reaches into the header's state, and the header never enumerates
 * panels. A new panel is one line — `useReportPanelOpen('its-key', isOpen,
 * onPanelOpenChange)` — and the bar's background follows it for free.
 *
 * The cleanup is not decoration: a panel that unmounts while open (a route
 * change that changes the nav) would otherwise leave its key in the set and the
 * header permanently opaque.
 */
function useReportPanelOpen(key, isOpen, report) {
  useEffect(() => {
    report(key, isOpen);
    return () => report(key, false);
  }, [key, isOpen, report]);
}

/**
 * Dismiss a HOVER-OPENED panel on a scroll or on Escape.
 *
 * ── THE MEASURED DEFECT ─────────────────────────────────────────────────────
 * `onMouseLeave` is the only thing that closed these panels, and a SCROLL DOES
 * NOT DISPATCH ONE. Chrome fires no mouseleave when the page moves out from
 * under a stationary cursor, so hovering a nav trigger and then scrolling with
 * the wheel leaves `isOpen` true indefinitely — measured: the panel was still
 * `opacity-100 pointer-events-auto` after scrolling to 600 and back to 0.
 *
 * The visible symptom was in the header's colour, not the panel: an open panel
 * holds the bar in its opaque treatment (see isHeaderTransparent), so the
 * header never returned to transparent on the way back up to the hero. The
 * IntersectionObserver was innocent throughout — it fired on the way up with
 * `top: 0` and derived `true` on every path, including the failing one.
 *
 * Escape is included because it was missing for the same reason nothing else
 * closed these: `onMouseLeave` was the whole story. Route change and clicking a
 * link inside are handled by each panel already.
 *
 * The listener only exists while a panel is open, `scroll` is passive, and
 * neither handler reads layout — so this adds nothing to the scroll path of a
 * page with no menu open, which is every page most of the time. `scroll` does
 * not bubble from an element, so scrolling INSIDE the panel's own columns does
 * not close it.
 */
function useDismissOnScrollOrEscape(isOpen, setOpen) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const dismiss = () => setOpen(false);
    const onKey = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('scroll', dismiss, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', dismiss);
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen, setOpen]);
}

// `overlay` on the three nav triggers below is the header's transparent mode.
// It forces the DARK-ARTWORK treatment — light text — in BOTH themes, because
// what sits behind them then is the hero image, not the page background. The
// class strings are split so that with overlay=false cn() re-joins exactly the
// string each element carried before the prop existed.
function DesktopLink({ item, overlay = false }) {
  return (
    <Link
      href={item.href}
      target={item.external ? '_blank' : undefined}
      rel={item.external ? 'noopener noreferrer' : undefined}
      className={cn(
        'rounded-9e-sm px-2.5 py-2 text-[15px] font-medium',
        overlay
          ? 'text-white transition-colors duration-9e-micro ease-9e hover:text-9e-air'
          : 'text-[var(--text-secondary)] transition-colors duration-9e-micro ease-9e hover:text-9e-action dark:hover:text-9e-air'
      )}
    >
      {item.label}
    </Link>
  );
}

function DesktopDropdown({ item, overlay = false, onPanelOpenChange = () => {} }) {
  const [isOpen, setIsOpen] = useState(false);
  const pathname = usePathname();

  // Tell the header a surface is hanging off it, so the bar drops its
  // transparent treatment while this panel is down.
  useReportPanelOpen(`dropdown:${item.label}`, isOpen, onPanelOpenChange);
  useDismissOnScrollOrEscape(isOpen, setIsOpen);

  // Close immediately on route change — same JS-state fix as DesktopMega.
  // A pure CSS `group-hover:` rule would keep the panel open after a
  // client-side navigation since the cursor often stays over the header.
  useEffect(() => {
    setIsOpen(false);
  }, [pathname]);

  // A parent WITHOUT an href (สิทธิประโยชน์) has nowhere to go, so its trigger
  // is a button that only opens the panel. With an href (ติดต่อเรา) the trigger
  // stays the link it always was, and none of the handlers below attach to it.
  const isButton = !item.href;
  const triggerRef = useRef(null);
  // Stable across renders and roots (useId is not: two roots number it
  // differently, which breaks the header's byte-parity drive).
  const panelId = `nav-panel-${mainNav.indexOf(item)}`;

  const triggerClass = cn(
    'inline-flex items-center gap-1 rounded-9e-sm px-2.5 py-2 text-[15px] font-medium',
    'transition-colors duration-9e-micro ease-9e',
    overlay
      ? (isOpen ? 'text-9e-air' : 'text-white')
      : (isOpen ? 'text-9e-action dark:text-9e-brand' : 'text-[var(--text-secondary)]')
  );
  const chevron = (
    <ChevronDown
      className={cn(
        'h-3.5 w-3.5 transition-transform duration-9e-micro ease-9e',
        isOpen ? 'rotate-180' : ''
      )}
      strokeWidth={2}
    />
  );

  return (
    <div
      className="relative"
      onMouseEnter={() => setIsOpen(true)}
      onMouseLeave={() => setIsOpen(false)}
      // Button variant only. Escape is also handled window-wide by
      // useDismissOnScrollOrEscape; this half returns focus to the trigger.
      // Tabbing out of the open panel closes it.
      onKeyDown={isButton ? (e) => {
        if (e.key === 'Escape' && isOpen) {
          setIsOpen(false);
          triggerRef.current?.focus();
        }
      } : undefined}
      onBlur={isButton ? (e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setIsOpen(false);
      } : undefined}
    >
      {isButton ? (
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={isOpen}
          aria-haspopup="true"
          aria-controls={panelId}
          // Enter/Space arrive as a click with `detail === 0` and toggle. A
          // pointer click has already opened the panel on hover, so it keeps
          // it open rather than toggling it shut under the cursor.
          onClick={(e) => setIsOpen((v) => (e.detail === 0 ? !v : true))}
          // `font-thai` restated, not inherited: the base layer gives every
          // <button> `font-en` (globals.css, the "Detail / body text" rule), so
          // without it this trigger alone painted in Google Sans Medium while
          // the link triggers inherit LINE Seed Sans TH from the <nav>.
          className={cn(triggerClass, 'font-thai')}
        >
          {item.label}
          {chevron}
        </button>
      ) : (
        <Link href={item.href} className={triggerClass}>
          {item.label}
          {chevron}
        </Link>
      )}

      <div
        id={isButton ? panelId : undefined}
        className={cn(
          'absolute left-0 top-full z-60 pt-2',
          'transition-opacity duration-9e-micro ease-9e',
          isOpen
            ? 'pointer-events-auto opacity-100'
            : 'pointer-events-none opacity-0'
        )}
      >
        <ul
          className={cn(
            'max-h-[70vh] min-w-[240px] overflow-y-auto rounded-9e-lg border p-2 shadow-9e-lg',
            'bg-[var(--surface)] border-[var(--surface-border)]'
          )}
        >
          {item.children.map((child) => (
            <li key={child.label}>
              <Link
                href={child.href}
                target={child.external ? '_blank' : undefined}
                rel={child.external ? 'noopener noreferrer' : undefined}
                onClick={() => setIsOpen(false)}
                className={cn(
                  'flex items-center justify-between gap-3 rounded-9e-sm px-3 py-2',
                  'text-sm text-[var(--text-primary)]',
                  'transition-colors duration-9e-micro ease-9e',
                  'hover:bg-[var(--surface-muted)] hover:text-9e-action dark:hover:text-9e-air'
                )}
              >
                <span>{child.label}</span>
                {child.external && (
                  <ExternalLink
                    className="h-3.5 w-3.5 text-[var(--text-muted)]"
                    strokeWidth={1.75}
                  />
                )}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function ProgramIcon({ src, size, alt }) {
  if (!src) return null;
  return (
    <Image
      src={src}
      alt={alt ? `ไอคอน ${alt}` : ''}
      width={size}
      height={size}
      className="flex-none shrink-0 object-contain"
    />
  );
}

// ── Mega menu (4-column cascade) ────────────────────────────────

// Flat 6-item sidebar for the หลักสูตร mega menu. `clickOnly` rows never
// open a content panel — they're a plain navigation shortcut. Programs and
// Skills are top-level rows (not nested under "หลักสูตรทั้งหมด").
const COL1_ITEMS = [
  { key: 'all',         label: 'หลักสูตรทั้งหมด', href: '/training-course',                     icon: BookOpen,     clickOnly: true },
  { key: 'programs',    label: 'Programs',         href: '/training-course',                     icon: Layers },
  { key: 'skills',      label: 'Skills',           href: '/training-course',                     icon: Sparkles },
  { key: 'career-path', label: 'Career Path',      href: '/career-path-project',                 icon: TrendingUp },
  { key: 'masterclass', label: 'Masterclass',      href: '/masterclass',                         icon: GraduationCap },
  { key: 'tnhs',        label: 'TNHS',             href: 'https://www.thenexthumansskills.com/', icon: Puzzle,       external: true },
  { key: 'online',      label: 'หลักสูตรออนไลน์',  href: siteConfig.academyUrl,                  icon: Monitor,      external: true },
];

const MEGA_COL_HEADER =
  'text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]';
const MEGA_SEE_ALL =
  'text-[10px] font-medium text-9e-action dark:text-9e-air hover:underline';
const MEGA_ROW =
  'flex items-center gap-2 rounded-md px-3 py-1.5 text-sm cursor-pointer transition-colors duration-9e-micro ease-9e hover:bg-[var(--surface-muted)]';

/**
 * หลักสูตร mega menu — a flat 6-item sidebar cascade:
 *   Col 1  Sidebar: All · Programs · Skills · Career Path · TNHS · Online
 *   Col 2  Dynamic list / cards driven by the active sidebar row
 *   Col 3  Programs/Skills: scrollable course list of the hovered row
 *          (fast list endpoint, no cover). Career Path/TNHS: cover card.
 *   Col 4  Programs/Skills only: cover of the course hovered in Col 3
 *          (detail endpoint — carries course_cover_url).
 *
 * Two-tier lazy fetch: Col 2 hover → course list (Col 3); Col 3 hover →
 * single-course cover (Col 4). Both are cached (coursesCache / coverCache)
 * so repeated hovers don't re-fire. "All" is click-only; Online shows its
 * own 3-card grid in Col 2.
 */
function DesktopMega({
  item,
  programs,
  orderedSkills = [],
  dynamicCareerPaths,
  tnhsCourses = [],
  navOnlineCourses = [],
  navMenuData = { programs: {}, skills: {}, programSlugs: {}, skillSlugs: {}, skillOrder: {} },
  navMasterclasses = [],
  overlay = false,
  onPanelOpenChange = () => {},
}) {
  const cpRows = careerPathRows(dynamicCareerPaths);
  const hasPrograms = programs.length > 0;

  // The panel is JS-controlled (not CSS group-hover) so a client-side
  // navigation can force it shut: the component stays mounted and the
  // cursor often remains over the header, which a pure CSS `:hover` rule
  // would keep open. `isOpen` is driven by mouse enter/leave and reset on
  // every route change.
  const [isOpen, setIsOpen] = useState(false);
  const pathname = usePathname();

  // Same report as every other panel — see useReportPanelOpen. This is the
  // full-width one, so it is the panel that made the seam obvious.
  useReportPanelOpen('mega', isOpen, onPanelOpenChange);
  useDismissOnScrollOrEscape(isOpen, setIsOpen);

  useEffect(() => {
    setIsOpen(false);
  }, [pathname]);

  // When the panel closes, reset to the default section so it re-opens on
  // 'programs' rather than whatever was last hovered (e.g. 'career-path').
  useEffect(() => {
    if (!isOpen) {
      setCol1Active('programs');
      setCol2HoveredKey(null);
      // Anything still in flight belongs to a panel that is gone.
      groupGate.current.claim();
      col4Gate.current.claim();
      setCol3Loading(false);
      setCol4Loading(false);
    }
  }, [isOpen]);

  // Defaults for the Career Path / TNHS cover previews — the first row.
  // These come straight from props (no fetch), so a hover is instant.
  const defaultCareerPathPreview = cpRows[0]
    ? { title: cpRows[0].label, hero_image_url: cpRows[0].hero_image_url, href: cpRows[0].href }
    : null;
  const defaultTnhsPreview = tnhsCourses[0]
    ? {
        course_name: tnhsCourses[0].course_name,
        cover_url: tnhsCourses[0].cover_url,
        external_url: tnhsCourses[0].external_url,
      }
    : null;

  // Default to 'programs' so the panel is never empty on first open.
  // "all" is click-only and never becomes the active section.
  const [col1Active, setCol1Active] = useState('programs'); // COL1_ITEMS key

  // Tracks which Col 2 row is currently "active" (its courses are in Col 3).
  // Needed because CSS `:hover` ends when the mouse moves to Col 3, but the
  // row should stay highlighted while its courses are still shown.
  const [col2HoveredKey, setCol2HoveredKey] = useState(null); // program_id or skill.upstreamId

  // Col 3: course list for the currently hovered program or skill
  const [col3Courses, setCol3Courses] = useState([]); // [{ course_id, course_name }]
  const [col3Loading, setCol3Loading] = useState(false);

  // Col 4: cover preview for the currently hovered course in Col 3
  const [col4Preview, setCol4Preview] = useState(null); // { course_id, course_name, course_cover_url } | null
  const [col4Loading, setCol4Loading] = useState(false);

  // Career Path / TNHS keep a single-cover preview (no per-course drill-down)
  const [careerPathPreview, setCareerPathPreview] = useState(defaultCareerPathPreview);
  const [tnhsPreview, setTnhsPreview] = useState(defaultTnhsPreview);

  // Cache: `program:<id>` / `skill:<id>` → { items: [...] }
  const coursesCache = useRef(new Map());
  // Cache: `course:<course_id>` → { course_id, course_name, course_cover_url }
  const coverCache = useRef(new Map());

  // Only the LATEST hover may write. A slow response for a program, skill or
  // course the visitor has already left is dropped instead of overwriting the
  // columns (see lib/navmenu/defaultCover). Col 3 and Col 4 have separate
  // gates: a course hover replaces Col 4 but must not invalidate Col 3.
  const groupGate = useRef(createLatestGate());
  const col4Gate = useRef(createLatestGate());

  // Force re-render when a cache populates (for the Col 2 count badges)
  const [, forceUpdate] = useReducer((x) => x + 1, 0);

  // Seed the drill-down columns when the panel opens or the active section
  // changes. Programs/Skills auto-load their first row (via the same 3-tier
  // resolution as a hover) so Col 3/4 are never blank on first open; other
  // sections clear the drill-down state.
  //
  // This is one effect rather than separate per-section effects guarded on
  // `col3Courses.length`: a length guard reads the pre-reset value when
  // switching programs→skills (effect ordering) and would skip the skill
  // auto-load, leaving the Skills panel blank.
  useEffect(() => {
    if (!isOpen) return;
    setCol2HoveredKey(null);
    if (col1Active === 'programs') {
      if (programs.length > 0) handleProgramHover(programs[0]);
      return;
    }
    if (col1Active === 'skills') {
      // `orderedSkills[0]`, not `skills[0]`: the auto-loaded row must be the
      // one that renders FIRST, and after the SkillOrder join those are no
      // longer the same skill. Seeding from the config array would highlight
      // a row further down the column and show its courses in Col 3.
      if (orderedSkills.length > 0) handleSkillHover(orderedSkills[0]);
      return;
    }
    // Career Path / TNHS / Online don't use the Col 3/4 drill-down.
    groupGate.current.claim();
    col4Gate.current.claim();
    setCol3Courses([]);
    setCol3Loading(false);
    setCol4Preview(null);
    setCol4Loading(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, col1Active]);

  // Three-tier resolve for a program/skill's course list + default cover:
  //   1. in-memory cache (this session) — instant
  //   2. MongoDB snapshot from SSR (navMenuData) — instant, survives refresh
  //   3. live upstream fetch — fallback when the cron snapshot has a miss
  // The default cover (firstCover) seeds Col 4 immediately; a Col 3 course
  // hover later overrides it via handleCourseHover. A group with courses but
  // NO firstCover (its stored cover pointed at a since-hidden course) loads
  // its first listed course's cover through handleCourseHover — the same
  // path, cache and skeleton as a row hover — so Col 4 never opens empty.
  async function handleProgramHover(program) {
    const pid = String(program.program_id ?? program._id ?? '');
    setCol2HoveredKey(pid); // keep this row highlighted while its courses show in Col 3
    await resolveGroup(`program:${pid}`, navMenuData.programs?.[pid], () =>
      getCoursesByProgram(pid)
    );
  }

  async function handleSkillHover(skill) {
    setCol2HoveredKey(skill.upstreamId); // keep this row highlighted while its courses show in Col 3
    await resolveGroup(`skill:${skill.upstreamId}`, navMenuData.skills?.[skill.upstreamId], () =>
      getCoursesBySkill(skill.upstreamId)
    );
  }

  async function resolveGroup(key, dbCached, fetchLive) {
    const groupToken = groupGate.current.claim();
    // Claimed now, so a cover still loading for the group just left cannot
    // land after this one has taken Col 4.
    const col4Token = col4Gate.current.claim();

    let entry = coursesCache.current.get(key) ?? null;
    if (!entry && dbCached?.items?.length > 0) {
      entry = dbCached;
      coursesCache.current.set(key, dbCached); // promote to in-memory
      forceUpdate();
    }

    if (entry) {
      setCol3Courses(entry.items);
      setCol3Loading(false);
    } else {
      setCol3Loading(true);
      setCol3Courses([]);
      setCol4Preview(null);
      setCol4Loading(false);
      let result;
      try {
        result = await fetchLive();
      } catch {
        result = { items: [], firstCover: null };
      }
      coursesCache.current.set(key, result);
      forceUpdate(); // show count badge now that cache is populated
      if (!groupGate.current.isCurrent(groupToken)) return;
      setCol3Courses(result.items);
      setCol3Loading(false);
      entry = result;
    }

    if (!col4Gate.current.isCurrent(col4Token)) return;
    const { preview, coverCourse } = col4Default(entry);
    if (coverCourse) {
      await handleCourseHover(coverCourse);
      return;
    }
    setCol4Preview(preview);
    setCol4Loading(false);
  }

  /**
   * Takes the whole Col 3 ROW, not just its id. The row is where the name and
   * the alias come from — the lookup below contributes only the cover image.
   * See lib/navmenu/coursePreview.js for why the name cannot come from the
   * lookup, and for the accepted consequence (a stale snapshot now makes this
   * card stale TOO, instead of making it contradict the list it came from).
   *
   * `coverCache` therefore holds nameless covers. That is load-bearing: keyed
   * by course_id and holding no name, a cache hit cannot resurrect a name from
   * an earlier hover after the snapshot has moved on.
   */
  async function handleCourseHover(course) {
    const token = col4Gate.current.claim();
    const key = `course:${course.course_id}`;
    if (coverCache.current.has(key)) {
      setCol4Preview(composeCoursePreview(course, coverCache.current.get(key)));
      setCol4Loading(false);
      return;
    }
    setCol4Loading(true);
    let cover = null;
    try {
      cover = await getCoursePreview(course.course_id);
      coverCache.current.set(key, cover);
    } catch {
      // Not cached, so a later hover retries. The card still shows the row's
      // name over the placeholder image.
    }
    // A newer hover owns Col 4 and its loading state now.
    if (!col4Gate.current.isCurrent(token)) return;
    setCol4Preview(composeCoursePreview(course, cover));
    setCol4Loading(false);
  }

  function handleCareerPathHover(cp) {
    setCareerPathPreview({ title: cp.label, hero_image_url: cp.hero_image_url, href: cp.href });
  }

  // Hovering a sidebar row switches the active section. "all" is click-only.
  // Programs/Skills start with an empty Col 3 (hover a row to drill in);
  // Career Path / TNHS seed their cover with the first row so it's never empty.
  function selectCol1(key) {
    if (key === 'all' || key === col1Active) return;
    setCol1Active(key);
    if (key === 'career-path') setCareerPathPreview(defaultCareerPathPreview);
    else if (key === 'tnhs') setTnhsPreview(defaultTnhsPreview);
  }

  // Close the panel immediately when a link inside it is clicked, rather
  // than waiting for the route-change effect.
  function closeMegaMenu() {
    setIsOpen(false);
  }

  // Career Path / TNHS cover card shape: { name, imageUrl, href, external }.
  let sideCover = null;
  if (col1Active === 'career-path') {
    sideCover = careerPathPreview
      ? {
          name: careerPathPreview.title,
          imageUrl: careerPathPreview.hero_image_url ?? null,
          href: careerPathPreview.href,
          external: false,
        }
      : null;
  } else if (col1Active === 'tnhs') {
    sideCover = tnhsPreview
      ? {
          name: tnhsPreview.course_name,
          imageUrl: tnhsPreview.cover_url ?? null,
          href: tnhsPreview.external_url || 'https://www.thenexthumansskills.com/',
          external: true,
        }
      : null;
  }

  const isProgSkill = col1Active === 'programs' || col1Active === 'skills';
  const isCareerTnhs = col1Active === 'career-path' || col1Active === 'tnhs';

  return (
    // `static` so the absolutely-positioned panel anchors to the <header>
    // instead of this trigger — lets the mega menu span the viewport width.
    // `h-20` matches the header row so the trigger's hover area reaches the
    // panel's top edge with no dead zone.
    <div
      className="static h-20"
      onMouseEnter={() => setIsOpen(true)}
      onMouseLeave={() => setIsOpen(false)}
    >
      <Link
        href={item.href}
        onClick={() => setIsOpen(false)}
        className={cn(
          'inline-flex h-full items-center gap-1 rounded-9e-sm px-2.5 text-[15px] font-medium',
          'transition-colors duration-9e-micro ease-9e',
          overlay
            ? (isOpen ? 'text-9e-air' : 'text-white')
            : (isOpen ? 'text-9e-action dark:text-9e-brand' : 'text-[var(--text-secondary)]')
        )}
      >
        {item.label}
        {hasPrograms && (
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 transition-transform duration-9e-micro ease-9e',
              isOpen ? 'rotate-180' : ''
            )}
            strokeWidth={2}
          />
        )}
      </Link>

      <div
        className={cn(
          'absolute left-0 right-0 top-full z-60',
          'transition-opacity duration-9e-micro ease-9e',
          isOpen
            ? 'pointer-events-auto opacity-100'
            : 'pointer-events-none opacity-0'
        )}
      >
        <div
          className={cn(
            'max-h-[350px] max-w-[1200px] mx-auto overflow-hidden border-t shadow-9e-lg rounded-b-2xl',
            'bg-[var(--surface)] border-[var(--surface-border)]'
          )}
        >
          <div className="max-w-[1200px]">
            <div
              className={cn(
                'grid h-[350px]',
                isProgSkill
                  ? 'grid-cols-[200px_240px_minmax(0,1fr)_280px]' // sidebar · list · course list · cover
                  : isCareerTnhs
                    ? 'grid-cols-[200px_460px_1fr]' // sidebar · list · cover
                    : 'grid-cols-[200px_1fr]' // online
              )}
            >
              {/* ── COL 1 — Sidebar (flat 6 items) ─────────────
                  The background is `--surface-muted`, the same token every
                  other column of this panel uses, and NOT a fixed tint. It used
                  to be the 9e-air-scale-950 tint (#F6FBFF), which has no dark
                  counterpart — in the dark theme this column rendered as a
                  white slab with pale text beside four correctly-dark siblings.
                  Light-mode appearance is unchanged: #F6FBFF → #F8FAFD.

                  The retired class name is deliberately NOT written here as a
                  utility: Tailwind scans raw text, so a comment quoting one
                  keeps its rule in the compiled stylesheet with nothing using
                  it. Same scanner, opposite failure, as an interpolated class
                  emitting no CSS at all. */}
              <div className="min-h-0 overflow-y-auto border-r border-[var(--surface-border)] pl-4 py-3 pr-2 bg-[var(--surface-muted)]">
                <ul className="flex flex-col gap-0.5">
                  {COL1_ITEMS.map((c) => {
                    const active = !c.clickOnly && col1Active === c.key;
                    const Icon = c.icon;
                    // Both states previously hovered to plain white — a
                    // light-mode literal with no dark counterpart: the same
                    // defect as the column background, waiting for a mouse.
                    //
                    // `--page-bg` is the chip colour for the selected row and
                    // the hover lift. In light it resolves to #FFFFFF, which is
                    // exactly what that hover painted, so nothing about the
                    // light theme moves. In dark it is #0D1B2A — a step
                    // AWAY from the column's #1A2D42 rather than toward it, and
                    // it is the only panel surface on which the shared accent
                    // clears AA: `dark:text-9e-brand` (#2486FF) measures 4.91:1
                    // there, against 3.96:1 on --surface-muted (what the
                    // sibling columns use) and 3.25:1 on --surface-raised.
                    // The ACCENT TOKENS ARE UNCHANGED — `text-9e-action
                    // dark:text-9e-brand` is what every other active row in
                    // this panel uses, so the column matches its siblings
                    // rather than inventing a third treatment.
                    //
                    // The active row keeps no separate hover colour: it already
                    // sits on the chip, and its state is carried by the brand
                    // left border and the bold accent text.
                    const itemClass = cn(
                      'flex cursor-pointer items-center gap-2.5 rounded-md px-3 py-2.5 text-sm transition-colors duration-9e-micro ease-9e',
                      active
                        ? 'border-l-2 border-9e-brand bg-[var(--page-bg)] font-medium text-9e-action dark:text-9e-brand'
                        : 'border-l-2 border-transparent text-[var(--text-secondary)] hover:bg-[var(--page-bg)] hover:text-9e-action dark:hover:text-9e-air'
                    );
                    const inner = (
                      <>
                        {Icon && <Icon className="h-4 w-4 flex-none" strokeWidth={1.75} />}
                        <span className="flex-1">{c.label}</span>
                        {!c.clickOnly && (
                          <ChevronRight
                            className="h-3.5 w-3.5 flex-none opacity-40"
                            strokeWidth={2}
                          />
                        )}
                      </>
                    );
                    return (
                      <li key={c.key}>
                        {c.external ? (
                          <a
                            href={c.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            onMouseEnter={() => selectCol1(c.key)}
                            onClick={closeMegaMenu}
                            className={itemClass}
                          >
                            {inner}
                          </a>
                        ) : (
                          <Link
                            href={c.href}
                            onMouseEnter={() => selectCol1(c.key)}
                            onClick={closeMegaMenu}
                            className={itemClass}
                          >
                            {inner}
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* ── COL 2 — Dynamic list / cards ─────────────── */}
              <div className={'max-h-[340px] min-h-0 overflow-y-auto ' + (col1Active === 'online' || col1Active === 'masterclass' ? '' : 'border-r border-[var(--surface-border)] px-2' ) + ' scrollbar-thin scrollbar-thumb-[var(--surface-border)] scrollbar-track-transparent'}>
                {col1Active === 'programs' && (
                  <>
                    <div className="flex items-center justify-between px-3 pb-1 pt-3">
                      <span className={MEGA_COL_HEADER}>PROGRAMS</span>
                      <Link href="/training-course" onClick={closeMegaMenu} className={MEGA_SEE_ALL}>
                        ดูหลักสูตรทั้งหมด →
                      </Link>
                    </div>
                    <ul>
                      {programs.map((p) => {
                        const pid = String(p.program_id ?? p._id ?? '');
                        // Prefer in-memory cache; fall back to the SSR snapshot
                        // so badges show on first render without any hover.
                        const count =
                          coursesCache.current.get(`program:${pid}`)?.items?.length ??
                          navMenuData.programs?.[pid]?.items?.length;
                        const isActiveRow = col2HoveredKey === pid;
                        return (
                          <li key={p._id ?? p.program_id}>
                            <Link
                              href={programHref(p, navMenuData?.programSlugs ?? {})}
                              onMouseEnter={() => handleProgramHover(p)}
                              onClick={closeMegaMenu}
                              className={cn(
                                MEGA_ROW,
                                isActiveRow && 'bg-[var(--surface-muted)] font-medium text-9e-action dark:text-9e-brand'
                              )}
                            >
                              <ProgramIcon src={p.programiconurl} size={20} alt={p.program_name} />
                              <span
                                className={cn(
                                  'flex-1',
                                  isActiveRow ? 'text-9e-action dark:text-9e-brand' : 'text-[var(--text-primary)]'
                                )}
                              >
                                {p.program_name}
                              </span>
                              {count > 0 && (
                                <span className="flex-none text-[10px] text-[var(--text-muted)]">({count})</span>
                              )}
                              <ChevronRight className="h-3.5 w-3.5 flex-none opacity-30" strokeWidth={2} />
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}

                {col1Active === 'skills' && (
                  <>
                    <div className="px-3 pb-1 pt-1">
                      <span className={MEGA_COL_HEADER}>SKILLS</span>
                    </div>
                    {/* Already ordered and hidden-filtered by the parent. */}
                    <DesktopSkillRows
                      skills={orderedSkills}
                      slugMap={navMenuData?.skillSlugs ?? {}}
                      rowClass={MEGA_ROW}
                      countFor={(s) =>
                        coursesCache.current.get(`skill:${s.upstreamId}`)?.items?.length ??
                        navMenuData.skills?.[s.upstreamId]?.items?.length
                      }
                      activeKey={col2HoveredKey}
                      onHover={handleSkillHover}
                      onNavigate={closeMegaMenu}
                    />
                  </>
                )}

                {col1Active === 'career-path' && (
                  <>
                    <div className="flex items-center justify-between px-3 pb-1 pt-1">
                      <span className={MEGA_COL_HEADER}>CAREER PATH</span>
                      <Link href="/career-path-project" onClick={closeMegaMenu} className={MEGA_SEE_ALL}>
                        ดูทั้งหมด →
                      </Link>
                    </div>
                    <ul>
                      {cpRows.map((cp) => (
                        <li key={cp.href}>
                          <Link
                            href={cp.href}
                            onMouseEnter={() => handleCareerPathHover(cp)}
                            onClick={closeMegaMenu}
                            className="flex items-center rounded-md px-3 py-2 text-sm text-[var(--text-primary)] transition-colors duration-9e-micro ease-9e hover:bg-[var(--surface-muted)] hover:text-9e-action dark:hover:text-9e-air"
                          >
                            {cp.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </>
                )}

                {col1Active === 'tnhs' && (
                  <>
                    <div className="px-3 pb-1 pt-1">
                      <span className={MEGA_COL_HEADER}>The Next Humans Skills</span>
                    </div>
                    {tnhsCourses.length > 0 ? (
                      <ul>
                        {tnhsCourses.map((c) => (
                          <li key={c._id}>
                            <a
                              href={c.external_url || '#'}
                              target={c.external_url ? '_blank' : undefined}
                              rel={c.external_url ? 'noopener noreferrer' : undefined}
                              onMouseEnter={() =>
                                setTnhsPreview({
                                  course_name: c.course_name,
                                  cover_url: c.cover_url,
                                  external_url: c.external_url,
                                })
                              }
                              onClick={closeMegaMenu}
                              className={MEGA_ROW}
                            >
                              <span className="flex-1 text-[var(--text-primary)]">{c.course_name}</span>
                              <ExternalLink className="h-3 w-3 flex-none text-[var(--text-muted)]" strokeWidth={1.75} />
                            </a>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="px-3 py-2 text-sm text-[var(--text-muted)]">ยังไม่มีหลักสูตร</p>
                    )}
                  </>
                )}

                {col1Active === 'masterclass' && (
                  <div className="h-full p-3">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                        Masterclass
                      </span>
                      <Link
                        href="/masterclass"
                        onClick={closeMegaMenu}
                        className="text-[10px] text-9e-action dark:text-9e-air hover:underline"
                      >
                        ดูทั้งหมด →
                      </Link>
                    </div>
                    {navMasterclasses.length > 0 ? (
                      <div className="grid grid-cols-3 gap-3">
                        {navMasterclasses.slice(0, 3).map((c) => (
                          <Link
                            key={String(c._id)}
                            href={`/masterclass/${c.slug}`}
                            onClick={closeMegaMenu}
                            className="group flex flex-col gap-1.5 overflow-hidden rounded-md p-1.5 transition-colors duration-9e-micro hover:bg-[var(--surface-muted)]"
                          >
                            <div className="relative aspect-video w-full overflow-hidden rounded-md bg-[var(--surface-muted)]">
                              {c.cover_image_url ? (
                                <Image
                                  src={c.cover_image_url}
                                  alt={c.title_th ?? ''}
                                  fill
                                  unoptimized
                                  className="object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center">
                                  <GraduationCap className="h-5 w-5 text-[var(--text-muted)]" strokeWidth={1.75} />
                                </div>
                              )}
                            </div>
                            <p className="line-clamp-2 text-xs font-medium leading-snug text-[var(--text-primary)]">
                              {c.title_th}
                            </p>
                            <span className="text-[10px] text-9e-action dark:text-9e-air group-hover:underline">
                              ดูรายละเอียด →
                            </span>
                          </Link>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--text-muted)]">ยังไม่มี Masterclass</p>
                    )}
                  </div>
                )}

                {col1Active === 'online' && (
                  <div className="h-full p-3">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                        หลักสูตรออนไลน์
                      </span>
                      <a
                        href={siteConfig.academyUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={closeMegaMenu}
                        className="text-[10px] text-9e-action dark:text-9e-air hover:underline"
                      >
                        ดูทั้งหมด →
                      </a>
                    </div>
                    {navOnlineCourses.length > 0 ? (
                      <div className="grid grid-cols-3 gap-3">
                        {navOnlineCourses.map((c) => (
                          <a
                            key={c._id ?? c.course_id}
                            href={c.course_url || siteConfig.academyUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={closeMegaMenu}
                            className="group flex flex-col gap-1.5 overflow-hidden rounded-md p-1.5 transition-colors duration-9e-micro hover:bg-[var(--surface-muted)]"
                          >
                            <div className="relative aspect-video w-full overflow-hidden rounded-md bg-[var(--surface-muted)]">
                              {c.course_cover_url ? (
                                <Image
                                  src={c.course_cover_url}
                                  alt={c.course_name ?? ''}
                                  fill
                                  unoptimized
                                  className="object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center">
                                  <ImageIcon className="h-5 w-5 text-[var(--text-muted)]" />
                                </div>
                              )}
                            </div>
                            <p className="line-clamp-2 text-xs font-medium leading-snug text-[var(--text-primary)]">
                              {c.course_name}
                            </p>
                            <span className="flex items-center gap-0.5 text-[10px] text-9e-action dark:text-9e-air group-hover:underline">
                              ดูรายละเอียด <ExternalLink className="h-2.5 w-2.5" strokeWidth={2} />
                            </span>
                          </a>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--text-muted)]">ยังไม่มีคอร์สแนะนำ</p>
                    )}
                  </div>
                )}
              </div>

              {/* ── COL 3 — Course list of the hovered program / skill ── */}
              {isProgSkill && (
                <div className="flex min-h-0 flex-col overflow-hidden border-r border-[var(--surface-border)]">
                  {/* Sticky header with live count */}
                  <div className="sticky top-0 z-10 flex-none border-b border-[var(--surface-border)] bg-[var(--surface)] px-3 py-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      หลักสูตร
                      {col3Courses.length > 0 && (
                        <span className="ml-1 font-normal normal-case">({col3Courses.length})</span>
                      )}
                    </span>
                  </div>

                  {/* Scrollable list */}
                  <div className="flex-1 overflow-y-auto scrollbar-thin scrollbar-thumb-[var(--surface-border)] scrollbar-track-transparent">
                    {col3Loading ? (
                      <div className="space-y-2 p-3 animate-pulse">
                        {[...Array(6)].map((_, i) => (
                          <div
                            key={i}
                            className="h-3 rounded bg-[var(--surface-muted)]"
                            style={{ width: `${70 + (i % 3) * 10}%` }}
                          />
                        ))}
                      </div>
                    ) : col3Courses.length === 0 ? (
                      <p className="p-3 text-xs text-[var(--text-muted)]">
                        เลือก Program หรือ Skill เพื่อดูหลักสูตร
                      </p>
                    ) : (
                      col3Courses.map((course) => (
                        <a
                          key={course.course_id}
                          href={courseLinkHref(course)}
                          onMouseEnter={() => handleCourseHover(course)}
                          onClick={closeMegaMenu}
                          className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm text-[var(--text-primary)] no-underline transition-colors hover:bg-[var(--surface-muted)] hover:text-9e-action dark:hover:text-9e-air"
                        >
                          <span className="line-clamp-1 flex-1">{course.course_name}</span>
                          <ChevronRight className="h-3 w-3 flex-none opacity-25" strokeWidth={2} />
                        </a>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* ── COL 3 — Cover card (career-path · tnhs) ── */}
              {isCareerTnhs && (
                <div className="max-h-[392px] min-h-0 overflow-y-auto p-3">
                  {sideCover ? <Col4Card preview={sideCover} onClose={closeMegaMenu} /> : null}
                </div>
              )}

              {/* ── COL 4 — Cover of the hovered course (programs · skills) ── */}
              {isProgSkill && (
                <div className="flex min-h-0 flex-col overflow-hidden border-l border-[var(--surface-border)] p-3">
                  {col4Loading ? (
                    <Col4Skeleton />
                  ) : col4Preview ? (
                    <Col4Card
                      preview={{
                        name: col4Preview.course_name,
                        imageUrl: col4Preview.course_cover_url ?? null,
                        href: courseLinkHref(col4Preview),
                        external: false,
                      }}
                      onClose={closeMegaMenu}
                    />
                  ) : (
                    <div className="flex aspect-video w-full items-center justify-center rounded-xl bg-[var(--surface-muted)]">
                      <ImageIcon className="h-8 w-8 text-[var(--text-muted)]" />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Col 4 of the mega menu — a single clickable card for the hovered
 * program / skill / career-path / TNHS preview. `preview` is the
 * normalized shape `{ name, imageUrl, href, external }`. Internal links
 * use <Link> for client-side nav; external ones open in a new tab.
 */
function Col4Card({ preview, onClose }) {
  const cardClass = [
    'group flex flex-col rounded-xl overflow-hidden max-w-[360px] w-full mx-auto',
    'border border-[var(--surface-border)]',
    'bg-[var(--surface)]',
    'shadow-sm hover:shadow-md',
    'transition-all duration-9e-micro ease-9e',
    'hover:border-9e-brand/40',
    'cursor-pointer',
    'no-underline',
  ].join(' ');

  const inner = (
    <>
      {/* Cover image area */}
      <div className="relative aspect-video w-full overflow-hidden bg-[var(--surface-muted)]">
        {preview.imageUrl ? (
          <Image
            src={preview.imageUrl}
            alt={preview.name ?? ''}
            fill
            unoptimized
            className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <ImageIcon className="h-6 w-6 text-[var(--text-muted)]" />
          </div>
        )}
      </div>

      {/* Card body */}
      <div className="flex flex-col gap-1.5 p-3">
        <p className="line-clamp-2 text-sm font-semibold leading-snug text-[var(--text-primary)]">
          {preview.name}
        </p>
        <span className="text-xs text-9e-action dark:text-9e-air group-hover:underline">
          {preview.external ? 'เปิดเว็บไซต์ →' : 'ดูรายละเอียด →'}
        </span>
      </div>
    </>
  );

  if (preview.external) {
    return (
      <a
        href={preview.href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={onClose}
        className={cardClass}
      >
        {inner}
      </a>
    );
  }

  return (
    <Link href={preview.href} onClick={onClose} className={cardClass}>
      {inner}
    </Link>
  );
}

/** Pulse placeholder shown while a Programs/Skills cover is in flight. */
function Col4Skeleton() {
  return (
    <div className="flex animate-pulse flex-col overflow-hidden rounded-xl border border-[var(--surface-border)]">
      <div className="aspect-video w-full bg-[var(--surface-muted)]" />
      <div className="flex flex-col gap-2 p-3">
        <div className="h-3 w-3/4 rounded bg-[var(--surface-muted)]" />
        <div className="h-3 w-1/2 rounded bg-[var(--surface-muted)]" />
      </div>
    </div>
  );
}

// ── Mobile drawer ───────────────────────────────────────────────

// Layout effect in the browser (runs before paint), plain effect on the server
// render that the test tier performs — where neither runs, but useLayoutEffect
// would print a warning.
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const DRAWER_FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * D25 — the drawer as a real modal dialog for keyboard and screen-reader users.
 *
 *   · CLOSED: the wrapper is `inert` as well as `aria-hidden`. aria-hidden alone
 *     hid it from assistive tech but left its 9 links in the Tab order — focus
 *     could land on things a screen reader would not announce. `inert` removes
 *     them from both. Set as the DOM PROPERTY from a layout effect, not as a JSX
 *     attribute: the app router runs React 19 and this repo's render tests run
 *     react-dom 18, and the two disagree about how a JSX `inert` is spelled.
 *     The drawer is portalled only after mount, so there is no server HTML in
 *     which it could be missing; the layout effect sets it before first paint.
 *   · OPEN: focus moves to the close button, Tab / Shift+Tab wrap inside the
 *     panel, and Esc closes.
 *   · ON CLOSE (any way — Esc, ✕, backdrop, a link): focus returns to the
 *     hamburger that opened it.
 * Nothing visual changes: same classes, same slide.
 */
export function MobileDrawer({
  open,
  programs,
  orderedSkills = [],
  dynamicCareerPaths,
  tnhsCourses = [],
  navOnlineCourses = [],
  navMenuData = { programs: {}, skills: {}, programSlugs: {}, skillSlugs: {}, skillOrder: {} },
  navMasterclasses = [],
  returnFocusRef = null,
  onClose,
}) {
  const wrapperRef = useRef(null);
  const panelRef = useRef(null);
  const closeButtonRef = useRef(null);
  const wasOpenRef = useRef(false);
  // The latest onClose without re-binding the key listener on every render.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useIsomorphicLayoutEffect(() => {
    if (wrapperRef.current) wrapperRef.current.inert = !open;
  }, [open]);

  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        returnFocusRef?.current?.focus({ preventScroll: true });
      }
      return undefined;
    }
    wasOpenRef.current = true;
    closeButtonRef.current?.focus({ preventScroll: true });

    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      // Visible focusables only — a collapsed accordion's links are not.
      const items = [...panel.querySelectorAll(DRAWER_FOCUSABLE)].filter(
        (el) => el.getClientRects().length > 0
      );
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !panel.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, returnFocusRef]);

  // Always mounted so the translate-x slide animation has a stable
  // starting position. Pointer events on the backdrop are gated by
  // `open` so the closed state doesn't intercept clicks.
  return (
    <div ref={wrapperRef} className="lg:hidden" aria-hidden={!open}>
      <div
        className={cn(
          'fixed inset-0 z-[9998] bg-black/50 transition-opacity duration-9e-reveal ease-9e',
          open ? 'opacity-100' : 'pointer-events-none opacity-0'
        )}
        onClick={onClose}
      />
      <aside
        ref={panelRef}
        id="mobile-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="เมนูหลัก"
        className={cn(
          'fixed top-0 right-0 z-[9999] flex h-full w-[280px] max-w-[85vw] flex-col',
          'bg-[var(--page-bg)] shadow-2xl',
          'transition-transform duration-9e-reveal ease-9e',
          open ? 'translate-x-0' : 'translate-x-full'
        )}
      >
        <div className="flex items-center justify-between border-b border-[var(--surface-border)] px-4 py-3">
          <Logo />
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="ปิดเมนู"
            className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--text-primary)] transition-colors duration-9e-micro ease-9e hover:bg-[var(--surface-muted)]"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        <nav
          className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 py-4"
          aria-label="Mobile primary"
        >
          {mainNav.map((item) => {
            if (item.type === 'mega') {
              return (
                <MobileMegaAccordion
                  key={item.label}
                  item={item}
                  programs={programs}
                  orderedSkills={orderedSkills}
                  dynamicCareerPaths={dynamicCareerPaths}
                  tnhsCourses={tnhsCourses}
                  navOnlineCourses={navOnlineCourses}
                  navMenuData={navMenuData}
                  navMasterclasses={navMasterclasses}
                  onNavigate={onClose}
                />
              );
            }
            if (item.children) {
              return (
                <MobileAccordion
                  key={item.label}
                  item={item}
                  onNavigate={onClose}
                />
              );
            }
            return (
              <Link
                key={item.label}
                href={item.href}
                target={item.external ? '_blank' : undefined}
                rel={item.external ? 'noopener noreferrer' : undefined}
                onClick={onClose}
                className="rounded-9e-sm px-3 py-3 text-base font-medium text-[var(--text-primary)] transition-colors duration-9e-micro ease-9e hover:bg-[var(--surface-muted)]"
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </aside>
    </div>
  );
}

// `defaultOpen` exists for the nav guard test, which cannot click; the drawer
// never passes it, so every accordion still starts closed.
export function MobileAccordion({ item, onNavigate, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between rounded-9e-sm px-3 py-3 text-base font-medium text-[var(--text-primary)] transition-colors duration-9e-micro ease-9e hover:bg-[var(--surface-muted)]"
      >
        <span>{item.label}</span>
        <ChevronDown
          className={cn(
            'h-4 w-4 transition-transform duration-9e-micro ease-9e',
            open && 'rotate-180'
          )}
          strokeWidth={2}
        />
      </button>
      {open && (
        <ul className="ml-3 mt-1 space-y-1 border-l border-[var(--surface-border)] pl-3">
          {item.children.map((child) => (
            <li key={child.label}>
              <Link
                href={child.href}
                target={child.external ? '_blank' : undefined}
                rel={child.external ? 'noopener noreferrer' : undefined}
                onClick={onNavigate}
                className="flex items-center justify-between gap-3 rounded-9e-sm px-3 py-2 text-sm text-[var(--text-secondary)] transition-colors duration-9e-micro ease-9e hover:bg-[var(--surface-muted)] hover:text-9e-action dark:hover:text-9e-air"
              >
                <span>{child.label}</span>
                {child.external && (
                  <ExternalLink
                    className="h-3.5 w-3.5 text-[var(--text-muted)]"
                    strokeWidth={1.75}
                  />
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Generic collapsible used by the mobile หลักสูตร menu. Nests freely —
 * "หลักสูตรทั้งหมด" expands to "Programs"/"Skills" sub-accordions.
 */
function MobileSub({ label, icon: Icon, children, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 rounded-9e-sm px-3 py-2.5 text-sm font-medium text-[var(--text-primary)] transition-colors duration-9e-micro ease-9e hover:bg-[var(--surface-muted)]"
      >
        {Icon && <Icon className="h-4 w-4 flex-none" strokeWidth={1.75} />}
        <span className="flex-1 text-left">{label}</span>
        <ChevronDown
          className={cn(
            'h-4 w-4 transition-transform duration-9e-micro ease-9e',
            open && 'rotate-180'
          )}
          strokeWidth={2}
        />
      </button>
      {open && (
        <div className="ml-2 mt-1 space-y-1 border-l border-[var(--surface-border)] pl-2">
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * Mobile หลักสูตร menu — flat 6-section accordion mirroring the desktop
 * sidebar (All · Programs · Skills · Career Path · TNHS · Online). No
 * cover previews; everything is plain links.
 */
function MobileMegaAccordion({
  item,
  programs,
  orderedSkills = [],
  dynamicCareerPaths,
  tnhsCourses = [],
  navOnlineCourses = [],
  navMenuData = { programs: {}, skills: {}, programSlugs: {}, skillSlugs: {}, skillOrder: {} },
  navMasterclasses = [],
  onNavigate,
}) {
  const [open, setOpen] = useState(false);
  const cpRows = careerPathRows(dynamicCareerPaths);

  const rowClass =
    'flex items-center gap-3 rounded-9e-sm px-3 py-2 text-sm text-[var(--text-primary)] transition-colors duration-9e-micro ease-9e hover:bg-[var(--surface-muted)] hover:text-9e-action dark:hover:text-9e-air';

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between rounded-9e-sm px-3 py-3 text-base font-medium text-[var(--text-primary)] transition-colors duration-9e-micro ease-9e hover:bg-[var(--surface-muted)]"
      >
        <span>{item.label}</span>
        <ChevronDown
          className={cn(
            'h-4 w-4 transition-transform duration-9e-micro ease-9e',
            open && 'rotate-180'
          )}
          strokeWidth={2}
        />
      </button>
      {open && (
        <div className="ml-3 mt-1 space-y-1 border-l border-[var(--surface-border)] pl-3">
          {/* หลักสูตรทั้งหมด — plain link, no sub-accordion */}
          <Link
            href="/training-course"
            onClick={onNavigate}
            className="flex items-center gap-2.5 rounded-9e-sm px-3 py-2.5 text-sm font-medium text-[var(--text-primary)] transition-colors duration-9e-micro ease-9e hover:bg-[var(--surface-muted)]"
          >
            <BookOpen className="h-4 w-4 flex-none" strokeWidth={1.75} />
            <span>หลักสูตรทั้งหมด</span>
          </Link>

          {/* Programs */}
          <MobileSub label="Programs" icon={Layers}>
            {programs.map((p) => (
              <Link
                key={p._id ?? p.program_id}
                href={programHref(p, navMenuData?.programSlugs ?? {})}
                onClick={onNavigate}
                className={rowClass}
              >
                <ProgramIcon src={p.programiconurl} size={20} alt={p.program_name} />
                <span>{p.program_name}</span>
              </Link>
            ))}
          </MobileSub>

          {/* Skills — admin order + visibility, sorted once by the parent. */}
          <MobileSub label="Skills" icon={Sparkles}>
            <MobileSkillRows
              skills={orderedSkills}
              slugMap={navMenuData?.skillSlugs ?? {}}
              rowClass={rowClass}
              onNavigate={onNavigate}
            />
          </MobileSub>

          {/* Career Path — "ดูทั้งหมด" leads the group, as it does on the
              desktop mega menu's header row; the DB rows follow. */}
          <MobileSub label="Career Path" icon={TrendingUp}>
            <Link
              href="/career-path-project"
              onClick={onNavigate}
              className="flex items-center px-3 py-2 text-xs font-medium text-9e-action dark:text-9e-air hover:underline"
            >
              ดูทั้งหมด →
            </Link>
            {cpRows.map((cp) => (
              <Link
                key={cp.href}
                href={cp.href}
                onClick={onNavigate}
                className={rowClass}
              >
                <span>{cp.label}</span>
              </Link>
            ))}
          </MobileSub>

          {/* TNHS */}
          <MobileSub label="TNHS" icon={ExternalLink}>
            {tnhsCourses.length > 0 ? (
              tnhsCourses.map((c) => (
                <a
                  key={c._id}
                  href={c.external_url || '#'}
                  target={c.external_url ? '_blank' : undefined}
                  rel={c.external_url ? 'noopener noreferrer' : undefined}
                  onClick={onNavigate}
                  className="flex items-center justify-between gap-3 rounded-9e-sm px-3 py-2 text-sm text-[var(--text-primary)] transition-colors duration-9e-micro ease-9e hover:bg-[var(--surface-muted)] hover:text-9e-action dark:hover:text-9e-air"
                >
                  <span>{c.course_name}</span>
                  <ExternalLink className="h-3.5 w-3.5 flex-none text-[var(--text-muted)]" strokeWidth={1.75} />
                </a>
              ))
            ) : (
              <p className="px-3 py-2 text-sm text-[var(--text-muted)]">ยังไม่มีหลักสูตร</p>
            )}
          </MobileSub>

          {/* Masterclass — "ดูทั้งหมด" leads the group, matching Career Path
              above and the desktop mega menu's header row. */}
          <MobileSub label="Masterclass" icon={GraduationCap}>
            <Link
              href="/masterclass"
              onClick={onNavigate}
              className="flex items-center px-3 py-2 text-xs font-medium text-9e-action dark:text-9e-air hover:underline"
            >
              ดูทั้งหมด →
            </Link>
            {navMasterclasses.length > 0 ? (
              navMasterclasses.slice(0, 3).map((c) => (
                <Link
                  key={String(c._id)}
                  href={`/masterclass/${c.slug}`}
                  onClick={onNavigate}
                  className={rowClass}
                >
                  <span className="line-clamp-2">{c.title_th}</span>
                </Link>
              ))
            ) : (
              <p className="px-3 py-2 text-sm text-[var(--text-muted)]">ยังไม่มี Masterclass</p>
            )}
          </MobileSub>

          {/* หลักสูตรออนไลน์ */}
          <MobileSub label="หลักสูตรออนไลน์" icon={Monitor}>
            {navOnlineCourses.length > 0 ? (
              navOnlineCourses.map((c) => (
                <a
                  key={c._id}
                  href={c.course_url || siteConfig.academyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onNavigate}
                  className={rowClass}
                >
                  <span className="line-clamp-2">{c.course_name}</span>
                </a>
              ))
            ) : (
              <p className="px-3 py-2 text-sm text-[var(--text-muted)]">ยังไม่มีคอร์สแนะนำ</p>
            )}
            <a
              href={siteConfig.academyUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onNavigate}
              className="flex items-center px-3 py-2 text-xs font-medium text-9e-action dark:text-9e-air hover:underline"
            >
              ดูทั้งหมด →
            </a>
          </MobileSub>
        </div>
      )}
    </div>
  );
}
