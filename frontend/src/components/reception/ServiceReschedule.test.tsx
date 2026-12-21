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
import ServiceReschedule from './ServiceReschedule'
import {
  getReceptionReservation,
  type ReceptionReservation,
} from '../../api/receptionReservations'
import { getRetryTasks } from '../../api/retryTasks'
import {
  getPartnerSlots,
  rescheduleStayService,
} from '../../api/stayServices'
import type { StayService } from '../../api/portalReservation'
import { ApiError } from '../../api/client'

vi.mock('../../api/receptionReservations', () => ({
  cancelReceptionReservation: vi.fn(),
  checkInReceptionReservation: vi.fn(),
  checkOutReceptionReservation: vi.fn(),
  getReceptionReservation: vi.fn(),
}))

vi.mock('../../api/retryTasks', () => ({
  getRetryTasks: vi.fn(),
  retryTask: vi.fn(),
}))

vi.mock('../../api/stayServices', async () => {
  const actual = await vi.importActual<typeof import('../../api/stayServices')>(
    '../../api/stayServices',
  )
  return {
    ...actual,
    getPartnerSlots: vi.fn(),
    rescheduleStayService: vi.fn(),
  }
})

const detailsMock = vi.mocked(getReceptionReservation)
const slotsMock = vi.mocked(getPartnerSlots)
const rescheduleMock = vi.mocked(rescheduleStayService)
const retryTasksMock = vi.mocked(getRetryTasks)

const confirmedService: StayService = {
  id: 'svc-1',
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

const baseReservation: ReceptionReservation = {
  id: 'res-1',
  number: 'R-000017',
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
  services: [confirmedService],
}

beforeEach(() => {
  detailsMock.mockReset()
  slotsMock.mockReset()
  rescheduleMock.mockReset()
  retryTasksMock.mockReset()

  detailsMock.mockResolvedValue(baseReservation)
  slotsMock.mockResolvedValue({
    items: [
      { serviceId: 'A-MASSAGE-60', startsAt: '2026-12-22T13:00:00+01:00' },
      { serviceId: 'A-MASSAGE-60', startsAt: '2026-12-22T15:00:00+01:00' },
    ],
  })
  rescheduleMock.mockResolvedValue({
    ...confirmedService,
    scheduledAt: '2026-12-22T13:00:00+01:00',
  })
  retryTasksMock.mockResolvedValue({ items: [] })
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

  await screen.findByText('Rezerwacja R-000017')
  return { onSessionExpired, onUpdated }
}

describe('US-17 - Bezpieczne przeniesienie usługi', () => {
  it('przenosi usługę przez pojedyncze żądanie reschedule i aktualizuje plan pobytu', async () => {
    const { onUpdated } = await openDetails()

    fireEvent.click(screen.getByRole('button', { name: 'Przenieś termin' }))
    const radios = await screen.findAllByRole('radio')
    fireEvent.click(radios[0])
    fireEvent.click(screen.getByRole('button', { name: 'Potwierdź przeniesienie' }))

    expect(
      await screen.findByText('Termin usługi został przeniesiony.'),
    ).toBeTruthy()
    expect(rescheduleMock).toHaveBeenCalledWith(
      'res-1',
      'svc-1',
      '2026-12-22T13:00:00+01:00',
    )
    expect(onUpdated).toHaveBeenCalledTimes(1)
  })

  it('ostrzega gdy nowy termin został zarezerwowany, ale anulowanie starego trafiło do ponowienia', async () => {
    retryTasksMock.mockResolvedValueOnce({
      items: [{
        id: 'moved:svc-1',
        type: 'CANCEL_SERVICE',
        partner: 'A',
        reservationId: 'res-1',
        reservationNumber: 'R-000017',
        description: 'Stary termin',
        status: 'CANCEL_RETRY',
      }],
    })

    await openDetails()
    fireEvent.click(screen.getByRole('button', { name: 'Przenieś termin' }))
    const radios = await screen.findAllByRole('radio')
    fireEvent.click(radios[0])
    fireEvent.click(screen.getByRole('button', { name: 'Potwierdź przeniesienie' }))

    expect(
      await screen.findByText(
        'Nowy termin został zarezerwowany, ale anulowanie poprzedniego terminu oczekuje na ponowienie.',
      ),
    ).toBeTruthy()
  })

  it.each([
    ['SERVICE_OUTSIDE_STAY', 409, 'Nowy termin wykracza poza czas pobytu. Dotychczasowy termin pozostaje bez zmian.'],
    ['SERVICE_TIME_CONFLICT', 409, 'Nowy termin koliduje z inną usługą w planie pobytu. Dotychczasowy termin pozostaje bez zmian.'],
    ['SLOT_TAKEN', 409, 'Wybrany termin jest już zajęty. Dotychczasowy termin pozostaje bez zmian.'],
    ['PARTNER_UNAVAILABLE', 503, 'Partner chwilowo niedostępny. Dotychczasowy termin pozostaje bez zmian.'],
  ] as const)(
    'zachowuje stary termin i pokazuje komunikat dla błędu %s',
    async (code, status, expectedText) => {
      rescheduleMock.mockRejectedValueOnce(new ApiError(status, code))

      await openDetails()
      fireEvent.click(screen.getByRole('button', { name: 'Przenieś termin' }))
      const radios = await screen.findAllByRole('radio')
      fireEvent.click(radios[0])
      fireEvent.click(screen.getByRole('button', { name: 'Potwierdź przeniesienie' }))

      expect(await screen.findByText(expectedText)).toBeTruthy()
    },
  )

  it('obsługuje 401 wywołując onSessionExpired', async () => {
    rescheduleMock.mockRejectedValueOnce(new ApiError(401, 'UNAUTHORIZED'))
    const { onSessionExpired } = await openDetails()

    fireEvent.click(screen.getByRole('button', { name: 'Przenieś termin' }))
    const radios = await screen.findAllByRole('radio')
    fireEvent.click(radios[0])
    fireEvent.click(screen.getByRole('button', { name: 'Potwierdź przeniesienie' }))

    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1))
  })

  it('nie renderuje formularza dla usługi nie-CONFIRMED', () => {
    render(
      <ServiceReschedule
        reservation={baseReservation}
        service={{ ...confirmedService, status: 'TO_ORDER', scheduledAt: null }}
        onServiceRescheduled={vi.fn()}
        onClose={vi.fn()}
        onRefreshReservation={vi.fn()}
        onSessionExpired={vi.fn()}
        onBusyChange={vi.fn()}
      />,
    )

    expect(screen.queryByRole('button', { name: 'Potwierdź przeniesienie' })).toBeNull()
    expect(slotsMock).not.toHaveBeenCalled()
  })
})
