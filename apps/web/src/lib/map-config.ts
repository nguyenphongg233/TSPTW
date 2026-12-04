export const DEFAULT_MUTED_MAP_STYLE_URL =
  "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";

export interface MapBasemapConfig {
  styleUrl: string;
  providerName: string;
  providerUrl: string;
  isCustom: boolean;
}

export function getMapBasemapConfig(): MapBasemapConfig {
  const envUrl = process.env.NEXT_PUBLIC_MAP_STYLE_URL?.trim();
  const isCustom = Boolean(envUrl && envUrl.length > 0);
  const styleUrl = isCustom ? envUrl! : DEFAULT_MUTED_MAP_STYLE_URL;
  const lower = styleUrl.toLowerCase();

  if (lower.includes("cartocdn.com") || lower.includes("carto.com")) {
    return {
      styleUrl,
      providerName: "CARTO",
      providerUrl: "https://carto.com/attributions",
      isCustom,
    };
  }
  if (lower.includes("maptiler.com")) {
    return {
      styleUrl,
      providerName: "MapTiler",
      providerUrl: "https://www.maptiler.com/copyright/",
      isCustom,
    };
  }
  if (lower.includes("protomaps")) {
    return {
      styleUrl,
      providerName: "Protomaps",
      providerUrl: "https://protomaps.com",
      isCustom,
    };
  }

  return {
    styleUrl,
    providerName: "Basemap Provider",
    providerUrl: "https://www.openstreetmap.org/copyright",
    isCustom,
  };
}
