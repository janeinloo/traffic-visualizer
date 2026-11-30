// rakenduse backend, mis laadib DATEX ja TLT välised andmed, töötleb need frontendile sobivaks, ühendab vajadusel erinevad andmeallikad ning pakub Reactile valmis API endpointe

import express from "express";
import dotenv from "dotenv";
import { XMLParser } from "fast-xml-parser";

// dotencv loeb projekti juurkausta .env faili väärtused process.env alla.
// DATEX API võtit kasutatakse ainult serveris, mitte frontendis, et vältida võtme avalikustamist.
dotenv.config();

const app = express();
const PORT = 3001;

const DATEX_TRAFFIC_URL =
  "https://tarktee.transpordiamet.ee/api/v1/datex/trafficData";

const DATEX_SITES_URL =
  "https://tarktee.transpordiamet.ee/api/v1/datex/measurementSites";

const TLT_GPS_URL =
  "https://transport.tallinn.ee/gps.txt";

const TLT_DEPARTURES_URL =
  "https://transport.tallinn.ee/siri-stop-departures.php";

// TLÜ peatuse kaks eri ID-d vastavad kahele peatusesuunale
// GPS koordinaadid saadetakse frontendile, et peatused kaardile märkida.
const TLU_STOPS = {
  "1232": {
    name: "Tallinna Ülikool",
    latitude: 59.43854,
    longitude: 24.77137,
  },
  "1233": {
    name: "Tallinna Ülikool",
    latitude: 59.43837,
    longitude: 24.77133,
  },
};

// Traffic muutub tihti.
const TRAFFIC_CACHE_DURATION_MS = 2 * 60 * 1000;

// Mõõtepunktide asukohad muutuvad harva.
const SITES_CACHE_DURATION_MS = 24 * 60 * 60 * 1000;

// Cache hoiab viimati alla laaditud normaliseeritud andmeid mälus.
// CacheTime on viimase eduka päringu aeg millisekundites
// Serveri taaskäivitamisel kaobad need mälus olevad väärtused.
let trafficCache = null;
let trafficCacheTime = 0;

let sitesCache = null;
let sitesCacheTime = 0;

// DATEX API tagastab XML-i.
// Parser säilitab ka XML atribuudid, sest osa
// vajalikust DATEX infost asub atribuutides.
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
});


// Helper-funktsioonid

// TLT väljumisajad tulevad sekunditena alates südaööst.
// % 86400 hoiab aja ühe ööpäeva sees ja padStart lisab vajadusel algusnulli.
// Näiteks 3600 -> "01:00"
function secondsToTime(seconds) {
  const normalized =
    ((Number(seconds) % 86400) + 86400) %
    86400;

  const hours = Math.floor(
    normalized / 3600
  );

  const minutes = Math.floor(
    (normalized % 3600) / 60
  );

  return `${String(hours).padStart(
    2,
    "0"
  )}:${String(minutes).padStart(
    2,
    "0"
  )}`;
}

// Lahutab väljumisaja praegusest ajast.
// Kui vahe on väga negatiivne, eeldame südaöö üleminekut
function getSecondsUntil(
  targetSeconds,
  currentSeconds
) {
  let difference =
    targetSeconds - currentSeconds;

  // Südaöö üleminek
  if (difference < -12 * 60 * 60) {
    difference += 24 * 60 * 60;
  }

  return difference;
}

// XML parser võib tagastada ühe elemendi objektina ja mitu massiivina.
// See helper muudab mõlemad juhud massiiviks, et saaks kasutada .map() jm.
function asArray(value) {
  if (!value) {
    return [];
  }

  return Array.isArray(value) ? value : [value];
}

// XML-i tekst võib parseri tulemusel olla string, number või #text väljal.
// Funktsioon teeb neist ühtlase tekstilise väärtuse (puudumisel null).
function getTextValue(value) {
  if (value == null) {
    return null;
  }

  if (
    typeof value === "string" ||
    typeof value === "number"
  ) {
    return String(value);
  }

  return value["#text"] ?? null;
}

// DATEX kasutab suunapõhiseid measurementSite ID-sid.
// Funktsioon eraldab füüsilise mõõtekoha UUID ja suuna,
// et mõlemad sõidusuunad saaks hiljem ühe punkti alla grupeerida.
function parseMeasurementSiteId(siteReferenceId) {
  if (!siteReferenceId) {
    return {
      id: null,
      direction: null,
    };
  }

  // Regulaaravaldis tunneb ära kuju "UUID-suunaNumber" (näiteks ...-1).
  // Kui suunda ei saa eraldada, jätame algse ID alles.
  const match = siteReferenceId.match(
    /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-(\d+)$/i
  );

  if (!match) {
    return {
      id: siteReferenceId,
      direction: null,
    };
  }

  return {
    id: match[1],
    direction: Number(match[2]),
  };
}

// Otsib DATEX measuredValue plokist välja
// liiklusvoo, keskmise kiiruse ja mõõteperioodi.
function getTrafficValues(measuredValues) {
  let speed = null;
  let flow = null;
  let measurementPeriodSeconds = null;

  // Ühel mõõtekohal võib olla mitu measuredValue kirjet: eraldi kiirus,
  // voog jne. Vaatame need kõik läbi ja leiame huvipakkuvad väärtused.
  for (const item of asArray(measuredValues)) {
    const basicData =
      item?.measuredValue?.basicData;

    if (!basicData) {
      continue;
    }

    // xsi:type ütleb, millist DATEX mõõtmise liiki kirje kirjeldab.
    // Selle järgi teame, kas võtta välja kiirus või liiklusvoog.
    const type = basicData["xsi:type"];

    if (
      measurementPeriodSeconds === null &&
      basicData.measurementOrCalculationPeriod != null
    ) {
      measurementPeriodSeconds = Number(
        basicData.measurementOrCalculationPeriod
      );
    }

    if (type === "TrafficSpeed") {
      const value =
        basicData.averageVehicleSpeed?.speed;

      if (value != null) {
        speed = Number(value);
      }
    }

    if (type === "TrafficFlow") {
      const value =
        basicData.vehicleFlow?.vehicleFlowRate;

      if (value != null) {
        flow = Number(value);
      }
    }
  }

  return {
    speed,
    flow,
    measurementPeriodSeconds,
  };
}

// Ühine DATEX päringufunktsioon: loeb võtme .env kaudu ja saadab
// selle X-DATEX-API-KEY päises. Vea korral viskab (throw).
// Vastus tagastatakse tekstina, sest DATEX vastuse formaat on XML.
async function fetchDatexXml(url) {
  const apiKey = process.env.DATEX_API_KEY;

  if (!apiKey) {
    throw new Error("DATEX_API_KEY puudub.");
  }

  const response = await fetch(url, {
    headers: {
      "X-DATEX-API-KEY": apiKey,
    },
  });

  if (!response.ok) {
    throw new Error(
      `DATEX päring ebaõnnestus: ${response.status}`
    );
  }

  return response.text();
}


// Traffic Data


// Laadib ja normaliseerib DATEX trafficData feedi.
// Kasutab 2-minutilist cache'i, et vältida
// ebavajalikke korduvaid DATEX päringuid.
async function loadTrafficData() {
  const now = Date.now();

  // Kui cache on olemas ja pole veel 2 minutit vana, kasutame seda.
  if (
    trafficCache &&
    now - trafficCacheTime < TRAFFIC_CACHE_DURATION_MS
  ) {
    return {
      ...trafficCache,
      cached: true,
    };
  }

  const xml = await fetchDatexXml(
    DATEX_TRAFFIC_URL
  );

  const parsed = parser.parse(xml);

  const publication =
    parsed?.d2LogicalModel?.payloadPublication;

  if (!publication) {
    throw new Error(
      "Traffic Data payloadPublication puudub."
    );
  }

  // Võtame XML-objektist kõik mõõtesuundade kirjed.
  const siteMeasurements = asArray(
    publication.siteMeasurements
  );

  // .map() teeb iga rawdata ühtlase kujuga objektiks.
  // Puuduliku ID-ga kirjed muudetakse nulliks ja .filter(Boolean) eemaldab need.
  const measurements = siteMeasurements
    .map((site) => {
      const siteReferenceId =
        site?.measurementSiteReference?.id;

      if (!siteReferenceId) {
        return null;
      }

      const { id, direction } =
        parseMeasurementSiteId(siteReferenceId);

      const {
        speed,
        flow,
        measurementPeriodSeconds,
      } = getTrafficValues(site.measuredValue);

      return {
        id,
        siteReferenceId,
        direction,
        measurementTime:
          site.measurementTimeDefault ?? null,
        speed,
        flow,
        measurementPeriodSeconds,
      };
    })
    .filter(Boolean);

  // Set hoiab alles ainult unikaalsed füüsiliste mõõtekohtade ID-d.
  // Ühel mõõtekohal võib olla mitu suunda ja seetõttu mitu mõõtekirjet.
  const uniqueSiteCount = new Set(
    measurements.map((measurement) => measurement.id)
  ).size;

  const result = {
    feedType: publication.feedType ?? null,
    publicationTime:
      publication.publicationTime ?? null,
    measurementSiteTable:
      publication.measurementSiteTableReference?.id ??
      null,
    count: measurements.length,
    uniqueSiteCount,
    measurements,
  };

  // Salvestame edukalt töödeldud tulemuse ja laadimise aja cache'i.
  trafficCache = result;
  trafficCacheTime = Date.now();

  return {
    ...result,
    cached: false,
  };
}


// Measurement Sites

// Laadib DATEX measurementSites andmed:
// mõõtepunktide asukohad, nimed, suunad ja sõidurajad.
// Asukohaandmeid cache'itakse pikemalt, sest need muutuvad harva.
async function loadSitesData() {
  const now = Date.now();

  if (
    sitesCache &&
    now - sitesCacheTime < SITES_CACHE_DURATION_MS
  ) {
    return {
      ...sitesCache,
      cached: true,
    };
  }

  const xml = await fetchDatexXml(
    DATEX_SITES_URL
  );

  const parsed = parser.parse(xml);

  const publication =
    parsed?.d2LogicalModel?.payloadPublication;

  if (!publication) {
    throw new Error(
      "Measurement Sites payloadPublication puudub."
    );
  }

  // DATEX measurementSiteTable sisaldab mõõtepunktide metaandmete tabeleid.
  const tables = asArray(
    publication.measurementSiteTable
  );

  if (tables.length === 0) {
    throw new Error(
      "measurementSiteTable puudub."
    );
  }

  const table = tables[0];

  // flatMap ühendab eri tabelite mõõtepunktikirjed üheks massiiviks.
  const records = tables.flatMap((item) =>
    asArray(item?.measurementSiteRecord)
  );

  const sites = records
    .map((record) => {
      const siteReferenceId = record?.id;

      if (!siteReferenceId) {
        return null;
      }

      const { id, direction } =
        parseMeasurementSiteId(siteReferenceId);

      // measurementSites sisaldab geograafilisi koordinaate,
      // mille alusel frontend saab mõõtekohad kaardile asetada.
      const coordinates =
        record?.measurementSiteLocation
          ?.pointByCoordinates
          ?.pointCoordinates;

      const latitude = Number(
        coordinates?.latitude
      );

      const longitude = Number(
        coordinates?.longitude
      );

      const rawName = getTextValue(
        record?.measurementSiteName
          ?.values?.value
      );

      // Sama füüsiline mõõtekoht võib olla eraldi forwards/backwards nimedega.
      // Eemaldame selle suunaliite, et kaardil oleks üks loetav nimi.
      const name =
        rawName?.replace(
          /\s+\((forwards|backwards)\)$/i,
          ""
        ) ?? null;

      return {
        id,
        siteReferenceId,
        direction,
        name,
        latitude,
        longitude,
        lanes:
          record?.measurementSiteNumberOfLanes !=
          null
            ? Number(
                record.measurementSiteNumberOfLanes
              )
            : null,
      };
    })
    .filter(
      (site) =>
        site &&
        Number.isFinite(site.latitude) &&
        Number.isFinite(site.longitude)
    );

  const uniqueSiteCount = new Set(
    sites.map((site) => site.id)
  ).size;

  const result = {
    feedType: publication.feedType ?? null,
    publicationTime:
      publication.publicationTime ?? null,
    tableId: table?.id ?? null,
    recordCount: sites.length,
    uniqueSiteCount,
    sites,
  };

  // Mõõtepunktide asukohad ja nimed hoitakse cache'is 24 tundi.
  sitesCache = result;
  sitesCacheTime = Date.now();

  return {
    ...result,
    cached: false,
  };
}


// API: raw normalized traffic


app.get("/api/traffic", async (_req, res) => {
  try {
    const data = await loadTrafficData();

    res.json(data);
  } catch (error) {
    console.error("Traffic Data viga:", error);

    res.status(500).json({
      error: "Traffic Data laadimine ebaõnnestus.",
    });
  }
});


// API: raw normalized measurement sites


app.get("/api/sites", async (_req, res) => {
  try {
    const data = await loadSitesData();

    res.json(data);
  } catch (error) {
    console.error("Measurement Sites viga:", error);

    res.status(500).json({
      error:
        "Measurement Sites laadimine ebaõnnestus.",
    });
  }
});


// API: lõplik kaardiandmete merge

// Ühendab measurementSites asukohaandmed
// trafficData reaalaja mõõtmistega.
// Erinevad sõidusuunad grupeeritakse ühe
// füüsilise mõõtekoha alla.
app.get("/api/traffic-map", async (_req, res) => {
  try {
    const [sitesData, trafficData] =
      await Promise.all([ // Promise.all käivitab mõlemad sõltumatud andmelaadimised paralleelselt.
        loadSitesData(),
        loadTrafficData(),
      ]);

    // Map võimaldab otsida õige mõõtmise kiiresti võtme järgi.
    // Võtmeks on TÄIELIK siteReferenceId (koos suunaga), sest nii ei lähe
    // sama füüsilise mõõtekoha eri suundade mõõtmised omavahel segi.
    const measurementByReference = new Map(
      trafficData.measurements.map(
        (measurement) => [
          measurement.siteReferenceId,
          measurement,
        ]
      )
    );

    // pointMap kasutab võtmena füüsilise mõõtekoha ühist ID-d.
    // Iga mõõtekoha kohta tekib üks punkt, mille directions alla lisame suunad.
    const pointMap = new Map();

    for (const site of sitesData.sites) { // Käime mõõtepunktide asukohaandmed läbi ja seome iga suuna
      if (!pointMap.has(site.id)) {       // measurementByReference Map-ist leitud värske mõõtmisega.
        pointMap.set(site.id, {
          id: site.id,
          name: site.name,
          latitude: site.latitude,
          longitude: site.longitude,
          directions: {},
        });
      }

      const point = pointMap.get(site.id);

      const measurement =
        measurementByReference.get(
          site.siteReferenceId
        );

      const directionKey =            // Objekti directions võtmed on tavaliselt "1" ja "2".
        site.direction != null        // Kui suunanumber puudub, kasutame suuna täielikku reference-ID-d.
          ? String(site.direction)
          : site.siteReferenceId;

      point.directions[directionKey] = {
        siteReferenceId: site.siteReferenceId,
        direction: site.direction,
        lanes: site.lanes,
        measurementTime:
          measurement?.measurementTime ?? null,
        speed: measurement?.speed ?? null,
        flow: measurement?.flow ?? null,
        measurementPeriodSeconds:
          measurement?.measurementPeriodSeconds ??
          null,
      };
    }

    const points = Array.from(
      pointMap.values()
    ).map((point) => {
      const directions = Object.values(
        point.directions
      );

      const activeDirections =
        directions.filter(
          (direction) =>
            direction.flow != null ||
            direction.speed != null
        );

       // .map() võtab suundadest vood välja; .filter() jätab alles ainult korrektsed arvud.
      const flowValues = activeDirections
        .map((direction) => direction.flow)
        .filter(
          (value) =>
            typeof value === "number" &&
            Number.isFinite(value)
        );

      // Keskmise kiiruse arvutamiseks kogume ainult olemasolevad arvväärtused.
      const speedValues = activeDirections
        .map((direction) => direction.speed)
        .filter(
          (value) =>
            typeof value === "number" &&
            Number.isFinite(value)
        );

      const measurementTimes =
        activeDirections
          .map(
            (direction) =>
              direction.measurementTime
          )
          .filter(Boolean);

      const totalFlow =
        flowValues.length > 0
          ? flowValues.reduce(    // .reduce() liidab allesjäänud sõidusuundade vood kokku.
              (sum, value) => sum + value,
              0
            )
          : null;

      const averageSpeed =
        speedValues.length > 0
          ? speedValues.reduce(  
              (sum, value) => sum + value,
              0
            ) / speedValues.length
          : null;

      const latestMeasurementTime =
        measurementTimes.length > 0
          ? measurementTimes.sort(
              (a, b) =>
                new Date(b).getTime() -
                new Date(a).getTime()
            )[0]
          : null;

      return {
        ...point,
        hasTrafficData:
          activeDirections.length > 0,
        activeDirectionCount:
          activeDirections.length,
        totalFlow,
        averageSpeed,
        latestMeasurementTime,
      };
    });

    // Loeme aktiivsed mõõtekohad kokku. Vastuses on kõik punktid, aga TrafficPage filtreerib kaardile ainult aktiivsed.
    const activePoints = points.filter(
      (point) => point.hasTrafficData
    );

    res.json({
      sitesPublicationTime:
        sitesData.publicationTime,
      trafficPublicationTime:
        trafficData.publicationTime,

      siteCount: points.length,
      activeSiteCount: activePoints.length,

      measurementCount:
        trafficData.measurements.length,

      points,
    });
  } catch (error) {
    console.error(
      "Traffic map merge viga:",
      error
    );

    res.status(500).json({
      error:
        "DATEX kaardiandmete koostamine ebaõnnestus.",
    });
  }
});

// Loeb TLT live GPS tekstifeedi,
// filtreerib välja trammiliinid 1 ja 3
// ning teisendab koordinaadid Leafletile sobivaks.
app.get("/api/trams", async (_req, res) => {
  try {
    const response = await fetch(TLT_GPS_URL);

    if (!response.ok) {
      return res.status(response.status).json({
        error:
          "TLT trammiandmete päring ebaõnnestus.",
      });
    }

    const text = await response.text();

    // TLT GPS vastus on tekst: üks sõiduk ühel komadega eraldatud real.
    // Teisendame read objektideks ja eemaldame hiljem muud sõidukiliigid/liinid.
    const trams = text
      .trim()
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const parts = line.split(",");

        // Feedis on eri väljad kindlatel positsioonidel:
        // [0] liiklusvahendi tüüp, [1] liin, [2]/[3] asukoht,
        // [6] sõiduki ID ning [9] sihtkoht.
        const rawLine = parts[1];

        return {
          type: parts[0],

          // T1 -> 1, T3 -> 3
          line: rawLine?.replace(/^T/, ""),

          longitude:
            Number(parts[2]) / 1_000_000,

          latitude:
            Number(parts[3]) / 1_000_000,

          vehicleId: parts[6] ?? null,

          destination:
            parts[9] ?? null,
        };
      })
      .filter(
        (vehicle) =>
          vehicle.type === "3" &&
          (vehicle.line === "1" ||
            vehicle.line === "3") &&
          Number.isFinite(
            vehicle.latitude
          ) &&
          Number.isFinite(
            vehicle.longitude
          )
      );

    res.json({
      count: trams.length,
      trams,
    });
  } catch (error) {
    console.error(
      "TLT trammiandmete viga:",
      error
    );

    res.status(500).json({
      error:
        "TLT trammiandmete töötlemine ebaõnnestus.",
    });
  }
});

// Laadib Tallinna Ülikooli peatuste väljumised,
// jätab alles trammiliinid 1 ja 3 ning arvutab
// eeldatava väljumisaja, minutid väljumiseni
// ja erinevuse sõiduplaanist.
app.get(
  "/api/tram-departures",
  async (_req, res) => {
    try {
      const stopIds = Object.keys(
        TLU_STOPS
      ).join(",");

      const response = await fetch(
        `${TLT_DEPARTURES_URL}?stopid=${stopIds}`
      );

      if (!response.ok) {
        return res
          .status(response.status)
          .json({
            error:
              "TLT väljumiste päring ebaõnnestus.",
          });
      }

      const text = await response.text();

      const lines = text
        .trim()
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      if (lines.length === 0) {
        throw new Error(
          "Väljumiste vastus oli tühi."
        );
      }

      // Header sisaldab TLT enda hetke aega sekundites alates südaööst.
      const header = lines[0].split(",");

      const currentSeconds = Number(
        header[4]
      );

      let currentStopId = null;

      const departures = [];

      // Esimene rida oli header; edasi tulevad "stop" read ja väljumised.
      // currentStopId jätab meelde, millise peatuse väljumisi parasjagu loeme.
      for (const line of lines.slice(1)) {
        const parts = line.split(",");

        if (parts[0] === "stop") {
          currentStopId = parts[1];
          continue;
        }

        if (
          !currentStopId ||
          !TLU_STOPS[currentStopId]
        ) {
          continue;
        }

        const route =
          parts[1]?.replace(
            /^T/i,
            ""
          ) ?? "";

        // Meid huvitavad ainult trammid 1 ja 3.
        if (
          route !== "1" &&
          route !== "3"
        ) {
          continue;
        }

        // expected = hinnanguline väljumine; scheduled = sõiduplaanijärgne aeg.
        // Mõlemad on sekundid alates südaööst, mitte ajatemplid.
        const expectedSeconds =
          Number(parts[2]);

        const scheduledSeconds =
          Number(parts[3]);

        if (
          !Number.isFinite(
            expectedSeconds
          ) ||
          !Number.isFinite(
            scheduledSeconds
          )
        ) {
          continue;
        }

        // Trammi väljumise arvutus sekundites.
        const secondsUntil =
          getSecondsUntil(
            expectedSeconds,
            currentSeconds
          );

        // Kuvame ainult järgmise tunni.
        if (
          secondsUntil < 0 ||
          secondsUntil > 60 * 60
        ) {
          continue;
        }

        const stop =
          TLU_STOPS[currentStopId];

        // .push() lisab korrastatud väljumisobjekti tulemuste massiivi.
        departures.push({
          stopId: currentStopId,
          stopName: stop.name,

          line: route,

          destination:
            parts[4] ?? null,

          expectedTime:
            secondsToTime(
              expectedSeconds
            ),

          scheduledTime:
            secondsToTime(
              scheduledSeconds
            ),

          minutesUntil: Math.ceil(
            secondsUntil / 60
          ),

          delayMinutes: Math.round(
            (expectedSeconds -
              scheduledSeconds) /
              60
          ),
        });
      }

      // Kõige varem väljuvad trammid kuvame nimekirjas eespool.
      departures.sort(
        (a, b) =>
          a.minutesUntil -
          b.minutesUntil
      );

      // API tagastab nimekirjas maksimaalselt 12 järgmist väljumist.
      res.json({
        stopName:
          "Tallinna Ülikool",

        currentTime:
          Number.isFinite(
            currentSeconds
          )
            ? secondsToTime(
                currentSeconds
              )
            : null,

        stops: Object.entries(
          TLU_STOPS
        ).map(([id, stop]) => ({
          id,
          ...stop,
        })),

        count: departures.length,

        departures:
          departures.slice(0, 12),
      });
    } catch (error) {
      console.error(
        "TLT väljumiste viga:",
        error
      );

      res.status(500).json({
        error:
          "TLT väljumiste töötlemine ebaõnnestus.",
      });
    }
  }
);


// Server


app.listen(PORT, () => {
  console.log(
    `DATEX proxy töötab: http://localhost:${PORT}`
  );
});