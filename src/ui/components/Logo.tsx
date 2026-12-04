import { Box, type SxProps } from '@mui/material';
import { useMemo } from 'react';
import { BRAND_BLUE, logoSvg, markSvg } from '../../shared/logo.ts';
import { useApi } from '../util.tsx';

type Variant = 'white' | 'blue' | 'tile';

const colours = (variant: Variant, bg?: string) =>
  variant === 'white'
    ? { fg: '#FFFFFF', cut: bg ?? BRAND_BLUE }
    : variant === 'blue'
      ? { fg: bg ?? BRAND_BLUE, cut: '#FFFFFF' }
      : { bg: bg ?? BRAND_BLUE, radius: 112 };

export interface Branding {
  schoolName: string;
  /** data: URL of the logo uploaded in Settings, or null for the built-in APULE logo */
  logo: string | null;
}

/** School name and logo (public endpoint; refreshed live when Settings change). */
export function useBranding(): Branding | undefined {
  return useApi<Branding>(['settings', 'branding'], '/api/branding', { staleTime: 5 * 60_000, meta: { silent: true } }).data;
}

/** An uploaded logo: shown whole on a white tile, so any colours stay readable on the blue bars and banners. */
function UploadedLogo({ src, size, tile, sx }: { src: string; size: number; tile: boolean; sx?: SxProps }) {
  return (
    <Box
      sx={{
        width: size,
        height: size,
        flexShrink: 0,
        lineHeight: 0,
        ...(tile ? { bgcolor: '#fff', borderRadius: `${Math.max(3, Math.round(size * 0.18))}px`, p: `${Math.max(1, Math.round(size * 0.08))}px`, boxSizing: 'border-box' } : {}),
        ...sx,
      }}
    >
      <img src={src} alt="School logo" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
    </Box>
  );
}

/** The school's mark: the uploaded logo, or the built-in steering wheel. The built-in markup is our own constant SVG (no user input), so inlining it is safe. */
export function ApuleMark({ size = 40, variant = 'white', bg, sx }: { size?: number; variant?: Variant; bg?: string; sx?: SxProps }) {
  const brand = useBranding();
  const html = useMemo(() => markSvg(colours(variant, bg)), [variant, bg]);
  if (brand?.logo) return <UploadedLogo src={brand.logo} size={size} tile={variant !== 'blue'} sx={sx} />;
  return <Box aria-label="APULE" sx={{ width: size, height: size, lineHeight: 0, flexShrink: 0, '& svg': { width: '100%', height: '100%' }, ...sx }} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** The full logo (built-in: mark with "APULE / DRIVING SCHOOL"). */
export function ApuleLogo({ size = 160, variant = 'white', bg, sx }: { size?: number; variant?: Variant; bg?: string; sx?: SxProps }) {
  const brand = useBranding();
  const html = useMemo(() => logoSvg(colours(variant, bg)), [variant, bg]);
  if (brand?.logo) return <UploadedLogo src={brand.logo} size={size} tile={variant !== 'blue'} sx={sx} />;
  return <Box aria-label="APULE Driving School" sx={{ width: size, height: size, lineHeight: 0, flexShrink: 0, '& svg': { width: '100%', height: '100%' }, ...sx }} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Reads a picture file, shrinks it to at most `max` pixels on the long side, and returns a data: URL. SVGs are kept as they are. */
export async function logoFileToDataUrl(file: File, max = 512): Promise<string> {
  const raw = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Could not read the file'));
    r.readAsDataURL(file);
  });
  if (file.type === 'image/svg+xml') return raw;
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error('That file is not a picture APULE can read. Use PNG, JPG, WEBP or SVG.'));
    i.src = raw;
  });
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * scale));
  c.height = Math.max(1, Math.round(img.naturalHeight * scale));
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/png'); // keeps transparency
}
