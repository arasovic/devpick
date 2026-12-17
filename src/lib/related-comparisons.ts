export interface RelatedComparison {
  slug: string;
  aName: string;
  bName: string;
}

interface RelatablePackage {
  name: string;
  weeklyDownloads: number | null;
}

interface RelatableComparison {
  slug: string;
  packageA: RelatablePackage;
  packageB: RelatablePackage;
}

export function createRelatedComparisonsLookup(
  comparisons: RelatableComparison[]
): (comparison: RelatableComparison) => RelatedComparison[] {
  const compsByPkg = new Map<string, (RelatedComparison & { popularity: number })[]>();
  for (const comp of comparisons) {
    const item = {
      slug: comp.slug,
      aName: comp.packageA.name,
      bName: comp.packageB.name,
      popularity: (comp.packageA.weeklyDownloads ?? 0) + (comp.packageB.weeklyDownloads ?? 0),
    };
    for (const name of [comp.packageA.name, comp.packageB.name]) {
      const list = compsByPkg.get(name) ?? [];
      list.push(item);
      compsByPkg.set(name, list);
    }
  }

  return (comp) => {
    const related = new Map<string, RelatedComparison & { popularity: number }>();
    for (const name of [comp.packageA.name, comp.packageB.name]) {
      for (const c of compsByPkg.get(name) ?? []) {
        if (c.slug !== comp.slug) related.set(c.slug, c);
      }
    }

    return [...related.values()]
      .sort((x, y) => y.popularity - x.popularity || x.slug.localeCompare(y.slug))
      .slice(0, 8)
      .map(({ slug, aName, bName }) => ({ slug, aName, bName }));
  };
}
