import type { ReactNode } from "react";

const BG = "#09090b";
const TEXT = "#fafaf9";
const SECONDARY = "#a1a1aa";
const ACCENT = "#f59e0b";
const CARD = "#18181b";

function Layout({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        backgroundColor: BG,
        padding: "60px",
        fontFamily: "Manrope",
      }}
    >
      {children}
      <div
        style={{
          display: "flex",
          position: "absolute",
          bottom: "40px",
          left: "60px",
          right: "60px",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            fontFamily: "JetBrains Mono",
            fontSize: "24px",
            fontWeight: 700,
          }}
        >
          <span style={{ color: ACCENT }}>dev</span>
          <span style={{ color: TEXT }}>pick</span>
        </div>
        <span style={{ color: SECONDARY, fontSize: "20px" }}>devpick.co</span>
      </div>
    </div>
  );
}

interface StatBoxProps {
  label: string;
  value: string;
}

function StatBox({ label, value }: StatBoxProps) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        backgroundColor: CARD,
        borderRadius: "12px",
        padding: "16px 20px",
        gap: "4px",
      }}
    >
      <span style={{ color: SECONDARY, fontSize: "16px" }}>{label}</span>
      <span
        style={{ color: TEXT, fontSize: "22px", fontWeight: 700, fontFamily: "JetBrains Mono" }}
      >
        {value}
      </span>
    </div>
  );
}

interface ComparisonOgProps {
  pkgAName: string;
  pkgBName: string;
  statsA: { label: string; value: string }[];
  statsB: { label: string; value: string }[];
}

export function comparisonOg({ pkgAName, pkgBName, statsA, statsB }: ComparisonOgProps) {
  return (
    <Layout>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          flex: 1,
          justifyContent: "center",
          gap: "40px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "24px" }}>
          <span
            style={{ color: TEXT, fontSize: "48px", fontWeight: 700, fontFamily: "JetBrains Mono" }}
          >
            {pkgAName}
          </span>
          <span style={{ color: ACCENT, fontSize: "40px", fontWeight: 700 }}>vs</span>
          <span
            style={{ color: TEXT, fontSize: "48px", fontWeight: 700, fontFamily: "JetBrains Mono" }}
          >
            {pkgBName}
          </span>
        </div>
        <div style={{ display: "flex", gap: "40px", width: "100%" }}>
          <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: "10px" }}>
            {statsA.map((s) => (
              <StatBox key={s.label} label={s.label} value={s.value} />
            ))}
          </div>
          <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: "10px" }}>
            {statsB.map((s) => (
              <StatBox key={s.label} label={s.label} value={s.value} />
            ))}
          </div>
        </div>
      </div>
    </Layout>
  );
}

interface PackageOgProps {
  name: string;
  description: string | null;
  stats: { label: string; value: string }[];
}

export function packageOg({ name, description, stats }: PackageOgProps) {
  return (
    <Layout>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          justifyContent: "center",
          gap: "30px",
        }}
      >
        <span
          style={{ color: TEXT, fontSize: "52px", fontWeight: 700, fontFamily: "JetBrains Mono" }}
        >
          {name}
        </span>
        {description && (
          <span style={{ color: SECONDARY, fontSize: "24px", lineHeight: "1.4" }}>
            {description.length > 120 ? description.slice(0, 117) + "..." : description}
          </span>
        )}
        <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
          {stats.map((s) => (
            <StatBox key={s.label} label={s.label} value={s.value} />
          ))}
        </div>
      </div>
    </Layout>
  );
}

interface CategoryOgProps {
  name: string;
  packageCount: number;
  topPackageNames: string[];
}

export function categoryOg({ name, packageCount, topPackageNames }: CategoryOgProps) {
  return (
    <Layout>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          justifyContent: "center",
          gap: "32px",
        }}
      >
        <span
          style={{
            color: ACCENT,
            fontSize: "24px",
            fontWeight: 700,
            textTransform: "uppercase",
            letterSpacing: "2px",
          }}
        >
          Best Libraries
        </span>
        <span style={{ color: TEXT, fontSize: "52px", fontWeight: 700, lineHeight: "1.1" }}>
          {name}
        </span>
        <span style={{ color: SECONDARY, fontSize: "22px" }}>{packageCount} packages compared</span>
        <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
          {topPackageNames.map((pkg) => (
            <div
              key={pkg}
              style={{
                display: "flex",
                backgroundColor: CARD,
                borderRadius: "8px",
                padding: "10px 18px",
                fontFamily: "JetBrains Mono",
                fontSize: "20px",
                color: TEXT,
                fontWeight: 700,
              }}
            >
              {pkg}
            </div>
          ))}
        </div>
      </div>
    </Layout>
  );
}

interface DefaultOgProps {
  totalPackages: number;
  totalComparisons: number;
}

export function defaultOg({ totalPackages, totalComparisons }: DefaultOgProps) {
  return (
    <Layout>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          gap: "32px",
        }}
      >
        <div
          style={{
            display: "flex",
            fontFamily: "JetBrains Mono",
            fontSize: "64px",
            fontWeight: 700,
          }}
        >
          <span style={{ color: ACCENT }}>dev</span>
          <span style={{ color: TEXT }}>pick</span>
        </div>
        <span style={{ color: SECONDARY, fontSize: "28px", textAlign: "center" }}>
          Data-driven npm package comparisons
        </span>
        <div style={{ display: "flex", gap: "24px" }}>
          <StatBox label="Packages" value={String(totalPackages)} />
          <StatBox label="Comparisons" value={String(totalComparisons)} />
        </div>
      </div>
    </Layout>
  );
}
