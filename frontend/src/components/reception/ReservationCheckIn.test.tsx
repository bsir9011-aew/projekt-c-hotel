/**
 * @vitest-environment jsdom
 */

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'

import ReservationCheckIn from './ReservationCheckIn'
import ReservationDetails from './ReservationDetails'
import {
  checkInReceptionReservation,
  getReceptionReservation,
  type ReceptionReservation,
} from '../../api/receptionReservations'
import { ApiError } from '../../api/client'

vi.mock('../../api/receptionReservations', () => ({
  cancelReceptionReservation: vi.fn(),
  checkInReceptionReservation: vi.fn(),
  getReceptionReservation: vi.fn(),
}))

const checkInMock = vi.mocked(checkInReceptionReservation)
const detailsMock = vi.mocked(getReceptionReservation)

const reservation: ReceptionReservation = {
  id: 'reservation-1',
  number: 'R-000001',
  status: 'CONFIRMED',
  source: 'PORTAL',
  roomNumber: '102',
  roomTypeCode: 'DBL',
  roomTypeName: 'Dwuosobowy',
  checkIn: '2026-12-21',
  checkOut: '2026-12-23',
  guestsCount: 2,
  nights: 2,
  totalPrice: 500,
  currency: 'PLN',
  voucherStatus: 'NONE',
  voucherCode: null,
  guest: null,
  notes: null,
  services: [],
}

beforeEach(() => {
  checkInMock.mockReset()
  detailsMock.mockReset()

  detailsMock.mockResolvedValue(reservation)
  checkInMock.mockResolvedValue({
    ...reservation,
    status: 'CHECKED_IN',
  })
})

afterEach(cleanup)

async function openDetails(
  item: ReceptionReservation = reservation,
  onSessionExpired = vi.fn(),
  onUpdated = vi.fn(),
) {
  detailsMock.mockResolvedValueOnce(item)

  render(
    <ReservationDetails
      reservationId={item.id}
      onBack={vi.fn()}
      onUpdated={onUpdated}
      onSessionExpired={onSessionExpired}
    />,
  )

  await screen.findByText('Rezerwacja R-000001')
  return { onSessionExpired, onUpdated }
}

function openConfirmation() {
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Zamelduj gościa',
    }),
  )
}

function confirm() {
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Potwierdź zameldowanie',
    }),
  )
}

describe('US-18 - Zameldowanie gościa', () => {
  it('wymaga świadomego potwierdzenia zameldowania', async () => {
    await openDetails()

    openConfirmation()

    expect(
      screen.getByText('Zameldować gościa dla rezerwacji R-000001?'),
    ).toBeTruthy()
    expect(checkInMock).not.toHaveBeenCalled()
  })

  it('aktualizuje szczegóły na CHECKED_IN po odpowiedzi serwera', async () => {
    const { onUpdated } = await openDetails()

    openConfirmation()
    confirm()

    expect(
      await screen.findByText('Gość został zameldowany.'),
    ).toBeTruthy()

    expect(checkInMock).toHaveBeenCalledWith(reservation.id, {
      conditional: false,
    })
    expect(screen.getByText('Gość zameldowany')).toBeTruthy()
    expect(onUpdated).toHaveBeenCalledTimes(1)
    expect(
      screen.queryByRole('button', { name: 'Zamelduj gościa' }),
    ).toBeNull()
  })

  it.each([
    'CHECKED_IN',
    'COMPLETED',
    'CANCELLED',
  ] as const)(
    'nie pokazuje zameldowania w statusie %s',
    async status => {
      await openDetails({ ...reservation, status })

      expect(
        screen.queryByRole('button', { name: 'Zamelduj gościa' }),
      ).toBeNull()
    },
  )

  it('obsługuje CHECK_IN_NOT_ALLOWED z informacją o zmianie terminu', async () => {
    checkInMock.mockRejectedValueOnce(
      new ApiError(409, 'CHECK_IN_NOT_ALLOWED'),
    )

    await openDetails()
    openConfirmation()
    confirm()

    expect(
      await screen.findByText(
        'Zameldowanie nie jest dozwolone w tym terminie. Zmień termin rezerwacji, aby zameldować gościa.',
      ),
    ).toBeTruthy()

    expect(
      (screen.getByRole('button', {
        name: 'Potwierdź zameldowanie',
      }) as HTMLButtonElement).disabled,
    ).toBe(true)
  })

  it('obsługuje VOUCHER_INVALID i odświeża status vouchera', async () => {
    const pendingReservation: ReceptionReservation = {
      ...reservation,
      source: 'PARTNER_D',
      voucherStatus: 'PENDING_VERIFICATION',
      voucherCode: 'VCH-001',
    }
    const invalidatedReservation: ReceptionReservation = {
      ...pendingReservation,
      voucherStatus: 'INVALID',
    }

    detailsMock.mockResolvedValueOnce(pendingReservation)
    detailsMock.mockResolvedValueOnce(invalidatedReservation)
    checkInMock.mockRejectedValueOnce(
      new ApiError(422, 'VOUCHER_INVALID'),
    )

    const onUpdated = vi.fn()
    render(
      <ReservationDetails
        reservationId={pendingReservation.id}
        onBack={vi.fn()}
        onUpdated={onUpdated}
        onSessionExpired={vi.fn()}
      />,
    )

    await screen.findByText('Rezerwacja R-000001')
    openConfirmation()
    confirm()

    expect(
      await screen.findByText(
        'Voucher jest nieprawidłowy. Status vouchera został odświeżony.',
      ),
    ).toBeTruthy()

    await waitFor(() => {
      expect(screen.getAllByText('Nieprawidłowy').length).toBeGreaterThan(0)
    })
    expect(detailsMock).toHaveBeenCalledTimes(2)
    expect(onUpdated).toHaveBeenCalledTimes(1)
  })

  it('obsługuje PARTNER_UNAVAILABLE i pozwala na świadome zameldowanie warunkowe dla PENDING_VERIFICATION', async () => {
    const pendingReservation: ReceptionReservation = {
      ...reservation,
      source: 'PARTNER_D',
      voucherStatus: 'PENDING_VERIFICATION',
      voucherCode: 'VCH-002',
    }

    checkInMock
      .mockRejectedValueOnce(new ApiError(503, 'PARTNER_UNAVAILABLE'))
      .mockResolvedValueOnce({
        ...pendingReservation,
        status: 'CHECKED_IN',
      })

    await openDetails(pendingReservation)
    openConfirmation()
    confirm()

    expect(
      await screen.findByText(
        'System voucherów (D) jest chwilowo niedostępny. Możesz zameldować gościa warunkowo — voucher pozostanie do weryfikacji.',
      ),
    ).toBeTruthy()

    fireEvent.click(
      screen.getByRole('button', { name: 'Zamelduj warunkowo' }),
    )

    expect(
      await screen.findByText('Gość został zameldowany.'),
    ).toBeTruthy()
    expect(
      screen.getByText(
        'Zameldowanie warunkowe. Voucher nadal oczekuje na weryfikację.',
      ),
    ).toBeTruthy()
    expect(checkInMock).toHaveBeenNthCalledWith(2, pendingReservation.id, {
      conditional: true,
    })
  })

  it('nie oferuje zameldowania warunkowego dla vouchera INVALID', async () => {
    const invalidReservation: ReceptionReservation = {
      ...reservation,
      source: 'PARTNER_D',
      voucherStatus: 'INVALID',
      voucherCode: 'VCH-BAD',
    }

    checkInMock.mockRejectedValueOnce(
      new ApiError(503, 'PARTNER_UNAVAILABLE'),
    )

    await openDetails(invalidReservation)
    openConfirmation()
    confirm()

    expect(
      await screen.findByText(
        'System voucherów (D) jest chwilowo niedostępny. Zameldowanie warunkowe nie jest dostępne dla tego statusu vouchera.',
      ),
    ).toBeTruthy()

    expect(
      screen.queryByRole('button', { name: 'Zamelduj warunkowo' }),
    ).toBeNull()
  })

  it('obsługuje 401 wywołując onSessionExpired', async () => {
    checkInMock.mockRejectedValueOnce(new ApiError(401, 'UNAUTHORIZED'))
    const { onSessionExpired } = await openDetails()

    openConfirmation()
    confirm()

    await waitFor(() => {
      expect(onSessionExpired).toHaveBeenCalledTimes(1)
    })
  })

  it('obsługuje konflikt statusu INVALID_STATE', async () => {
    checkInMock.mockRejectedValueOnce(new ApiError(409, 'INVALID_STATE'))

    await openDetails()
    openConfirmation()
    confirm()

    expect(
      await screen.findByText(
        'Rezerwacja zmieniła status i nie może zostać zameldowana.',
      ),
    ).toBeTruthy()
  })

  it('blokuje ponowną próbę przy niepewnym wyniku sieciowym', async () => {
    checkInMock.mockRejectedValueOnce(new TypeError('Network'))

    await openDetails()
    openConfirmation()
    confirm()

    expect(
      await screen.findByRole('button', { name: 'Sprawdź aktualny stan' }),
    ).toBeTruthy()

    expect(
      (screen.getByRole('button', {
        name: 'Potwierdź zameldowanie',
      }) as HTMLButtonElement).disabled,
    ).toBe(true)
  })

  it('blokuje wielokrotne wysłanie żądania podczas trwania operacji', async () => {
    let resolveRequest!: (value: ReceptionReservation) => void
    checkInMock.mockReturnValueOnce(
      new Promise(resolve => {
        resolveRequest = resolve
      }),
    )

    await openDetails()
    openConfirmation()

    const confirmButton = screen.getByRole('button', {
      name: 'Potwierdź zameldowanie',
    })
    fireEvent.click(confirmButton)
    fireEvent.click(confirmButton)

    expect(checkInMock).toHaveBeenCalledTimes(1)

    resolveRequest({ ...reservation, status: 'CHECKED_IN' })
    expect(
      await screen.findByText('Gość został zameldowany.'),
    ).toBeTruthy()
  })

  it('nie wykonuje zameldowania poza stanem CONFIRMED', () => {
    render(
      <ReservationCheckIn
        reservation={{ ...reservation, status: 'CHECKED_IN' }}
        onCheckedIn={vi.fn()}
        onVoucherInvalidated={vi.fn()}
        onBack={vi.fn()}
        onRefresh={vi.fn()}
        onSessionExpired={vi.fn()}
        onBusyChange={vi.fn()}
      />,
    )

    expect(
      screen.queryByRole('button', { name: 'Potwierdź zameldowanie' }),
    ).toBeNull()
    expect(checkInMock).not.toHaveBeenCalled()
  })
})
