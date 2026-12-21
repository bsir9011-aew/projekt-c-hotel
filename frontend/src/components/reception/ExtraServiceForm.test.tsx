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

import ExtraServiceForm from './ExtraServiceForm'
import ReservationDetails from './ReservationDetails'
import {
  getReceptionReservation,
  type ReceptionReservation,
} from '../../api/receptionReservations'
import {
  addStayService,
  bookStayService,
  getPartnerServices,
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
    getPartnerServices: vi.fn(),
    getPartnerSlots: vi.fn(),
    addStayService: vi.fn(),
    bookStayService: vi.fn(),
  }
})

const detailsMock = vi.mocked(getReceptionReservation)
const servicesMock = vi.mocked(getPartnerServices)
const slotsMock = vi.mocked(getPartnerSlots)
const addMock = vi.mocked(addStayService)
const bookMock = vi.mocked(bookStayService)

const baseReservation: ReceptionReservation = {
  id: 'res-1',
  number: 'R-000014',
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
  services: [],
}

const createdService: StayService = {
  id: 'svc-extra-1',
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

beforeEach(() => {
  detailsMock.mockReset()
  servicesMock.mockReset()
  slotsMock.mockReset()
  addMock.mockReset()
  bookMock.mockReset()

  detailsMock.mockResolvedValue(baseReservation)
  servicesMock.mockImplementation(async partner => ({
    items:
      partner === 'A'
        ? [{
            id: 'A-MASSAGE-60',
            name: 'Masaż relaksacyjny',
            description: 'Masaż całego ciała.',
            durationMinutes: 60,
            price: 180,
            currency: 'PLN',
            imageUrl: null,
          }]
        : [{
            id: 'B-FIT-45',
            name: 'Trening personalny',
            description: 'Trening indywidualny.',
            durationMinutes: 45,
            price: 150,
            currency: 'PLN',
            imageUrl: null,
          }],
  }))
  slotsMock.mockResolvedValue({
    items: [{ serviceId: 'A-MASSAGE-60', startsAt: '2026-12-22T10:00:00+01:00' }],
  })
  addMock.mockResolvedValue(createdService)
  bookMock.mockResolvedValue({
    ...createdService,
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

  await screen.findByText('Rezerwacja R-000014')
  return { onSessionExpired, onUpdated }
}

describe('US-14 - Dodawanie usługi dodatkowej', () => {
  it('pozwala wybrać partnera A lub B i wyświetla nazwę, cenę, walutę oraz czas trwania', async () => {
    await openDetails()

    fireEvent.click(screen.getByRole('button', { name: 'Dodaj usługę dodatkową' }))

    expect(await screen.findByText(/Masaż relaksacyjny/)).toBeTruthy()
    expect(screen.getByText(/180 PLN, 60 min/)).toBeTruthy()

    fireEvent.click(screen.getByLabelText('Fitness (Partner B)'))

    expect(await screen.findByText(/Trening personalny/)).toBeTruthy()
    expect(screen.getByText(/150 PLN, 45 min/)).toBeTruthy()
    expect(servicesMock).toHaveBeenCalledWith('B', expect.any(AbortSignal))
  })

  it('dodaje usługę EXTRA/TO_ORDER i umożliwia jej natychmiastową rezerwację przez US-13', async () => {
    const { onUpdated } = await openDetails()

    fireEvent.click(screen.getByRole('button', { name: 'Dodaj usługę dodatkową' }))
    fireEvent.click(await screen.findByRole('radio', { name: /Masaż relaksacyjny/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj usługę' }))

    expect(
      await screen.findByText('Usługa dodatkowa została dodana do planu pobytu.'),
    ).toBeTruthy()
    expect(addMock).toHaveBeenCalledWith('res-1', 'MASSAGE_A', 'A-MASSAGE-60')
    expect(onUpdated).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Zarezerwuj termin' }))
    const slotRadio = await screen.findByRole('radio')
    fireEvent.click(slotRadio)
    fireEvent.click(screen.getByRole('button', { name: 'Zarezerwuj termin' }))

    expect(
      await screen.findByText('Termin usługi został zarezerwowany.'),
    ).toBeTruthy()
    expect(bookMock).toHaveBeenCalledWith(
      'res-1',
      'svc-extra-1',
      '2026-12-22T10:00:00+01:00',
    )
  })

  it.each(['CONFIRMED', 'CHECKED_IN'] as const)(
    'jest dostępne w statusie %s',
    async status => {
      await openDetails({ ...baseReservation, status })
      expect(
        screen.getByRole('button', { name: 'Dodaj usługę dodatkową' }),
      ).toBeTruthy()
    },
  )

  it.each(['COMPLETED', 'CANCELLED'] as const)(
    'jest niedostępne w statusie %s',
    async status => {
      await openDetails({ ...baseReservation, status })
      expect(
        screen.queryByRole('button', { name: 'Dodaj usługę dodatkową' }),
      ).toBeNull()
    },
  )

  it('obsługuje niedostępność partnera przy pobieraniu katalogu', async () => {
    servicesMock.mockRejectedValueOnce(new ApiError(503, 'PARTNER_UNAVAILABLE'))

    await openDetails()
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj usługę dodatkową' }))

    expect(
      await screen.findByText(
        'Partner chwilowo niedostępny. Nie udało się pobrać katalogu usług.',
      ),
    ).toBeTruthy()
  })

  it('obsługuje niedostępność partnera podczas dodawania usługi', async () => {
    addMock.mockRejectedValueOnce(new ApiError(503, 'PARTNER_UNAVAILABLE'))

    await openDetails()
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj usługę dodatkową' }))
    fireEvent.click(await screen.findByRole('radio', { name: /Masaż relaksacyjny/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj usługę' }))

    expect(
      await screen.findByText(
        'Partner chwilowo niedostępny. Nie udało się dodać usługi.',
      ),
    ).toBeTruthy()
  })

  it('obsługuje wygaśnięcie sesji 401', async () => {
    servicesMock.mockRejectedValueOnce(new ApiError(401, 'UNAUTHORIZED'))
    const { onSessionExpired } = await openDetails()

    fireEvent.click(screen.getByRole('button', { name: 'Dodaj usługę dodatkową' }))

    await waitFor(() => {
      expect(onSessionExpired).toHaveBeenCalledTimes(1)
    })
  })

  it('blokuje wielokrotne wysłanie żądania podczas dodawania usługi', async () => {
    let resolveAdd!: (service: StayService) => void
    addMock.mockReturnValueOnce(
      new Promise(resolve => {
        resolveAdd = resolve
      }),
    )

    await openDetails()
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj usługę dodatkową' }))
    fireEvent.click(await screen.findByRole('radio', { name: /Masaż relaksacyjny/ }))

    const button = screen.getByRole('button', { name: 'Dodaj usługę' })
    fireEvent.click(button)
    fireEvent.click(button)

    expect(addMock).toHaveBeenCalledTimes(1)

    resolveAdd(createdService)
    expect(
      await screen.findByText('Usługa dodatkowa została dodana do planu pobytu.'),
    ).toBeTruthy()
  })

  it('nie renderuje formularza dla zamkniętej rezerwacji', () => {
    render(
      <ExtraServiceForm
        reservation={{ ...baseReservation, status: 'COMPLETED' }}
        onAdded={vi.fn()}
        onClose={vi.fn()}
        onRefreshReservation={vi.fn()}
        onSessionExpired={vi.fn()}
        onBusyChange={vi.fn()}
      />,
    )

    expect(screen.queryByRole('button', { name: 'Dodaj usługę' })).toBeNull()
    expect(servicesMock).not.toHaveBeenCalled()
  })
})
