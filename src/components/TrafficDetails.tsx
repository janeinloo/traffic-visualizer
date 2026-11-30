import type { TrafficFeature } from "../types/traffic";

import {
  formatMeasurementTime,
  formatSpeed,
  getDataAge,
  getFreshnessLabel,
  getTotalTraffic,
} from "../utils/traffic";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

type TrafficDetailsProps = {
  detector: TrafficFeature;
  onClose: () => void;
  onAddToComparison: (
    detector: TrafficFeature
  ) => void;
};

function TrafficDetails({
  detector,
  onClose,
  onAddToComparison,
}: TrafficDetailsProps) {
  const {
    total_flow_forwards,
    total_flow_backwards,
    average_speed_forwards,
    average_speed_backwards,
    measurement_time,
  } = detector.properties;

  // Kahe sõidusuuna liiklusvood liidetakse kokku
  // getTotalTraffic käsitleb puuduvaid vooväärtusi arvuna 0.
  const totalTraffic = getTotalTraffic(
    total_flow_forwards,
    total_flow_backwards
  );

// Valmistab mõlema sõidusuuna liiklusvoo
// Recharts tulpdiagrammile sobivasse kujusse.
// üks objekt üks tulp
  const trafficChartData = [
    {
      direction: "Suund 1",
      traffic: total_flow_forwards ?? 0,
    },
    {
      direction: "Suund 2",
      traffic: total_flow_backwards ?? 0,
    },
  ];

// Arvutab mõõtmise vanuse ja muudab selle
// kasutajale arusaadavaks värskuse staatuseks.
// getDataAge teisendab mõõtmisaja praeguse aja suhtes müüdunud minutiteks.
  const ageMinutes =
    getDataAge(measurement_time);

  // mõõdunud aeg teisendatakse sõnaliseks hinnanguks: Värske, vanem, aegunud, teadmata.
  const freshness =
    getFreshnessLabel(ageMinutes);

  return (
    <aside className="absolute left-4 right-4 top-4 z-[1000] max-h-[calc(100%-2rem)] overflow-y-auto rounded-xl bg-white p-5 shadow-lg md:left-auto md:w-80">
      <button
        onClick={onClose}
        className="float-right text-slate-500 hover:text-slate-900"
      >
        ✕
      </button>

      <h2 className="pr-8 text-lg font-bold">
        {detector.properties.site_name}
      </h2>

      <p className="mt-1 text-xs font-medium text-emerald-600">
        DATEX reaalaja liiklusandmed
      </p>

      <div className="mt-4 space-y-4 text-sm">
        <div>
          <p className="font-semibold">
            Liiklusvoog
          </p>

          <p>Kokku: {totalTraffic}</p>

          <p>
            Suund 1:{" "}
            {total_flow_forwards ?? "—"}
          </p>

          <p>
            Suund 2:{" "}
            {total_flow_backwards ?? "—"}
          </p>
        </div>

        <div>
          <p className="mb-2 font-semibold">
            Liiklusvoog suundade kaupa
          </p>

          <div className="h-40 w-full">
            <ResponsiveContainer
              width="100%"
              height="100%"
            >
              <BarChart
                data={trafficChartData}
              >
                <XAxis
                  dataKey="direction"
                  tick={{ fontSize: 12 }}
                />

                <YAxis
                  tick={{ fontSize: 12 }}
                />

                <Tooltip />

                <Bar
                  dataKey="traffic"
                  name="Liiklusvoog"
                  fill="#3b82f6"
                  radius={[
                    4,
                    4,
                    0,
                    0,
                  ]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div>
          <p className="font-semibold">
            Keskmine kiirus
          </p>

          <p>
            Suund 1:{" "}
            {formatSpeed(
              average_speed_forwards
            )}
          </p>

          <p>
            Suund 2:{" "}
            {formatSpeed(
              average_speed_backwards
            )}
          </p>
        </div>

        <div>
          <p className="font-semibold">
            Andmete värskus
          </p>

          <p>{freshness}</p>

          <p className="text-xs text-slate-500">
            Mõõtmise aeg:{" "}
            {formatMeasurementTime(
              measurement_time
            )}
          </p>
        </div>
      </div>

      <button
        onClick={() =>
          onAddToComparison(detector)
        }
        className="mt-4 w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700"
      >
        Lisa võrdlusse
      </button>
    </aside>
  );
}

export default TrafficDetails;