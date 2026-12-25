export type VehicleType = 'motorcycle' | 'car' | 'bicycle' | 'other'

export type Vehicle = {
  id: string
  name: string
  type: VehicleType
  color: string
}

export type VehicleInput = Omit<Vehicle, 'id'>

export type Location = {
  id: string
  vehicleId: string
  lat: number
  lng: number
  accuracyM: number
  seenAt: string
  source: 'apple' | 'google'
}
