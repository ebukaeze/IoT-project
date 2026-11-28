import { useState, useEffect } from "react";
import TemperatureDasboard from "./TemperatureDasboard";

interface SensorReading {
  reading_id: number;
  sensor_id: string;
  temperature_c: number;
  observed_at_utc: string;
}

const FetchData = () => {
  const [sensorData, setSensorData] = useState<SensorReading[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchSensor() {
      try {
        const response = await fetch(
          "http://127.0.0.1:8000/api/readings?limit=5000",
        );
        if (!response.ok) throw new Error(`API error: ${response.status}`);
        const { items }: { items: SensorReading[] } = await response.json();
        setSensorData(items);
        console.log(items);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "An unexpected error occurred",
        );
      } finally {
        setLoading(false);
      }
    }
    fetchSensor();
  }, []);

  return (
    <div className="dasboard-container">
      <TemperatureDasboard
        readings={sensorData}
        error={error}
        loading={loading}
      />
    </div>
  );
};

export default FetchData;
