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
import ServiceSlotBooking from './ServiceSlotBooking'
import {
  getReceptionReservation,
  type ReceptionReservation,
} from '../../api/receptionReservations'
import {
  bookStayService,
  getPartnerSlots,
} from '../../api/stayServices'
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
    getPartnerSlots: vi.fn(),
    bookStayService: vi.fn(),
  }
})

const detailsMock = vi.mocked(getReceptionReservation)
const slotsMock = vi.mocked(getPartnerSlots)
const bookMock = vi.mocked(bookStayService)

const baseService: StayService = {
  id: 'svc-1',
  partnerType: 'MASSAGE_A',
  source: 'EXTRA',
  partnerServiceId: 'A-MASSAGE-60',
  serviceName: 'Masaż relaksacyjny',
  price: 180,
  scheduledAt: null,
  durationMinutes: 60,
  status: 'TO_ORDER',
  rejectionReason: null,
}

const baseReservation: ReceptionReservation = {
  id: 'res-1',
  number: 'R-000010',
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
  services: [baseService],
}

beforeEach(() => {
  detailsMock.mockReset()
  slotsMock.mockReset()
  bookMock.mockReset()

  detailsMock.mockResolvedValue(baseReservation)
  slotsMock.mockResolvedValue({
    items: [
      { serviceId: 'A-MASSAGE-60', startsAt: '2026-12-22T10:00:00+01:00' },
      { serviceId: 'A-MASSAGE-60', startsAt: '2026-12-22T14:00:00+01:00' },
    ],
  })
  bookMock.mockResolvedValue({
    ...baseService,
    status: 'CONFIRMED',
    scheduledAt: '2026-12-22T10:00:00+01:00',
  })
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

  await screen.findByText('Rezerwacja R-000010')
  return { onSessionExpired, onUpdated }
}

describe('US-13 / US-15 - Rezerwacja usług partnerów i obsługa odmowy', () => {
  it('pobiera wolne terminy i rezerwuje usługę TO_ORDER aktualizując plan pobytu', async () => {
    const { onUpdated } = await openDetails()

    fireEvent.click(screen.getByRole('button', { name: 'Zarezerwuj termin' }))

    const radios = await screen.findAllByRole('radio')
    expect(radios).toHaveLength(2)
    expect(slotsMock).toHaveBeenCalledWith(
      'A',
      '2026-12-22',
      'A-MASSAGE-60',
      expect.any(AbortSignal),
    )

    fireEvent.click(radios[0])
    fireEvent.click(screen.getByRole('button', { name: 'Zarezerwuj termin' }))

    expect(
      await screen.findByText('Termin usługi został zarezerwowany.'),
    ).toBeTruthy()
    expect(bookMock).toHaveBeenCalledWith(
      'res-1',
      'svc-1',
      '2026-12-22T10:00:00+01:00',
    )
    expect(onUpdated).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['SLOT_TAKEN', 'Termin jest już zajęty. Wybierz inny wolny termin.'],
    [
      'PARTNER_UNAVAILABLE',
      'Partner chwilowo niedostępny. Wybierz inny termin lub spróbuj ponownie później.',
    ],
    [
      'PARTNER_ERROR',
      'Nie udało się potwierdzić usługi. Wybierz inny termin lub spróbuj ponownie później.',
    ],
  ] as const)(
    'rozpoznaje odmowę REJECTED przy HTTP 200 dla powodu %s i pozwala wybrać inny termin',
    async (reason, expectedMessage) => {
      bookMock
        .mockResolvedValueOnce({
          ...baseService,
          status: 'REJECTED',
          scheduledAt: null,
          rejectionReason: reason,
        })
        .mockResolvedValueOnce({
          ...baseService,
          status: 'CONFIRMED',
          scheduledAt: '2026-12-22T14:00:00+01:00',
          rejectionReason: null,
        })

      await openDetails()
      fireEvent.click(screen.getByRole('button', { name: 'Zarezerwuj termin' }))

      const radios = await screen.findAllByRole('radio')
      fireEvent.click(radios[0])
      fireEvent.click(screen.getByRole('button', { name: 'Zarezerwuj termin' }))

      expect(await screen.findByText(expectedMessage)).toBeTruthy()

      const refreshedRadios = await screen.findAllByRole('radio')
      fireEvent.click(refreshedRadios[1])
      fireEvent.click(screen.getByRole('button', { name: 'Zarezerwuj termin' }))

      expect(
        await screen.findByText('Termin usługi został zarezerwowany.'),
      ).toBeTruthy()
      expect(bookMock).toHaveBeenCalledTimes(2)
    },
  )

  it('obsługuje SERVICE_OUTSIDE_STAY oraz SERVICE_TIME_CONFLICT', async () => {
    bookMock
      .mockRejectedValueOnce(new ApiError(409, 'SERVICE_OUTSIDE_STAY'))
      .mockRejectedValueOnce(new ApiError(409, 'SERVICE_TIME_CONFLICT'))

    await openDetails()
    fireEvent.click(screen.getByRole('button', { name: 'Zarezerwuj termin' }))

    const radios = await screen.findAllByRole('radio')
    fireEvent.click(radios[0])
    fireEvent.click(screen.getByRole('button', { name: 'Zarezerwuj termin' }))

    expect(
      await screen.findByText(
        'Wybrany termin wykracza poza czas pobytu gościa. Wybierz dzień w obrębie pobytu.',
      ),
    ).toBeTruthy()

    fireEvent.click(radios[1])
    fireEvent.click(screen.getByRole('button', { name: 'Zarezerwuj termin' }))

    expect(
      await screen.findByText(
        'Wybrany termin koliduje z inną potwierdzoną usługą w planie pobytu. Wybierz inny termin.',
      ),
    ).toBeTruthy()
  })

  it('obsługuje niedostępność partnera przy pobieraniu terminów', async () => {
    slotsMock.mockRejectedValueOnce(new ApiError(503, 'PARTNER_UNAVAILABLE'))

    await openDetails()
    fireEvent.click(screen.getByRole('button', { name: 'Zarezerwuj termin' }))

    expect(
      await screen.findByText(
        'Partner chwilowo niedostępny. Nie udało się pobrać wolnych terminów.',
      ),
    ).toBeTruthy()
  })

  it('blokuje wielokrotne wysłanie żądania podczas trwania mutacji', async () => {
    let resolveBooking!: (service: StayService) => void
    bookMock.mockReturnValueOnce(
      new Promise(resolve => {
        resolveBooking = resolve
      }),
    )

    await openDetails()
    fireEvent.click(screen.getByRole('button', { name: 'Zarezerwuj termin' }))

    const radios = await screen.findAllByRole('radio')
    fireEvent.click(radios[0])

    const submit = screen.getByRole('button', { name: 'Zarezerwuj termin' })
    fireEvent.click(submit)
    fireEvent.click(submit)

    expect(bookMock).toHaveBeenCalledTimes(1)

    resolveBooking({
      ...baseService,
      status: 'CONFIRMED',
      scheduledAt: '2026-12-22T10:00:00+01:00',
    })

    expect(
      await screen.findByText('Termin usługi został zarezerwowany.'),
    ).toBeTruthy()
  })

  it('blokuje ponowną próbę przy niepewnym wyniku sieciowym bez automatycznego ponowienia', async () => {
    bookMock.mockRejectedValueOnce(new TypeError('Network'))

    await openDetails()
    fireEvent.click(screen.getByRole('button', { name: 'Zarezerwuj termin' }))

    const radios = await screen.findAllByRole('radio')
    fireEvent.click(radios[0])
    fireEvent.click(screen.getByRole('button', { name: 'Zarezerwuj termin' }))

    expect(
      await screen.findByRole('button', { name: 'Sprawdź aktualny stan' }),
    ).toBeTruthy()
    expect(bookMock).toHaveBeenCalledTimes(1)
    expect(
      (screen.getByRole('button', {
        name: 'Zarezerwuj termin',
      }) as HTMLButtonElement).disabled,
    ).toBe(true)
  })

  it('obsługuje wygaśnięcie sesji 401 przy pobieraniu terminów i rezerwacji', async () => {
    slotsMock.mockRejectedValueOnce(new ApiError(401, 'UNAUTHORIZED'))
    const { onSessionExpired } = await openDetails()

    fireEvent.click(screen.getByRole('button', { name: 'Zarezerwuj termin' }))

    await waitFor(() => {
      expect(onSessionExpired).toHaveBeenCalledTimes(1)
    })
  })

  it.each([
    'COMPLETED',
    'CANCELLED',
  ] as const)(
    'nie pozwala na rezerwację usługi w statusie rezerwacji %s',
    async status => {
      await openDetails({ ...baseReservation, status })

      expect(
        screen.queryByRole('button', { name: 'Zarezerwuj termin' }),
      ).toBeNull()
    },
  )

  it('nie renderuje formularza dla usługi już CONFIRMED', () => {
    render(
      <ServiceSlotBooking
        reservation={baseReservation}
        service={{
          ...baseService,
          status: 'CONFIRMED',
          scheduledAt: '2026-12-22T10:00:00+01:00',
        }}
        onServiceUpdated={vi.fn()}
        onClose={vi.fn()}
        onRefreshReservation={vi.fn()}
        onSessionExpired={vi.fn()}
        onBusyChange={vi.fn()}
      />,
    )

    expect(
      screen.queryByRole('button', { name: 'Zarezerwuj termin' }),
    ).toBeNull()
    expect(slotsMock).not.toHaveBeenCalled()
  })
})
