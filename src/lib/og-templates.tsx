const COAL = "#13161a";
const BONE = "#e6dfcd";
const MUTE = "#857c66";
const RULE = "#4a4438";
const AMBER = "#d97c2e";
const SCARLET = "#c4322c";
const GO = "#7faf6b";
const PAD = 60;

const MONO_FONT = { fontFamily: "Recursive Mono" } as const;
const SANS_FONT = { fontFamily: "Recursive Sans" } as const;

export function truncateOgPackageName(name: string, maxLength = 40): string {
  if (name.length <= maxLength) return name;

  const suffix = "…";
  const limit = maxLength - suffix.length;
  const truncated = name.slice(0, limit);
  const lastSeparator = Math.max(truncated.lastIndexOf("-"), truncated.lastIndexOf("/"));

  if (lastSeparator >= Math.floor(limit * 0.55)) {
    return `${truncated.slice(0, lastSeparator)}${suffix}`;
  }

  return `${truncated}${suffix}`;
}

function StatItem({
  label,
  value,
  valueColor = BONE,
}: {
  label: string;
  value: string;
  valueColor?: string;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "baseline",
        marginRight: "48px",
        paddingBottom: "8px",
        ...MONO_FONT,
      }}
    >
      <span
        style={{
          ...MONO_FONT,
          color: MUTE,
          fontWeight: 500,
          fontSize: "17px",
          letterSpacing: "0.06em",
          textTransform: "uppercase",
          marginRight: "12px",
          paddingBottom: "4px",
        }}
      >
        {label}
      </span>
      <span
        style={{
          ...MONO_FONT,
          color: valueColor,
          fontWeight: 700,
          fontSize: "21px",
          paddingBottom: "4px",
        }}
      >
        {value}
      </span>
    </div>
  );
}

function Band({
  name,
  stats,
  isWinner,
}: {
  name: string;
  stats: { label: string; value: string }[];
  isWinner: (label: string) => boolean;
}) {
  const displayName = truncateOgPackageName(name);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <div
        style={{
          display: "flex",
          ...SANS_FONT,
          fontWeight: 700,
          fontSize: "36px",
          lineHeight: 1.3,
          letterSpacing: "-0.015em",
          color: BONE,
          paddingBottom: "8px",
          width: "100%",
          overflow: "hidden",
        }}
      >
        <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {displayName}
        </span>
      </div>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          padding: "6px 0 10px",
          ...MONO_FONT,
        }}
      >
        {stats.map((s) => (
          <StatItem
            key={s.label}
            label={s.label === "Downloads/wk" ? "DOWNLOADS" : s.label.toUpperCase()}
            value={s.value}
            valueColor={isWinner(s.label) ? GO : BONE}
          />
        ))}
      </div>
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
  const sortedA = labelOrder
    .map((l) => statsA.find((s) => s.label === l) ?? { label: l, value: "—" })
    .filter((s) => s.value !== "—");
  const sortedB = labelOrder
    .map((l) => statsB.find((s) => s.label === l) ?? { label: l, value: "—" })
    .filter((s) => s.value !== "—");

  const winnerFor = (label: string, side: "a" | "b"): boolean => {
    const a = statsA.find((s) => s.label === label)?.value;
    const b = statsB.find((s) => s.label === label)?.value;
    if (!a || !b || a === "—" || b === "—") return false;
    const numA = parseFloat(a.replace(/[^\d.]/g, ""));
    const numB = parseFloat(b.replace(/[^\d.]/g, ""));
    if (isNaN(numA) || isNaN(numB)) return false;
    const smallerIsBetter = label === "Gzip";
    if (side === "a") return smallerIsBetter ? numA < numB : numA > numB;
    return smallerIsBetter ? numB < numA : numB > numA;
  };

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        backgroundColor: COAL,
        padding: `44px ${PAD}px 72px`,
        ...SANS_FONT,
        color: BONE,
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            ...MONO_FONT,
            fontSize: "18px",
            fontWeight: 500,
            letterSpacing: "0.18em",
            textTransform: "uppercase",
            color: AMBER,
          }}
        >
          <span style={{ color: BONE, fontWeight: 700 }}>devpick</span>
          <span style={{ color: MUTE, margin: "0 5px" }}>·</span>
          <span>comparison</span>
          <span style={{ color: MUTE, margin: "0 5px" }}>·</span>
          <span>{categoryName.toUpperCase()}</span>
        </div>
        <div style={{ display: "flex", height: "1px", backgroundColor: RULE, width: "100%" }} />
      </div>

      <div
        style={{
          display: "flex",
          flex: 1,
          flexDirection: "column",
          justifyContent: "space-around",
          padding: "20px 0 8px",
        }}
      >
        <Band name={pkgAName} stats={sortedA} isWinner={(label) => winnerFor(label, "a")} />

        <div style={{ display: "flex", alignItems: "center", marginBottom: "12px" }}>
          <div style={{ display: "flex", flex: 1, height: "1px", backgroundColor: RULE }} />
          <span
            style={{
              margin: "0 28px",
              color: SCARLET,
              ...SANS_FONT,
              fontWeight: 700,
              fontSize: "26px",
              letterSpacing: "0.04em",
            }}
          >
            vs.
          </span>
          <div style={{ display: "flex", flex: 1, height: "1px", backgroundColor: RULE }} />
        </div>

        <Band name={pkgBName} stats={sortedB} isWinner={(label) => winnerFor(label, "b")} />
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          ...MONO_FONT,
          fontSize: "20px",
          color: BONE,
          letterSpacing: "0.04em",
          opacity: 0.45,
        }}
      >
        <span>dp.arasmehmet.com</span>
        <span />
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
  const displayName = truncateOgPackageName(name);
  const labelOrder = ["Downloads/wk", "Stars", "Gzip", "Version"];
  const sortedStats = labelOrder
    .map((l) => stats.find((s) => s.label === l))
    .filter((s): s is { label: string; value: string } => s !== undefined && s.value !== "—");

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        backgroundColor: COAL,
        padding: `44px ${PAD}px 72px`,
        ...SANS_FONT,
        color: BONE,
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            ...MONO_FONT,
            fontSize: "18px",
            fontWeight: 500,
            letterSpacing: "0.18em",
            textTransform: "uppercase",
            color: AMBER,
          }}
        >
          <span style={{ color: BONE, fontWeight: 700 }}>devpick</span>
          <span style={{ color: MUTE, margin: "0 5px" }}>·</span>
          <span>package</span>
          <span style={{ color: MUTE, margin: "0 5px" }}>·</span>
          <span>{categoryName.toUpperCase()}</span>
        </div>
        <div style={{ display: "flex", height: "1px", backgroundColor: RULE, width: "100%" }} />
      </div>

      <div
        style={{
          display: "flex",
          flex: 1,
          flexDirection: "column",
          justifyContent: "flex-start",
          gap: "24px",
          padding: "32px 0 16px",
        }}
      >
        <div
          style={{
            display: "flex",
            ...SANS_FONT,
            fontWeight: 700,
            fontSize: "36px",
            lineHeight: 1.3,
            letterSpacing: "-0.015em",
            color: BONE,
            paddingBottom: "8px",
            width: "100%",
            overflow: "hidden",
          }}
        >
          <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {displayName}
          </span>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", padding: "6px 0 10px" }}>
          {sortedStats.map((s) => (
            <StatItem
              key={s.label}
              label={s.label === "Downloads/wk" ? "DOWNLOADS" : s.label.toUpperCase()}
              value={s.value}
            />
          ))}
        </div>

        {description && (
          <div
            style={{
              display: "-webkit-box",
              WebkitBoxOrient: "vertical",
              WebkitLineClamp: 2,
              overflow: "hidden",
              ...SANS_FONT,
              fontWeight: 500,
              fontSize: "26px",
              lineHeight: 1.45,
              color: BONE,
              opacity: 0.78,
              marginTop: "8px",
            }}
          >
            {description}
          </div>
        )}
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          ...MONO_FONT,
          fontSize: "20px",
          color: BONE,
          letterSpacing: "0.04em",
          opacity: 0.45,
        }}
      >
        <span>dp.arasmehmet.com</span>
        <span />
      </div>
    </div>
  );
}

interface CategoryOgProps {
  name: string;
  packageCount: number;
  comparisonCount: number;
  description?: string;
}

export function categoryOg({ name, packageCount, comparisonCount, description }: CategoryOgProps) {
  const eyebrowName = name.toUpperCase();
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        backgroundColor: COAL,
        padding: `44px ${PAD}px 72px`,
        ...SANS_FONT,
        color: BONE,
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            ...MONO_FONT,
            fontSize: "18px",
            fontWeight: 500,
            letterSpacing: "0.18em",
            textTransform: "uppercase",
            color: AMBER,
          }}
        >
          <span style={{ color: BONE, fontWeight: 700 }}>devpick</span>
          <span style={{ color: MUTE, margin: "0 5px" }}>·</span>
          <span>category</span>
          <span style={{ color: MUTE, margin: "0 5px" }}>·</span>
          <span>{eyebrowName}</span>
        </div>
        <div style={{ display: "flex", height: "1px", backgroundColor: RULE, width: "100%" }} />
      </div>

      <div
        style={{
          display: "flex",
          flex: 1,
          flexDirection: "column",
          justifyContent: "flex-start",
          gap: "24px",
          padding: "32px 0 16px",
        }}
      >
        <div
          style={{
            display: "flex",
            ...SANS_FONT,
            fontWeight: 700,
            fontSize: "72px",
            lineHeight: 1.3,
            letterSpacing: "-0.015em",
            color: BONE,
            paddingBottom: "16px",
            width: "100%",
            overflow: "hidden",
          }}
        >
          <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {name}
          </span>
        </div>

        <div style={{ display: "flex", padding: "6px 0 10px" }}>
          <StatItem label="PACKAGES" value={String(packageCount)} />
          <StatItem label="COMPARISONS" value={String(comparisonCount)} />
        </div>

        {description && (
          <div
            style={{
              display: "-webkit-box",
              WebkitBoxOrient: "vertical",
              WebkitLineClamp: 2,
              overflow: "hidden",
              ...SANS_FONT,
              fontWeight: 500,
              fontSize: "26px",
              lineHeight: 1.45,
              color: BONE,
              opacity: 0.78,
              marginTop: "8px",
            }}
          >
            {description}
          </div>
        )}
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          ...MONO_FONT,
          fontSize: "20px",
          color: BONE,
          letterSpacing: "0.04em",
          opacity: 0.45,
        }}
      >
        <span>dp.arasmehmet.com</span>
        <span />
      </div>
    </div>
  );
}

interface DefaultOgProps {
  totalPackages: number;
  totalComparisons: number;
  totalCategories?: number;
}

interface StaticPageOgProps {
  section: string;
  title: string;
  description: string;
  stats: { label: string; value: string }[];
}

export function staticPageOg({ section, title, description, stats }: StaticPageOgProps) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        backgroundColor: COAL,
        padding: `44px ${PAD}px 72px`,
        ...SANS_FONT,
        color: BONE,
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            ...MONO_FONT,
            fontSize: "18px",
            fontWeight: 500,
            letterSpacing: "0.18em",
            textTransform: "uppercase",
            color: AMBER,
          }}
        >
          <span style={{ color: BONE, fontWeight: 700 }}>devpick</span>
          <span style={{ color: MUTE, margin: "0 5px" }}>·</span>
          <span>{section}</span>
        </div>
        <div style={{ display: "flex", height: "1px", backgroundColor: RULE, width: "100%" }} />
      </div>

      <div
        style={{
          display: "flex",
          flex: 1,
          flexDirection: "column",
          justifyContent: "center",
          gap: "30px",
          padding: "20px 0 8px",
        }}
      >
        <div
          style={{
            display: "flex",
            ...SANS_FONT,
            fontWeight: 700,
            fontSize: "64px",
            lineHeight: 1.08,
            letterSpacing: "-0.02em",
            color: BONE,
            paddingBottom: "12px",
            maxWidth: "1000px",
          }}
        >
          {title}
        </div>

        <div
          style={{
            display: "flex",
            ...SANS_FONT,
            fontWeight: 500,
            fontSize: "28px",
            lineHeight: 1.42,
            color: BONE,
            opacity: 0.78,
            maxWidth: "980px",
          }}
        >
          {description}
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", padding: "12px 0 10px" }}>
          {stats.map((s) => (
            <StatItem key={s.label} label={s.label.toUpperCase()} value={s.value} />
          ))}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          ...MONO_FONT,
          fontSize: "20px",
          color: BONE,
          letterSpacing: "0.04em",
          opacity: 0.45,
        }}
      >
        <span>dp.arasmehmet.com</span>
        <span />
      </div>
    </div>
  );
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
        ...SANS_FONT,
        color: BONE,
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            ...MONO_FONT,
            fontSize: "18px",
            fontWeight: 500,
            letterSpacing: "0.18em",
            textTransform: "uppercase",
            color: AMBER,
          }}
        >
          <span style={{ color: BONE, fontWeight: 700 }}>devpick</span>
          <span style={{ color: MUTE, margin: "0 5px" }}>·</span>
          <span>package comparisons</span>
        </div>
        <div style={{ display: "flex", height: "1px", backgroundColor: RULE, width: "100%" }} />
      </div>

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
        <div
          style={{
            display: "flex",
            whiteSpace: "nowrap",
            ...SANS_FONT,
            fontWeight: 700,
            fontSize: "60px",
            lineHeight: 1.1,
            letterSpacing: "-0.02em",
            color: BONE,
            paddingBottom: "12px",
          }}
        >
          <span>The&nbsp;</span>
          <span style={{ color: SCARLET }}>decision engine</span>
          <span>&nbsp;for packages.</span>
        </div>

        <div style={{ display: "flex", padding: "6px 0 10px" }}>
          <StatItem label="PACKAGES" value={String(totalPackages)} />
          <StatItem label="COMPARISONS" value={String(totalComparisons)} />
          <StatItem label="CATEGORIES" value={String(totalCategories)} />
        </div>
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          ...MONO_FONT,
          fontSize: "20px",
          color: BONE,
          letterSpacing: "0.04em",
          opacity: 0.45,
        }}
      >
        <span>dp.arasmehmet.com</span>
        <span />
      </div>
    </div>
  );
}
