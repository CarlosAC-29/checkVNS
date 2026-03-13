import { useMemo, useState } from "react";
import Papa from "papaparse";
import "./App.css";

const DEFAULT_SUBJECTS = "100547";

function parseDateValue(value) {
  if (value == null) {
    return null;
  }

  const text = String(value).trim();
  if (!text) {
    return null;
  }

  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function matchesDateRange(value, startBoundary, endBoundary) {
  if (!startBoundary && !endBoundary) {
    return true;
  }

  const dateValue = parseDateValue(value);
  if (!dateValue) {
    return false;
  }

  if (startBoundary && dateValue < startBoundary) {
    return false;
  }

  if (endBoundary && dateValue > endBoundary) {
    return false;
  }

  return true;
}

function getValueHighlightClass(value) {
  const text = String(value ?? "").trim().toLowerCase();

  if (text.startsWith("mild")) {
    return "value-tag mild";
  }

  if (text.startsWith("sever")) {
    return "value-tag severe";
  }

  if (text.startsWith("moderate")) {
    return "value-tag moderate";
  }

  return "value-tag";
}

function analyzeValueFlags(values) {
  const hasMild = values.some(value => /mild/i.test(value));
  const hasSever = values.some(value => /sever/i.test(value));
  const hasModerate = values.some(value => /moderate/i.test(value));
  const hasInteger = values.some(value => /\b-?\d+\b/.test(value));

  return {
    hasMild,
    hasSever,
    hasModerate,
    hasInteger,
    hasAny: hasMild || hasSever || hasModerate || hasInteger,
  };
}

function getMatchedCriteria(value) {
  const text = String(value ?? "");
  const lowered = text.toLowerCase();
  const matches = [];

  if (lowered.includes("mild")) {
    matches.push("mild");
  }

  if (lowered.includes("sever")) {
    matches.push("sever");
  }

  if (lowered.includes("moderate")) {
    matches.push("moderate");
  }

  if (/\b-?\d+\b/.test(text)) {
    matches.push("entero");
  }

  return matches;
}

function isNoneSeveritySelection(value) {
  if (typeof value !== "string") {
    return false;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }

  try {
    const parsed = JSON.parse(trimmed);
    return (
      parsed &&
      parsed.none_0 === true &&
      parsed.mild_1 === false &&
      parsed.moderate_2 === false &&
      parsed.severe_3 === false
    );
  } catch {
    return false;
  }
}

function shouldIgnoreValue(value) {
  if (value == null) {
    return true;
  }

  const text = String(value).trim();
  if (text === "") {
    return true;
  }

  return isNoneSeveritySelection(text);
}

function App() {
  const [subjectInput, setSubjectInput] = useState(DEFAULT_SUBJECTS);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [selectedValues, setSelectedValues] = useState([]);
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState("Carga uno o varios CSV para empezar.");

  const subjectIds = useMemo(
    () =>
      subjectInput
        .split(",")
        .map(item => item.trim())
        .filter(Boolean),
    [subjectInput]
  );

  const startBoundary = useMemo(
    () => (startDate ? new Date(`${startDate}T00:00:00`) : null),
    [startDate]
  );

  const endBoundary = useMemo(
    () => (endDate ? new Date(`${endDate}T23:59:59.999`) : null),
    [endDate]
  );

  const baseFilteredRows = useMemo(
    () =>
      rows
        .filter(
          row =>
            subjectIds.includes(String(row["Subject ID"])) &&
            !shouldIgnoreValue(row["Value"]) &&
            matchesDateRange(row["Response Started"], startBoundary, endBoundary)
        ),
    [rows, subjectIds, startBoundary, endBoundary]
  );

  const availableValues = useMemo(() => {
    const unique = new Set(
      baseFilteredRows.map(row => String(row["Value"] ?? "").trim()).filter(Boolean)
    );
    return Array.from(unique).sort((a, b) => a.localeCompare(b));
  }, [baseFilteredRows]);

  const result = useMemo(
    () =>
      baseFilteredRows
        .filter(row => {
          if (selectedValues.length === 0) {
            return true;
          }

          const currentValue = String(row["Value"] ?? "").trim();
          return selectedValues.includes(currentValue);
        })
        .map(row => ({
          sourceFile: row.__sourceFile,
          subjectId: row["Subject ID"],
          responseStarted: row["Response Started"],
          widgetKey: row["Widget Data Key"],
          value: row["Value"],
        })),
    [baseFilteredRows, selectedValues]
  );

  const valueFlags = useMemo(() => {
    const values = result.map(item => String(item.value ?? ""));
    return analyzeValueFlags(values);
  }, [result]);

  const criteriaRows = useMemo(
    () =>
      result
        .map((item, index) => ({
          rowNumber: index + 1,
          ...item,
          matchedCriteria: getMatchedCriteria(item.value),
        }))
        .filter(item => item.matchedCriteria.length > 0),
    [result]
  );

  function toggleValueFilter(value) {
    setSelectedValues(current =>
      current.includes(value)
        ? current.filter(item => item !== value)
        : [...current, value]
    );
  }

  function handleCsvChange(event) {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) {
      return;
    }

    setStatus("Procesando archivos...");

    const tasks = files.map(
      file =>
        new Promise(resolve => {
          Papa.parse(file, {
            header: true,
            skipEmptyLines: true,
            complete: parsed => {
              const parsedRows = (parsed.data || []).map(row => ({
                ...row,
                __sourceFile: file.name,
              }));
              resolve(parsedRows);
            },
            error: () => {
              resolve([]);
            },
          });
        })
    );

    Promise.all(tasks).then(chunks => {
      const merged = chunks.flat();
      setRows(merged);
      setStatus(`Se cargaron ${files.length} archivo(s) y ${merged.length} fila(s).`);
    });
  }

  return (
    <main className="app">
      <section className="card">
        <h1>Filtro de Respuestas CSV</h1>
        <p className="subtitle">
          Filtra por <code>Subject ID</code> y excluye valores vacios o seleccion
          de <code>none_0=true</code>.
        </p>

        <label className="label" htmlFor="subjects">
          Subject IDs (separados por coma)
        </label>
        <input
          id="subjects"
          className="input"
          value={subjectInput}
          onChange={event => setSubjectInput(event.target.value)}
          placeholder="100547,100548"
        />

        <label className="label" htmlFor="csvFiles">
          Selecciona CSV(s)
        </label>
        <input
          id="csvFiles"
          className="input-file"
          type="file"
          accept=".csv"
          multiple
          onChange={handleCsvChange}
        />

        <div className="date-grid">
          <div>
            <label className="label" htmlFor="startDate">
              Fecha desde
            </label>
            <input
              id="startDate"
              className="input"
              type="date"
              value={startDate}
              onChange={event => setStartDate(event.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="endDate">
              Fecha hasta
            </label>
            <input
              id="endDate"
              className="input"
              type="date"
              value={endDate}
              onChange={event => setEndDate(event.target.value)}
            />
          </div>
        </div>

        <div className="value-filter-header">
          <label className="label">Filtrar por Value</label>
          <button
            type="button"
            className="clear-button"
            onClick={() => setSelectedValues([])}
          >
            Limpiar
          </button>
        </div>
        <div className="value-filter-box">
          {availableValues.length === 0 ? (
            <p className="value-filter-empty">No hay values disponibles.</p>
          ) : (
            availableValues.map(value => (
              <label className="value-option" key={value}>
                <input
                  type="checkbox"
                  checked={selectedValues.includes(value)}
                  onChange={() => toggleValueFilter(value)}
                />
                <span>{value}</span>
              </label>
            ))
          )}
        </div>

        <p className="status">{status}</p>
      </section>

      <section className="card results">
        <div className="results-header">
          <h2>Resultados</h2>
          <span>{result.length} fila(s)</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Subject ID</th>
                <th>Response Started</th>
                <th>Widget Key</th>
                <th>Value</th>
              </tr>
            </thead>
            <tbody>
              {result.length === 0 ? (
                <tr>
                  <td colSpan={4} className="empty-row">
                    No hay resultados con el filtro actual.
                  </td>
                </tr>
              ) : (
                result.map((item, index) => (
                  <tr key={`${item.subjectId}-${item.widgetKey}-${index}`}>
                    <td>{item.subjectId ?? ""}</td>
                    <td>{item.responseStarted ?? ""}</td>
                    <td>{item.widgetKey ?? ""}</td>
                    <td className="value-cell">
                      <span className={getValueHighlightClass(item.value)}>
                        {String(item.value ?? "")}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="value-check-box">
          <h3>Chequeo de Value</h3>
          <p>
            Coincidencia general: <strong>{valueFlags.hasAny ? "Si" : "No"}</strong>
          </p>
          <div className="value-check-grid">
            <span className={valueFlags.hasMild ? "ok" : "no"}>
              mild: {valueFlags.hasMild ? "Si" : "No"}
            </span>
            <span className={valueFlags.hasSever ? "ok" : "no"}>
              sever: {valueFlags.hasSever ? "Si" : "No"}
            </span>
            <span className={valueFlags.hasModerate ? "ok" : "no"}>
              moderate: {valueFlags.hasModerate ? "Si" : "No"}
            </span>
            <span className={valueFlags.hasInteger ? "ok" : "no"}>
              entero: {valueFlags.hasInteger ? "Si" : "No"}
            </span>
          </div>
        </div>

        <div className="criteria-table-wrap">
          <h3>Filas que cumplen criterio</h3>
          <table>
            <thead>
              <tr>
                <th>Fila</th>
                <th>Subject ID</th>
                <th>Response Started</th>
                <th>Widget Key</th>
                <th>Criterio</th>
                <th>Value</th>
              </tr>
            </thead>
            <tbody>
              {criteriaRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="empty-row">
                    No hay filas que cumplan mild, sever, moderate o entero.
                  </td>
                </tr>
              ) : (
                criteriaRows.map(item => (
                  <tr
                    key={`criteria-${item.rowNumber}-${item.subjectId}-${item.widgetKey}`}
                  >
                    <td>{item.rowNumber}</td>
                    <td>{item.subjectId ?? ""}</td>
                    <td>{item.responseStarted ?? ""}</td>
                    <td>{item.widgetKey ?? ""}</td>
                    <td>{item.matchedCriteria.join(", ")}</td>
                    <td className="value-cell">{String(item.value ?? "")}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

export default App;
