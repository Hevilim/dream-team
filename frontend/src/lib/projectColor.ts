/**
 * Project colours come from the API as any hex. The first palette contained indigo and violet,
 * which the identity no longer uses; projects that still carry them (including the server's
 * default colour) are shown in the closest colour of the current palette.
 */
const LEGACY: Record<string, string> = {
  '#6366f1': '#2f6fde',
  '#8b5cf6': '#0e9aa7',
};

export function projectColor(color: string | null | undefined): string {
  if (!color) return '#2f6fde';
  return LEGACY[color.toLowerCase()] ?? color;
}
