import { normalizeCity, validCity } from '../../shared/freight.mjs'

export interface SettlementInput {
  text: string
  area?: string
}

export interface SettlementSuggestion {
  name: string
  area?: string
}

const localSettlementsList: SettlementSuggestion[] = [
  ...[
    'Москва', 'Санкт-Петербург', 'Казань', 'Нижний Новгород', 'Екатеринбург', 'Ростов-на-Дону',
    'Новосибирск', 'Краснодар', 'Воронеж', 'Самара', 'Уфа', 'Челябинск', 'Пермь', 'Тверь',
    'Владимир', 'Ярославль', 'Волгоград', 'Омск', 'Тюмень', 'Красноярск',
  ].map(name => ({ name })),
  { name: 'село Дивеево', area: 'Нижегородская область' },
  { name: 'село Константиново', area: 'Рязанская область' },
  { name: 'село Сростки', area: 'Алтайский край' },
  { name: 'село Архыз', area: 'Карачаево-Черкесская Республика' },
  { name: 'село Териберка', area: 'Мурманская область' },
  { name: 'село Ширяево', area: 'Самарская область' },
  { name: 'деревня Верхние Мандроги', area: 'Ленинградская область' },
  { name: 'деревня Кинерма', area: 'Республика Карелия' },
]

const apiKey = (import.meta.env.VITE_2GIS_API_KEY || '').trim()
const resultLimit = 6
export const twoGisSuggestionsEnabled = Boolean(apiKey)

export function localSettlements(query: string): SettlementSuggestion[] {
  const key = normalizeCity(query)
  if (!key) return []
  return localSettlementsList.filter(({ name }) =>
    normalizeCity(name).includes(key) || name.toLocaleLowerCase('ru').replace(/ё/g, 'е').includes(key)).slice(0, resultLimit)
}

type TwoGisAdminDivision = {
  name?: unknown
  type?: unknown
}

type TwoGisResult = {
  name?: unknown
  type?: unknown
  subtype?: unknown
  adm_div?: TwoGisAdminDivision[]
}

export async function searchSettlements(query: string, signal: AbortSignal): Promise<SettlementSuggestion[]> {
  const params = new URLSearchParams({
    key: apiKey,
    q: query,
    type: 'adm_div',
    locale: 'ru_RU',
    fields: 'items.name,items.type,items.subtype,items.adm_div',
  })
  const response = await fetch('https://catalog.api.2gis.com/3.0/suggests?' + params, {
    signal, credentials: 'omit', cache: 'no-store',
  })
  if (!response.ok) throw new Error('Подсказки 2ГИС недоступны')
  const data: { result?: { items?: TwoGisResult[] } } = await response.json()
  if (!data || typeof data !== 'object' || (data.result?.items !== undefined && !Array.isArray(data.result.items))) {
    throw new Error('Некорректный ответ 2ГИС')
  }

  const suggestions = new Map<string, SettlementSuggestion>()
  for (const item of data.result?.items ?? []) {
    if (item?.type !== 'adm_div' || !['city', 'settlement', 'village', 'town', 'locality'].includes(String(item.subtype))) continue
    const name = typeof item.name === 'string' ? item.name.trim().replace(/\s+/g, ' ') : ''
    if (!validCity(name)) continue
    const divisions = Array.isArray(item.adm_div) ? item.adm_div : []
    const country = divisions.find(division => division.type === 'country')?.name
    if (typeof country === 'string' && !['Россия', 'Российская Федерация'].includes(country)) continue
    const area = divisions
      .filter(division => ['region', 'district', 'city'].includes(String(division.type)) && typeof division.name === 'string')
      .map(division => String(division.name).trim().replace(/\s+/g, ' '))
      .filter((division, index, all) => division && index === all.indexOf(division) && normalizeCity(division) !== normalizeCity(name))
      .join(', ')
    const key = normalizeCity(name) + '\n' + area.toLocaleLowerCase('ru')
    if (!suggestions.has(key)) suggestions.set(key, { name, ...(area && { area }) })
  }
  return [...suggestions.values()].slice(0, resultLimit)
}
