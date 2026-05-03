const COAL = "#13161a";
const BONE = "#e6dfcd";
const MUTE = "#857c66";
const RULE = "#4a4438";
const AMBER = "#d97c2e";
const SCARLET = "#c4322c";
const GO = "#7faf6b";
const PAD = 60;

function StatItem({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", alignItems: "baseline", marginRight: "48px" }}>
      <span
        style={{
          color: MUTE,
          fontWeight: 500,
          fontSize: "17px",
          letterSpacing: "0.06em",
          textTransform: "uppercase",
          marginRight: "12px",
        }}
      >
        {label}
      </span>
      <span style={{ color: BONE, fontWeight: 700, fontSize: "21px" }}>{value}</span>
    </div>
  );
}

function TelemetryRow({
  label,
  value,
  align,
}: {
  label: string;
  value: string;
  align: "left" | "right";
}) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "baseline",
        flexDirection: align === "right" ? "row" : "row-reverse",
        fontFamily: "Recursive Mono",
        fontSize: "22px",
      }}
    >
      <span
        style={{
          color: MUTE,
          fontWeight: 500,
          fontSize: "13px",
          letterSpacing: "0.12em",
          textTransform: "uppercase",
        }}
      >
        {label}
      </span>
      <span style={{ color: BONE, fontWeight: 700 }}>{value}</span>
    </div>
  );
}

interface ComparisonOgProps {
  pkgAName: string;
  pkgBName: string;
  categoryName: string;
  statsA: { label: string; value: string }[];
  statsB: { label: string; value: string }[];
}

export function comparisonOg({
  pkgAName,
  pkgBName,
  categoryName,
  statsA,
  statsB,
}: ComparisonOgProps) {
  const labelOrder = ["Downloads/wk", "Stars", "Gzip"];
  const sortedA = labelOrder.map(
    (l) => statsA.find((s) => s.label === l) ?? { label: l, value: "—" }
  );
  const sortedB = labelOrder.map(
    (l) => statsB.find((s) => s.label === l) ?? { label: l, value: "—" }
  );

  const nameFontSize = "64px";
  const vsFontSize = "48px";
  const headlineGap = "20px";

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        backgroundColor: COAL,
        padding: `${PAD}px`,
        position: "relative",
        fontFamily: "Recursive Sans",
      }}
    >
      <div
        style={{
          display: "flex",
          fontFamily: "Recursive Mono",
          fontSize: "13px",
          fontWeight: 500,
          letterSpacing: "0.18em",
          textTransform: "uppercase",
          color: AMBER,
          gap: "12px",
        }}
      >
        <span>Comparison</span>
        <span style={{ color: MUTE }}>·</span>
        <span>{categoryName}</span>
      </div>

      <div
        style={{
          display: "flex",
          flex: 1,
          flexDirection: "column",
          justifyContent: "center",
          gap: "48px",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            color: BONE,
            fontSize: nameFontSize,
            fontWeight: 700,
            letterSpacing: "-0.015em",
            gap: headlineGap,
          }}
        >
          <span>{pkgAName}</span>
          <span
            style={{
              color: SCARLET,
              fontStyle: "italic",
              fontWeight: 500,
              fontSize: vsFontSize,
            }}
          >
            vs.
          </span>
          <span>{pkgBName}</span>
        </div>

        <div style={{ display: "flex", width: "100%" }}>
          <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: "12px" }}>
            {sortedA.map((s) => (
              <TelemetryRow key={s.label} label={s.label} value={s.value} align="right" />
            ))}
          </div>
          <div
            style={{
              display: "flex",
              width: "1px",
              backgroundColor: RULE,
              margin: "0 32px",
            }}
          />
          <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: "12px" }}>
            {sortedB.map((s) => (
              <TelemetryRow key={s.label} label={s.label} value={s.value} align="left" />
            ))}
          </div>
        </div>
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          fontFamily: "Recursive Mono",
          fontSize: "16px",
          color: MUTE,
        }}
      >
        <span>devpick.co</span>
        <span
          style={{
            color: SCARLET,
            fontFamily: "Recursive Sans",
            fontStyle: "italic",
            fontWeight: 500,
            fontSize: "32px",
          }}
        >
          vs.
        </span>
      </div>
    </div>
  );
}

interface PackageOgProps {
  name: string;
  description: string | null;
  categoryName: string;
  stats: { label: string; value: string }[];
}

export function packageOg({ name, description, categoryName, stats }: PackageOgProps) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        backgroundColor: COAL,
        padding: `${PAD}px`,
        position: "relative",
        fontFamily: "Recursive Sans",
      }}
    >
      <div
        style={{
          display: "flex",
          fontFamily: "Recursive Mono",
          fontSize: "13px",
          fontWeight: 500,
          letterSpacing: "0.18em",
          textTransform: "uppercase",
          color: AMBER,
          gap: "12px",
        }}
      >
        <span>Package</span>
        <span style={{ color: MUTE }}>·</span>
        <span>{categoryName}</span>
      </div>

      <div
        style={{
          display: "flex",
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: "48px",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: "20px" }}>
          <span
            style={{
              color: BONE,
              fontFamily: "Recursive Mono",
              fontWeight: 700,
              fontSize: "88px",
              letterSpacing: "-0.01em",
              lineHeight: 1,
            }}
          >
            {name}
          </span>
          {description && (
            <span
              style={{
                color: MUTE,
                fontStyle: "italic",
                fontWeight: 500,
                fontSize: "26px",
                lineHeight: 1.3,
              }}
            >
              {description.length > 100 ? description.slice(0, 97) + "…" : description}
            </span>
          )}
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            width: "360px",
            gap: "12px",
            paddingLeft: "32px",
            borderLeft: `1px solid ${RULE}`,
          }}
        >
          {stats.map((s) => (
            <TelemetryRow key={s.label} label={s.label} value={s.value} align="right" />
          ))}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          fontFamily: "Recursive Mono",
          fontSize: "16px",
          color: MUTE,
        }}
      >
        <span>devpick.co</span>
        <span
          style={{
            color: SCARLET,
            fontFamily: "Recursive Sans",
            fontStyle: "italic",
            fontWeight: 500,
            fontSize: "32px",
          }}
        >
          vs.
        </span>
      </div>
    </div>
  );
}

interface CategoryOgProps {
  name: string;
  packageCount: number;
  topPackageNames: string[];
}

export function categoryOg({ name, packageCount, topPackageNames }: CategoryOgProps) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        backgroundColor: COAL,
        padding: `${PAD}px`,
        position: "relative",
        fontFamily: "Recursive Sans",
      }}
    >
      <div
        style={{
          display: "flex",
          fontFamily: "Recursive Mono",
          fontSize: "13px",
          fontWeight: 500,
          letterSpacing: "0.18em",
          textTransform: "uppercase",
          color: AMBER,
        }}
      >
        Category
      </div>

      <div
        style={{
          display: "flex",
          flex: 1,
          flexDirection: "column",
          justifyContent: "center",
          gap: "32px",
        }}
      >
        <div
          style={{
            display: "flex",
            color: BONE,
            fontSize: "76px",
            fontWeight: 700,
            letterSpacing: "-0.015em",
            lineHeight: 1.05,
            maxWidth: "880px",
          }}
        >
          {name}
        </div>
        <div
          style={{
            display: "flex",
            color: MUTE,
            fontFamily: "Recursive Mono",
            fontSize: "22px",
            fontWeight: 500,
          }}
        >
          {packageCount} packages compared
        </div>
        {topPackageNames.length > 0 && (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "8px",
              paddingTop: "24px",
              borderTop: `1px solid ${RULE}`,
              maxWidth: "560px",
            }}
          >
            <span
              style={{
                fontFamily: "Recursive Mono",
                fontSize: "11px",
                fontWeight: 500,
                letterSpacing: "0.18em",
                textTransform: "uppercase",
                color: AMBER,
              }}
            >
              Top picks
            </span>
            <div
              style={{
                display: "flex",
                flexDirection: "row",
                gap: "20px",
                fontFamily: "Recursive Mono",
                fontSize: "24px",
                fontWeight: 700,
                color: BONE,
              }}
            >
              {topPackageNames.slice(0, 3).map((pkg, i) => (
                <span key={pkg} style={{ display: "flex", gap: "20px", alignItems: "baseline" }}>
                  <span>{pkg}</span>
                  {i < Math.min(topPackageNames.length, 3) - 1 && (
                    <span style={{ color: MUTE }}>·</span>
                  )}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          fontFamily: "Recursive Mono",
          fontSize: "16px",
          color: MUTE,
        }}
      >
        <span>devpick.co</span>
        <span
          style={{
            color: SCARLET,
            fontFamily: "Recursive Sans",
            fontStyle: "italic",
            fontWeight: 500,
            fontSize: "32px",
          }}
        >
          vs.
        </span>
      </div>
    </div>
  );
}

interface DefaultOgProps {
  totalPackages: number;
  totalComparisons: number;
  totalCategories?: number;
}

export function defaultOg({
  totalPackages,
  totalComparisons,
  totalCategories = 45,
}: DefaultOgProps) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        backgroundColor: COAL,
        padding: `44px ${PAD}px 72px`,
        fontFamily: "Recursive Sans",
        color: BONE,
      }}
    >
      {/* HEADER: eyebrow + 1px rule */}
      <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            fontFamily: "Recursive Mono",
            fontSize: "18px",
            fontWeight: 500,
            letterSpacing: "0.18em",
            textTransform: "uppercase",
            color: AMBER,
          }}
        >
          <span style={{ color: BONE, fontWeight: 700 }}>devpick</span>
          <span style={{ color: MUTE, margin: "0 10px" }}>·</span>
          <span>package comparisons</span>
        </div>
        <div style={{ display: "flex", height: "1px", backgroundColor: RULE, width: "100%" }} />
      </div>

      {/* CONTENT: manifesto variant — center cluster with gap */}
      <div
        style={{
          display: "flex",
          flex: 1,
          flexDirection: "column",
          justifyContent: "center",
          gap: "32px",
          padding: "20px 0 8px",
        }}
      >
        {/* HERO: motto with scarlet "decision engine" — D1 (color only, no italic) */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            fontFamily: "Recursive Sans",
            fontWeight: 700,
            fontSize: "60px",
            lineHeight: 1.1,
            letterSpacing: "-0.02em",
            color: BONE,
          }}
        >
          <span>The&nbsp;</span>
          <span style={{ color: SCARLET }}>decision engine</span>
          <span>&nbsp;for packages.</span>
        </div>

        {/* STATS line: inline 3-stat */}
        <div
          style={{
            display: "flex",
            fontFamily: "Recursive Mono",
            fontSize: "21px",
            color: BONE,
          }}
        >
          <StatItem label="PACKAGES" value={String(totalPackages)} />
          <StatItem label="COMPARISONS" value={String(totalComparisons)} />
          <StatItem label="CATEGORIES" value={String(totalCategories)} />
        </div>
      </div>

      {/* FOOTER: devpick.co only (sağ-alt vs. removed per D6) */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          fontFamily: "Recursive Mono",
          fontSize: "20px",
          color: MUTE,
          letterSpacing: "0.04em",
        }}
      >
        <span>devpick.co</span>
        <span />
      </div>
    </div>
  );
}
