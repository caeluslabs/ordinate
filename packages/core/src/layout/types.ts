import type { Format } from '../api/ordinate-api.js';
import type { NormalizedTitle } from '../normalize/types.js';

export type ResolvedAxisTicks =
  | { readonly kind: 'category'; readonly ticks: readonly string[] }
  | {
      readonly kind: 'time';
      readonly domain: readonly [Date, Date];
      readonly ticks: readonly Date[];
    }
  | {
      readonly kind: 'linear';
      readonly domain: readonly [number, number];
      readonly ticks: readonly number[];
    }
  | {
      readonly kind: 'log';
      readonly domain: readonly [number, number];
      readonly ticks: readonly number[];
    };

export interface ResolvedAxisMeta {
  readonly ticks: ResolvedAxisTicks;
  readonly format: Format | undefined;
  readonly labels: readonly string[];
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Padding {
  readonly top?: number;
  readonly right?: number;
  readonly bottom?: number;
  readonly left?: number;
}

export interface LayoutTypography {
  readonly fontFamily?: string;
  readonly titleSize?: number;
  readonly subtitleSize?: number;
  readonly axisTitleSize?: number;
  readonly tickSize?: number;
  readonly legendSize?: number;
}

export interface LayoutAxisInput {
  readonly id: string;
  readonly position: 'left' | 'right' | 'top' | 'bottom';
  readonly labels: readonly string[];
  readonly title?: string;
}

export interface LayoutLegendInput {
  readonly position: 'top' | 'bottom' | 'left' | 'right';
  readonly scope?: 'series' | 'slices';
  readonly items: readonly string[];
  /** Optional stable ids parallel to `items` for interactive toggling and color lookup. */
  readonly ids?: readonly string[];
}

export interface LayoutInput {
  readonly width: number;
  readonly height: number;
  readonly padding?: number | Padding;
  readonly title?: NormalizedTitle;
  readonly subtitle?: NormalizedTitle;
  readonly axes?: readonly LayoutAxisInput[];
  readonly legend?: LayoutLegendInput;
  readonly sliderHeight?: number;
  readonly typography?: LayoutTypography;
}

export interface TitleLayout {
  readonly text: string;
  readonly align: 'left' | 'center' | 'right';
  readonly x: number;
  readonly y: number;
  readonly box: Rect;
}

export interface AxisLayout {
  readonly id: string;
  readonly position: 'left' | 'right' | 'top' | 'bottom';
  readonly box: Rect;
  readonly titlePos?: { readonly x: number; readonly y: number; readonly rotated: boolean };
  readonly maxLabelWidth: number;
  readonly maxLabelHeight: number;
}

export interface LegendItemLayout {
  readonly id?: string;
  readonly label: string;
  /** Optional shortened text for painting. Keep the full label for accessible controls. */
  readonly displayLabel?: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface LegendLayout {
  readonly position: 'top' | 'bottom' | 'left' | 'right';
  readonly scope?: 'series' | 'slices';
  readonly box: Rect;
  readonly items: readonly LegendItemLayout[];
}

export interface ChartLayout {
  readonly width: number;
  readonly height: number;
  readonly title?: TitleLayout;
  readonly subtitle?: TitleLayout;
  readonly legend?: LegendLayout;
  readonly slider?: Rect;
  readonly axes: ReadonlyMap<string, AxisLayout>;
  readonly plot: Rect;
  readonly targetTicks?: number;
  readonly resolvedAxes?: ReadonlyMap<string, ResolvedAxisMeta>;
  readonly axisFormats?: ReadonlyMap<string, Format | undefined>;
}
