import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../api/client'
import type { PartnerCode, PartnerService } from '../../api/partnerOffers'
import type { StayService } from '../../api/portalReservation'
import type { ReceptionReservation } from '../../api/receptionReservations'
import {
  addStayService,
  getPartnerServices,
  partnerTypeFromCode,
} from '../../api/stayServices'

type Props = {
  reservation: ReceptionReservation
  onAdded: (service: StayService) => void
  onClose: () => void
  onRefreshReservation: () => void
  onSessionExpired: () => void
  onBusyChange: (busy: boolean) => void
}

type CatalogState =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'error' }
  | { kind: 'ready'; items: PartnerService[] }

export default function ExtraServiceForm({
  reservation,
  onAdded,
  onClose,
  onRefreshReservation,
  onSessionExpired,
  onBusyChange,
}: Props) {
  const isOpenStay =
    reservation.status === 'CONFIRMED' ||
    reservation.status === 'CHECKED_IN'

  const [partner, setPartner] = useState<PartnerCode>('A')
  const [catalogState, setCatalogState] = useState<CatalogState>({
    kind: 'loading',
  })
  const [reloadCount, setReloadCount] = useState(0)
  const [selectedServiceId, setSelectedServiceId] = useState('')
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [feedback, setFeedback] = useState<{
    kind: 'error' | 'warning'
    text: string
  } | null>(null)
  const submitting = useRef(false)

  useEffect(() => {
    if (!isOpenStay) return

    const controller = new AbortController()
    let active = true

    getPartnerServices(partner, controller.signal)
      .then(response => {
        if (!active || controller.signal.aborted) return
        setCatalogState({ kind: 'ready', items: response.items })
      })
      .catch(error => {
        if (!active || controller.signal.aborted) return

        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired()
          return
        }

        if (
          error instanceof ApiError &&
          (error.status === 503 || error.code === 'PARTNER_UNAVAILABLE')
        ) {
          setCatalogState({ kind: 'unavailable' })
          return
        }

        setCatalogState({ kind: 'error' })
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [isOpenStay, partner, reloadCount, onSessionExpired])

  function handlePartnerChange(next: PartnerCode) {
    setPartner(next)
    setSelectedServiceId('')
    setFeedback(null)
    setCatalogState({ kind: 'loading' })
  }

  function reloadCatalog() {
    setSelectedServiceId('')
    setFeedback(null)
    setCatalogState({ kind: 'loading' })
    setReloadCount(prev => prev + 1)
  }

  async function submitExtraService() {
    if (
      submitting.current ||
      blocked ||
      !isOpenStay ||
      !selectedServiceId
    ) {
      return
    }

    submitting.current = true
    setBusy(true)
    setFeedback(null)
    onBusyChange(true)

    try {
      const created = await addStayService(
        reservation.id,
        partnerTypeFromCode(partner),
        selectedServiceId,
      )

      onAdded(created)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired()
        return
      }

      if (
        error instanceof ApiError &&
        (error.status === 503 || error.code === 'PARTNER_UNAVAILABLE')
      ) {
        setFeedback({
          kind: 'warning',
          text: 'Partner chwilowo niedostępny. Nie udało się dodać usługi.',
        })
        return
      }

      if (error instanceof ApiError && error.code === 'VALIDATION_ERROR') {
        setFeedback({
          kind: 'error',
          text: 'Wybrana usługa nie jest już dostępna w katalogu partnera. Odśwież katalog.',
        })
        return
      }

      setBlocked(true)

      if (error instanceof ApiError && error.code === 'INVALID_STATE') {
        setFeedback({
          kind: 'error',
          text: 'Rezerwacja zmieniła status i nie pozwala na dodawanie usług.',
        })
      } else {
        setFeedback({
          kind: 'error',
          text: 'Nie udało się potwierdzić dodania usługi. Sprawdź aktualny stan rezerwacji.',
        })
      }
    } finally {
      submitting.current = false
      setBusy(false)
      onBusyChange(false)
    }
  }

  if (!isOpenStay) {
    return null
  }

  return (
    <section
      className="extra-service-form"
      aria-label="Dodawanie usługi dodatkowej"
    >
      <h5>Dodaj usługę dodatkową</h5>

      <fieldset disabled={busy || blocked}>
        <legend>Partner</legend>
        <label>
          <input
            type="radio"
            name="extra-service-partner"
            value="A"
            checked={partner === 'A'}
            onChange={() => handlePartnerChange('A')}
          />
          <span>Masaże (Partner A)</span>
        </label>
        <label>
          <input
            type="radio"
            name="extra-service-partner"
            value="B"
            checked={partner === 'B'}
            onChange={() => handlePartnerChange('B')}
          />
          <span>Fitness (Partner B)</span>
        </label>
      </fieldset>

      <button
        type="button"
        className="secondary-button"
        disabled={busy || blocked}
        onClick={reloadCatalog}
      >
        Odśwież katalog
      </button>

      {catalogState.kind === 'loading' && (
        <p role="status">Pobieranie katalogu usług partnera...</p>
      )}

      {catalogState.kind === 'unavailable' && (
        <p role="alert" className="partner-warning">
          Partner chwilowo niedostępny. Nie udało się pobrać katalogu usług.
        </p>
      )}

      {catalogState.kind === 'error' && (
        <p role="alert" className="error-message">
          Nie udało się pobrać katalogu usług partnera.
        </p>
      )}

      {catalogState.kind === 'ready' && catalogState.items.length === 0 && (
        <p role="status">Partner nie udostępnia obecnie żadnych usług.</p>
      )}

      {catalogState.kind === 'ready' && catalogState.items.length > 0 && (
        <fieldset disabled={busy || blocked}>
          <legend>Usługi partnera</legend>
          {catalogState.items.map(item => (
            <label key={item.id} className="partner-service-option">
              <input
                type="radio"
                name="extra-service-item"
                value={item.id}
                checked={selectedServiceId === item.id}
                onChange={() => setSelectedServiceId(item.id)}
              />
              <span>
                <strong>{item.name}</strong> — {item.price} {item.currency},{' '}
                {item.durationMinutes} min
              </span>
            </label>
          ))}
        </fieldset>
      )}

      {feedback && (
        <p
          role="alert"
          className={
            feedback.kind === 'warning' ? 'partner-warning' : 'error-message'
          }
        >
          {feedback.text}
        </p>
      )}

      <div className="booking-actions">
        <button
          type="button"
          disabled={
            busy ||
            blocked ||
            catalogState.kind !== 'ready' ||
            !selectedServiceId
          }
          onClick={() => void submitExtraService()}
        >
          {busy ? 'Dodawanie...' : 'Dodaj usługę'}
        </button>

        {blocked ? (
          <button type="button" onClick={onRefreshReservation}>
            Sprawdź aktualny stan
          </button>
        ) : (
          <button
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={onClose}
          >
            Zamknij
          </button>
        )}
      </div>
    </section>
  )
}
