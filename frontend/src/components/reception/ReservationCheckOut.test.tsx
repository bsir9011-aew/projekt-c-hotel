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

import ReservationCheckOut from './ReservationCheckOut'
import ReservationDetails from './ReservationDetails'
import {
  checkOutReceptionReservation,
  getReceptionReservation,
  type ReceptionReservation,
} from '../../api/receptionReservations'
import { ApiError } from '../../api/client'

vi.mock('../../api/receptionReservations', () => ({
  cancelReceptionReservation: vi.fn(),
  checkInReceptionReservation: vi.fn(),
  checkOutReceptionReservation: vi.fn(),
  getReceptionReservation: vi.fn(),
}))

const checkOutMock = vi.mocked(checkOutReceptionReservation)
const detailsMock = vi.mocked(getReceptionReservation)

const reservation: ReceptionReservation = {
  id: 'reservation-1',
  number: 'R-000001',
  status: 'CHECKED_IN',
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
  checkOutMock.mockReset()
  detailsMock.mockReset()

  detailsMock.mockResolvedValue(reservation)
  checkOutMock.mockResolvedValue({
    ...reservation,
    status: 'COMPLETED',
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
      name: 'Wymelduj gościa',
    }),
  )
}

function confirm() {
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Potwierdź wymeldowanie',
    }),
  )
}

describe('US-19 - Wymeldowanie gościa', () => {
  it('wymaga świadomego potwierdzenia wymeldowania', async () => {
    await openDetails()

    openConfirmation()

    expect(
      screen.getByText('Wymeldować gościa dla rezerwacji R-000001?'),
    ).toBeTruthy()
    expect(checkOutMock).not.toHaveBeenCalled()
  })

  it('aktualizuje rezerwację do COMPLETED i odświeża listę przez onUpdated', async () => {
    const { onUpdated } = await openDetails()

    openConfirmation()
    confirm()

    expect(
      await screen.findByText('Gość został wymeldowany.'),
    ).toBeTruthy()
    expect(screen.getByText('Pobyt zakończony')).toBeTruthy()
    expect(checkOutMock).toHaveBeenCalledWith(reservation.id)
    expect(onUpdated).toHaveBeenCalledTimes(1)
    expect(
      screen.queryByRole('button', { name: 'Wymelduj gościa' }),
    ).toBeNull()
  })

  it('pokazuje wynik rozliczenia vouchera SETTLED', async () => {
    const withVoucher: ReceptionReservation = {
      ...reservation,
      source: 'PARTNER_D',
      voucherStatus: 'VERIFIED',
      voucherCode: 'VCH-OK',
    }

    checkOutMock.mockResolvedValueOnce({
      ...withVoucher,
      status: 'COMPLETED',
      voucherStatus: 'SETTLED',
    })

    await openDetails(withVoucher)
    openConfirmation()
    confirm()

    expect(
      await screen.findByText('Voucher został rozliczony.'),
    ).toBeTruthy()
    expect(screen.getByText('Rozliczony')).toBeTruthy()
  })

  it('pokazuje ostrzeżenie przy SETTLEMENT_RETRY', async () => {
    const withVoucher: ReceptionReservation = {
      ...reservation,
      source: 'PARTNER_D',
      voucherStatus: 'VERIFIED',
      voucherCode: 'VCH-RETRY',
    }

    checkOutMock.mockResolvedValueOnce({
      ...withVoucher,
      status: 'COMPLETED',
      voucherStatus: 'SETTLEMENT_RETRY',
    })

    await openDetails(withVoucher)
    openConfirmation()
    confirm()

    expect(
      await screen.findByText(
        'Pobyt zakończony. Rozliczenie vouchera oczekuje na ponowną próbę.',
      ),
    ).toBeTruthy()
    expect(screen.getByText('Oczekuje na rozliczenie')).toBeTruthy()
  })

  it('pokazuje komunikat gdy voucher okaże się nieprawidłowy podczas wymeldowania', async () => {
    const withVoucher: ReceptionReservation = {
      ...reservation,
      source: 'PARTNER_D',
      voucherStatus: 'PENDING_VERIFICATION',
      voucherCode: 'VCH-INV',
    }

    checkOutMock.mockResolvedValueOnce({
      ...withVoucher,
      status: 'COMPLETED',
      voucherStatus: 'INVALID',
    })

    await openDetails(withVoucher)
    openConfirmation()
    confirm()

    expect(
      await screen.findByText(
        'Pobyt zakończony. Voucher został oznaczony jako nieprawidłowy.',
      ),
    ).toBeTruthy()
  })

  it.each([
    'CONFIRMED',
    'COMPLETED',
    'CANCELLED',
  ] as const)(
    'nie pokazuje wymeldowania w statusie %s',
    async status => {
      await openDetails({ ...reservation, status })

      expect(
        screen.queryByRole('button', { name: 'Wymelduj gościa' }),
      ).toBeNull()
    },
  )

  it('obsługuje wygaśnięcie sesji 401', async () => {
    checkOutMock.mockRejectedValueOnce(new ApiError(401, 'UNAUTHORIZED'))
    const { onSessionExpired } = await openDetails()

    openConfirmation()
    confirm()

    await waitFor(() => {
      expect(onSessionExpired).toHaveBeenCalledTimes(1)
    })
  })

  it('obsługuje konflikt statusu INVALID_STATE', async () => {
    checkOutMock.mockRejectedValueOnce(new ApiError(409, 'INVALID_STATE'))

    await openDetails()
    openConfirmation()
    confirm()

    expect(
      await screen.findByText(
        'Rezerwacja zmieniła status i nie może zostać wymeldowana.',
      ),
    ).toBeTruthy()
  })

  it('blokuje ponowną próbę przy niepewnym wyniku sieciowym', async () => {
    checkOutMock.mockRejectedValueOnce(new TypeError('Network'))

    await openDetails()
    openConfirmation()
    confirm()

    expect(
      await screen.findByRole('button', { name: 'Sprawdź aktualny stan' }),
    ).toBeTruthy()
    expect(
      (screen.getByRole('button', {
        name: 'Potwierdź wymeldowanie',
      }) as HTMLButtonElement).disabled,
    ).toBe(true)
  })

  it('blokuje wielokrotne wysłanie żądania podczas trwania operacji', async () => {
    let resolveRequest!: (value: ReceptionReservation) => void
    checkOutMock.mockReturnValueOnce(
      new Promise(resolve => {
        resolveRequest = resolve
      }),
    )

    await openDetails()
    openConfirmation()

    const confirmButton = screen.getByRole('button', {
      name: 'Potwierdź wymeldowanie',
    })
    fireEvent.click(confirmButton)
    fireEvent.click(confirmButton)

    expect(checkOutMock).toHaveBeenCalledTimes(1)

    resolveRequest({ ...reservation, status: 'COMPLETED' })
    expect(
      await screen.findByText('Gość został wymeldowany.'),
    ).toBeTruthy()
  })

  it('nie wykonuje wymeldowania poza stanem CHECKED_IN', () => {
    render(
      <ReservationCheckOut
        reservation={{ ...reservation, status: 'CONFIRMED' }}
        onCheckedOut={vi.fn()}
        onBack={vi.fn()}
        onRefresh={vi.fn()}
        onSessionExpired={vi.fn()}
        onBusyChange={vi.fn()}
      />,
    )

    expect(
      screen.queryByRole('button', { name: 'Potwierdź wymeldowanie' }),
    ).toBeNull()
    expect(checkOutMock).not.toHaveBeenCalled()
  })
})
