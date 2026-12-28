import { useEffect, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { normalizeCity, sameSettlement, splitPoint } from '../shared/freight.mjs'
import { localSettlements, searchSettlements, twoGisSuggestionsEnabled } from './lib/settlements'
import type { SettlementInput, SettlementSuggestion } from './lib/settlements'

type SearchResult = { query: string; options: SettlementSuggestion[]; failed?: boolean }

const debounceMs = 300
const timeoutMs = 4000
const maxStops = 5
const maxResults = 6

export function SettlementAutocomplete({
  id, value, onChange, placeholder, icon, invalid, allowAddress, multiple, recent = [],
}: {
  id: string
  value: SettlementInput
  onChange: (value: SettlementInput) => void
  placeholder: string
  icon: ReactNode
  invalid?: boolean
  allowAddress?: boolean
  multiple?: boolean
  recent?: readonly SettlementSuggestion[]
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [remote, setRemote] = useState<SearchResult>()
  const prefix = multiple ? value.text.slice(0, value.text.lastIndexOf(',') + 1) : ''
  const previousStops = prefix.split(',').map(normalizeCity).filter(Boolean)
  const maxLength = multiple ? 329 : allowAddress ? 250 : 100
  const searchOpen = open && (multiple ? previousStops.length < maxStops : !value.text.includes(','))
  const query = searchOpen ? value.text.slice(prefix.length).trim().replace(/\s+/g, ' ') : ''
  const online = searchOpen && twoGisSuggestionsEnabled && query.length >= 2 && query.length <= 100 && /\p{L}/u.test(query)
  const current = online && remote?.query === query ? remote : undefined
  const loading = online && !current
  const options: SettlementSuggestion[] = []
  if (searchOpen) {
    const key = normalizeCity(query)
    const catalog = current?.options.length ? current.options : localSettlements(query)
    for (const option of [...catalog, ...recent.filter(({ name }) => normalizeCity(name).includes(key))]) {
      const optionLength = prefix.length + (prefix ? 1 : 0) + option.name.length
      if (optionLength > maxLength || previousStops.includes(normalizeCity(option.name))) continue
      if (options.some(existing => sameSettlement(existing.name, option.name,
        multiple ? undefined : existing.area, multiple ? undefined : option.area))) continue
      options.push(option)
      if (options.length === maxResults) break
    }
  }
  const listId = id + '-suggestions'
  const areaId = id + '-area'

  useEffect(() => {
    if (!online) return
    const controller = new AbortController()
    let disposed = false
    let deadline: number | undefined
    const timer = window.setTimeout(async () => {
      deadline = window.setTimeout(() => controller.abort(), timeoutMs)
      try {
        const options = await searchSettlements(query, controller.signal)
        if (!disposed) {
          setActive(-1)
          setRemote({ query, options })
        }
      } catch {
        if (!disposed) setRemote({ query, options: [], failed: true })
      } finally {
        window.clearTimeout(deadline)
      }
    }, debounceMs)
    return () => {
      disposed = true
      window.clearTimeout(timer)
      window.clearTimeout(deadline)
      controller.abort()
    }
  }, [online, query])

  useEffect(() => {
    if (active >= 0) document.getElementById(listId + '-' + active)?.scrollIntoView({ block: 'nearest' })
  }, [active, listId])

  function close() {
    setOpen(false)
    setActive(-1)
    setRemote(undefined)
  }

  function choose(option: SettlementSuggestion) {
    const text = prefix ? `${prefix} ${option.name}` : option.name
    onChange({ text, area: multiple ? undefined : option.area })
    close()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      close()
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!open) {
        event.preventDefault()
        setOpen(true)
      } else if (options.length) {
        event.preventDefault()
        setActive(index => event.key === 'ArrowDown'
          ? Math.min(index + 1, options.length - 1)
          : index < 0 ? options.length - 1 : Math.max(index - 1, 0))
      }
    } else if (event.key === 'Enter' && open && options[active]) {
      event.preventDefault()
      choose(options[active])
    }
  }

  const showList = options.length > 0
  const status = loading ? 'Поиск в 2ГИС…'
    : current?.failed ? 'Подсказки 2ГИС недоступны. Можно ввести название вручную.'
    : online && !showList ? 'Ничего не найдено. Можно ввести название вручную.'
    : ''
  const description = [
    invalid ? id + '-error' : undefined,
    value.area ? areaId : undefined,
  ].filter(Boolean).join(' ')

  return (
    <div className="autocomplete-shell">
      <div className="control icon-control">
        {icon}
        <input id={id} name={id} required={!multiple} maxLength={maxLength} placeholder={placeholder} value={value.text}
          role="combobox" autoComplete="off" aria-autocomplete="list" aria-expanded={showList}
          aria-controls={showList ? listId : undefined} aria-invalid={invalid || undefined}
          aria-activedescendant={showList && active >= 0 ? listId + '-' + active : undefined}
          aria-describedby={description || undefined}
          onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={close} onKeyDown={handleKeyDown}
          onChange={event => {
            const text = event.target.value
            const area = !multiple && normalizeCity(splitPoint(text).city) === normalizeCity(splitPoint(value.text).city)
              ? value.area : undefined
            onChange({ text, area })
            setActive(-1)
            setOpen(true)
          }} />
      </div>
      {value.area && <p className="selected-settlement-area" id={areaId}>{value.area}</p>}
      {(showList || status) && (
        <div className="city-dropdown">
          {showList && <ul className="city-suggestions" id={listId} role="listbox" aria-labelledby={id + '-label'}>
            {options.map((option, index) => (
              <li key={option.name + '|' + (option.area ?? '')} id={listId + '-' + index} role="option"
                aria-selected={active === index} onMouseDown={event => event.preventDefault()} onClick={() => choose(option)}>
                <span>{option.name}</span>
                {option.area && <small>{option.area}</small>}
              </li>
            ))}
          </ul>}
          {status && <p className="city-dropdown-caption" role="status">{status}</p>}
          {Boolean(current?.options.length) && <p className="city-dropdown-caption">2ГИС</p>}
        </div>
      )}
    </div>
  )
}
