// Editable texts for the Meteo view (CIRCA-196).
// Update copy and links here without touching component logic.

export const metricInfo: Record<string, string> = {
  air_temperature:
    "Indica qué tan cálido o frío está el aire. Junto al valor actual se muestran la máxima, la mínima y la media del día.",
  relative_humidity:
    "Cuánto vapor de agua tiene el aire comparado con el máximo que podría tener a esa temperatura. Con 100 % el aire está saturado; valores bajos indican aire seco. Se calcula con la presión de vapor y la temperatura que mide la estación.",
  atmospheric_pressure:
    "Peso del aire sobre la superficie. Disminuye con la altura, por eso aquí es menor que a nivel del mar (unos 101 kPa). Sus cambios ayudan a anticipar cambios en el tiempo.",
  vpd:
    "Indica cuán seco está el aire respecto de lo que podría contener. Mientras más alto, más rápido se evapora el agua del suelo y más agua pierden las plantas.",
  precipitation:
    "Agua caída durante el día, principalmente como lluvia. 1 mm equivale a 1 litro de agua por metro cuadrado.",
  solar_radiation:
    "Energía del sol que llega a la superficie. La acumulada (MJ/m²) es el total del día y se relaciona con la evaporación y el crecimiento de las plantas. La máxima (W/m²) es la intensidad más alta registrada.",
  wind:
    "Velocidad media y ráfaga máxima del día. La dirección predominante indica desde dónde sopló principalmente el viento (por ejemplo, SO = desde el suroeste).",
  degree_days_5:
    "Suma del calor disponible para el desarrollo de plantas e insectos. Cada día suma lo que su temperatura media (promedio de máxima y mínima) supera los 5 °C. Se acumula desde el 1 de septiembre. Usa la base recomendada para tu cultivo.",
  degree_days_10:
    "Igual que la base 5 °C, pero cuenta solo el calor sobre 10 °C. Es la base más usada para cultivos como la vid. Se acumula desde el 1 de septiembre.",
  degree_days_12_5:
    "Igual que la base 5 °C, pero cuenta solo el calor sobre 12,5 °C. Se usa para cultivos o plagas que necesitan más calor para desarrollarse. Se acumula desde el 1 de septiembre.",
  chill_hours:
    "Horas con temperatura bajo 7 °C, acumuladas entre el 1 de mayo y el 31 de agosto. Los frutales de hoja caduca necesitan acumular frío en invierno para brotar y florecer bien.",
  frost_days:
    "Días en que la temperatura mínima del aire bajó de 0 °C. Se muestran los del mes y los de la temporada (desde el 1 de septiembre). A ras de suelo la helada puede ser más intensa que la que mide la estación.",
};

export type ExternalWeatherNetwork = {
  name: string;
  description: string;
  url: string;
  displayUrl: string;
};

export const otherWeatherNetworks = {
  title: "Otras redes meteorológicas",
  intro: "Sitios externos, no forman parte de Agua con Dato.",
  sites: [
    {
      name: "Agromet",
      description: "Red agroclimática nacional del Ministerio de Agricultura (INIA, FDF, CEAZA y otras).",
      url: "https://www.agromet.cl/",
      displayUrl: "agromet.cl",
    },
    {
      name: "Dirección Meteorológica de Chile",
      description: "Red oficial de estaciones automáticas, con datos en tiempo real e historial.",
      url: "https://climatologia.meteochile.gob.cl/application/index/menuTematicoEmas",
      displayUrl: "climatologia.meteochile.gob.cl",
    },
    {
      name: "Red Meteo",
      description: "Estaciones de aficionados y profesionales, con datos en tiempo real.",
      url: "https://redmeteo.cl/",
      displayUrl: "redmeteo.cl",
    },
  ] satisfies ExternalWeatherNetwork[],
};
