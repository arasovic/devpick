import { useState, useRef, useEffect, useCallback } from "react";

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

function fmtNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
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

const W = 800;
const H = 300;
const PAD = { top: 20, right: 20, bottom: 40, left: 60 };
const CW = W - PAD.left - PAD.right;
const CH = H - PAD.top - PAD.bottom;

export default function DownloadChart({ series }: Props) {
  const [hovered, setHovered] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const monthSet = new Set<string>();
  for (const s of series) for (const d of s.data) monthSet.add(d.month);
  const months = [...monthSet].sort();
  if (months.length < 2) return null;

  const seriesMaps = series.map((s) => {
    const map = new Map<string, number>();
    for (const d of s.data) map.set(d.month, d.downloads);
    return map;
  });

  const maxVal = Math.max(
    ...series.flatMap((s) => s.data.map((d) => d.downloads)),
    1,
  );

  const x = (i: number) => PAD.left + (i / (months.length - 1)) * CW;
  const y = (v: number) => PAD.top + CH - (v / maxVal) * CH;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => ({
    value: Math.round(maxVal * f),
    y: y(maxVal * f),
  }));

  const labelStep = Math.ceil(months.length / 6);

  const calcIndex = (clientX: number, svg: SVGSVGElement) => {
    const rect = svg.getBoundingClientRect();
    const svgX = ((clientX - rect.left) / rect.width) * W;
    return Math.max(
      0,
      Math.min(
        months.length - 1,
        Math.round(((svgX - PAD.left) / CW) * (months.length - 1)),
      ),
    );
  };

  const calcIndexFromSvg = useCallback(
    (clientX: number) => {
      const svg = svgRef.current;
      if (!svg) return null;
      return calcIndex(clientX, svg);
    },
    [months.length],
  );

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const handleTouch = (e: TouchEvent) => {
      e.preventDefault();
      const idx = calcIndexFromSvg(e.touches[0].clientX);
      if (idx !== null) setHovered(idx);
    };
    svg.addEventListener("touchstart", handleTouch, { passive: false });
    svg.addEventListener("touchmove", handleTouch, { passive: false });
    const handleTouchEnd = () => setHovered(null);
    svg.addEventListener("touchend", handleTouchEnd);
    return () => {
      svg.removeEventListener("touchstart", handleTouch);
      svg.removeEventListener("touchmove", handleTouch);
      svg.removeEventListener("touchend", handleTouchEnd);
    };
  }, [calcIndexFromSvg]);

  const ariaLabel = `Download trends for ${series.map((s) => s.name).join(" and ")}`;

  const tooltipLeft = hovered !== null ? (x(hovered) / W) * 100 : 0;
  const tooltipTransform =
    tooltipLeft < 15
      ? "translateX(0)"
      : tooltipLeft > 85
        ? "translateX(-100%)"
        : "translateX(-50%)";

  return (
    <div className="relative aspect-[8/3]">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={ariaLabel}
      >
        <title>{ariaLabel}</title>
        <defs>
          {series.map((s, i) => (
            <linearGradient
              key={i}
              id={`area-${i}`}
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop offset="0%" stopColor={s.color} stopOpacity={0.15} />
              <stop offset="100%" stopColor={s.color} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>

        {yTicks.map((t) => (
          <g key={t.value}>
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
              fontSize={11}
              fontFamily="var(--font-mono)"
            >
              {fmtNum(t.value)}
            </text>
          </g>
        ))}

        {months.map((m, i) =>
          i % labelStep === 0 || i === months.length - 1 ? (
            <text
              key={m}
              x={x(i)}
              y={H - 8}
              textAnchor={i === 0 ? "start" : i === months.length - 1 ? "end" : "middle"}
              fill="currentColor"
              fillOpacity={0.4}
              fontSize={11}
              fontFamily="var(--font-mono)"
            >
              {fmtAxisLabel(m, i === 0 || i === months.length - 1)}
            </text>
          ) : null,
        )}

        {series.map((s, si) => {
          const pts: string[] = [];
          months.forEach((m, i) => {
            const val = seriesMaps[si].get(m);
            if (val != null) pts.push(`${x(i)},${y(val)}`);
          });
          if (pts.length === 0) return null;
          const firstIdx = months.findIndex((m) => seriesMaps[si].has(m));
          const lastIdx = months.length - 1 - [...months].reverse().findIndex((m) => seriesMaps[si].has(m));
          return (
            <g key={s.name}>
              <path
                d={`M${x(firstIdx)},${PAD.top + CH} L${pts.join(" L")} L${x(lastIdx)},${PAD.top + CH} Z`}
                fill={`url(#area-${si})`}
              />
              <path
                d={`M${pts.join(" L")}`}
                fill="none"
                stroke={s.color}
                strokeWidth={2.5}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </g>
          );
        })}

        {hovered !== null && (
          <>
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
                <circle
                  key={s.name}
                  cx={x(hovered)}
                  cy={y(val)}
                  r={5}
                  fill={s.color}
                />
              ) : null;
            })}
          </>
        )}

        <rect
          x={PAD.left}
          y={PAD.top}
          width={CW}
          height={CH}
          fill="transparent"
          onMouseMove={(e) => {
            const svg = e.currentTarget.ownerSVGElement;
            if (svg) setHovered(calcIndex(e.clientX, svg));
          }}
          onMouseLeave={() => setHovered(null)}
        />
      </svg>

      {hovered !== null && (
        <div
          className="pointer-events-none absolute rounded-lg border border-stone-200 bg-white px-3 py-2 font-mono text-xs shadow-lg dark:border-zinc-700 dark:bg-surface-800"
          style={{
            left: `${tooltipLeft}%`,
            top: "0",
            transform: tooltipTransform,
          }}
        >
          <div className="mb-1 opacity-50">{fmtMonth(months[hovered])}</div>
          {[...series]
            .map((s, si) => ({ ...s, dlVal: seriesMaps[si].get(months[hovered]) ?? 0 }))
            .sort((a, b) => b.dlVal - a.dlVal)
            .map((s) => (
            <div key={s.name} className="flex items-center gap-2">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: s.color }}
              />
              <span className="opacity-60">{s.name}:</span>
              <span className="font-semibold">
                {fmtNum(s.dlVal)}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="mt-3 flex items-center justify-center gap-5">
        {series.map((s) => (
          <div key={s.name} className="flex items-center gap-1.5 text-sm">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: s.color }}
            />
            <span className="font-mono text-stone-500 dark:text-zinc-400">
              {s.name}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
