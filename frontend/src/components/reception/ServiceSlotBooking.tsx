import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../api/client'
import type { StayService } from '../../api/portalReservation'
import type { ReceptionReservation } from '../../api/receptionReservations'
import {
  bookStayService,
  getPartnerSlots,
  partnerCodeFromType,
  type PartnerSlot,
} from '../../api/stayServices'
import { getHotelToday } from '../../utils/hotelDate'
import {
  formatHotelDateTime,
  partnerLabels,
  rejectionLabels,
} from '../../utils/reservationLabels'

type Props = {
  reservation: ReceptionReservation
  service: StayService
  onServiceUpdated: (service: StayService) => void
  onClose: () => void
  onRefreshReservation: () => void
  onSessionExpired: () => void
  onBusyChange: (busy: boolean) => void
}

type SlotsState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'error' }
  | { kind: 'ready'; items: PartnerSlot[] }

function initialServiceDate(checkIn: string, checkOut: string): string {
  const today = getHotelToday()
  if (today >= checkIn && today <= checkOut) {
    return today
  }
  return checkIn
}

function rejectionFeedback(reason: StayService['rejectionReason']): string {
  if (reason === 'SLOT_TAKEN') {
    return 'Termin jest już zajęty. Wybierz inny wolny termin.'
  }
  if (reason === 'PARTNER_UNAVAILABLE') {
    return 'Partner chwilowo niedostępny. Wybierz inny termin lub spróbuj ponownie później.'
  }
  if (reason === 'PARTNER_ERROR') {
    return 'Nie udało się potwierdzić usługi. Wybierz inny termin lub spróbuj ponownie później.'
  }
  return 'Partner odrzucił wybrany termin. Wybierz inny termin.'
}

export default function ServiceSlotBooking({
  reservation,
  service,
  onServiceUpdated,
  onClose,
  onRefreshReservation,
  onSessionExpired,
  onBusyChange,
}: Props) {
  const isOpenStay =
    reservation.status === 'CONFIRMED' ||
    reservation.status === 'CHECKED_IN'
  const isBookable =
    service.status === 'TO_ORDER' ||
    service.status === 'REJECTED'

  const partnerCode = partnerCodeFromType(service.partnerType)
  const [selectedDate, setSelectedDate] = useState(() =>
    initialServiceDate(reservation.checkIn, reservation.checkOut),
  )
  const [slotsState, setSlotsState] = useState<SlotsState>({ kind: 'idle' })
  const [slotsReload, setSlotsReload] = useState(0)
  const [selectedSlot, setSelectedSlot] = useState('')
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [feedback, setFeedback] = useState<{
    kind: 'error' | 'warning'
    text: string
  } | null>(() =>
    service.status === 'REJECTED' && service.rejectionReason
      ? {
          kind: 'warning',
          text: `${rejectionLabels[service.rejectionReason]}. Wybierz nowy termin.`,
        }
      : null,
  )
  const submitting = useRef(false)

  const dateOutOfStay =
    selectedDate < reservation.checkIn ||
    selectedDate > reservation.checkOut

  useEffect(() => {
    if (!isOpenStay || !isBookable || !selectedDate || dateOutOfStay) {
      return
    }

    const controller = new AbortController()
    let active = true

    getPartnerSlots(
      partnerCode,
      selectedDate,
      service.partnerServiceId,
      controller.signal,
    )
      .then(response => {
        if (!active || controller.signal.aborted) return
        setSlotsState({ kind: 'ready', items: response.items })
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
          setSlotsState({ kind: 'unavailable' })
          return
        }

        setSlotsState({ kind: 'error' })
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [
    isOpenStay,
    isBookable,
    partnerCode,
    selectedDate,
    dateOutOfStay,
    service.partnerServiceId,
    slotsReload,
    onSessionExpired,
  ])

  function reloadSlots() {
    setSelectedSlot('')
    setSlotsState({ kind: 'loading' })
    setSlotsReload(prev => prev + 1)
  }

  function handleDateChange(value: string) {
    setSelectedDate(value)
    setSelectedSlot('')
    setFeedback(null)
    if (value && value >= reservation.checkIn && value <= reservation.checkOut) {
      setSlotsState({ kind: 'loading' })
    } else {
      setSlotsState({ kind: 'idle' })
    }
  }

  async function submitBooking() {
    if (
      submitting.current ||
      blocked ||
      !isOpenStay ||
      !isBookable ||
      !selectedSlot
    ) {
      return
    }

    submitting.current = true
    setBusy(true)
    setFeedback(null)
    onBusyChange(true)

    try {
      const updated = await bookStayService(
        reservation.id,
        service.id,
        selectedSlot,
      )

      if (updated.status === 'CONFIRMED') {
        onServiceUpdated(updated)
        return
      }

      if (updated.status === 'REJECTED') {
        onServiceUpdated(updated)
        setSelectedSlot('')
        setFeedback({
          kind: 'warning',
          text: rejectionFeedback(updated.rejectionReason),
        })
        setSlotsState({ kind: 'loading' })
        setSlotsReload(prev => prev + 1)
        return
      }

      setBlocked(true)
      setFeedback({
        kind: 'error',
        text: 'Serwer nie potwierdził wyniku rezerwacji usługi. Sprawdź aktualny stan rezerwacji.',
      })
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired()
        return
      }

      if (error instanceof ApiError && error.code === 'SERVICE_OUTSIDE_STAY') {
        setFeedback({
          kind: 'error',
          text: 'Wybrany termin wykracza poza czas pobytu gościa. Wybierz dzień w obrębie pobytu.',
        })
        return
      }

      if (error instanceof ApiError && error.code === 'SERVICE_TIME_CONFLICT') {
        setFeedback({
          kind: 'error',
          text: 'Wybrany termin koliduje z inną potwierdzoną usługą w planie pobytu. Wybierz inny termin.',
        })
        return
      }

      setBlocked(true)

      if (error instanceof ApiError && error.code === 'INVALID_STATE') {
        setFeedback({
          kind: 'error',
          text: 'Status rezerwacji lub usługi zmienił się i nie pozwala na rezerwację terminu.',
        })
      } else {
        setFeedback({
          kind: 'error',
          text: 'Nie udało się potwierdzić wyniku rezerwacji terminu. Sprawdź aktualny stan rezerwacji.',
        })
      }
    } finally {
      submitting.current = false
      setBusy(false)
      onBusyChange(false)
    }
  }

  if (!isOpenStay || !isBookable) {
    return null
  }

  return (
    <section
      className="service-slot-booking"
      aria-label={`Rezerwacja terminu dla usługi ${service.serviceName}`}
    >
      <h5>Zarezerwuj termin: {service.serviceName}</h5>
      <p>
        Partner: {partnerLabels[service.partnerType]} | Pobyt:{' '}
        {reservation.checkIn} – {reservation.checkOut}
      </p>

      <label>
        Dzień usługi
        <input
          type="date"
          value={selectedDate}
          min={reservation.checkIn}
          max={reservation.checkOut}
          disabled={busy || blocked}
          onChange={event => handleDateChange(event.target.value)}
        />
      </label>

      <button
        type="button"
        className="secondary-button"
        disabled={busy || blocked || !selectedDate || dateOutOfStay}
        onClick={reloadSlots}
      >
        Odśwież terminy
      </button>

      {dateOutOfStay && (
        <p role="alert" className="error-message">
          Wybierz dzień w obrębie pobytu ({reservation.checkIn} – {reservation.checkOut}).
        </p>
      )}

      {!dateOutOfStay && slotsState.kind === 'loading' && (
        <p role="status">Pobieranie wolnych terminów...</p>
      )}

      {!dateOutOfStay && slotsState.kind === 'unavailable' && (
        <p role="alert" className="partner-warning">
          Partner chwilowo niedostępny. Nie udało się pobrać wolnych terminów.
        </p>
      )}

      {!dateOutOfStay && slotsState.kind === 'error' && (
        <p role="alert" className="error-message">
          Nie udało się pobrać wolnych terminów.
        </p>
      )}

      {!dateOutOfStay &&
        slotsState.kind === 'ready' &&
        slotsState.items.length === 0 && (
          <p role="status">Brak wolnych terminów w wybranym dniu.</p>
        )}

      {!dateOutOfStay &&
        slotsState.kind === 'ready' &&
        slotsState.items.length > 0 && (
          <fieldset disabled={busy || blocked}>
            <legend>Wolne terminy (Europe/Warsaw)</legend>
            {slotsState.items.map(slot => {
              const label = formatHotelDateTime(slot.startsAt)
              return (
                <label key={slot.startsAt} className="slot-option">
                  <input
                    type="radio"
                    name={`slot-${service.id}`}
                    value={slot.startsAt}
                    checked={selectedSlot === slot.startsAt}
                    onChange={() => setSelectedSlot(slot.startsAt)}
                  />
                  <span>{label}</span>
                </label>
              )
            })}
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
            dateOutOfStay ||
            !selectedSlot
          }
          onClick={() => void submitBooking()}
        >
          {busy ? 'Rezerwowanie...' : 'Zarezerwuj termin'}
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
