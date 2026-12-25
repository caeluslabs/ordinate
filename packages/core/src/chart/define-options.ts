import type {
  BoxplotSummary,
  BulletItem,
  CalendarDatum,
  CandlestickDatum,
  ChordData,
  DumbbellDatum,
  ErrorBarDatum,
  FullOptions,
  GanttTask,
  GaugeData,
  HierarchyNode,
  MapData,
  MarimekkoColumn,
  NetworkData,
  NumericData,
  ParallelDatum,
  PieData,
  PointData,
  RangePointData,
  SankeyData,
  ShorthandOptions,
  StreamgraphData,
  TimelineEvent,
  VennSet,
  WaterfallItem,
} from '../api/ordinate-api.js';

export type InferData<Row> = {
  data?:
    | readonly Row[]
    | NumericData
    | PointData
    | PieData
    | RangePointData
    | readonly CandlestickDatum[]
    | readonly WaterfallItem[]
    | readonly (readonly number[])[]
    | readonly BoxplotSummary[]
    | readonly BulletItem[]
    | readonly CalendarDatum[]
    | readonly GanttTask[]
    | readonly ErrorBarDatum[]
    | readonly DumbbellDatum[]
    | readonly ParallelDatum[]
    | NetworkData
    | ChordData
    | readonly TimelineEvent[]
    | StreamgraphData
    | readonly MarimekkoColumn[]
    | readonly VennSet[]
    | HierarchyNode
    | SankeyData
    | GaugeData
    | MapData;
};

/** Typed helper for defining and inferring chart options (identity at runtime). */
export function defineOptions<
  Row = never,
  const A extends string = never,
  const I extends string = string,
>(options: FullOptions<Row, A, I>): FullOptions<Row, A, I>;
export function defineOptions<
  Row = never,
  const A extends string = never,
  const I extends string = string,
>(options: ShorthandOptions<Row, A, I> & InferData<Row>): ShorthandOptions<Row, A, I>;
export function defineOptions<T>(options: T): T {
  return options;
}
