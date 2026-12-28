import {
  CartesianGrid,
  Brush,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type DotItemDotProps,
} from "recharts";
import { RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";
import { buildLineChartRows, type LineChartBrushRange } from "./lineChartData";
import { RemoteDataState } from "./RemoteDataState";

export type LinePoint = {
  condition?: "static" | "dynamic" | "unknown";
  label: string;
  timestamp?: number;
  value: number;
};

export type LineSeries = {
  source?: "api" | "manual";
  color: string;
  connectNulls?: boolean;
  conditionPointColors?: Partial<Record<"static" | "dynamic" | "unknown", string>>;
  label: string;
  markerShape?: "circle" | "square";
  points: LinePoint[];
  showDots?: boolean;
  strokeDasharray?: string;
  unit?: string;
  yAxisId?: "primary" | "secondary";
};

type SimpleLineChartProps = {
  xAxisLabel?: string;
  labelEvery?: number;
  maxValue: number;
  minValue: number;
  mode?: "linear" | "step";
  dotRadius?: number;
  primaryAxisLabel?: string;
  primaryAxisReversed?: boolean;
  series: LineSeries[];
  showDots?: boolean;
  fillDots?: boolean;
  showBrush?: boolean;
  brushRange?: LineChartBrushRange;
  onBrushRangeChange?: (range: LineChartBrushRange) => void;
  secondaryMaxValue?: number;
  secondaryMinValue?: number;
  secondaryAxisLabel?: string;
  secondaryAxisReversed?: boolean;
  unit: string;
  xLabelAngle?: number;
};


export function SimpleLineChart({
  xAxisLabel = "Fecha",
  labelEvery = 1,
  maxValue,
  minValue,
  mode = "linear",
  dotRadius = 2,
  primaryAxisLabel,
  primaryAxisReversed = false,
  series,
  showDots = true,
  fillDots = false,
  showBrush = false,
  brushRange,
  onBrushRangeChange,
  secondaryMaxValue,
  secondaryMinValue,
  secondaryAxisLabel,
  secondaryAxisReversed = false,
  unit,
  xLabelAngle = 0,
}: SimpleLineChartProps) {
  const rows = useMemo(() => buildLineChartRows(series), [series]);
  const [brushRevision, setBrushRevision] = useState(0);
  if (!rows.length) {
    return (
      <RemoteDataState
        className="is-chart"
        tone="empty"
        title="No hay mediciones para esta selección"
        message="La última consulta no devolvió datos para el período seleccionado."
      />
    );
  }
  const rowCount = rows.length;
  const brushStart = brushRange?.startIndex ?? 0;
  const brushEnd = brushRange?.endIndex ?? rowCount - 1;
  const isZoomed = brushStart !== 0 || brushEnd !== rowCount - 1;
  const hasRotatedLabels = xLabelAngle !== 0;
  const showXAxisTitle = !hasRotatedLabels && xAxisLabel.trim().length > 0;
  const hasSecondaryAxis = series.some((item) => item.yAxisId === "secondary");

  return (
    <div className="simple-chart">
      {showBrush && rowCount > 1 && onBrushRangeChange && (
        <div className="well-chart-range-actions">
          <button type="button" className="secondary-button" disabled={!isZoomed} onClick={() => {
            setBrushRevision((revision) => revision + 1);
            onBrushRangeChange({ startIndex: 0, endIndex: rowCount - 1 });
          }}>
            <RotateCcw size={14} aria-hidden="true" />
            Restablecer rango
          </button>
        </div>
      )}
      <div className="simple-chart-recharts-shell">
        <ResponsiveContainer height={showBrush ? 382 : 338} width="100%">
          <LineChart data={rows} margin={{ bottom: showBrush ? 42 : hasRotatedLabels ? 18 : 22, left: 8, right: hasSecondaryAxis ? 18 : 8, top: 12 }}>
            <CartesianGrid stroke="hsl(210 18% 89%)" strokeDasharray="3 3" vertical={false} />
            <XAxis
              angle={xLabelAngle}
              dataKey="label"
              height={hasRotatedLabels ? 56 : 42}
              interval={0}
              minTickGap={8}
              tick={{ fill: "hsl(215 14% 50%)", fontSize: 11 }}
              tickFormatter={(value: string, index: number) =>
                index % labelEvery === 0 || index === rowCount - 1 ? value : ""
              }
              tickLine={false}
              axisLine={{ stroke: "hsl(210 18% 84%)" }}
              textAnchor={hasRotatedLabels ? "end" : "middle"}
              label={
                showXAxisTitle
                  ? {
                      value: xAxisLabel,
                      position: "insideBottom",
                      dy: 10,
                      style: { fill: "hsl(215 14% 50%)", fontSize: 11 },
                    }
                  : undefined
              }
            />
            <YAxis
              yAxisId="primary"
              axisLine={{ stroke: "hsl(210 18% 84%)" }}
              domain={[minValue, maxValue]}
              reversed={primaryAxisReversed}
              tick={{ fill: "hsl(215 14% 50%)", fontSize: 11 }}
              tickFormatter={(value: number) => value.toFixed(1)}
              tickLine={false}
              width={46}
              label={primaryAxisLabel || unit ? {
                value: primaryAxisLabel ?? unit,
                angle: -90,
                position: "insideLeft",
                dx: -5,
                style: { fill: "hsl(215 14% 50%)", fontSize: 11 },
              } : undefined}
            />
            {hasSecondaryAxis && (
              <YAxis
                yAxisId="secondary"
                orientation="right"
                axisLine={{ stroke: "hsl(210 18% 84%)" }}
                domain={[secondaryMinValue ?? minValue, secondaryMaxValue ?? maxValue]}
                reversed={secondaryAxisReversed}
                tick={{ fill: "hsl(215 14% 50%)", fontSize: 11 }}
                tickFormatter={(value: number) => value.toFixed(1)}
                tickLine={false}
                width={secondaryAxisLabel ? 76 : 54}
                label={secondaryAxisLabel ? {
                  value: secondaryAxisLabel,
                  angle: 90,
                  position: "insideRight",
                  dx: 5,
                  style: { fill: "hsl(215 14% 50%)", fontSize: 11 },
                } : undefined}
              />
            )}
            <Tooltip
              animationDuration={150}
              contentStyle={{
                background: "hsl(0 0% 100%)",
                border: "1px solid hsl(210 18% 84%)",
                borderRadius: "8px",
                boxShadow: "0 8px 16px rgba(16, 44, 92, 0.14)",
                fontSize: "12px",
              }}
              cursor={{ stroke: "hsl(215 38% 68%)", strokeDasharray: "3 3" }}
              formatter={(value, name) => {
                const seriesUnit = series.find((item) => item.label === String(name))?.unit ?? unit;
                return [
                  `${Number(value ?? 0).toFixed(2)}${seriesUnit ? ` ${seriesUnit}` : ""}`,
                  String(name),
                ];
              }}
              labelStyle={{ color: "hsl(215 14% 40%)", fontWeight: 600 }}
            />
            <Legend
              align="center"
              height={24}
              iconType="plainline"
              verticalAlign="bottom"
              wrapperStyle={{ bottom: 0, fontSize: 10, transform: "translateY(12px)" }}
            />
            {series.map((item, index) => (
              <Line
                key={item.label}
                yAxisId={item.yAxisId ?? "primary"}
                activeDot={{ r: 4 }}
                animationBegin={index * 120}
                animationDuration={780}
                connectNulls={item.connectNulls ?? false}
                dataKey={item.label}
                dot={!(showDots || item.showDots)
                  ? false
                  : item.conditionPointColors
                  ? (dotProps: DotItemDotProps) => {
                      if (typeof dotProps.cx !== "number" || typeof dotProps.cy !== "number") {
                        return null;
                      }
                      const conditionKey = typeof dotProps.dataKey === "string"
                        ? `${dotProps.dataKey}__condition`
                        : "";
                      const conditionValue: unknown = conditionKey
                        ? dotProps.payload?.[conditionKey]
                        : undefined;
                      const condition = conditionValue === "static" || conditionValue === "dynamic"
                        ? conditionValue
                        : "unknown";
                      const fill = item.conditionPointColors?.[condition] ?? item.color;
                      return item.markerShape === "square"
                        ? <rect
                            height={dotRadius * 2}
                            width={dotRadius * 2}
                            x={dotProps.cx - dotRadius}
                            y={dotProps.cy - dotRadius}
                            fill={fill}
                            stroke={item.color}
                            strokeWidth={1.5}
                          />
                        : <circle
                            cx={dotProps.cx}
                            cy={dotProps.cy}
                            r={dotRadius}
                            fill={fill}
                            stroke={item.color}
                            strokeWidth={1.5}
                          />;
                    }
                  : item.markerShape === "square"
                  ? (dotProps: DotItemDotProps) => {
                      if (typeof dotProps.cx !== "number" || typeof dotProps.cy !== "number") {
                        return null;
                      }
                      return <rect
                        height={dotRadius * 2}
                        width={dotRadius * 2}
                        x={dotProps.cx - dotRadius}
                        y={dotProps.cy - dotRadius}
                        fill={item.color}
                        stroke={item.color}
                        strokeWidth={1.5}
                      />;
                    }
                  : {
                      r: dotRadius,
                      ...(fillDots ? { fill: item.color, stroke: item.color } : {}),
                    }}
                isAnimationActive={!showBrush}
                name={item.label}
                stroke={item.color}
                strokeDasharray={item.strokeDasharray}
                strokeWidth={2.2}
                type={mode === "step" ? "stepAfter" : "monotone"}
              />
            ))}
            {showBrush && rows.length > 1 && (
              <Brush
                key={brushRevision}
                ariaLabel="Límite del rango visible"
                className="well-chart-brush"
                dataKey="label"
                startIndex={onBrushRangeChange ? brushStart : undefined}
                endIndex={onBrushRangeChange ? brushEnd : undefined}
                onChange={onBrushRangeChange ? ({ startIndex, endIndex }) => {
                  if (startIndex !== undefined && endIndex !== undefined &&
                    (startIndex !== brushStart || endIndex !== brushEnd)) {
                    onBrushRangeChange({ startIndex, endIndex });
                  }
                } : undefined}
                fill="var(--chart-range-fill)"
                height={26}
                stroke="var(--chart-range-stroke)"
                travellerWidth={10}
                tickFormatter={(value) => String(value)}
              />
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
