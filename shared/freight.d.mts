export interface Route {
  from: string
  to: string
  fromArea?: string
  toArea?: string
}

export interface Shipment extends Route {
  id: string
  stops: string[]
  loadingAddress?: string
  unloadingAddress?: string
  distanceKm?: number
  cargo: string
  volume?: string | number
  loadingMethod?: string
  requiredVehicle?: string | string[]
  scaleLength?: number
  scaleCapacity?: number
  heightLimit?: number
  weightLimit?: number
  documents?: string
  phone?: string
  weight: number
  date: string
  price: number
  paymentMethod?: string
  notes: string
  createdAt: number
  demo?: boolean
}

export const cargoTypes: readonly string[]
export const vehicleTypes: readonly string[]
export const requestedVehicleTypes: readonly string[]
export const paymentMethods: readonly string[]
export const charterOptions: readonly string[]
export function normalizeCharter(value: string): string
export function splitPoint(value: string): { city: string; address: string }
export function validPhone(value: string): boolean
export function freightDetails(shipment: Shipment): [string, string][]
export function normalizeCity(city: string): string
export function validCity(city: string): boolean
export function sameSettlement(first: string, second: string, firstArea?: string, secondArea?: string): boolean
export function validRoute(from: string, to: string, stops?: string[], areas?: Pick<Route, 'fromArea' | 'toArea'>): boolean
export function matchesRoute(shipment: Route & Pick<Shipment, 'stops'>, route: Route): boolean
export function dateKey(date?: Date): string
export function validPickup(date: string, today?: string): boolean
export function parsePositiveNumber(value: string, max: number): number | null
export function formatPickup(date: string): string
export function formatMoney(amount: number): string
