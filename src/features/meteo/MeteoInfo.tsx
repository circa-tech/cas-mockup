import { ExternalLink, Info } from "lucide-react";
import { HoverPopover } from "../../components/HoverPopover";
import { metricInfo, otherWeatherNetworks } from "./meteoContent";

export function MetricInfo({ metricKey, label }: { metricKey: string; label: string }) {
  const text = metricInfo[metricKey];
  if (!text) return null;
  return (
    <HoverPopover
      label={`Qué es ${label}`}
      trigger={<Info size={14} aria-hidden="true" />}
      triggerClassName="meteo-info-trigger"
      popoverClassName="meteo-info-popover"
    >
      <p>{text}</p>
    </HoverPopover>
  );
}

export function MetricTitle({ metricKey, label }: { metricKey: string; label: string }) {
  return (
    <span className="meteo-card-title">
      {label}
      <MetricInfo metricKey={metricKey} label={label} />
    </span>
  );
}

export function OtherWeatherNetworks() {
  const { title, intro, sites } = otherWeatherNetworks;
  return (
    <section className="meteo-networks" aria-labelledby="meteo-networks-title">
      <header className="meteo-networks-header">
        <h3 id="meteo-networks-title">{title}</h3>
        <p>{intro}</p>
      </header>
      <ul className="meteo-networks-list">
        {sites.map((site) => (
          <li key={site.url}>
            <a href={site.url} target="_blank" rel="noopener noreferrer" className="meteo-network-card">
              <span className="meteo-network-name">
                {site.name}
                <ExternalLink size={13} aria-hidden="true" />
              </span>
              <span className="meteo-network-description">{site.description}</span>
              <span className="meteo-network-url">{site.displayUrl}</span>
              <span className="visually-hidden"> (abre en una pestaña nueva)</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
