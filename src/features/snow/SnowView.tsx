import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import {
  getSnowBalanceYears,
  snowBalanceLatestYear,
  type SnowBalanceBasinId,
} from "../../data/snowBalanceData";
import { queryKeys } from "../../lib/queryKeys";
import {
  fetchModisSnowBasinsGeoJson,
  fetchModisSnowLatestImage,
} from "../../services/modisSnowApi";
import { SnowBalanceTab } from "./SnowBalanceTab";
import { SnowCoverageTab } from "./SnowCoverageTab";

const snowBalanceBasins: SnowBalanceBasinId[] = ["jorquera", "pulido", "manflas"];
const showSnowBalance = false;

export function SnowView({
  authIdToken,
}: {
  authIdToken: string | null;
}) {
  const [activeSnowTab, setActiveSnowTab] = useState<"coverage" | "balance">("coverage");
  const visibleSnowTab = showSnowBalance ? activeSnowTab : "coverage";
  const imageQuery = useQuery({
    queryKey: queryKeys.snow.image(authIdToken),
    queryFn: () => fetchModisSnowLatestImage(authIdToken!),
    staleTime: 30 * 60 * 1000,
  });
  const basinsQuery = useQuery({
    queryKey: queryKeys.snow.basins(authIdToken),
    queryFn: () => fetchModisSnowBasinsGeoJson(authIdToken!),
    staleTime: Infinity,
  });
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!imageQuery.data?.blob) { setImageUrl(null); return; }
    const url = URL.createObjectURL(imageQuery.data.blob);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [imageQuery.data?.blob]);
  const latestSnowImage = imageQuery.data
    ? {
        bounds: imageQuery.data.bounds,
        crs: imageQuery.data.crs,
        date: imageQuery.data.imageDate,
        url: imageUrl,
      }
    : { bounds: null, crs: null, date: null, url: null };
  const basinsGeoJson = basinsQuery.data ?? null;
  const availableBalanceYears = useMemo(() => {
    const [firstBasin, ...remainingBasins] = snowBalanceBasins;
    const firstYears = getSnowBalanceYears(firstBasin);

    return [...new Set(firstYears)]
      .filter((year) =>
        remainingBasins.every((basin) => getSnowBalanceYears(basin).includes(year)),
      )
      .sort((a, b) => b - a);
  }, []);
  const [selectedBalanceYear, setSelectedBalanceYear] = useState<number>(
    availableBalanceYears[0] ?? snowBalanceLatestYear,
  );

  useEffect(() => {
    if (availableBalanceYears.includes(selectedBalanceYear)) {
      return;
    }

    setSelectedBalanceYear(availableBalanceYears[0] ?? snowBalanceLatestYear);
  }, [availableBalanceYears, selectedBalanceYear]);

  const imageStatus = imageQuery.isPending
    ? "loading"
    : (imageQuery.isError && !imageQuery.data)
      ? "error"
      : "ready";
  const basinsStatus = basinsQuery.isPending
    ? "loading"
    : (basinsQuery.isError && !basinsQuery.data)
      ? "error"
      : "ready";
  const imageTone = (imageQuery.isError && !imageQuery.data) ? "error" : "loading";
  const basinsTone = (basinsQuery.isError && !basinsQuery.data) ? "error" : "loading";

  return (
    <div className="view-stack">
      <div className="view-intro">
        <h2>Sistema de Monitoreo de Cobertura Nival</h2>
      </div>

      <div className="snow-subnav" role="tablist" aria-label="Secciones de nieve">
        <button
          type="button"
          role="tab"
          aria-selected={visibleSnowTab === "coverage"}
          className={visibleSnowTab === "coverage" ? "is-active" : ""}
          onClick={() => setActiveSnowTab("coverage")}
        >
          Cobertura de nieve
        </button>
        {showSnowBalance && (
          <button
            type="button"
            role="tab"
            aria-selected={visibleSnowTab === "balance"}
            className={visibleSnowTab === "balance" ? "is-active" : ""}
            onClick={() => setActiveSnowTab("balance")}
          >
            Balance de nieve
          </button>
        )}
      </div>

      {visibleSnowTab === "coverage" && (
        <SnowCoverageTab
          authIdToken={authIdToken}
          basinsGeoJson={basinsGeoJson}
          basinsStatus={basinsStatus}
          basinsTone={basinsTone}
          imageStatus={imageStatus}
          imageTone={imageTone}
          latestSnowImage={latestSnowImage}
        />
      )}

      {showSnowBalance && visibleSnowTab === "balance" && (
        <SnowBalanceTab
          availableBalanceYears={availableBalanceYears}
          onSelectedBalanceYearChange={setSelectedBalanceYear}
          selectedBalanceYear={selectedBalanceYear}
        />
      )}
    </div>
  );
}
