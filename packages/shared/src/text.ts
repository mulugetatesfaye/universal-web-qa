export function truncateText(text: string, maxChars: number, suffix = '…[truncated]'): string {
  if (maxChars < 0) return '';
  if (text.length <= maxChars) return text;
  const keep = Math.max(0, maxChars - suffix.length);
  return `${text.slice(0, keep)}${suffix}`;
}
