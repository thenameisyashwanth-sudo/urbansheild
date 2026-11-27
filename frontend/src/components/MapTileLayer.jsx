import { TileLayer } from 'react-leaflet'

/** Shared OpenStreetMap tile layer (no API key required; dark-mode styled via CSS). */
export default function MapTileLayer() {
  return (
    <TileLayer
      attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
    />
  )
}
