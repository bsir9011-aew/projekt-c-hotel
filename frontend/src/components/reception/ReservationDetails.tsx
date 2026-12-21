import { useEffect, useState } from 'react'
import {
  getReceptionReservation,
  type ReceptionReservation,
} from '../../api/receptionReservations'
import type { StayService } from '../../api/portalReservation'
import { ApiError } from '../../api/client'
import ReservationEdit from './ReservationEdit'
import ReservationCancel from './ReservationCancel'
import ReservationCheckIn from './ReservationCheckIn'
import ReservationCheckOut from './ReservationCheckOut'
import ServiceSlotBooking from './ServiceSlotBooking'
import ExtraServiceForm from './ExtraServiceForm'
import ServiceCancel from './ServiceCancel'
import ServiceReschedule from './ServiceReschedule'
import {
  reservationStatusLabels,
  reservationSourceLabels,
  voucherStatusLabels,
  serviceStatusLabels,
  partnerLabels,
  rejectionLabels,
  formatHotelDateTime,
} from '../../utils/reservationLabels'

type Props = {
  reservationId: string
  onBack: () => void
  onUpdated?: () => void
  onBusyChange?: (busy: boolean) => void
  onSessionExpired: () => void
}

type DetailsState =
  | { kind: 'loading' }
  | { kind: 'not-found' }
  | { kind: 'error' }
  | { kind: 'ready'; reservation: ReceptionReservation }

function ServiceCard({
  service,
  currency,
  canBook,
  isBooking,
  canCancel,
  isCancelling,
  canReschedule,
  isRescheduling,
  disabled,
  onStartBooking,
  onStartCancel,
  onStartReschedule,
  children,
}: {
  service: StayService
  currency: string
  canBook?: boolean
  isBooking?: boolean
  canCancel?: boolean
  isCancelling?: boolean
  canReschedule?: boolean
  isRescheduling?: boolean
  disabled?: boolean
  onStartBooking?: () => void
  onStartCancel?: () => void
  onStartReschedule?: () => void
  children?: React.ReactNode
}) {
  return (
    <li className="stay-service-card">
      <h5>{service.serviceName}</h5>

      <p>{partnerLabels[service.partnerType]}</p>

      <p>
        Termin:{' '}
        {service.scheduledAt
          ? formatHotelDateTime(service.scheduledAt)
          : 'Nie ustalono terminu'}
      </p>

      {service.durationMinutes !== null && (
        <p>Czas trwania: {service.durationMinutes} min</p>
      )}

      <p>
        Status: <strong>{serviceStatusLabels[service.status]}</strong>
      </p>

      <p>
        {service.source === 'PACKAGE'
          ? 'Usługa w pakiecie'
          : 'Usługa dodatkowa'}
      </p>

      {service.source === 'EXTRA' && (
        <p>
          Cena:{' '}
          {service.price !== null
            ? `${service.price} ${currency}`
            : 'Nie ustalono ceny'}
        </p>
      )}

      {service.rejectionReason && (
        <p className="error-message">
          Powód odrzucenia:{' '}
          {rejectionLabels[service.rejectionReason]}
        </p>
      )}

      {canBook && !isBooking && !isCancelling && !isRescheduling && (
        <button
          type="button"
          className="secondary-button"
          disabled={disabled}
          onClick={onStartBooking}
        >
          {service.status === 'REJECTED'
            ? 'Wybierz inny termin'
            : 'Zarezerwuj termin'}
        </button>
      )}

      {canReschedule && !isBooking && !isCancelling && !isRescheduling && (
        <button
          type="button"
          className="secondary-button"
          disabled={disabled}
          onClick={onStartReschedule}
        >
          Przenieś termin
        </button>
      )}

      {canCancel && !isBooking && !isCancelling && !isRescheduling && (
        <button
          type="button"
          className="danger-button"
          disabled={disabled}
          onClick={onStartCancel}
        >
          Anuluj usługę
        </button>
      )}

      {children}
    </li>
  )
}

export default function ReservationDetails({
  reservationId,
  onBack,
  onUpdated,
  onBusyChange,
  onSessionExpired,
}: Props) {
  const [state, setState] = useState<DetailsState>({
    kind: 'loading',
  })

  const [retry, setRetry] = useState(0)
  const [editing, setEditing] = useState(false)
  const [operationBusy, setOperationBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cancelled, setCancelled] = useState(false)
  const [checkInOpen, setCheckInOpen] = useState(false)
  const [checkedIn, setCheckedIn] = useState(false)
  const [checkOutOpen, setCheckOutOpen] = useState(false)
  const [checkedOut, setCheckedOut] = useState(false)
  const [bookingServiceId, setBookingServiceId] = useState<string | null>(null)
  const [serviceBooked, setServiceBooked] = useState(false)
  const [extraServiceOpen, setExtraServiceOpen] = useState(false)
  const [serviceAdded, setServiceAdded] = useState(false)
  const [cancellingServiceId, setCancellingServiceId] = useState<string | null>(null)
  const [serviceCancelFeedback, setServiceCancelFeedback] = useState<{
    kind: 'success' | 'warning'
    text: string
  } | null>(null)
  const [reschedulingServiceId, setReschedulingServiceId] = useState<string | null>(null)
  const [serviceRescheduleFeedback, setServiceRescheduleFeedback] = useState<{
    kind: 'success' | 'warning'
    text: string
  } | null>(null)

  function handleBusy(busy: boolean) {
    setOperationBusy(busy)
    onBusyChange?.(busy)
  }

  useEffect(() => {
    const controller = new AbortController()

    getReceptionReservation(
      reservationId,
      controller.signal,
    )
      .then(reservation => {
        if (!controller.signal.aborted) {
          setState({ kind: 'ready', reservation })
        }
      })
      .catch(error => {
        if (controller.signal.aborted) return

        if (
          error instanceof ApiError &&
          error.status === 401
        ) {
          onSessionExpired()
          return
        }

        if (
          error instanceof ApiError &&
          error.status === 404
        ) {
          setState({ kind: 'not-found' })
          return
        }

        setState({ kind: 'error' })
      })

    return () => controller.abort()
  }, [reservationId, retry, onSessionExpired])

  function reload() {
    setReschedulingServiceId(null)
    setServiceRescheduleFeedback(null)
    setCancellingServiceId(null)
    setServiceCancelFeedback(null)
    setExtraServiceOpen(false)
    setServiceAdded(false)
    setBookingServiceId(null)
    setServiceBooked(false)
    setCheckOutOpen(false)
    setCheckedOut(false)
    setCheckInOpen(false)
    setCheckedIn(false)
    setCancelOpen(false)
    setCancelled(false)
    setEditing(false)
    setSaved(false)
    setState({ kind: 'loading' })
    setRetry(previous => previous + 1)
  }

  function handleServiceRescheduled(
    updatedService: StayService,
    oldSlotRetryPending: boolean,
  ) {
    setState(previous => {
      if (previous.kind !== 'ready') return previous
      return {
        kind: 'ready',
        reservation: {
          ...previous.reservation,
          services: previous.reservation.services.map(item =>
            item.id === updatedService.id ? updatedService : item,
          ),
        },
      }
    })
    setReschedulingServiceId(null)
    setServiceAdded(false)
    setServiceBooked(false)
    setServiceCancelFeedback(null)
    onUpdated?.()

    if (oldSlotRetryPending) {
      setServiceRescheduleFeedback({
        kind: 'warning',
        text: 'Nowy termin został zarezerwowany, ale anulowanie poprzedniego terminu oczekuje na ponowienie.',
      })
    } else {
      setServiceRescheduleFeedback({
        kind: 'success',
        text: 'Termin usługi został przeniesiony.',
      })
    }
  }

  function handleServiceCancelled(updatedService: StayService) {
    setState(previous => {
      if (previous.kind !== 'ready') return previous
      return {
        kind: 'ready',
        reservation: {
          ...previous.reservation,
          services: previous.reservation.services.map(item =>
            item.id === updatedService.id ? updatedService : item,
          ),
        },
      }
    })
    setCancellingServiceId(null)
    setServiceAdded(false)
    setServiceBooked(false)
    onUpdated?.()

    if (updatedService.status === 'CANCEL_RETRY') {
      setServiceCancelFeedback({
        kind: 'warning',
        text: 'Nie udało się potwierdzić anulowania u partnera. Usługa oczekuje na ponowienie anulowania.',
      })
    } else if (
      updatedService.source === 'PACKAGE' &&
      updatedService.status === 'TO_ORDER'
    ) {
      setServiceCancelFeedback({
        kind: 'success',
        text: 'Usługa pakietowa została anulowana i wróciła do puli.',
      })
    } else {
      setServiceCancelFeedback({
        kind: 'success',
        text: 'Usługa dodatkowa została anulowana.',
      })
    }
  }

  function handleExtraServiceAdded(created: StayService) {
    setState(previous => {
      if (previous.kind !== 'ready') return previous
      return {
        kind: 'ready',
        reservation: {
          ...previous.reservation,
          services: [...previous.reservation.services, created],
        },
      }
    })
    setExtraServiceOpen(false)
    setServiceAdded(true)
    setServiceBooked(false)
    onUpdated?.()
  }

  function handleServiceUpdated(updatedService: StayService) {
    setState(previous => {
      if (previous.kind !== 'ready') return previous
      return {
        kind: 'ready',
        reservation: {
          ...previous.reservation,
          services: previous.reservation.services.map(item =>
            item.id === updatedService.id ? updatedService : item,
          ),
        },
      }
    })
    onUpdated?.()

    if (updatedService.status === 'CONFIRMED') {
      setBookingServiceId(null)
      setServiceBooked(true)
    } else {
      setServiceBooked(false)
    }
  }

  function refreshReservationAfterVoucherInvalid() {
    getReceptionReservation(reservationId)
      .then(updated => {
        setState({ kind: 'ready', reservation: updated })
        onUpdated?.()
      })
      .catch(error => {
        if (
          error instanceof ApiError &&
          error.status === 401
        ) {
          onSessionExpired()
        }
      })
  }

  return (
    <section
      className="reservation-details"
      aria-label="Szczegóły rezerwacji"
    >
      <button
        type="button"
        className="secondary-button"
        disabled={operationBusy}
        onClick={onBack}
      >
        Wróć do listy rezerwacji
      </button>

      <h3>Szczegóły rezerwacji</h3>

      {state.kind === 'loading' && (
        <p role="status">Pobieranie szczegółów rezerwacji...</p>
      )}

      {state.kind === 'not-found' && (
        <p role="alert" className="error-message">
          Nie znaleziono rezerwacji.
        </p>
      )}

      {state.kind === 'error' && (
        <>
          <p role="alert" className="error-message">
            Nie udało się pobrać szczegółów rezerwacji.
          </p>

          <button type="button" onClick={reload}>
            Spróbuj ponownie
          </button>
        </>
      )}

      {state.kind === 'ready' && (() => {
        const reservation = state.reservation

        const services = [...reservation.services].sort((a, b) => {
          if (!a.scheduledAt && !b.scheduledAt) return 0
          if (!a.scheduledAt) return 1
          if (!b.scheduledAt) return -1

          return (
            Date.parse(a.scheduledAt) -
            Date.parse(b.scheduledAt)
          )
        })

        return (
          <>
            <div className="booking-summary">
              <h4>Rezerwacja {reservation.number}</h4>

              <dl>
                <dt>Status</dt>
                <dd>{reservationStatusLabels[reservation.status]}</dd>

                <dt>Źródło</dt>
                <dd>{reservationSourceLabels[reservation.source]}</dd>

                <dt>Typ pokoju</dt>
                <dd>{reservation.roomTypeName}</dd>

                <dt>Numer pokoju</dt>
                <dd>{reservation.roomNumber}</dd>

                <dt>Przyjazd</dt>
                <dd>{reservation.checkIn}</dd>

                <dt>Wyjazd</dt>
                <dd>{reservation.checkOut}</dd>

                <dt>Liczba noclegów</dt>
                <dd>{reservation.nights}</dd>

                <dt>Liczba gości</dt>
                <dd>{reservation.guestsCount}</dd>

                <dt>Koszt pobytu</dt>
                <dd>
                  {reservation.totalPrice} {reservation.currency}
                </dd>

                <dt>Status vouchera</dt>
                <dd>{voucherStatusLabels[reservation.voucherStatus]}</dd>

                {reservation.voucherCode && (
                  <>
                    <dt>Kod vouchera</dt>
                    <dd>{reservation.voucherCode}</dd>
                  </>
                )}
              </dl>
            </div>

            <div className="booking-summary">
              <h4>Dane gościa</h4>

              {reservation.guest ? (
                <dl>
                  <dt>Imię i nazwisko</dt>
                  <dd>
                    {reservation.guest.firstName}{' '}
                    {reservation.guest.lastName}
                  </dd>

                  <dt>E-mail</dt>
                  <dd>{reservation.guest.email}</dd>

                  <dt>Telefon</dt>
                  <dd>{reservation.guest.phone}</dd>
                </dl>
              ) : (
                <p>Brak danych gościa.</p>
              )}

              <h4>Uwagi</h4>
              <p>{reservation.notes || 'Brak uwag.'}</p>
            </div>

            <div className="stay-plan">
              <h4>Plan pobytu</h4>

              {serviceAdded && (
                <p role="status" className="success-message">
                  Usługa dodatkowa została dodana do planu pobytu.
                </p>
              )}

              {serviceBooked && (
                <p role="status" className="success-message">
                  Termin usługi został zarezerwowany.
                </p>
              )}

              {serviceCancelFeedback && (
                <p
                  role="status"
                  className={
                    serviceCancelFeedback.kind === 'warning'
                      ? 'partner-warning'
                      : 'success-message'
                  }
                >
                  {serviceCancelFeedback.text}
                </p>
              )}

              {serviceRescheduleFeedback && (
                <p
                  role="status"
                  className={
                    serviceRescheduleFeedback.kind === 'warning'
                      ? 'partner-warning'
                      : 'success-message'
                  }
                >
                  {serviceRescheduleFeedback.text}
                </p>
              )}

              {(reservation.status === 'CONFIRMED' ||
                reservation.status === 'CHECKED_IN') &&
                !editing &&
                !cancelOpen &&
                !checkInOpen &&
                !checkOutOpen &&
                !extraServiceOpen &&
                bookingServiceId === null &&
                cancellingServiceId === null &&
                reschedulingServiceId === null && (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={operationBusy}
                    onClick={() => {
                      setServiceAdded(false)
                      setServiceBooked(false)
                      setServiceCancelFeedback(null)
                      setServiceRescheduleFeedback(null)
                      setExtraServiceOpen(true)
                    }}
                  >
                    Dodaj usługę dodatkową
                  </button>
                )}

              {extraServiceOpen && (
                <ExtraServiceForm
                  reservation={reservation}
                  onAdded={handleExtraServiceAdded}
                  onClose={() => setExtraServiceOpen(false)}
                  onRefreshReservation={() => {
                    onUpdated?.()
                    reload()
                  }}
                  onSessionExpired={onSessionExpired}
                  onBusyChange={handleBusy}
                />
              )}

              {services.length === 0 ? (
                <p>Brak usług w planie pobytu.</p>
              ) : (
                <ul className="stay-service-list">
                  {services.map(service => {
                    const isOpenStay =
                      reservation.status === 'CONFIRMED' ||
                      reservation.status === 'CHECKED_IN'
                    const noOtherPanel =
                      !editing &&
                      !cancelOpen &&
                      !checkInOpen &&
                      !checkOutOpen &&
                      !extraServiceOpen
                    const canBook =
                      isOpenStay &&
                      (service.status === 'TO_ORDER' ||
                        service.status === 'REJECTED') &&
                      noOtherPanel
                    const canReschedule =
                      isOpenStay &&
                      service.status === 'CONFIRMED' &&
                      noOtherPanel
                    const canCancel =
                      isOpenStay &&
                      (service.status === 'CONFIRMED' ||
                        (service.source === 'EXTRA' &&
                          (service.status === 'TO_ORDER' ||
                            service.status === 'REJECTED'))) &&
                      noOtherPanel
                    const isBooking = bookingServiceId === service.id
                    const isCancelling = cancellingServiceId === service.id
                    const isRescheduling = reschedulingServiceId === service.id
                    const otherServiceActive =
                      (bookingServiceId !== null && !isBooking) ||
                      (cancellingServiceId !== null && !isCancelling) ||
                      (reschedulingServiceId !== null && !isRescheduling)

                    return (
                      <ServiceCard
                        key={service.id}
                        service={service}
                        currency={reservation.currency}
                        canBook={canBook}
                        isBooking={isBooking}
                        canReschedule={canReschedule}
                        isRescheduling={isRescheduling}
                        canCancel={canCancel}
                        isCancelling={isCancelling}
                        disabled={operationBusy || otherServiceActive}
                        onStartBooking={() => {
                          setServiceAdded(false)
                          setServiceBooked(false)
                          setServiceCancelFeedback(null)
                          setServiceRescheduleFeedback(null)
                          setBookingServiceId(service.id)
                        }}
                        onStartReschedule={() => {
                          setServiceAdded(false)
                          setServiceBooked(false)
                          setServiceCancelFeedback(null)
                          setServiceRescheduleFeedback(null)
                          setReschedulingServiceId(service.id)
                        }}
                        onStartCancel={() => {
                          setServiceAdded(false)
                          setServiceBooked(false)
                          setServiceCancelFeedback(null)
                          setServiceRescheduleFeedback(null)
                          setCancellingServiceId(service.id)
                        }}
                      >
                        {isBooking && (
                          <ServiceSlotBooking
                            reservation={reservation}
                            service={service}
                            onServiceUpdated={handleServiceUpdated}
                            onClose={() => setBookingServiceId(null)}
                            onRefreshReservation={() => {
                              onUpdated?.()
                              reload()
                            }}
                            onSessionExpired={onSessionExpired}
                            onBusyChange={handleBusy}
                          />
                        )}

                        {isRescheduling && (
                          <ServiceReschedule
                            reservation={reservation}
                            service={service}
                            onServiceRescheduled={handleServiceRescheduled}
                            onClose={() => setReschedulingServiceId(null)}
                            onRefreshReservation={() => {
                              onUpdated?.()
                              reload()
                            }}
                            onSessionExpired={onSessionExpired}
                            onBusyChange={handleBusy}
                          />
                        )}

                        {isCancelling && (
                          <ServiceCancel
                            reservation={reservation}
                            service={service}
                            onServiceCancelled={handleServiceCancelled}
                            onClose={() => setCancellingServiceId(null)}
                            onRefreshReservation={() => {
                              onUpdated?.()
                              reload()
                            }}
                            onSessionExpired={onSessionExpired}
                            onBusyChange={handleBusy}
                          />
                        )}
                      </ServiceCard>
                    )
                  })}
                </ul>
              )}
            </div>

            {saved && (
              <p role="status" className="success-message">
                Zmiany zapisane.
              </p>
            )}

            {checkedIn && (
              <p role="status" className="success-message">
                Gość został zameldowany.
              </p>
            )}

            {checkedIn &&
              reservation.voucherStatus === 'PENDING_VERIFICATION' && (
                <p role="status" className="partner-warning">
                  Zameldowanie warunkowe. Voucher nadal oczekuje na weryfikację.
                </p>
              )}

            {checkedOut && (
              <p role="status" className="success-message">
                Gość został wymeldowany.
              </p>
            )}

            {reservation.status === 'COMPLETED' &&
              reservation.voucherStatus === 'SETTLED' && (
                <p role="status" className="success-message">
                  Voucher został rozliczony.
                </p>
              )}

            {reservation.status === 'COMPLETED' &&
              reservation.voucherStatus === 'SETTLEMENT_RETRY' && (
                <p role="status" className="partner-warning">
                  Pobyt zakończony. Rozliczenie vouchera oczekuje na ponowną próbę.
                </p>
              )}

            {reservation.status === 'COMPLETED' &&
              reservation.voucherStatus === 'INVALID' && (
                <p role="alert" className="error-message">
                  Pobyt zakończony. Voucher został oznaczony jako nieprawidłowy.
                </p>
              )}

            {!editing && !cancelOpen && !checkInOpen && !checkOutOpen &&
              reservation.status !== 'CANCELLED' && (
              <button
                type="button"
                onClick={() => {
                  setSaved(false)
                  setEditing(true)
                }}
              >
                {reservation.status === 'CONFIRMED'
                  ? 'Edytuj rezerwację'
                  : 'Edytuj uwagi'}
              </button>
            )}

            {!editing && !cancelOpen && !checkInOpen && !checkOutOpen &&
              reservation.status === 'CONFIRMED' && (
              <button
                type="button"
                onClick={() => {
                  setSaved(false)
                  setCheckedIn(false)
                  setCheckInOpen(true)
                }}
              >
                Zamelduj gościa
              </button>
            )}

            {!editing && !cancelOpen && !checkInOpen && !checkOutOpen &&
              reservation.status === 'CHECKED_IN' && (
              <button
                type="button"
                onClick={() => {
                  setSaved(false)
                  setCheckedIn(false)
                  setCheckedOut(false)
                  setCheckOutOpen(true)
                }}
              >
                Wymelduj gościa
              </button>
            )}

            {cancelled && (
              <p role="status" className="success-message">
                Rezerwacja została anulowana.
              </p>
            )}

            {reservation.status === 'CANCELLED' &&
              services.some(service => service.status === 'CANCEL_RETRY') && (
                <p role="status" className="partner-warning">
                  Rezerwacja anulowana. Niektóre usługi partnerów
                  nadal oczekują na anulowanie.
                </p>
              )}

            {!editing && !cancelOpen && !checkInOpen && !checkOutOpen &&
              reservation.status === 'CONFIRMED' && (
                <button
                  type="button"
                  className="danger-button"
                  onClick={() => {
                    setSaved(false)
                    setCancelOpen(true)
                  }}
                >
                  Anuluj rezerwację
                </button>
              )}

            {checkInOpen && (
              <ReservationCheckIn
                reservation={reservation}
                onBack={() => setCheckInOpen(false)}
                onRefresh={() => {
                  onUpdated?.()
                  reload()
                }}
                onVoucherInvalidated={refreshReservationAfterVoucherInvalid}
                onCheckedIn={updated => {
                  setState({
                    kind: 'ready',
                    reservation: updated,
                  })

                  setCheckInOpen(false)
                  setCheckedIn(true)
                  onUpdated?.()
                }}
                onSessionExpired={onSessionExpired}
                onBusyChange={handleBusy}
              />
            )}

            {checkOutOpen && (
              <ReservationCheckOut
                reservation={reservation}
                onBack={() => setCheckOutOpen(false)}
                onRefresh={() => {
                  onUpdated?.()
                  reload()
                }}
                onCheckedOut={updated => {
                  setState({
                    kind: 'ready',
                    reservation: updated,
                  })

                  setCheckOutOpen(false)
                  setCheckedOut(true)
                  onUpdated?.()
                }}
                onSessionExpired={onSessionExpired}
                onBusyChange={handleBusy}
              />
            )}

            {cancelOpen && (
              <ReservationCancel
                reservation={reservation}
                onBack={() => setCancelOpen(false)}
                onRefresh={() => {
                  onUpdated?.()
                  reload()
                }}
                onCancelled={updated => {
                  setState({
                    kind: 'ready',
                    reservation: updated,
                  })

                  setCancelOpen(false)
                  setCancelled(true)
                  onUpdated?.()
                }}
                onSessionExpired={onSessionExpired}
                onBusyChange={handleBusy}
              />
            )}

            {editing && (
              <ReservationEdit
                reservation={reservation}
                onCancel={() => setEditing(false)}
                onRefresh={() => {
                  onUpdated?.()
                  reload()
                }}
                onSaved={updated => {
                  setState({
                    kind: 'ready',
                    reservation: updated,
                  })

                  setEditing(false)
                  setSaved(true)
                  onUpdated?.()
                }}
                onBusyChange={handleBusy}
                onSessionExpired={onSessionExpired}
              />
            )}

            <button type="button" disabled={operationBusy} onClick={reload}>
              Odśwież szczegóły
            </button>
          </>
        )
      })()}
    </section>
  )
}
