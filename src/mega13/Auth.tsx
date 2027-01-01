import { PhotoPreview } from '../mega14/Avatar'
import { TruckLoader } from '../mega14/TruckLoader'
import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  Eye, EyeOff, Truck, ClipboardList,
  ArrowRight, ShieldCheck, ArrowLeft,
} from 'lucide-react'

import { vehicleTypes } from '../../shared/freight.mjs'
import { api, ApiError, errorText } from './api'
import type { Account } from './api'

export function AuthGate({
  children,
}: {
  children: (account: Account) => ReactNode
}) {
  const [user, setUser] = useState<Account | null>(null)
  const [loading, setLoading] = useState(true)
  const [register, setRegister] = useState(false)
  const [role, setRole] = useState<'driver' | 'logistician'>('driver')
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [offline, setOffline] = useState(false)

  async function restore() {
    setLoading(true)
    setOffline(false)

    try {
      const result = await api('/auth/me')
      setUser(result.user)
      setError('')
    } catch (e) {
      setUser(null)

      if (!(e instanceof ApiError && e.status === 401)) {
        setOffline(true)
        setError(errorText(e))
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void restore()

    function expire() {
      setUser(null)
      setRegister(false)
      setError('Сессия завершена. Войдите повторно.')
    }

    window.addEventListener('gp-session-expired', expire)

    return () => {
      window.removeEventListener('gp-session-expired', expire)
    }
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (busy) return

    const fields = new FormData(event.currentTarget)

    const body: Record<string,unknown> = {
      phone: fields.get('phone'),
      password: fields.get('password'),
    }

    if (register) {
      Object.assign(body, {
        role,
        fullName: fields.get('fullName'),
        inn: fields.get('inn') || null,
        company: fields.get('company') || null,
        truckNumber: fields.get('truckNumber') || null,
        trailerNumber: fields.get('trailerNumber') || null,
        vehicleType: fields.get('vehicleType') || null,
        consent: fields.has('consent'),
      })
    }

    setBusy(true)
    setError('')

    try {
      await api(
        register ? '/auth/register' : '/auth/login',
        body
      )

      const result = await api('/auth/me')
      setUser(result.user)
      setRegister(false)
      setVisible(false)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  if (user) return <>{children(user)}</>

  return (
    <main className="gp13-auth">
      <section className="gp13-auth-card">
        <img
          src="/images/gruzpotok-logo.png"
          className="gp13-logo"
          alt="ГрузПоток"
        />

        {loading ? (
          <TruckLoader label="Проверяем сессию…" />
        ) : offline ? (
          <>
            <p className="gp13-error">{error}</p>
            <button
              className="gp13-primary"
              onClick={() => void restore()}
            >
              Повторить подключение
            </button>
          </>
        ) : (
          <>
            <h1>{register ? 'Регистрация' : 'Вход в аккаунт'}</h1>

            <p className="gp13-muted">
              {register
                ? 'Выберите, как будете работать'
                : 'Управляйте грузами и перевозками'}
            </p>

            <div className="gp13-test">
              Тестовая версия · используйте только вымышленные данные
            </div>

            {register && (
              <div className="gp13-tabs">
                <button
                  type="button"
                  className={role === 'driver' ? 'chosen' : ''}
                  onClick={() => setRole('driver')}
                >
                  <Truck size={18} /> Водитель
                </button>
                <button
                  type="button"
                  className={role === 'logistician' ? 'chosen' : ''}
                  onClick={() => setRole('logistician')}
                >
                  <ClipboardList size={18} /> Логист
                </button>
              </div>
            )}

            {register && <PhotoPreview />}

            <form
              className="gp13-form"
              onSubmit={submit}
              key={register ? role : 'login'}
            >
              {register && (
                <label>
                  Фамилия, имя, отчество
                  <input name="fullName" required maxLength={160} />
                </label>
              )}

              <label>
                Номер телефона
                <input
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="username"
                  placeholder="+7"
                  maxLength={25}
                  required
                />
              </label>

              {register && (
                <>
                  {role === 'logistician' && (
                    <label>
                      Компания · необязательно
                      <input name="company" maxLength={255} />
                    </label>
                  )}

                  <label>
                    ИНН {role === 'logistician' ? '· необязательно' : ''}
                    <input
                      name="inn"
                      inputMode="numeric"
                      pattern="[0-9]{10}([0-9]{2})?"
                      maxLength={12}
                      required={role === 'driver'}
                    />
                  </label>

                  {role === 'driver' && (
                    <>
                      <div className="gp13-pair">
                        <label>
                          Номер тягача
                          <input name="truckNumber" required maxLength={24} />
                        </label>
                        <label>
                          Номер прицепа
                          <input name="trailerNumber" required maxLength={24} />
                        </label>
                      </div>

                      <label>
                        Тип транспорта
                        <select name="vehicleType" required defaultValue="">
                          <option value="" disabled>Выберите транспорт</option>
                          {vehicleTypes.map(item => (
                            <option key={item} value={item}>{item}</option>
                          ))}
                        </select>
                      </label>
                    </>
                  )}
                </>
              )}

              <label>
                Пароль
                <div className="gp13-password">
                  <input
                    name="password"
                    type={visible ? 'text' : 'password'}
                    minLength={10}
                    maxLength={128}
                    autoComplete={register ? 'new-password' : 'current-password'}
                    placeholder={register ? 'Минимум 10 символов' : 'Введите пароль'}
                    required
                  />
                  <button
                    type="button"
                    aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
                    onClick={() => setVisible(!visible)}
                  >
                    {visible ? <EyeOff size={19} /> : <Eye size={19} />}
                  </button>
                </div>
              </label>

              {register && (
                <label className="gp13-consent">
                  <input name="consent" type="checkbox" required />
                  <span>
                    Согласен на обработку введённых данных для регистрации,
                    перевозок и связи между участниками заказа.
                  </span>
                </label>
              )}

              {error && <p role="alert" className="gp13-error">{error}</p>}

              <button className="gp13-primary" disabled={busy}>
                {busy
                  ? 'Подождите…'
                  : register ? 'Создать аккаунт' : 'Войти'}
                <ArrowRight size={18} />
              </button>
            </form>

            <button
              type="button"
              className="gp13-link"
              disabled={busy}
              onClick={() => {
                setRegister(!register)
                setVisible(false)
                setError('')
              }}
            >
              {register && <ArrowLeft size={16} />}
              {register ? 'Вернуться ко входу' : 'Создать аккаунт'}
            </button>

            <div className="gp13-security">
              <ShieldCheck size={15} />
              Подтверждение телефона пока отключено
            </div>
          </>
        )}
      </section>
    </main>
  )
}
