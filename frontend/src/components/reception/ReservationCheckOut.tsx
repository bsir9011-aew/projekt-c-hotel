import { useRef, useState } from 'react'
import {
  checkOutReceptionReservation,
  type ReceptionReservation,
} from '../../api/receptionReservations'
import { ApiError } from '../../api/client'
import { voucherStatusLabels } from '../../utils/reservationLabels'

type Props = {
  reservation: ReceptionReservation
  onCheckedOut: (reservation: ReceptionReservation) => void
  onBack: () => void
  onRefresh: () => void
  onSessionExpired: () => void
  onBusyChange: (busy: boolean) => void
}

export default function ReservationCheckOut({
  reservation,
  onCheckedOut,
  onBack,
  onRefresh,
  onSessionExpired,
  onBusyChange,
}: Props) {
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [message, setMessage] = useState('')
  const submitting = useRef(false)

  async function checkOutReservation() {
    if (
      submitting.current ||
      blocked ||
      reservation.status !== 'CHECKED_IN'
    ) return

    submitting.current = true
    setBusy(true)
    setMessage('')
    onBusyChange(true)

    try {
      const updated = await checkOutReceptionReservation(reservation.id)

      if (updated.status !== 'COMPLETED') {
        setBlocked(true)
        setMessage(
          'Serwer nie potwierdził wymeldowania. Odśwież rezerwację.',
        )
        return
      }

      onCheckedOut(updated)
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status === 401
      ) {
        onSessionExpired()
        return
      }

      setBlocked(true)

      if (
        error instanceof ApiError &&
        error.code === 'INVALID_STATE'
      ) {
        setMessage(
          'Rezerwacja zmieniła status i nie może zostać wymeldowana.',
        )
      } else {
        setMessage(
          'Nie udało się potwierdzić wymeldowania. ' +
          'Sprawdź aktualny stan rezerwacji.',
        )
      }
    } finally {
      submitting.current = false
      setBusy(false)
      onBusyChange(false)
    }
  }

  if (reservation.status !== 'CHECKED_IN') {
    return null
  }

  return (
    <section
      className="reservation-check-out"
      aria-label="Potwierdzenie wymeldowania"
    >
      <h4>Wymeldować gościa dla rezerwacji {reservation.number}?</h4>

      <p>
        Pokój {reservation.roomNumber} zostanie oznaczony jako zakończony pobyt.
        {reservation.voucherStatus !== 'NONE'
          ? ' System podejmie próbę rozliczenia vouchera u partnera D.'
          : ''}
      </p>

      {reservation.voucherStatus !== 'NONE' && (
        <p>
          Aktualny status vouchera:{' '}
          <strong>{voucherStatusLabels[reservation.voucherStatus]}</strong>
          {reservation.voucherCode ? ` (${reservation.voucherCode})` : ''}
        </p>
      )}

      {message && (
        <p role="alert" className="error-message">
          {message}
        </p>
      )}

      <div className="booking-actions">
        <button
          type="button"
          disabled={busy || blocked}
          onClick={() => void checkOutReservation()}
        >
          {busy ? 'Wymeldowanie...' : 'Potwierdź wymeldowanie'}
        </button>

        {blocked ? (
          <button
            type="button"
            onClick={onRefresh}
          >
            Sprawdź aktualny stan
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            className="secondary-button"
            onClick={onBack}
          >
            Wróć
          </button>
        )}
      </div>
    </section>
  )
}
