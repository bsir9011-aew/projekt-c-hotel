import { useRef, useState } from 'react'
import {
  checkInReceptionReservation,
  type ReceptionReservation,
} from '../../api/receptionReservations'
import { ApiError } from '../../api/client'
import { voucherStatusLabels } from '../../utils/reservationLabels'

type Props = {
  reservation: ReceptionReservation
  onCheckedIn: (reservation: ReceptionReservation) => void
  onVoucherInvalidated: () => void
  onBack: () => void
  onRefresh: () => void
  onSessionExpired: () => void
  onBusyChange: (busy: boolean) => void
}

export default function ReservationCheckIn({
  reservation,
  onCheckedIn,
  onVoucherInvalidated,
  onBack,
  onRefresh,
  onSessionExpired,
  onBusyChange,
}: Props) {
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [partnerUnavailable, setPartnerUnavailable] = useState(false)
  const [message, setMessage] = useState('')
  const submitting = useRef(false)

  const canConditional =
    reservation.voucherStatus === 'PENDING_VERIFICATION'

  async function submitCheckIn(conditional: boolean) {
    if (
      submitting.current ||
      blocked ||
      reservation.status !== 'CONFIRMED'
    ) return

    if (conditional && !canConditional) return

    submitting.current = true
    setBusy(true)
    setMessage('')
    onBusyChange(true)

    try {
      const updated = await checkInReceptionReservation(
        reservation.id,
        { conditional },
      )

      if (updated.status !== 'CHECKED_IN') {
        setBlocked(true)
        setPartnerUnavailable(false)
        setMessage(
          'Serwer nie potwierdził zameldowania. Odśwież rezerwację.',
        )
        return
      }

      onCheckedIn(updated)
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status === 401
      ) {
        onSessionExpired()
        return
      }

      if (
        error instanceof ApiError &&
        error.code === 'CHECK_IN_NOT_ALLOWED'
      ) {
        setBlocked(true)
        setPartnerUnavailable(false)
        setMessage(
          'Zameldowanie nie jest dozwolone w tym terminie. ' +
          'Zmień termin rezerwacji, aby zameldować gościa.',
        )
        return
      }

      if (
        error instanceof ApiError &&
        error.code === 'VOUCHER_INVALID'
      ) {
        setBlocked(true)
        setPartnerUnavailable(false)
        setMessage(
          'Voucher jest nieprawidłowy. ' +
          'Status vouchera został odświeżony.',
        )
        onVoucherInvalidated()
        return
      }

      if (
        error instanceof ApiError &&
        error.code === 'PARTNER_UNAVAILABLE'
      ) {
        if (canConditional) {
          setPartnerUnavailable(true)
          setMessage(
            'System voucherów (D) jest chwilowo niedostępny. ' +
            'Możesz zameldować gościa warunkowo — voucher pozostanie do weryfikacji.',
          )
        } else {
          setBlocked(true)
          setPartnerUnavailable(false)
          setMessage(
            'System voucherów (D) jest chwilowo niedostępny. ' +
            'Zameldowanie warunkowe nie jest dostępne dla tego statusu vouchera.',
          )
        }
        return
      }

      setBlocked(true)
      setPartnerUnavailable(false)

      if (
        error instanceof ApiError &&
        error.code === 'INVALID_STATE'
      ) {
        setMessage(
          'Rezerwacja zmieniła status i nie może zostać zameldowana.',
        )
      } else {
        setMessage(
          'Nie udało się potwierdzić zameldowania. ' +
          'Sprawdź aktualny stan rezerwacji.',
        )
      }
    } finally {
      submitting.current = false
      setBusy(false)
      onBusyChange(false)
    }
  }

  if (reservation.status !== 'CONFIRMED') {
    return null
  }

  return (
    <section
      className="reservation-check-in"
      aria-label="Potwierdzenie zameldowania"
    >
      <h4>Zameldować gościa dla rezerwacji {reservation.number}?</h4>

      <p>
        Pokój {reservation.roomNumber}, termin pobytu:{' '}
        {reservation.checkIn} – {reservation.checkOut}.
      </p>

      {reservation.voucherStatus !== 'NONE' && (
        <p>
          Status vouchera:{' '}
          <strong>{voucherStatusLabels[reservation.voucherStatus]}</strong>
          {reservation.voucherCode ? ` (${reservation.voucherCode})` : ''}
        </p>
      )}

      {message && (
        <p
          role="alert"
          className={partnerUnavailable ? 'partner-warning' : 'error-message'}
        >
          {message}
        </p>
      )}

      <div className="booking-actions">
        <button
          type="button"
          disabled={busy || blocked}
          onClick={() => void submitCheckIn(false)}
        >
          {busy ? 'Meldowanie...' : 'Potwierdź zameldowanie'}
        </button>

        {partnerUnavailable && canConditional && !blocked && (
          <button
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={() => void submitCheckIn(true)}
          >
            Zamelduj warunkowo
          </button>
        )}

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
