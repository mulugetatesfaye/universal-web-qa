import type { Viewport } from '@uwqa/schemas';

export interface ResponsiveOffender {
  selector: string;
  overflowPx: number;
}

export interface ResponsiveProbe {
  viewportWidth: number;
  scrollWidth: number;
  horizontalOverflowPx: number;
  hasViewportMeta: boolean;
  viewportMeta?: string;
  offenders: ResponsiveOffender[];
}

export interface ResponsivePageCheck {
  url: string;
  viewport: Viewport;
  probe?: ResponsiveProbe;
  error?: string;
}
