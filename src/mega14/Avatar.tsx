
import { useState } from 'react'
import { Camera, ImagePlus, X, UserRound } from 'lucide-react'

export function Avatar({
  name,
  size = 48,
  image,
}: {
  name?: string
  size?: number
  image?: string
}) {
  const initials = (name || '')
    .trim()
    .split(/\\s+/)
    .filter(Boolean)
    .slice(0,2)
    .map(item => item[0])
    .join('')
    .toUpperCase()

  return (
    <span
      className="gp142-avatar"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * .34),
      }}
      aria-hidden="true"
    >
      {image ? (
        <img src={image} alt="" />
      ) : initials ? (
        initials
      ) : (
        <UserRound size={Math.round(size * .52)} />
      )}
    </span>
  )
}

export function PhotoPreview({
  name,
}: {
  name?: string
}) {
  const [image,setImage] = useState('')
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)

  async function choose(file?: File) {
    if (!file || busy) return

    setError('')
    setBusy(true)

    try {
      if (!['image/jpeg','image/png','image/webp'].includes(file.type)) {
        throw new Error('Выберите фотографию JPG, PNG или WebP.')
      }

      if (file.size > 8 * 1024 * 1024) {
        throw new Error('Размер фотографии не должен превышать 8 МБ.')
      }

      const bitmap = await createImageBitmap(file)

      try {
        const side = Math.min(bitmap.width,bitmap.height)

        if (side < 160) {
          throw new Error('Фотография слишком маленькая.')
        }

        const canvas = document.createElement('canvas')

        canvas.width = 256
        canvas.height = 256

        const context = canvas.getContext('2d')

        if (!context) {
          throw new Error('Не удалось обработать фотографию.')
        }

        context.drawImage(
          bitmap,
          (bitmap.width-side)/2,
          (bitmap.height-side)/2,
          side,
          side,
          0,
          0,
          256,
          256
        )

        setImage(canvas.toDataURL('image/jpeg',.84))

      } finally {
        bitmap.close()
      }

    } catch (e) {
      setError(e instanceof Error
        ? e.message
        : 'Ошибка обработки фотографии.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="gp142-photo">
      <div className="gp142-photo-preview">
        <Avatar name={name} image={image} size={94} />

        {image && (
          <button
            type="button"
            aria-label="Убрать выбранную фотографию"
            onClick={() => setImage('')}
          >
            <X size={18} />
          </button>
        )}
      </div>

      <strong>
        {busy ? 'Обрабатываем…' : 'Фотография профиля'}
      </strong>

      <div className="gp142-photo-actions">
        <label>
          <Camera size={20} />
          Камера
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="user"
            disabled={busy}
            onChange={e => {
              void choose(e.target.files?.[0])
              e.target.value=''
            }}
          />
        </label>

        <label>
          <ImagePlus size={20} />
          Галерея
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={busy}
            onChange={e => {
              void choose(e.target.files?.[0])
              e.target.value=''
            }}
          />
        </label>
      </div>

      <small>
        Предпросмотр на телефоне. Фото пока не сохраняется
        и не подтверждает личность.
      </small>

      {error && (
        <p className="gp13-error">{error}</p>
      )}
    </section>
  )
}
