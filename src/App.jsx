import { useMemo, useState } from 'react'
import { geoAlbersUsa, geoPath } from 'd3-geo'
import { feature } from 'topojson-client'
import statesTopo from 'us-atlas/states-10m.json'
import { ArrowDownRight, ArrowUpRight, BookOpen, CarFront, ChevronDown, Info, Map as MapIcon, RotateCcw } from 'lucide-react'
import raw from './data/fars2024.json'
import LocationExplorer from './LocationExplorer'

const F = Object.fromEntries(raw.meta.fields.map((field, index) => [field, index]))
const C = Object.fromEntries(raw.meta.crashFields.map((field, index) => [field, index]))
const stateById = new Map(raw.states.map((state) => [state.id, state]))
const countyById = new Map(raw.counties.map((county) => [county.id, county]))
const crashByCase = new Map(raw.crashes.map((crash) => [crash[C.case], crash]))
const number = new Intl.NumberFormat('en-US')
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 })
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const monthDays = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
const nationalPopulation = raw.states.reduce((sum, state) => sum + state.population, 0)

function countBy(records, field, order = null) {
  const values = new Map()
  records.forEach((row) => values.set(row[F[field]], (values.get(row[F[field]]) || 0) + 1))
  const result = [...values].map(([key, value]) => ({ key, value }))
  return order ? order.map((key) => ({ key, value: values.get(key) || 0 })) : result.sort((a, b) => b.value - a.value)
}

function MiniBarChart({ data, labels, color = '#ef5b3f', onSelect }) {
  const max = Math.max(...data.map((d) => d.value), 1)
  return <div className="mini-bars">
    {data.map((item) => <button className="mini-bar-row" key={item.key} onClick={() => onSelect?.(item.key)} disabled={!onSelect}>
      <span className="mini-label">{labels?.[item.key] || item.key}</span>
      <span className="mini-track"><span className="mini-fill" style={{ width: `${item.value / max * 100}%`, background: color }} /></span>
      <span className="mini-value">{number.format(item.value)}</span>
    </button>)}
  </div>
}

function MonthlyChart({ data, activeMonth, onSelect }) {
  const max = Math.max(...data.map((d) => d.value), 1)
  const width = 760, height = 205, pad = { l: 40, r: 12, t: 16, b: 34 }
  const step = (width - pad.l - pad.r) / data.length
  const y = (value) => pad.t + (height - pad.t - pad.b) * (1 - value / max)
  const points = data.map((d, i) => `${pad.l + step * i + step / 2},${y(d.value)}`).join(' ')
  return <svg className="monthly-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Monthly traffic fatalities">
    {[0, .5, 1].map((tick) => <g key={tick}>
      <line x1={pad.l} x2={width - pad.r} y1={y(max * tick)} y2={y(max * tick)} className="gridline" />
      <text x={pad.l - 8} y={y(max * tick) + 4} textAnchor="end">{Math.round(max * tick / 100) * 100}</text>
    </g>)}
    <polyline points={points} className="trend-line" />
    {data.map((d, i) => {
      const cx = pad.l + step * i + step / 2
      return <g key={d.key} className="chart-point" onClick={() => onSelect(activeMonth === d.key ? 'All' : d.key)}>
        <rect x={pad.l + step * i} y={pad.t} width={step} height={height - pad.t - pad.b} fill="transparent" />
        <circle cx={cx} cy={y(d.value)} r={activeMonth === d.key ? 6 : 4} className={activeMonth === d.key ? 'active' : ''} />
        <text x={cx} y={height - 10} textAnchor="middle">{months[d.key - 1]}</text>
        <title>{months[d.key - 1]}: {number.format(d.value)} fatalities</title>
      </g>
    })}
  </svg>
}

function Heatmap({ records }) {
  const cells = Array.from({ length: 7 }, () => Array(24).fill(0))
  records.forEach((row) => { if (row[F.hour] >= 0) cells[row[F.weekday] - 1][row[F.hour]] += 1 })
  const max = Math.max(...cells.flat(), 1)
  return <div className="heatmap-wrap">
    <div className="heat-hours">{[0, 4, 8, 12, 16, 20].map((h) => <span key={h} style={{ gridColumn: `${h + 1} / span 4` }}>{h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`}</span>)}</div>
    <div className="heat-body">
      <div className="heat-days">{weekdays.map((day) => <span key={day}>{day}</span>)}</div>
      <div className="heat-grid">{cells.flatMap((row, day) => row.map((value, hour) => <span key={`${day}-${hour}`} className="heat-cell" style={{ '--heat': value / max }}><span className="tooltip">{weekdays[day]} {hour === 0 ? '12am' : hour < 12 ? `${hour}am` : hour === 12 ? '12pm' : `${hour - 12}pm`}: {number.format(value)}</span></span>))}</div>
    </div>
    <div className="heat-legend"><span>Fewer</span><i /><i /><i /><i /><span>More fatalities</span></div>
  </div>
}

function USMap({ stateStats, metric, selectedState, onSelect }) {
  const [hover, setHover] = useState(null)
  const features = useMemo(() => feature(statesTopo, statesTopo.objects.states).features, [])
  const path = geoPath(geoAlbersUsa().scale(1280).translate([487.5, 305]))
  const values = [...stateStats.values()].map((d) => metric === 'rate' ? d.rate : d.count)
  const max = Math.max(...values, 1)
  const color = (value) => {
    const t = Math.min(value / max, 1)
    return `color-mix(in srgb, #ef5b3f ${18 + t * 82}%, #f3eee5)`
  }
  return <div className="map-wrap">
    <svg className="us-map" viewBox="0 0 975 610" role="img" aria-label="United States traffic fatality choropleth">
      {features.map((shape) => {
        const id = Number(shape.id), stat = stateStats.get(id) || { count: 0, rate: 0 }
        const state = stateById.get(id)
        if (!state) return null
        return <path key={id} d={path(shape)} fill={color(metric === 'rate' ? stat.rate : stat.count)} className={selectedState === id ? 'selected' : ''}
          onMouseEnter={(event) => setHover({ x: event.clientX, y: event.clientY, state, stat })}
          onMouseMove={(event) => setHover((old) => old && ({ ...old, x: event.clientX, y: event.clientY }))}
          onMouseLeave={() => setHover(null)} onClick={() => onSelect(selectedState === id ? 'All' : id)} />
      })}
    </svg>
    {hover && <div className="map-tooltip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
      <strong>{hover.state.name}</strong><span>{number.format(hover.stat.count)} fatalities</span><span>{decimal.format(hover.stat.rate)} per 100k</span>
    </div>}
    <div className="map-scale"><span>Lower</span><span className="gradient" /><span>Higher</span></div>
  </div>
}

function Select({ label, value, onChange, children }) {
  return <label className="filter"><span>{label}</span><div><select value={value} onChange={(e) => onChange(e.target.value)}>{children}</select><ChevronDown size={15} /></div></label>
}

function Kpi({ label, value, note, icon }) {
  return <div className="kpi"><div className="kpi-top"><span>{label}</span>{icon}</div><strong>{value}</strong><small>{note}</small></div>
}

const defaultFilters = { state: 'All', county: 'All', month: 'All', road: 'All', user: 'All', route: 'All', functional: 'All', intersection: 'All', relation: 'All' }

function crashMatches(crash, filters, ignore = []) {
  if (!crash) return false
  return (ignore.includes('state') || filters.state === 'All' || crash[C.state] === Number(filters.state)) &&
    (ignore.includes('county') || filters.county === 'All' || crash[C.county] === Number(filters.county)) &&
    (filters.month === 'All' || crash[C.month] === Number(filters.month)) &&
    (filters.road === 'All' || crash[C.road] === filters.road) &&
    (filters.route === 'All' || crash[C.route] === filters.route) &&
    (filters.functional === 'All' || crash[C.functional] === filters.functional) &&
    (filters.intersection === 'All' || crash[C.intersection] === filters.intersection) &&
    (filters.relation === 'All' || crash[C.roadRelation] === filters.relation)
}

export default function App() {
  const [filters, setFilters] = useState(defaultFilters)
  const [mapMetric, setMapMetric] = useState('rate')
  const [selectedCrash, setSelectedCrash] = useState(null)
  const update = (key, value) => setFilters((old) => ({ ...old, [key]: value }))
  const updateState = (state, county = 'All') => setFilters((old) => ({ ...old, state, county }))
  const filtered = useMemo(() => raw.records.filter((row) =>
    crashMatches(crashByCase.get(row[F.case]), filters) && (filters.user === 'All' || row[F.user] === filters.user)
  ), [filters])
  const filteredCaseIds = useMemo(() => new Set(filtered.map((row) => row[F.case])), [filtered])
  const filteredCrashes = useMemo(() => [...filteredCaseIds].map((id) => crashByCase.get(id)).filter(Boolean), [filteredCaseIds])
  const selectedPopulation = filters.county !== 'All' ? countyById.get(Number(filters.county)).population : filters.state === 'All' ? nationalPopulation : stateById.get(Number(filters.state)).population
  const uniqueCrashes = filteredCaseIds.size
  const days = filters.month === 'All' ? 366 : monthDays[Number(filters.month) - 1]
  const nationalShare = filtered.length / raw.meta.fatalities * 100
  const stateStats = useMemo(() => {
    const map = new Map(raw.states.map((state) => [state.id, { count: 0, rate: 0 }]))
    const mapRecords = raw.records.filter((row) => crashMatches(crashByCase.get(row[F.case]), filters, ['state', 'county']) && (filters.user === 'All' || row[F.user] === filters.user))
    mapRecords.forEach((row) => map.get(row[F.state]).count += 1)
    map.forEach((stat, id) => { stat.rate = stat.count / stateById.get(id).population * 100000 })
    return map
  }, [filters])
  const ranking = [...stateStats].map(([id, stat]) => ({ id, ...stateById.get(id), ...stat })).sort((a, b) => b[mapMetric] - a[mapMetric]).slice(0, 8)
  const countyStats = useMemo(() => {
    const map = new Map()
    raw.records.forEach((row) => {
      const crash = crashByCase.get(row[F.case])
      if (!crashMatches(crash, filters, ['county']) || (filters.user !== 'All' && row[F.user] !== filters.user)) return
      const id = crash[C.county]
      if (!map.has(id)) map.set(id, { count: 0, rate: 0 })
      map.get(id).count += 1
    })
    map.forEach((stat, id) => { const county = countyById.get(id); stat.rate = county ? stat.count / county.population * 100000 : 0 })
    return map
  }, [filters])
  const countyRanking = [...countyStats].map(([id, stat]) => ({ id, ...countyById.get(id), ...stat })).filter((county) => county.name).sort((a, b) => b.rate - a.rate)
  const monthly = countBy(filtered, 'month', Array.from({ length: 12 }, (_, i) => i + 1))
  const roadUsers = countBy(filtered, 'user')
  const ages = countBy(filtered, 'age', ['0–15', '16–24', '25–34', '35–44', '45–54', '55–64', '65–74', '75+', 'Unknown'])
  const conditions = [
    { label: 'In rural areas', count: filtered.filter((r) => r[F.road] === 'Rural').length },
    { label: 'In darkness', count: filtered.filter((r) => r[F.light] === 'Dark').length },
    { label: 'In speeding-related crashes', count: filtered.filter((r) => r[F.speeding] === 1).length },
    { label: 'Driver drinking reported', count: filtered.filter((r) => r[F.drinking] === 1).length },
  ]

  return <>
    <header><a className="brand" href="#top"><span><CarFront size={18} /></span><b>RoadRisk</b><em>/ FARS 2024</em></a><nav><a href="#geography">States</a><a href="#locations">Locations</a><a href="#patterns">Patterns</a><a href="#about">About</a></nav><a className="source-link" href={raw.meta.farsUrl}>NHTSA source <ArrowUpRight size={14} /></a></header>
    <main id="top">
      <section className="hero">
        <div><span className="eyebrow">United States · Annual FARS data</span><h1>Every number was<br />someone’s <i>journey.</i></h1><p>Explore when, where, and for whom fatal traffic crashes happened across the U.S. in 2024.</p></div>
        <div className="hero-stat"><span>People killed</span><strong>39,254</strong><p><ArrowDownRight size={18} /> 4.0% from 2023</p><small>Final annual count · released April 2026</small></div>
      </section>

      <section className="filterbar">
        <div className="filter-title"><span><MapIcon size={18} /></span><div><b>Explore the data</b><small>Filters update every chart</small></div></div>
        <Select label="State" value={filters.state} onChange={(v) => updateState(v)}><option value="All">All states</option>{raw.states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        <Select label="Month" value={filters.month} onChange={(v) => update('month', v)}><option value="All">All months</option>{months.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</Select>
        <Select label="Road context" value={filters.road} onChange={(v) => update('road', v)}><option>All</option><option>Urban</option><option>Rural</option><option>Unknown</option></Select>
        <Select label="Road user" value={filters.user} onChange={(v) => update('user', v)}><option>All</option>{['Vehicle occupant', 'Motorcyclist', 'Pedestrian', 'Cyclist', 'Other / unknown'].map((v) => <option key={v}>{v}</option>)}</Select>
        <button className="reset" onClick={() => { setFilters(defaultFilters); setSelectedCrash(null) }}><RotateCcw size={16} /> Reset</button>
      </section>

      <section className="kpis">
        <Kpi label="Fatalities" value={number.format(filtered.length)} note={`${decimal.format(nationalShare)}% of the U.S. total`} icon={<span className="dot coral" />} />
        <Kpi label="Fatal crashes" value={number.format(uniqueCrashes)} note="Unique FARS crash records" icon={<span className="dot navy" />} />
        <Kpi label="Average per day" value={decimal.format(filtered.length / days)} note={filters.month === 'All' ? 'Across the 2024 leap year' : `During ${months[Number(filters.month) - 1]}`} icon={<span className="dot amber" />} />
        <Kpi label="Rate per 100k" value={decimal.format(filtered.length / selectedPopulation * 100000)} note={filters.county !== 'All' ? `Using ${countyById.get(Number(filters.county)).name} population` : filters.state === 'All' ? 'Using 2024 U.S. population' : `Using ${stateById.get(Number(filters.state)).name} population`} icon={<span className="dot teal" />} />
      </section>

      <section className="map-section" id="geography">
        <div className="section-heading"><div><span className="eyebrow">Geography</span><h2>The burden is not evenly shared.</h2><p>Click a state to focus every view. Rates use Census 2024 population estimates.</p></div><div className="toggle"><button className={mapMetric === 'rate' ? 'active' : ''} onClick={() => setMapMetric('rate')}>Rate</button><button className={mapMetric === 'count' ? 'active' : ''} onClick={() => setMapMetric('count')}>Count</button></div></div>
        <div className="map-grid"><USMap stateStats={stateStats} metric={mapMetric} selectedState={filters.state === 'All' ? null : Number(filters.state)} onSelect={(v) => updateState(String(v))} />
          <aside className="ranking"><div><b>Highest {mapMetric === 'rate' ? 'rates' : 'counts'}</b><small>{mapMetric === 'rate' ? 'Fatalities per 100,000 people' : 'Total fatalities'}</small></div>{ranking.map((state, index) => <button key={state.id} onClick={() => updateState(filters.state === String(state.id) ? 'All' : String(state.id))}><span className="rank">{String(index + 1).padStart(2, '0')}</span><span><b>{state.name}</b><small>{number.format(state.count)} deaths</small></span><strong>{mapMetric === 'rate' ? decimal.format(state.rate) : number.format(state.count)}</strong></button>)}</aside>
        </div>
      </section>

      <LocationExplorer raw={raw} C={C} F={F} filters={filters} setFilter={update} setState={updateState} filteredCrashes={filteredCrashes} countyStats={countyStats} countyRanking={countyRanking} selectedCrash={selectedCrash} setSelectedCrash={setSelectedCrash} countyById={countyById} stateById={stateById} />

      <section className="patterns" id="patterns">
        <div className="section-heading compact"><div><span className="eyebrow">Patterns in time</span><h2>Risk changes with the clock.</h2></div></div>
        <div className="panel-grid"><article className="panel wide"><div className="panel-head"><div><h3>Fatalities by month</h3><p>Click a point to filter the dashboard</p></div><span className="badge">2024</span></div><MonthlyChart data={monthly} activeMonth={filters.month === 'All' ? null : Number(filters.month)} onSelect={(v) => update('month', v)} /></article>
          <article className="panel"><div className="panel-head"><div><h3>Day & time</h3><p>Darker cells represent more deaths</p></div></div><Heatmap records={filtered} /></article>
        </div>
      </section>

      <section className="detail-grid">
        <article className="panel"><div className="panel-head"><div><h3>Who was killed</h3><p>Fatalities by road user</p></div></div><MiniBarChart data={roadUsers} color="#113a46" onSelect={(v) => update('user', v)} /></article>
        <article className="panel"><div className="panel-head"><div><h3>Age profile</h3><p>Age at time of crash</p></div></div><MiniBarChart data={ages} color="#e5a53a" /></article>
        <article className="panel condition-panel"><div className="panel-head"><div><h3>Crash context</h3><p>These categories can overlap</p></div></div><div className="conditions">{conditions.map((item) => <div key={item.label}><strong>{filtered.length ? Math.round(item.count / filtered.length * 100) : 0}<sup>%</sup></strong><span>{item.label}</span><small>{number.format(item.count)} fatalities</small></div>)}</div></article>
      </section>

      <section className="about" id="about"><div className="about-mark"><BookOpen size={28} /></div><div><span className="eyebrow">Read this first</span><h2>What this data can—and cannot—tell us.</h2></div><div className="about-copy"><p>FARS is a census of crashes on U.S. public trafficways that result in a death within 30 days. It is the most complete national source for fatal crashes, but it does not describe all crashes or injuries.</p><p>“Speeding-related” follows the vehicle-level FARS speed-related flag. “Driver drinking reported” uses the raw driver drinking field; it is not the same as NHTSA’s official alcohol-impaired estimate, which incorporates imputed BAC values.</p><div className="about-links"><a href={raw.meta.farsUrl}>Download NHTSA FARS 2024 <ArrowUpRight size={14} /></a><a href={raw.meta.censusUrl}>Census population source <ArrowUpRight size={14} /></a></div></div></section>
    </main>
    <footer><div className="brand"><span><CarFront size={17} /></span><b>RoadRisk</b></div><p>Built from public NHTSA and U.S. Census Bureau data.</p><span className="footer-note"><Info size={14} /> Last data release: April 2026</span></footer>
  </>
}
