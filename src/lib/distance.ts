import { normalizeCity, splitPoint } from '../../shared/freight.mjs'

type Coordinates = readonly [latitude: number, longitude: number]

// Coordinates for the settlements already offered by the built-in catalogue.
// The road estimate uses a road-distance factor over the straight-line distance.
const settlementCoordinates: Record<string, Coordinates> = {
  'москва': [55.7558, 37.6176],
  'санкт-петербург': [59.9343, 30.3351],
  'казань': [55.7961, 49.1064],
  'нижний новгород': [56.3269, 44.0059],
  'екатеринбург': [56.8389, 60.6057],
  'ростов-на-дону': [47.2357, 39.7015],
  'новосибирск': [55.0084, 82.9357],
  'краснодар': [45.0355, 38.9753],
  'воронеж': [51.6755, 39.2089],
  'самара': [53.1959, 50.1002],
  'уфа': [54.7388, 55.9721],
  'челябинск': [55.1644, 61.4368],
  'пермь': [58.0105, 56.2502],
  'тверь': [56.8587, 35.9176],
  'владимир': [56.129, 40.407],
  'ярославль': [57.6261, 39.8845],
  'волгоград': [48.708, 44.5133],
  'омск': [54.9885, 73.3242],
  'тюмень': [57.1522, 65.5272],
  'красноярск': [56.0153, 92.8932],
}

function coordinates(point: string): Coordinates | undefined {
  return settlementCoordinates[normalizeCity(splitPoint(point).city)]
}

function greatCircleDistance(first: Coordinates, second: Coordinates) {
  const radians = Math.PI / 180
  const latitude = (second[0] - first[0]) * radians
  const longitude = (second[1] - first[1]) * radians
  const a = Math.sin(latitude / 2) ** 2
    + Math.cos(first[0] * radians) * Math.cos(second[0] * radians) * Math.sin(longitude / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

/** Returns a rounded road-distance estimate when every route point is known. */
export function calculateRouteDistance(from: string, to: string, stops: string): number | undefined {
  const points = [from, ...stops.split(',').map(point => point.trim()).filter(Boolean), to]
  const route = points.map(coordinates)
  if (route.some(point => !point)) return undefined
  let distance = 0
  for (let index = 1; index < route.length; index += 1) {
    distance += greatCircleDistance(route[index - 1]!, route[index]!)
  }
  return Math.max(1, Math.round(distance * 1.15 / 10) * 10)
}
