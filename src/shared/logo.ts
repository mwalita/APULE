/**
 * The APULE logo, drawn as SVG: a steering wheel gripped by two hands, with the "APULE / DRIVING SCHOOL" wordmark.
 * This module is the single source of truth. The app draws it inline, and `npm run logo` writes the
 * standalone .svg files and renders the .png icons from it.
 */

export const BRAND_BLUE = '#2D4FE0';
/** Navy that marks the Server app (the Workstation app uses BRAND_BLUE). */
export const SERVER_NAVY = '#0B1F66';

// Wheel geometry on a 512 x 512 artboard
const CX = 256;
const CY = 270;
const R = 140; // rim centre-line radius
const RIM = 34; // rim thickness
/** Visible bounds of the mark on its artboard (used to lay out the full logo). */
const MARK_BOX = { x: 18, y: 111, w: 476, h: 316 };

/**
 * The mark's shapes (no <svg> wrapper), on a 512 x 512 artboard.
 * fg = colour of the wheel and hands; cut = colour of the finger and cuff lines (normally the background colour).
 */
export function markShapes(fg: string, cut: string): string {
  // Left hand, drawn in a local frame centred on the rim at 10 o'clock:
  //   +x points away from the wheel centre, +y runs along the rim towards 12 o'clock.
  // The fist covers the rim, the finger lines face the wheel centre, the forearm runs down outside the rim.
  const hand = `
    <path d="M 4 -36 L 50 -36 L 40 -150 Q 38 -166 22 -166 L -8 -166 Q -24 -166 -22 -150 Z" fill="${fg}"/>
    <path d="M -18 -132 L 40 -132" stroke="${cut}" stroke-width="10" stroke-linecap="round"/>
    <rect x="-40" y="-56" width="84" height="112" rx="32" fill="${fg}"/>
    <path d="M -34 -26 H -8 M -36 2 H -8 M -34 30 H -8" stroke="${cut}" stroke-width="9" stroke-linecap="round"/>
    <path d="M 20 52 Q 6 76 -22 62" stroke="${fg}" stroke-width="24" stroke-linecap="round" fill="none"/>`;
  const a = (140 * Math.PI) / 180; // 10 o'clock
  const place = `translate(${(CX + R * Math.cos(a)).toFixed(1)} ${(CY - R * Math.sin(a)).toFixed(1)}) rotate(-140)`;
  return `
  <g fill="none" stroke="${fg}">
    <circle cx="${CX}" cy="${CY}" r="${R}" stroke-width="${RIM}"/>
    <path d="M ${CX - R} ${CY} H ${CX + R} M ${CX} ${CY} V ${CY + R}" stroke-width="30" stroke-linecap="round"/>
    <circle cx="${CX}" cy="${CY}" r="42" fill="${fg}" stroke="none"/>
    <circle cx="${CX}" cy="${CY}" r="16" fill="${cut}" stroke="none"/>
  </g>
  <g transform="${place}">${hand}</g>
  <g transform="translate(512 0) scale(-1 1)"><g transform="${place}">${hand}</g></g>`;
}

export interface LogoColours {
  /** wheel, hands and text */
  fg?: string;
  /** finger/cuff lines; defaults to the background (or brand blue when transparent) */
  cut?: string;
  /** background square; omit for transparent */
  bg?: string | null;
  /** corner radius of the background square */
  radius?: number;
}

const WORDMARK_FONT = "'Montserrat', 'Arial Black', 'Segoe UI Black', 'Roboto', Arial, sans-serif";

/** Just the steering-wheel mark (for app bars, icons, favicons). */
export function markSvg({ fg = '#FFFFFF', cut, bg = null, radius = 0 }: LogoColours = {}): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="APULE Driving School">
  ${bg ? `<rect width="512" height="512" rx="${radius}" fill="${bg}"/>` : ''}
  ${markShapes(fg, cut ?? bg ?? BRAND_BLUE)}
</svg>
`;
}

/** The full logo: mark above "APULE" and "DRIVING SCHOOL", on a 512 x 512 artboard (like the original artwork). */
export function logoSvg({ fg = '#FFFFFF', cut, bg = null, radius = 0 }: LogoColours = {}): string {
  const s = 0.62;
  const tx = 256 - (MARK_BOX.x + MARK_BOX.w / 2) * s;
  const ty = 66 - MARK_BOX.y * s;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="APULE Driving School">
  ${bg ? `<rect width="512" height="512" rx="${radius}" fill="${bg}"/>` : ''}
  <g transform="translate(${tx.toFixed(1)} ${ty.toFixed(1)}) scale(${s})">${markShapes(fg, cut ?? bg ?? BRAND_BLUE)}</g>
  <text x="256" y="370" text-anchor="middle" fill="${fg}" font-family="${WORDMARK_FONT}" font-weight="900" letter-spacing="2"><tspan font-size="112">A</tspan><tspan font-size="92">PULE</tspan></text>
  <text x="256" y="432" text-anchor="middle" fill="${fg}" font-family="${WORDMARK_FONT}" font-weight="800" font-size="38" letter-spacing="3">DRIVING SCHOOL</text>
</svg>
`;
}
