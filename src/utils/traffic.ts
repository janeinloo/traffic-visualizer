export function formatSpeed(speed?: number) {
  if (speed == null) {
    return "—"; // kui mõõtmine puudub, näitame kriipsu, mitte eksitavat 0 km/h
  }

  return `${Math.round(speed)} km/h`;
}

// DATEX-ist saabuv mõõtmisaeg on tavaliselt kuupäeva/kellaaja string.
// Muudame selle kasutajale loetavaks Eesti kuupäeva- ja ajavorminguks.
export function formatMeasurementTime(value?: string) {
  if (!value) {
    return "—";
  }

  const date = new Date(value);

  // Vigase kuupäeva getTime() on NaN (Not a Number).
  // Sellisel juhul pole mõtet kasutajale vigast kuupäeva näidata.
  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return new Intl.DateTimeFormat("et-EE", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

//liiklusvoo arvutamine, liidame sama mõõtekoha kahe suuna liiklusvood kokku.
export function getTotalTraffic(
  forwards?: number,
  backwards?: number
) {
  return (forwards ?? 0) + (backwards ?? 0);
}

// mõõtmisandmete värskus, leiab, mitu minutit on DATEX mõõtmisajast praeguseni möödunud.
export function getDataAge(value?: string) {
  if (!value) {
    return null;
  }

  // kui aeg on puudu või vigane, tagastame null
  const measurementDate = new Date(value);

  if (Number.isNaN(measurementDate.getTime())) {
    return null;
  }

  const differenceMs = Date.now() - measurementDate.getTime();

  return Math.floor(
    differenceMs / 1000 / 60
  );
}

// Muudab arvulise vanuse kasutajale arusaadavaks.
// Piirid on rakenduse enda määratud reeglid, mitte DATEX API antud hinnang.
export function getFreshnessLabel(
  ageMinutes: number | null
) {
  if (ageMinutes == null) {
    return "Teadmata";
  }

  if (ageMinutes <= 30) {
    return "Värske";
  }

  if (ageMinutes <= 180) {
    return "Vanem";
  }

  return "Aegunud";
}

// Liikluskoormuse kategooriad ja piirid
export type TrafficLevel =
  | "low"
  | "medium"
  | "high";

export type TrafficThresholds = {
  medium: number;
  high: number;
};

// Jagab olemasolevad liiklusvood ligikaudu
// kolmeks suhteliseks koormustasemeks,
// kasutades 33% ja 66% protsente.
export function calculateTrafficThresholds(
  values: number[]
): TrafficThresholds {
   // Number.isFinite välistab NaN ja lõpmatud väärtused.
  // .filter loob sobivatest väärtustest uue massiivi.
  // .sort((a, b) => a - b) järjestab arvud kasvavalt;
  const sorted = values
    .filter((value) =>
      Number.isFinite(value)
    )
    .sort((a, b) => a - b);

   // Tühja/vigase andmestiku puhul pole protsente, seega anname 0-piirid.
  if (sorted.length === 0) {
    return {
      medium: 0,
      high: 0,
    };
  }

  // Abifunktsioon valib sorteeritud massiivist ühe indeksiga väärtuse.
  const getPercentile = (
    percentage: number
  ) => {
    const index = Math.floor(
      (sorted.length - 1) *
        percentage
    );

    return sorted[index];
  };

  return {
    medium: getPercentile(0.33),
    high: getPercentile(0.66),
  };
}

// Võrdleb ühe mõõtepunkti koguliiklust arvutatud piiridega.
// Kõigi kaartide ja statistika jaoks kasutame sama kategooriareeglit.
export function getTrafficLevel(
  totalTraffic: number,
  thresholds: TrafficThresholds
): TrafficLevel {
  if (
    totalTraffic <= thresholds.medium
  ) {
    return "low";
  }

  if (
    totalTraffic <= thresholds.high
  ) {
    return "medium";
  }

  return "high";
}

// Seob kategooria Leafleti kaardimarkeri HEX-värviga.
export function getTrafficColor(
  level: TrafficLevel
) {
  switch (level) {
    case "low":
      return "#22c55e";

    case "medium":
      return "#f59e0b";

    case "high":
      return "#ef4444";
  }
}

// Markeri raadius sõltub konkreetse punkti liiklusvoo osakaalust võrreldes andmestiku suurima liiklusvooga
export function getTrafficRadius(
  totalTraffic: number,
  maxTraffic: number
) {
  // Kui suurimat voogu pole või see on 0, väldime nulliga jagamist.
  // Kõigile markeritele jääb nähtav minimaalne raadius 5.
  if (maxTraffic <= 0) {
    return 5;
  }

  return (
    5 +
    Math.sqrt(
      totalTraffic / maxTraffic
    ) *
      10
  );
}