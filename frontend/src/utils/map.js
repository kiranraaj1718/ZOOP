import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import '../styles/map.css';

/** Coordinates arrive as [longitude, latitude]. Leaflet wants the opposite order. */
export const toLeaflet = ([longitude, latitude]) => [latitude, longitude];

/** A map of the service area, with OpenStreetMap below it. */
export function createMap(element, serviceArea, { outline = true } = {}) {
  const map = L.map(element, { scrollWheelZoom: false, zoomSnap: 0.5 });
  const [west, south, east, north] = serviceArea;
  const area = L.latLngBounds([south, west], [north, east]);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  if (outline) L.rectangle(area, { color: '#16699b', weight: 2, dashArray: '6 6', fill: false, interactive: false }).addTo(map);
  map.fitBounds(area);
  return map;
}

/** Kinds: school, both, pickup, drop_off, inactive. Each has its own shape, not only its own colour. */
export const markerIcon = (kind) => {
  // At least 24 pixels, so that a marker is easy to hit with a finger. The symbol itself is smaller.
  const size = kind === 'school' ? 26 : 24;
  return L.divIcon({
    className: 'map-symbol',
    html: `<span class="map-marker map-marker-${kind}"></span>`,
    iconSize: [size, size],
  });
};

// Leaflet inserts popup text as HTML. Text from data is added as plain text instead.
export function popup(title, detail, href) {
  const box = document.createElement('div');
  const heading = box.appendChild(document.createElement(href ? 'a' : 'strong'));
  heading.textContent = title;
  if (href) heading.href = href;
  box.appendChild(document.createElement('div')).textContent = detail;
  return box;
}
