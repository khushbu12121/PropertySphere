// Map/location adapter. Geocoding uses a small built-in gazetteer of supported city centroids (offline, deterministic).
// The frontend renders OpenStreetMap embeds/links (genuine public map tiles, no API key).
const CITIES = {
  bengaluru: { lat: 12.9716, lng: 77.5946, state: 'Karnataka' },
  mumbai: { lat: 19.076, lng: 72.8777, state: 'Maharashtra' },
  pune: { lat: 18.5204, lng: 73.8567, state: 'Maharashtra' },
  gurugram: { lat: 28.4595, lng: 77.0266, state: 'Haryana' },
  hyderabad: { lat: 17.385, lng: 78.4867, state: 'Telangana' },
  chandigarh: { lat: 30.7333, lng: 76.7794, state: 'Chandigarh' },
  delhi: { lat: 28.6139, lng: 77.209, state: 'Delhi' },
  noida: { lat: 28.5355, lng: 77.391, state: 'Uttar Pradesh' },
  chennai: { lat: 13.0827, lng: 80.2707, state: 'Tamil Nadu' },
};

function geocodeCity(city) {
  const c = CITIES[String(city || '').trim().toLowerCase()];
  return c ? { latitude: c.lat, longitude: c.lng, precision: 'city', provider: 'builtin-gazetteer' } : null;
}

const osmLink = (lat, lng) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=15/${lat}/${lng}`;

module.exports = { name: 'builtin-gazetteer+osm', geocodeCity, osmLink, CITIES };
