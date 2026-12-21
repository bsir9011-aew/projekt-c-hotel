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

import ReservationDetails from './ReservationDetails'
import ServiceCancel from './ServiceCancel'
import {
  getReceptionReservation,
  type ReceptionReservation,
} from '../../api/receptionReservations'
import { cancelStayService } from '../../api/stayServices'
import type { StayService } from '../../api/portalReservation'
import { ApiError } from '../../api/client'

vi.mock('../../api/receptionReservations', () => ({
  cancelReceptionReservation: vi.fn(),
  checkInReceptionReservation: vi.fn(),
  checkOutReceptionReservation: vi.fn(),
  getReceptionReservation: vi.fn(),
}))

vi.mock('../../api/stayServices', async () => {
  const actual = await vi.importActual<typeof import('../../api/stayServices')>(
    '../../api/stayServices',
  )
  return {
    ...actual,
    cancelStayService: vi.fn(),
  }
})

const detailsMock = vi.mocked(getReceptionReservation)
const cancelMock = vi.mocked(cancelStayService)

const extraConfirmed: StayService = {
  id: 'svc-extra',
  partnerType: 'MASSAGE_A',
  source: 'EXTRA',
  partnerServiceId: 'A-MASSAGE-60',
  serviceName: 'Masaż relaksacyjny',
  price: 180,
  scheduledAt: '2026-12-22T10:00:00+01:00',
  durationMinutes: 60,
  status: 'CONFIRMED',
  rejectionReason: null,
}

const packageConfirmed: StayService = {
  ...extraConfirmed,
  id: 'svc-pkg',
  source: 'PACKAGE',
  serviceName: 'Masaż w pakiecie',
  price: null,
}

const baseReservation: ReceptionReservation = {
  id: 'res-1',
  number: 'R-000016',
  status: 'CONFIRMED',
  source: 'RECEPTION',
  roomNumber: '101',
  roomTypeCode: 'DBL',
  roomTypeName: 'Pokój dwuosobowy',
  checkIn: '2026-12-22',
  checkOut: '2026-12-24',
  guestsCount: 2,
  nights: 2,
  totalPrice: 500,
  currency: 'PLN',
  voucherStatus: 'NONE',
  voucherCode: null,
  guest: null,
  notes: null,
  services: [extraConfirmed],
}

beforeEach(() => {
  detailsMock.mockReset()
  cancelMock.mockReset()

  detailsMock.mockResolvedValue(baseReservation)
  cancelMock.mockResolvedValue({ ...extraConfirmed, status: 'CANCELLED' })
})

afterEach(cleanup)

async function openDetails(
  item: ReceptionReservation = baseReservation,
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

  await screen.findByText('Rezerwacja R-000016')
  return { onSessionExpired, onUpdated }
}

describe('US-16 - Anulowanie pojedynczej usługi', () => {
  it('wymaga potwierdzenia i pozwala zachować usługę bez wywołania API', async () => {
    await openDetails()

    fireEvent.click(screen.getByRole('button', { name: 'Anuluj usługę' }))
    expect(screen.getByText('Anulować usługę Masaż relaksacyjny?')).toBeTruthy()
    expect(cancelMock).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Zachowaj usługę' }))
    expect(cancelMock).not.toHaveBeenCalled()
  })

  it('anuluje usługę dodatkową do statusu CANCELLED', async () => {
    const { onUpdated } = await openDetails()

    fireEvent.click(screen.getByRole('button', { name: 'Anuluj usługę' }))
    fireEvent.click(screen.getByRole('button', { name: 'Potwierdź anulowanie usługi' }))

    expect(
      await screen.findByText('Usługa dodatkowa została anulowana.'),
    ).toBeTruthy()
    expect(cancelMock).toHaveBeenCalledWith('res-1', 'svc-extra')
    expect(onUpdated).toHaveBeenCalledTimes(1)
  })

  it('zwraca usługę pakietową do statusu TO_ORDER', async () => {
    cancelMock.mockResolvedValueOnce({
      ...packageConfirmed,
      status: 'TO_ORDER',
      scheduledAt: null,
    })

    await openDetails({ ...baseReservation, services: [packageConfirmed] })

    fireEvent.click(screen.getByRole('button', { name: 'Anuluj usługę' }))
    fireEvent.click(screen.getByRole('button', { name: 'Potwierdź anulowanie usługi' }))

    expect(
      await screen.findByText('Usługa pakietowa została anulowana i wróciła do puli.'),
    ).toBeTruthy()
    expect(screen.getByText('Do zamówienia')).toBeTruthy()
  })

  it('pokazuje CANCEL_RETRY przy niedostępności partnera', async () => {
    cancelMock.mockResolvedValueOnce({
      ...extraConfirmed,
      status: 'CANCEL_RETRY',
    })

    await openDetails()

    fireEvent.click(screen.getByRole('button', { name: 'Anuluj usługę' }))
    fireEvent.click(screen.getByRole('button', { name: 'Potwierdź anulowanie usługi' }))

    expect(
      await screen.findByText(
        'Nie udało się potwierdzić anulowania u partnera. Usługa oczekuje na ponowienie anulowania.',
      ),
    ).toBeTruthy()
    expect(screen.getByText('Oczekuje na anulowanie')).toBeTruthy()
  })

  it('pozwala anulować usługę dodatkową w statusach TO_ORDER i REJECTED', async () => {
    await openDetails({
      ...baseReservation,
      services: [{ ...extraConfirmed, status: 'TO_ORDER', scheduledAt: null }],
    })
    expect(screen.getByRole('button', { name: 'Anuluj usługę' })).toBeTruthy()

    cleanup()

    await openDetails({
      ...baseReservation,
      services: [{
        ...extraConfirmed,
        status: 'REJECTED',
        scheduledAt: null,
        rejectionReason: 'SLOT_TAKEN',
      }],
    })
    expect(screen.getByRole('button', { name: 'Anuluj usługę' })).toBeTruthy()
  })

  it('ukrywa anulowanie dla usługi pakietowej TO_ORDER oraz w zamkniętym pobycie', async () => {
    await openDetails({
      ...baseReservation,
      services: [{ ...packageConfirmed, status: 'TO_ORDER', scheduledAt: null }],
    })
    expect(screen.queryByRole('button', { name: 'Anuluj usługę' })).toBeNull()

    cleanup()

    await openDetails({
      ...baseReservation,
      status: 'COMPLETED',
    })
    expect(screen.queryByRole('button', { name: 'Anuluj usługę' })).toBeNull()
  })

  it('obsługuje 401 i konflikt INVALID_STATE', async () => {
    cancelMock.mockRejectedValueOnce(new ApiError(401, 'UNAUTHORIZED'))
    const { onSessionExpired } = await openDetails()

    fireEvent.click(screen.getByRole('button', { name: 'Anuluj usługę' }))
    fireEvent.click(screen.getByRole('button', { name: 'Potwierdź anulowanie usługi' }))
    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1))

    cleanup()
    cancelMock.mockRejectedValueOnce(new ApiError(409, 'INVALID_STATE'))
    await openDetails()

    fireEvent.click(screen.getByRole('button', { name: 'Anuluj usługę' }))
    fireEvent.click(screen.getByRole('button', { name: 'Potwierdź anulowanie usługi' }))
    expect(
      await screen.findByText('Status rezerwacji lub usługi nie pozwala na jej anulowanie.'),
    ).toBeTruthy()
  })

  it('nie renderuje potwierdzenia dla niedozwolonego stanu usługi', () => {
    render(
      <ServiceCancel
        reservation={baseReservation}
        service={{ ...extraConfirmed, status: 'CANCELLED' }}
        onServiceCancelled={vi.fn()}
        onClose={vi.fn()}
        onRefreshReservation={vi.fn()}
        onSessionExpired={vi.fn()}
        onBusyChange={vi.fn()}
      />,
    )

    expect(screen.queryByRole('button', { name: 'Potwierdź anulowanie usługi' })).toBeNull()
    expect(cancelMock).not.toHaveBeenCalled()
  })
})
