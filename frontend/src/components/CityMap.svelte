<script>
  import L from 'leaflet';
  import 'leaflet/dist/leaflet.css';

  /** Coordinates arrive as [longitude, latitude]. Leaflet wants the opposite order. */
  let { city, stops, sampleRoute } = $props();

  const toLeaflet = ([longitude, latitude]) => [latitude, longitude];

  // Leaflet inserts popup text as HTML. Text from data is added as plain text instead.
  function popup(title, detail) {
    const box = document.createElement('div');
    const heading = box.appendChild(document.createElement('strong'));
    heading.textContent = title;
    box.appendChild(document.createElement('div')).textContent = detail;
    return box;
  }

  function showMap(element) {
    const map = L.map(element, { scrollWheelZoom: false, zoomSnap: 0.5 });
    const [west, south, east, north] = city.serviceArea;
    const area = L.latLngBounds([south, west], [north, east]);

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    L.rectangle(area, { color: '#16699b', weight: 2, dashArray: '6 6', fill: false, interactive: false }).addTo(map);

    const onRoute = new Set(sampleRoute?.stopCodes);
    if (sampleRoute) {
      const line = sampleRoute.geometry.coordinates.map(toLeaflet);
      L.polyline(line, { color: '#fff', weight: 8, interactive: false }).addTo(map);
      L.polyline(line, { color: '#1c6b48', weight: 4, interactive: false }).addTo(map);
    }
    for (const stop of stops) {
      L.circleMarker(toLeaflet(stop.location), {
        radius: onRoute.has(stop.code) ? 7 : 5,
        color: '#fff',
        weight: 1.5,
        fillColor: onRoute.has(stop.code) ? '#1c6b48' : '#16699b',
        fillOpacity: 1,
      })
        .bindPopup(popup(stop.name, stop.code))
        .addTo(map);
    }
    const icon = L.divIcon({ className: '', html: '<span class="school-marker"></span>', iconSize: [26, 26] });
    L.marker(toLeaflet(city.demoSchool.location), { icon, title: city.demoSchool.name, alt: city.demoSchool.name })
      .bindPopup(popup(city.demoSchool.name, 'Fictional school'))
      .addTo(map);

    map.fitBounds(area);
    return () => map.remove();
  }
</script>

<!-- isolate keeps Leaflet's own layers below menus and dialogs. -->
<div
  {@attach showMap}
  role="region"
  aria-label="Map of {city.name} with the school and simulated pickup stops"
  class="isolate h-[26rem] w-full rounded-xl border border-line lg:h-[38rem]"
></div>

<style>
  :global(.school-marker) {
    display: block;
    width: 26px;
    height: 26px;
    border: 3px solid #fff;
    border-radius: 7px;
    background: var(--color-bad-700);
    box-shadow: 0 1px 4px rgb(0 0 0 / 45%);
  }
</style>
