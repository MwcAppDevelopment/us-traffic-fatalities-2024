import { useEffect, useMemo, useRef, useState } from 'react'
import { geoAlbersUsa, geoPath } from 'd3-geo'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import './location.css'
import { feature } from 'topojson-client'
import countiesTopo from 'us-atlas/counties-10m.json'
import { ChevronDown, ExternalLink, LocateFixed, MapPin, X } from 'lucide-react'

const number = new Intl.NumberFormat('en-US')
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 })
const monthsLong = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

function RoadSelect({ label, value, onChange, children, disabled = false }) {
  return <label className="road-filter"><span>{label}</span><div><select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>{children}</select><ChevronDown size={14} /></div></label>
}

function CrashPointMap({ crashes, C, onSelectCrash }) {
  const nodeRef = useRef(null)
  const mapRef = useRef(null)
  const layerRef = useRef(null)

  useEffect(() => {
    if (mapRef.current || !nodeRef.current) return
    const map = L.map(nodeRef.current, { preferCanvas: true, zoomControl: true, minZoom: 3 }).setView([38.4, -96], 4)
    L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap contributors &copy; CARTO', maxZoom: 18,
    }).addTo(map)
    mapRef.current = map
    return () => { map.remove(); mapRef.current = null }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (layerRef.current) layerRef.current.remove()
    const layer = L.layerGroup()
    const bounds = []
    crashes.forEach((crash) => {
      const lat = crash[C.lat], lon = crash[C.lon]
      if (lat == null || lon == null) return
      bounds.push([lat, lon])
      const marker = L.circleMarker([lat, lon], {
        radius: Math.min(3 + crash[C.fatalities], 8), weight: 0.8,
        color: '#8f2e21', fillColor: '#ef5b3f', fillOpacity: 0.58,
      })
      marker.on('click', () => onSelectCrash(crash[C.case]))
      marker.bindTooltip(`${crash[C.countyName]} · ${crash[C.fatalities]} ${crash[C.fatalities] === 1 ? 'fatality' : 'fatalities'}`, { direction: 'top' })
      layer.addLayer(marker)
    })
    layer.addTo(map)
    layerRef.current = layer
    if (bounds.length && crashes.length < 15000) map.fitBounds(bounds, { padding: [28, 28], maxZoom: 10 })
    else map.setView([38.4, -96], 4)
  }, [crashes, C, onSelectCrash])

  return <div className="point-map-shell"><div ref={nodeRef} className="point-map" /><div className="map-count"><MapPin size={13} /><b>{number.format(crashes.filter((row) => row[C.lat] != null).length)}</b> mapped crashes</div></div>
}

function CountyMap({ countyStats, countyById, selectedCounty, metric, onSelectCounty }) {
  const [hover, setHover] = useState(null)
  const shapes = useMemo(() => feature(countiesTopo, countiesTopo.objects.counties).features, [])
  const path = geoPath(geoAlbersUsa().scale(1280).translate([487.5, 305]))
  const max = Math.max(...[...countyStats.values()].map((stat) => metric === 'rate' ? stat.rate : stat.count), 1)
  const fill = (value) => `color-mix(in srgb, #ef5b3f ${value ? 13 + Math.min(value / max, 1) * 87 : 0}%, #eeeae2)`
  return <div className="county-map-wrap">
    <svg className="county-map" viewBox="0 0 975 610" role="img" aria-label="County traffic fatality choropleth">
      {shapes.map((shape) => {
        const id = Number(shape.id), county = countyById.get(id)
        if (!county) return null
        const stat = countyStats.get(id) || { count: 0, rate: 0 }
        return <path key={id} d={path(shape)} fill={fill(metric === 'rate' ? stat.rate : stat.count)} className={selectedCounty === id ? 'selected' : ''}
          onMouseEnter={(event) => setHover({ x: event.clientX, y: event.clientY, county, stat })}
          onMouseMove={(event) => setHover((old) => old && { ...old, x: event.clientX, y: event.clientY })}
          onMouseLeave={() => setHover(null)} onClick={() => onSelectCounty(id)} />
      })}
    </svg>
    {hover && <div className="map-tooltip" style={{ left: hover.x + 14, top: hover.y + 14 }}><strong>{hover.county.name}</strong><span>{number.format(hover.stat.count)} fatalities</span><span>{decimal.format(hover.stat.rate)} per 100k</span></div>}
    <div className="map-scale"><span>Lower</span><span className="gradient" /><span>Higher</span></div>
  </div>
}

function CrashDetail({ crash, C, victims, state, onClose }) {
  if (!crash) return <aside className="crash-detail empty"><LocateFixed size={25} /><h3>Select a crash</h3><p>Click any point to inspect the roadway, time, conditions, and people killed.</p></aside>
  const time = crash[C.hour] < 0 ? 'Time not reported' : `${crash[C.hour] % 12 || 12}:${crash[C.minute] < 0 ? '00' : String(crash[C.minute]).padStart(2, '0')} ${crash[C.hour] < 12 ? 'AM' : 'PM'}`
  const place = crash[C.city] === 'Not Applicable' || crash[C.city] === 'Unknown' ? `${crash[C.countyName]} County` : `${crash[C.city]}, ${state.abbr}`
  const victimGroups = new Map()
  victims.forEach((victim) => {
    const key = `${victim.user} · ${victim.age} · ${victim.sex}`
    victimGroups.set(key, (victimGroups.get(key) || 0) + 1)
  })
  return <aside className="crash-detail"><button className="detail-close" onClick={onClose} aria-label="Close crash details"><X size={17} /></button>
    <span className="eyebrow">FARS case {crash[C.case]}</span><h3>{crash[C.roadName] || 'Unnamed trafficway'}</h3><p className="detail-place"><MapPin size={14} /> {place}</p>
    <div className="detail-total"><strong>{crash[C.fatalities]}</strong><span>{crash[C.fatalities] === 1 ? 'person killed' : 'people killed'}<small>{crash[C.vehicles]} {crash[C.vehicles] === 1 ? 'vehicle' : 'vehicles'} involved</small></span></div>
    <dl>
      <div><dt>Date & time</dt><dd>{monthsLong[crash[C.month] - 1]} {crash[C.day]}, 2024 · {time}</dd></div>
      <div><dt>Road system</dt><dd>{crash[C.route]} · {crash[C.functional]}</dd></div>
      <div><dt>Road position</dt><dd>{crash[C.intersection]} · {crash[C.roadRelation]}</dd></div>
      <div><dt>Conditions</dt><dd>{crash[C.light]} · {crash[C.weather]} · {crash[C.road]}</dd></div>
      <div><dt>Work zone</dt><dd>{crash[C.workZone]}</dd></div>
    </dl>
    <div className="victim-list"><b>People killed</b>{[...victimGroups].map(([label, count]) => <span key={label}>{count > 1 ? `${count}× ` : ''}{label}</span>)}</div>
    <div className="detail-tags">{crash[C.speeding] === 1 && <span>Speeding-related</span>}{crash[C.drinking] === 1 && <span>Driver drinking reported</span>}</div>
    {crash[C.lat] != null && <a className="coordinate-link" href={`https://www.openstreetmap.org/?mlat=${crash[C.lat]}&mlon=${crash[C.lon]}#map=16/${crash[C.lat]}/${crash[C.lon]}`} target="_blank" rel="noreferrer"><span>{crash[C.lat].toFixed(5)}, {crash[C.lon].toFixed(5)}</span><ExternalLink size={13} /></a>}
  </aside>
}

export default function LocationExplorer({ raw, C, F, filters, setFilter, setState, filteredCrashes, countyStats, countyRanking, selectedCrash, setSelectedCrash, countyById, stateById }) {
  const [mode, setMode] = useState('points')
  const [metric, setMetric] = useState('rate')
  const options = useMemo(() => ({
    routes: [...new Set(raw.crashes.map((row) => row[C.route]))].sort(),
    functional: [...new Set(raw.crashes.map((row) => row[C.functional]))].sort(),
    intersections: [...new Set(raw.crashes.map((row) => row[C.intersection]))].sort(),
    relations: [...new Set(raw.crashes.map((row) => row[C.roadRelation]))].sort(),
  }), [raw, C])
  const counties = useMemo(() => raw.counties.filter((county) => filters.state !== 'All' && county.state === Number(filters.state)).sort((a, b) => a.name.localeCompare(b.name)), [raw, filters.state])
  const crash = selectedCrash ? raw.crashes.find((row) => row[C.case] === selectedCrash) : null
  const victims = selectedCrash ? raw.records.filter((row) => row[F.case] === selectedCrash).map((row) => ({ age: row[F.age], sex: row[F.sex], user: row[F.user] })) : []
  const state = crash ? stateById.get(crash[C.state]) : null
  const selectCounty = (id) => {
    const county = countyById.get(id)
    if (!county) return
    setState(String(county.state), String(id))
  }
  return <section className="location-section" id="locations">
    <div className="section-heading"><div><span className="eyebrow">Street-level geography</span><h2>Explore every recorded location.</h2><p>Map individual crashes or compare counties, then narrow by roadway context.</p></div><div className="mode-toggle"><button className={mode === 'points' ? 'active' : ''} onClick={() => setMode('points')}>Crash points</button><button className={mode === 'counties' ? 'active' : ''} onClick={() => setMode('counties')}>Counties</button></div></div>
    <div className="road-filters">
      <RoadSelect label="County" value={filters.county} disabled={filters.state === 'All'} onChange={(value) => setFilter('county', value)}><option value="All">{filters.state === 'All' ? 'Choose a state first' : 'All counties'}</option>{counties.map((county) => <option key={county.id} value={county.id}>{county.name}</option>)}</RoadSelect>
      <RoadSelect label="Route type" value={filters.route} onChange={(value) => setFilter('route', value)}><option>All</option>{options.routes.map((value) => <option key={value}>{value}</option>)}</RoadSelect>
      <RoadSelect label="Road class" value={filters.functional} onChange={(value) => setFilter('functional', value)}><option>All</option>{options.functional.map((value) => <option key={value}>{value}</option>)}</RoadSelect>
      <RoadSelect label="Intersection" value={filters.intersection} onChange={(value) => setFilter('intersection', value)}><option>All</option>{options.intersections.map((value) => <option key={value}>{value}</option>)}</RoadSelect>
      <RoadSelect label="Road position" value={filters.relation} onChange={(value) => setFilter('relation', value)}><option>All</option>{options.relations.map((value) => <option key={value}>{value}</option>)}</RoadSelect>
    </div>
    {mode === 'points' ? <div className="location-grid"><CrashPointMap crashes={filteredCrashes} C={C} onSelectCrash={setSelectedCrash} /><CrashDetail crash={crash} C={C} victims={victims} state={state} onClose={() => setSelectedCrash(null)} /></div> : <div className="county-grid"><div><div className="county-toolbar"><span>{number.format(countyStats.size)} counties with fatalities</span><div className="toggle"><button className={metric === 'rate' ? 'active' : ''} onClick={() => setMetric('rate')}>Rate</button><button className={metric === 'count' ? 'active' : ''} onClick={() => setMetric('count')}>Count</button></div></div><CountyMap countyStats={countyStats} countyById={countyById} selectedCounty={filters.county === 'All' ? null : Number(filters.county)} metric={metric} onSelectCounty={selectCounty} /></div><aside className="ranking county-ranking"><div><b>Highest county {metric === 'rate' ? 'rates' : 'counts'}</b><small>{filters.state === 'All' ? 'Nationwide' : stateById.get(Number(filters.state)).name}</small></div>{[...countyRanking].sort((a, b) => b[metric] - a[metric]).slice(0, 10).map((county, index) => <button key={county.id} onClick={() => selectCounty(county.id)}><span className="rank">{String(index + 1).padStart(2, '0')}</span><span><b>{county.name}</b><small>{number.format(county.count)} deaths</small></span><strong>{metric === 'rate' ? decimal.format(county.rate) : number.format(county.count)}</strong></button>)}</aside></div>}
    <p className="location-note">Coordinates are reported by state FARS analysts and may be approximate. {number.format(raw.crashes.filter((row) => row[C.lat] == null).length)} crashes lack usable coordinates and remain included in county totals.</p>
  </section>
}
