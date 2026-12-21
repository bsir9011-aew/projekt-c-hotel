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

import RetryTasksList from './RetryTasksList'
import {
  getRetryTasks,
  retryTask,
  type RetryResult,
  type RetryTask,
} from '../../api/retryTasks'
import { ApiError } from '../../api/client'

vi.mock('../../api/retryTasks', () => ({
  getRetryTasks: vi.fn(),
  retryTask: vi.fn(),
}))

const listMock = vi.mocked(getRetryTasks)
const retryMock = vi.mocked(retryTask)

const sampleTasks: RetryTask[] = [
  {
    id: 'service:svc-1',
    type: 'CANCEL_SERVICE',
    partner: 'A',
    reservationId: 'res-1',
    reservationNumber: 'R-000101',
    description: 'Masaż relaksacyjny',
    status: 'CANCEL_RETRY',
  },
  {
    id: 'moved:svc-2',
    type: 'CANCEL_SERVICE',
    partner: 'B',
    reservationId: 'res-2',
    reservationNumber: 'R-000102',
    description: 'Trening personalny',
    status: 'CANCEL_RETRY',
  },
  {
    id: 'voucher:res-3',
    type: 'VERIFY_VOUCHER',
    partner: 'D',
    reservationId: 'res-3',
    reservationNumber: 'R-000103',
    description: 'Voucher VCH-003',
    status: 'PENDING_VERIFICATION',
  },
  {
    id: 'voucher:res-4',
    type: 'SETTLE_VOUCHER',
    partner: 'D',
    reservationId: 'res-4',
    reservationNumber: 'R-000104',
    description: 'Voucher VCH-004',
    status: 'SETTLEMENT_RETRY',
  },
]

beforeEach(() => {
  listMock.mockReset()
  retryMock.mockReset()
  listMock.mockResolvedValue({ items: sampleTasks })
  retryMock.mockResolvedValue({
    id: 'service:svc-1',
    done: true,
    status: 'CANCELLED',
  })
})

afterEach(cleanup)

describe('US-20 - Lista operacji do ponowienia', () => {
  it('wyświetla wszystkie typy operacji i rozróżnia bieżącą usługę od starego terminu po przeniesieniu', async () => {
    render(<RetryTasksList onSessionExpired={vi.fn()} />)

    expect(
      await screen.findByText('Anulowanie usługi — R-000101'),
    ).toBeTruthy()
    expect(
      screen.getByText('Anulowanie starego terminu po przeniesieniu — R-000102'),
    ).toBeTruthy()
    expect(
      screen.getByText('Weryfikacja vouchera — R-000103'),
    ).toBeTruthy()
    expect(
      screen.getByText('Rozliczenie vouchera — R-000104'),
    ).toBeTruthy()
    expect(screen.getByText('Masaże (Partner A)')).toBeTruthy()
    expect(screen.getByText('Fitness (Partner B)')).toBeTruthy()
    expect(screen.getAllByText('Vouchery (Partner D)')).toHaveLength(2)
  })

  it('pokazuje stan pustej listy', async () => {
    listMock.mockResolvedValueOnce({ items: [] })
    render(<RetryTasksList onSessionExpired={vi.fn()} />)

    expect(
      await screen.findByText('Brak operacji oczekujących na ponowienie.'),
    ).toBeTruthy()
  })

  it('ponawia operację ręcznie i odświeża listę po sukcesie', async () => {
    listMock
      .mockResolvedValueOnce({ items: [sampleTasks[0]] })
      .mockResolvedValueOnce({ items: [] })

    render(<RetryTasksList onSessionExpired={vi.fn()} />)

    const retryButton = await screen.findByRole('button', {
      name: 'Ponów operację',
    })
    fireEvent.click(retryButton)

    expect(
      await screen.findByText('Operacja dla rezerwacji R-000101 została zakończona.'),
    ).toBeTruthy()
    expect(retryMock).toHaveBeenCalledWith('service:svc-1')
    await waitFor(() => {
      expect(listMock).toHaveBeenCalledTimes(2)
    })
    expect(
      await screen.findByText('Brak operacji oczekujących na ponowienie.'),
    ).toBeTruthy()
  })

  it('zachowuje pozycję na liście gdy partner nadal nie odpowiada (done: false)', async () => {
    retryMock.mockResolvedValueOnce({
      id: 'service:svc-1',
      done: false,
      status: 'CANCEL_RETRY',
    })
    listMock
      .mockResolvedValueOnce({ items: [sampleTasks[0]] })
      .mockResolvedValueOnce({ items: [sampleTasks[0]] })

    render(<RetryTasksList onSessionExpired={vi.fn()} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Ponów operację' }))

    expect(
      await screen.findByText(
        'Partner nadal nie odpowiada. Operacja dla rezerwacji R-000101 pozostaje na liście.',
      ),
    ).toBeTruthy()
    expect(
      await screen.findByText('Anulowanie usługi — R-000101'),
    ).toBeTruthy()
  })

  it('obsługuje 404 dla już zakończonej operacji i odświeża listę', async () => {
    retryMock.mockRejectedValueOnce(new ApiError(404, 'NOT_FOUND'))
    listMock
      .mockResolvedValueOnce({ items: [sampleTasks[0]] })
      .mockResolvedValueOnce({ items: [] })

    render(<RetryTasksList onSessionExpired={vi.fn()} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Ponów operację' }))

    expect(
      await screen.findByText(
        'Operacja dla rezerwacji R-000101 została już wcześniej zakończona.',
      ),
    ).toBeTruthy()
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(2))
  })

  it('obsługuje 401 wywołując onSessionExpired', async () => {
    listMock.mockRejectedValueOnce(new ApiError(401, 'UNAUTHORIZED'))
    const onSessionExpired = vi.fn()

    render(<RetryTasksList onSessionExpired={onSessionExpired} />)

    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1))
  })

  it('blokuje wielokrotne wysłanie żądania podczas ponawiania', async () => {
    let resolveRetry!: (result: RetryResult) => void
    retryMock.mockReturnValueOnce(
      new Promise(resolve => {
        resolveRetry = resolve
      }),
    )
    listMock
      .mockResolvedValueOnce({ items: [sampleTasks[0]] })
      .mockResolvedValueOnce({ items: [] })

    render(<RetryTasksList onSessionExpired={vi.fn()} />)

    const button = await screen.findByRole('button', { name: 'Ponów operację' })
    fireEvent.click(button)
    fireEvent.click(button)

    expect(retryMock).toHaveBeenCalledTimes(1)

    resolveRetry({ id: 'service:svc-1', done: true, status: 'CANCELLED' })
    expect(
      await screen.findByText('Operacja dla rezerwacji R-000101 została zakończona.'),
    ).toBeTruthy()
  })
})
