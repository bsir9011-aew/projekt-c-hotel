import { useRef, useState } from 'react'
import { ApiError } from '../../api/client'
import type { StayService } from '../../api/portalReservation'
import type { ReceptionReservation } from '../../api/receptionReservations'
import { cancelStayService } from '../../api/stayServices'

type Props = {
  reservation: ReceptionReservation
  service: StayService
  onServiceCancelled: (service: StayService) => void
  onClose: () => void
  onRefreshReservation: () => void
  onSessionExpired: () => void
  onBusyChange: (busy: boolean) => void
}

function canCancelService(
  reservation: ReceptionReservation,
  service: StayService,
): boolean {
  const isOpenStay =
    reservation.status === 'CONFIRMED' ||
    reservation.status === 'CHECKED_IN'
  if (!isOpenStay) return false

  if (service.status === 'CONFIRMED') return true
  if (
    service.source === 'EXTRA' &&
    (service.status === 'TO_ORDER' || service.status === 'REJECTED')
  ) {
    return true
  }

  return false
}

export default function ServiceCancel({
  reservation,
  service,
  onServiceCancelled,
  onClose,
  onRefreshReservation,
  onSessionExpired,
  onBusyChange,
}: Props) {
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [message, setMessage] = useState('')
  const submitting = useRef(false)

  const allowed = canCancelService(reservation, service)

  async function handleCancel() {
    if (submitting.current || blocked || !allowed) return

    submitting.current = true
    setBusy(true)
    setMessage('')
    onBusyChange(true)

    try {
      const updated = await cancelStayService(reservation.id, service.id)

      const validOutcome =
        updated.status === 'CANCELLED' ||
        updated.status === 'CANCEL_RETRY' ||
        (service.source === 'PACKAGE' && updated.status === 'TO_ORDER')

      if (!validOutcome) {
        setBlocked(true)
        setMessage(
          'Serwer nie potwierdził anulowania usługi. Sprawdź aktualny stan rezerwacji.',
        )
        return
      }

      onServiceCancelled(updated)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired()
        return
      }

      setBlocked(true)

      if (error instanceof ApiError && error.code === 'INVALID_STATE') {
        setMessage(
          'Status rezerwacji lub usługi nie pozwala na jej anulowanie.',
        )
      } else {
        setMessage(
          'Nie udało się potwierdzić anulowania usługi. Sprawdź aktualny stan rezerwacji.',
        )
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
      className="service-cancel"
      aria-label={`Potwierdzenie anulowania usługi ${service.serviceName}`}
    >
      <h5>Anulować usługę {service.serviceName}?</h5>

      <p>
        {service.source === 'PACKAGE'
          ? 'Usługa pakietowa wróci do puli (Do zamówienia). Jeśli partner nie odpowie, operacja będzie oczekiwać na ponowienie.'
          : 'Usługa dodatkowa zostanie anulowana. Jeśli partner nie odpowie, operacja będzie oczekiwać na ponowienie.'}
      </p>

      {message && (
        <p role="alert" className="error-message">
          {message}
        </p>
      )}

      <div className="booking-actions">
        <button
          type="button"
          className="danger-button"
          disabled={busy || blocked}
          onClick={() => void handleCancel()}
        >
          {busy ? 'Anulowanie...' : 'Potwierdź anulowanie usługi'}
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
            Zachowaj usługę
          </button>
        )}
      </div>
    </section>
  )
}
