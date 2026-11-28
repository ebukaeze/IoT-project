# IoT Temperature Monitor

An end-to-end IoT pipeline that generates temperature readings from simulated sensors, stores them in SQL Server, serves them through an API, and visualises them in a React dashboard.

## Architecture

```
┌────────────┐     ┌────────────┐     ┌──────────────┐     ┌──────────┐     ┌─────────────────┐
│ Generator  │ ──▶ │ Collector  │ ──▶ │  SQL Server  │ ──▶ │   API    │ ──▶ │ React dashboard │
│  (Python)  │     │  (Python)  │     │   database   │     │ endpoint │     │  (Vite + TS)    │
└────────────┘     └────────────┘     └──────────────┘     └──────────┘     └─────────────────┘
```

| Component     | Responsibility                                             |
| ------------- | ---------------------------------------------------------- |
| **Generator** | Simulates sensors and emits temperature readings           |
| **Collector** | Receives readings and writes them to SQL Server            |
| **Database**  | Stores readings in UTC                                     |
| **API**       | Exposes the readings to the frontend                       |
| **Dashboard** | Charts, statistics, and outlier detection for the readings |

## Data model

Each reading has four fields:

| Field             | Type         | Description                        |
| ----------------- | ------------ | ---------------------------------- |
| `reading_id`      | int          | Unique ID of the reading           |
| `sensor_id`       | string / int | Sensor that produced the reading   |
| `temperature_c`   | decimal      | Temperature in degrees Celsius     |
| `observed_at_utc` | datetime     | When the reading was taken, in UTC |

> SQL Server often returns datetimes without a trailing `Z` and decimals as strings. The dashboard treats timestamps as UTC and converts temperatures with `Number()`.

## Dashboard features

- Summary figures: average, lowest, highest, reading count, outlier count
- Line chart of temperature over time, one line per sensor, bucketed automatically
- Per-sensor strips showing min–max range, latest value, and a sparkline
- Histogram of temperature distribution
- Outlier detection (readings more than 3 standard deviations from their sensor's mean)
- Time range filter (1h, 6h, 24h, 7d, All), sensor toggles, and a local/UTC switch

## Tech stack

- **Backend:** Python, SQL Server
- **Frontend:** React, Vite, TypeScript, Chart.js with `react-chartjs-2`

## Prerequisites

- Python 3.10+
- Node.js 18+
- SQL Server (local, Docker, or remote) and an ODBC driver for it

## Getting started

### 1. Clone

```bash
git clone <your-repo-url>
cd <your-repo-folder>
```

### 2. Database

Create the database and the readings table:

```sql
CREATE TABLE readings (
    reading_id      INT IDENTITY PRIMARY KEY,
    sensor_id       VARCHAR(50)  NOT NULL,
    temperature_c   DECIMAL(5,2) NOT NULL,
    observed_at_utc DATETIME2    NOT NULL
);

CREATE INDEX ix_readings_observed_at ON readings (observed_at_utc);
```

### 3. Generator and collector

```bash
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

Copy `.env.example` to `.env` and fill in your connection details:

```env
DB_SERVER=localhost
DB_NAME=iot
DB_USER=your_user
DB_PASSWORD=your_password
```

Start the collector first, then the generator (adjust to your script names):

```bash
python collector.py
python generator.py
```

### 4. API

Start the API that exposes the readings and note its URL, for example `http://localhost:8000/api/readings`.

### 5. Dashboard

```bash
cd frontend
npm install
npm run dev
```

Create `frontend/.env` with the API address:

```env
VITE_API_URL=http://localhost:8000/api
```

Open the URL Vite prints, usually `http://localhost:5173`.

## Project structure

```
.
├── generator/        # Python sensor simulator
├── collector/        # Python service that writes to SQL Server
├── api/              # API exposing the readings
├── frontend/         # React + Vite + TypeScript dashboard
│   └── src/components/TemperatureDashboard.tsx
├── .env.example
└── README.md
```

Adjust these folder names to match your repository.

## Configuration

| Variable                                         | Used by        | Purpose               |
| ------------------------------------------------ | -------------- | --------------------- |
| `DB_SERVER`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Collector, API | SQL Server connection |
| `VITE_API_URL`                                   | Dashboard      | Base URL of the API   |

Never commit real credentials. Keep `.env` in `.gitignore`.

## Roadmap

- [ ] Live updates (polling or WebSockets)
- [ ] Threshold alerts for high and low temperatures
- [ ] Server-side filtering by date range for large datasets
- [ ] Hour-of-day pattern chart
- [ ] Dark theme
- [ ] Docker Compose for the whole stack

## Contributing

1. Fork the repository
2. Create a branch: `git checkout -b feat/your-feature`
3. Commit using [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`)
4. Open a pull request

## License

Add your license here, for example MIT.
