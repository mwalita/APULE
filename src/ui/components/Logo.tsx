import { Box, type SxProps } from '@mui/material';
import { useMemo } from 'react';
import { BRAND_BLUE, logoSvg, markSvg } from '../../shared/logo.ts';

type Variant = 'white' | 'blue' | 'tile';

const colours = (variant: Variant, bg?: string) =>
  variant === 'white'
    ? { fg: '#FFFFFF', cut: bg ?? BRAND_BLUE }
    : variant === 'blue'
      ? { fg: bg ?? BRAND_BLUE, cut: '#FFFFFF' }
      : { bg: bg ?? BRAND_BLUE, radius: 112 };

/** The steering-wheel mark. The markup is our own constant SVG (no user input), so inlining it is safe. */
export function ApuleMark({ size = 40, variant = 'white', bg, sx }: { size?: number; variant?: Variant; bg?: string; sx?: SxProps }) {
  const html = useMemo(() => markSvg(colours(variant, bg)), [variant, bg]);
  return <Box aria-label="APULE" sx={{ width: size, height: size, lineHeight: 0, flexShrink: 0, '& svg': { width: '100%', height: '100%' }, ...sx }} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** The full logo with "APULE / DRIVING SCHOOL". */
export function ApuleLogo({ size = 160, variant = 'white', bg, sx }: { size?: number; variant?: Variant; bg?: string; sx?: SxProps }) {
  const html = useMemo(() => logoSvg(colours(variant, bg)), [variant, bg]);
  return <Box aria-label="APULE Driving School" sx={{ width: size, height: size, lineHeight: 0, flexShrink: 0, '& svg': { width: '100%', height: '100%' }, ...sx }} dangerouslySetInnerHTML={{ __html: html }} />;
}
