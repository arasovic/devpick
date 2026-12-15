import { useState, useRef, useEffect, useCallback, useId } from "react";
import { formatNumber } from "../lib/format";

interface DataPoint {
  month: string;
  downloads: number;
}

interface Series {
  name: string;
  color: string;
  data: DataPoint[];
}

interface Props {
  series: Series[];
}

function fmtMonth(month: string): string {
  const d = new Date(month + "T00:00:00");
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

function fmtAxisLabel(month: string, showYear: boolean): string {
  const d = new Date(month + "T00:00:00");
  const m = d.toLocaleDateString("en-US", { month: "short" });
  return showYear ? `${m} ${d.getFullYear()}` : m;
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);

  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);

    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);

  return matches;
}

export default function DownloadChart({ series }: Props) {
  const [hovered, setHovered] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const titleId = useId();
  const descId = useId();
  const tooltipId = useId();
  const compact = useMediaQuery("(max-width: 640px)");
  const layout = {
    width: compact ? 360 : 800,
    height: compact ? 280 : 300,
    pad: compact
      ? { top: 18, right: 12, bottom: 38, left: 46 }
      : { top: 20, right: 20, bottom: 40, left: 60 },
    maxXLabels: compact ? 3 : 6,
    tickFractions: compact ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1],
    axisFontSize: compact ? 10.5 : 11,
    lineWidth: compact ? 2.25 : 2.5,
  };
  const W = layout.width;
  const H = layout.height;
  const PAD = layout.pad;
  const CW = W - PAD.left - PAD.right;
  const CH = H - PAD.top - PAD.bottom;

  const monthSet = new Set<string>();
  for (const s of series) for (const d of s.data) monthSet.add(d.month);
  const months = [...monthSet].sort();

  const seriesMaps = series.map((s) => {
    const map = new Map<string, number>();
    for (const d of s.data) map.set(d.month, d.downloads);
    return map;
  });

  const maxVal = Math.max(...series.flatMap((s) => s.data.map((d) => d.downloads)), 1);

  const x = (i: number) => PAD.left + (i / (months.length - 1)) * CW;
  const y = (v: number) => PAD.top + CH - (v / maxVal) * CH;

  const yTicks = layout.tickFractions.map((f) => ({
    value: Math.round(maxVal * f),
    y: y(maxVal * f),
  }));

  const labelStep = Math.max(1, Math.ceil((months.length - 1) / (layout.maxXLabels - 1)));

  const calcIndex = useCallback(
    (clientX: number, svg: SVGSVGElement) => {
      const rect = svg.getBoundingClientRect();
      const svgX = ((clientX - rect.left) / rect.width) * W;
      return Math.max(
        0,
        Math.min(months.length - 1, Math.round(((svgX - PAD.left) / CW) * (months.length - 1)))
      );
    },
    [CW, PAD.left, W, months.length]
  );

  const calcIndexFromSvg = useCallback(
    (clientX: number) => {
      const svg = svgRef.current;
      if (!svg) return null;
      return calcIndex(clientX, svg);
    },
    [calcIndex]
  );

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const handleTouch = (e: TouchEvent) => {
      const idx = calcIndexFromSvg(e.touches[0].clientX);
      if (idx !== null) setHovered(idx);
    };
    svg.addEventListener("touchstart", handleTouch, { passive: true });
    svg.addEventListener("touchmove", handleTouch, { passive: true });
    const handleTouchEnd = () => setHovered(null);
    svg.addEventListener("touchend", handleTouchEnd);
    svg.addEventListener("touchcancel", handleTouchEnd);
    return () => {
      svg.removeEventListener("touchstart", handleTouch);
      svg.removeEventListener("touchmove", handleTouch);
      svg.removeEventListener("touchend", handleTouchEnd);
      svg.removeEventListener("touchcancel", handleTouchEnd);
    };
  }, [calcIndexFromSvg]);

  if (months.length < 2) return null;

  const ariaLabel = `Download trends for ${series.map((s) => s.name).join(" and ")}`;
  const ariaDescription = `${series.length} download series from ${fmtMonth(months[0])} to ${fmtMonth(months[months.length - 1])}. Use left and right arrow keys to inspect monthly values.`;
  const hoveredSummary =
    hovered !== null
      ? `${fmtMonth(months[hovered])}: ${[...series]
          .map((s, si) => `${s.name} ${formatNumber(seriesMaps[si].get(months[hovered]) ?? 0)}`)
          .join(", ")}`
      : undefined;

  const tooltipLeft = hovered !== null ? (x(hovered) / W) * 100 : 0;
  const tooltipTransform =
    tooltipLeft < 15
      ? "translateX(0)"
      : tooltipLeft > 85
        ? "translateX(-100%)"
        : "translateX(-50%)";

  return (
    <div className="relative aspect-[9/7] sm:aspect-[8/3]" style={{ cursor: "crosshair" }}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="h-full w-full"
        style={{ touchAction: "pan-y" }}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-roledescription="line chart"
        aria-labelledby={`${titleId} ${descId}`}
        aria-describedby={hoveredSummary ? tooltipId : undefined}
        tabIndex={0}
        onFocus={(e) => {
          if (e.currentTarget.matches(":focus-visible"))
            setHovered((current) => current ?? months.length - 1);
        }}
        onBlur={() => setHovered(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") {
            e.preventDefault();
            setHovered((current) => Math.max(0, (current ?? months.length - 1) - 1));
          } else if (e.key === "ArrowRight") {
            e.preventDefault();
            setHovered((current) => Math.min(months.length - 1, (current ?? 0) + 1));
          } else if (e.key === "Home") {
            e.preventDefault();
            setHovered(0);
          } else if (e.key === "End") {
            e.preventDefault();
            setHovered(months.length - 1);
          } else if (e.key === "Escape") {
            setHovered(null);
          }
        }}
      >
        <title id={titleId}>{ariaLabel}</title>
        <desc id={descId}>{ariaDescription}</desc>

        <defs>
          {series.map((s, i) => (
            <linearGradient key={i} id={`area-${i}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity={0.15} />
              <stop offset="100%" stopColor={s.color} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>

        {yTicks.map((t) => (
          <g key={t.value} style={{ pointerEvents: "none" }}>
            <line
              x1={PAD.left}
              y1={t.y}
              x2={W - PAD.right}
              y2={t.y}
              stroke="currentColor"
              strokeOpacity={0.08}
            />
            <text
              x={PAD.left - 8}
              y={t.y + 4}
              textAnchor="end"
              fill="currentColor"
              fillOpacity={0.4}
              fontSize={layout.axisFontSize}
              fontFamily="var(--font-mono)"
            >
              {formatNumber(t.value)}
            </text>
          </g>
        ))}

        {months.map((m, i) => {
          const isLast = i === months.length - 1;
          const isFirst = i === 0;
          const isStep = i % labelStep === 0;
          const tooCloseToLast = !isLast && months.length - 1 - i < Math.ceil(labelStep / 2);
          if (!isFirst && !isLast && !isStep) return null;
          if (tooCloseToLast) return null;
          return (
            <text
              key={m}
              x={x(i)}
              y={H - 8}
              textAnchor={isFirst ? "start" : isLast ? "end" : "middle"}
              fill="currentColor"
              fillOpacity={0.4}
              fontSize={layout.axisFontSize}
              fontFamily="var(--font-mono)"
              style={{ pointerEvents: "none" }}
            >
              {fmtAxisLabel(m, isFirst || isLast)}
            </text>
          );
        })}

        {series.map((s, si) => {
          const pts: string[] = [];
          months.forEach((m, i) => {
            const val = seriesMaps[si].get(m);
            if (val != null) pts.push(`${x(i)},${y(val)}`);
          });
          if (pts.length === 0) return null;
          const firstIdx = months.findIndex((m) => seriesMaps[si].has(m));
          const lastIdx =
            months.length - 1 - [...months].reverse().findIndex((m) => seriesMaps[si].has(m));
          return (
            <g key={s.name} style={{ pointerEvents: "none" }}>
              <path
                d={`M${x(firstIdx)},${PAD.top + CH} L${pts.join(" L")} L${x(lastIdx)},${PAD.top + CH} Z`}
                fill={`url(#area-${si})`}
              />
              <path
                d={`M${pts.join(" L")}`}
                fill="none"
                stroke={s.color}
                strokeWidth={layout.lineWidth}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </g>
          );
        })}

        {hovered !== null && (
          <g style={{ pointerEvents: "none" }}>
            <line
              x1={x(hovered)}
              y1={PAD.top}
              x2={x(hovered)}
              y2={PAD.top + CH}
              stroke="currentColor"
              strokeOpacity={0.15}
              strokeDasharray="4,4"
            />
            {series.map((s, si) => {
              const val = seriesMaps[si].get(months[hovered]);
              return val != null ? (
                <circle key={s.name} cx={x(hovered)} cy={y(val)} r={5} fill={s.color} />
              ) : null;
            })}
          </g>
        )}

        <rect
          x={PAD.left}
          y={PAD.top}
          width={CW}
          height={CH}
          fill="transparent"
          style={{ pointerEvents: "all" }}
          onPointerMove={(e) => {
            const svg = e.currentTarget.ownerSVGElement;
            if (svg && e.pointerType !== "touch") setHovered(calcIndex(e.clientX, svg));
          }}
          onMouseLeave={() => setHovered(null)}
        />
      </svg>

      {hovered !== null && (
        <div
          id={tooltipId}
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute z-10 border border-rule-strong dark:border-bone bg-lab text-ink dark:bg-coal dark:text-bone px-3 py-2 type-mono text-[11px]"
          style={{
            left: `${tooltipLeft}%`,
            top: "0",
            transform: tooltipTransform,
          }}
        >
          <div className="mb-1 opacity-50 whitespace-nowrap">{fmtMonth(months[hovered])}</div>
          {[...series]
            .map((s, si) => ({ ...s, dlVal: seriesMaps[si].get(months[hovered]) ?? 0 }))
            .sort((a, b) => b.dlVal - a.dlVal)
            .map((s) => (
              <div key={s.name} className="flex items-center gap-2 whitespace-nowrap">
                <span className="h-2 w-2 shrink-0" style={{ backgroundColor: s.color }} />
                <span className="opacity-60">{s.name}:</span>
                <span className="type-mono-strong ml-auto">{formatNumber(s.dlVal)}</span>
              </div>
            ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
        {series.map((s) => (
          <div key={s.name} className="flex items-center gap-1.5 type-mono text-[12px]">
            <span className="h-2.5 w-2.5" style={{ backgroundColor: s.color }} />
            <span className="text-mute dark:text-mute-dark">{s.name}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
