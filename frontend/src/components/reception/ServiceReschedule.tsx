import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../api/client'
import type { StayService } from '../../api/portalReservation'
import type { ReceptionReservation } from '../../api/receptionReservations'
import { getRetryTasks } from '../../api/retryTasks'
import {
  getPartnerSlots,
  partnerCodeFromType,
  rescheduleStayService,
  type PartnerSlot,
} from '../../api/stayServices'
import { getHotelToday } from '../../utils/hotelDate'
import {
  formatHotelDateTime,
  partnerLabels,
} from '../../utils/reservationLabels'

type Props = {
  reservation: ReceptionReservation
  service: StayService
  onServiceRescheduled: (
    service: StayService,
    oldSlotRetryPending: boolean,
  ) => void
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

function initialDate(checkIn: string, checkOut: string): string {
  const today = getHotelToday()
  if (today >= checkIn && today <= checkOut) {
    return today
  }
  return checkIn
}

export default function ServiceReschedule({
  reservation,
  service,
  onServiceRescheduled,
  onClose,
  onRefreshReservation,
  onSessionExpired,
  onBusyChange,
}: Props) {
  const isOpenStay =
    reservation.status === 'CONFIRMED' ||
    reservation.status === 'CHECKED_IN'
  const allowed = isOpenStay && service.status === 'CONFIRMED'

  const partnerCode = partnerCodeFromType(service.partnerType)
  const [selectedDate, setSelectedDate] = useState(() =>
    initialDate(reservation.checkIn, reservation.checkOut),
  )
  const [slotsState, setSlotsState] = useState<SlotsState>({ kind: 'idle' })
  const [slotsReload, setSlotsReload] = useState(0)
  const [selectedSlot, setSelectedSlot] = useState('')
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [feedback, setFeedback] = useState<{
    kind: 'error' | 'warning'
    text: string
  } | null>(null)
  const submitting = useRef(false)

  const dateOutOfStay =
    selectedDate < reservation.checkIn ||
    selectedDate > reservation.checkOut

  useEffect(() => {
    if (!allowed || !selectedDate || dateOutOfStay) return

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
    allowed,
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

  async function submitReschedule() {
    if (
      submitting.current ||
      blocked ||
      !allowed ||
      !selectedSlot
    ) {
      return
    }

    submitting.current = true
    setBusy(true)
    setFeedback(null)
    onBusyChange(true)

    try {
      const updated = await rescheduleStayService(
        reservation.id,
        service.id,
        selectedSlot,
      )

      if (updated.status !== 'CONFIRMED') {
        setBlocked(true)
        setFeedback({
          kind: 'error',
          text: 'Serwer nie potwierdził przeniesienia usługi. Sprawdź aktualny stan rezerwacji.',
        })
        return
      }

      let oldSlotRetryPending = false
      try {
        const tasks = await getRetryTasks()
        oldSlotRetryPending = tasks.items.some(
          task => task.id === `moved:${updated.id}`,
        )
      } catch {
        // Nie blokujemy potwierdzenia nowego terminu, jeśli nie uda się odczytać listy ponowień.
      }

      onServiceRescheduled(updated, oldSlotRetryPending)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired()
        return
      }

      if (error instanceof ApiError && error.code === 'SERVICE_OUTSIDE_STAY') {
        setFeedback({
          kind: 'error',
          text: 'Nowy termin wykracza poza czas pobytu. Dotychczasowy termin pozostaje bez zmian.',
        })
        return
      }

      if (error instanceof ApiError && error.code === 'SERVICE_TIME_CONFLICT') {
        setFeedback({
          kind: 'error',
          text: 'Nowy termin koliduje z inną usługą w planie pobytu. Dotychczasowy termin pozostaje bez zmian.',
        })
        return
      }

      if (error instanceof ApiError && error.code === 'SLOT_TAKEN') {
        setSelectedSlot('')
        setFeedback({
          kind: 'warning',
          text: 'Wybrany termin jest już zajęty. Dotychczasowy termin pozostaje bez zmian.',
        })
        setSlotsState({ kind: 'loading' })
        setSlotsReload(prev => prev + 1)
        return
      }

      if (
        error instanceof ApiError &&
        (error.status === 503 || error.code === 'PARTNER_UNAVAILABLE')
      ) {
        setFeedback({
          kind: 'warning',
          text: 'Partner chwilowo niedostępny. Dotychczasowy termin pozostaje bez zmian.',
        })
        return
      }

      setBlocked(true)

      if (error instanceof ApiError && error.code === 'INVALID_STATE') {
        setFeedback({
          kind: 'error',
          text: 'Status rezerwacji lub usługi nie pozwala na jej przeniesienie.',
        })
      } else {
        setFeedback({
          kind: 'error',
          text: 'Nie udało się potwierdzić przeniesienia usługi. Sprawdź aktualny stan rezerwacji.',
        })
      }
    } finally {
      submitting.current = false
      setBusy(false)
      onBusyChange(false)
    }
  }

  if (!allowed) {
    return null
  }

  return (
    <section
      className="service-reschedule"
      aria-label={`Przeniesienie terminu usługi ${service.serviceName}`}
    >
      <h5>Przenieś usługę: {service.serviceName}</h5>
      <p>
        Partner: {partnerLabels[service.partnerType]} | Obecny termin:{' '}
        {service.scheduledAt
          ? formatHotelDateTime(service.scheduledAt)
          : 'Nie ustalono'}
      </p>

      <label>
        Nowy dzień usługi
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
            <legend>Nowy termin (Europe/Warsaw)</legend>
            {slotsState.items.map(slot => (
              <label key={slot.startsAt} className="slot-option">
                <input
                  type="radio"
                  name={`reschedule-slot-${service.id}`}
                  value={slot.startsAt}
                  checked={selectedSlot === slot.startsAt}
                  onChange={() => setSelectedSlot(slot.startsAt)}
                />
                <span>{formatHotelDateTime(slot.startsAt)}</span>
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
            dateOutOfStay ||
            !selectedSlot
          }
          onClick={() => void submitReschedule()}
        >
          {busy ? 'Przenoszenie...' : 'Potwierdź przeniesienie'}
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
